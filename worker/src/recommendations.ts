// Recomendaciones (Groq → portadas IGDB → precios ITAD) y ofertas de la
// wishlist. Antes el server respondía "pending" y el cliente hacía polling;
// ahora se responde directo: el Worker puede esperar los ~10-15 s de reloj
// (casi sin CPU) mientras el cliente siga conectado. El resultado se guarda
// 24 h en D1, así el celular y la laptop ven lo mismo.
//
// Subrequests (límite 50): token Twitch ≤2 + Groq 1 + IGDB ≤24 (12 títulos,
// con reintento por palabras) + ITAD ≤12 búsquedas + 1 precios = ≤40.
import { checkDeals, isSimilarTitle } from './deals'
import { HttpError, type Env } from './env'
import { recommendGames } from './groq'
import { searchGameByTitle } from './igdb'

const CACHE_KEY = 'recommendations'
const TTL_MS = 24 * 60 * 60 * 1000

interface LibraryRow {
  title: string
  genres: string
  rating: number | null
  status: string
  cover_url: string
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const libraryRows = async (env: Env) =>
  (
    await env.DB.prepare(
      'SELECT g.title, g.genres, g.cover_url, ug.rating, ug.status FROM user_games ug JOIN games g ON g.id = ug.game_id ORDER BY ug.updated_at DESC',
    ).all<LibraryRow>()
  ).results

export async function getRecommendations(env: Env, refresh: boolean) {
  if (!refresh) {
    const cached = await env.DB.prepare('SELECT value FROM kv WHERE key = ? AND expires_at > ?').bind(CACHE_KEY, Date.now()).first<{ value: string }>()
    if (cached) return JSON.parse(cached.value)
  }
  const rows = await libraryRows(env)
  const completed = rows
    .filter((r) => r.status === 'COMPLETED')
    .map((r) => ({ title: r.title, genres: JSON.parse(r.genres) as string[], rating: r.rating }))
  if (completed.length === 0) return { recommendations: [], message: 'Completa al menos un juego para recibir recomendaciones' }

  const allTitles = rows.map((r) => r.title)
  const wishlistGenres = [...new Set(rows.filter((r) => r.status === 'WISHLIST').flatMap((r) => JSON.parse(r.genres) as string[]))]
  let titles: string[]
  try {
    titles = await recommendGames(env.GROQ_API_KEY, completed, allTitles, wishlistGenres)
  } catch (err) {
    console.error('[recomendaciones] Groq falló:', err)
    throw new HttpError(502, 'No se pudieron generar recomendaciones. Intenta de nuevo.')
  }
  titles = titles.filter((rec) => !allTitles.some((owned) => isSimilarTitle(rec, owned)))

  let result: { recommendations: unknown[]; message?: string; generatedAt: string }
  if (titles.length === 0) {
    result = { recommendations: [], message: 'No se pudieron generar recomendaciones nuevas', generatedAt: new Date().toISOString() }
  } else {
    // IGDB permite 4 requests/s: tandas de 3 con 1 s entre ellas, como antes.
    const covers: (Awaited<ReturnType<typeof searchGameByTitle>>)[] = []
    for (let i = 0; i < titles.length; i += 3) {
      covers.push(...(await Promise.all(titles.slice(i, i + 3).map((t) => searchGameByTitle(env, t)))))
      if (i + 3 < titles.length) await sleep(1000)
    }
    const { deals } = await checkDeals(env, titles, titles.length).catch((err) => {
      console.warn('[recomendaciones] sin precios:', err)
      return { deals: [] }
    })
    const recommendations = titles.map((title, i) => {
      const deal = deals[i]
      return {
        title,
        inLibrary: false,
        coverUrl: covers[i]?.coverUrl ?? null,
        genres: covers[i]?.genres ?? [],
        platforms: [],
        deal: deal?.currentPrice
          ? { currentPrice: deal.currentPrice, regularPrice: deal.regularPrice, discount: deal.discount, store: deal.store, url: deal.url }
          : null,
      }
    })
    result = { recommendations, generatedAt: new Date().toISOString() }
  }
  await env.DB.prepare('INSERT OR REPLACE INTO kv (key, value, expires_at) VALUES (?, ?, ?)')
    .bind(CACHE_KEY, JSON.stringify(result), Date.now() + TTL_MS)
    .run()
  return result
}

export async function getWishlistDeals(env: Env) {
  const wishlist = (await libraryRows(env)).filter((r) => r.status === 'WISHLIST')
  if (wishlist.length === 0) return { deals: [], incomplete: false }
  const { deals, incomplete } = await checkDeals(env, wishlist.map((w) => w.title))
  return {
    deals: deals.map((d, i) => ({
      title: d.title,
      coverUrl: wishlist[i].cover_url || null,
      genres: JSON.parse(wishlist[i].genres) as string[],
      currentPrice: d.currentPrice,
      regularPrice: d.regularPrice,
      discount: d.discount,
      store: d.store,
      url: d.url,
    })),
    incomplete,
  }
}
