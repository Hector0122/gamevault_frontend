// Portado de gamevault_server/src/services/deals.service.ts. Cambio principal:
// los ids de ITAD se guardan en D1 (antes un Map en memoria) y cada
// invocación busca como mucho MAX_SEARCHES títulos nuevos, para no pasar del
// límite de 50 subrequests del plan gratis de Workers. Lo que quede sin buscar
// sale con `incomplete: true` y el cliente vuelve a pedir.
import { HttpError, type Env } from './env'

export interface DealInfo {
  title: string
  gameId: string | null
  currentPrice: number | null
  regularPrice: number | null
  discount: number | null
  store: string | null
  url: string | null
}

interface ITADPriceDeal {
  shop: { name: string }
  price: { amount: number }
  regular: { amount: number }
  cut: number
  url: string
}

/** Búsquedas nuevas en ITAD por invocación; el resto del presupuesto de 50 queda para precios, IGDB y Groq. */
export const MAX_SEARCHES = 40
const SEARCH_BATCH_SIZE = 5
const PRICES_CHUNK = 200
const UNKNOWN_RETRY_MS = 7 * 24 * 60 * 60 * 1000

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function itadFetch<T>(env: Env, url: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { 'ITAD-API-Key': env.ISTHEREANYDEAL_API_KEY!, Accept: 'application/json', 'Content-Type': 'application/json' },
    })
    if (!res.ok) {
      console.warn(`ITAD error ${res.status}:`, await res.text().catch(() => ''))
      return null
    }
    return (await res.json()) as T
  } catch (err) {
    console.warn('ITAD fetch error:', err)
    return null
  }
}

// undefined = la llamada falló (no se guarda); null = ITAD no lo conoce.
async function searchItadId(env: Env, title: string): Promise<string | null | undefined> {
  const data = await itadFetch<{ id: string; title: string }[]>(env, `https://api.isthereanydeal.com/games/search/v1?title=${encodeURIComponent(title)}`)
  if (!data) return undefined
  if (data.length === 0) return null
  return (data.find((g) => g.title.toLowerCase() === title.toLowerCase()) ?? data[0]).id
}

/** Ids de ITAD por título: una lectura de D1, búsquedas solo para los que faltan y una escritura. */
async function resolveItadIds(env: Env, titles: string[], maxSearches: number) {
  const byKey = new Map(titles.map((t) => [t.toLowerCase(), t]))
  const keys = [...byKey.keys()]
  const { results } = await env.DB.prepare(
    'SELECT title_key, itad_id FROM itad_ids WHERE title_key IN (SELECT value FROM json_each(?)) AND (itad_id IS NOT NULL OR checked_at > ?)',
  )
    .bind(JSON.stringify(keys), Date.now() - UNKNOWN_RETRY_MS)
    .all<{ title_key: string; itad_id: string | null }>()
  const ids = new Map(results.map((r) => [r.title_key, r.itad_id]))

  const missing = [...byKey.values()].filter((t) => !ids.has(t.toLowerCase()))
  const toSearch = missing.slice(0, maxSearches)
  const found: [string, string | null][] = []
  for (let i = 0; i < toSearch.length; i += SEARCH_BATCH_SIZE) {
    const batch = toSearch.slice(i, i + SEARCH_BATCH_SIZE)
    const res = await Promise.all(batch.map((t) => searchItadId(env, t)))
    batch.forEach((t, j) => {
      if (res[j] === undefined) return
      found.push([t.toLowerCase(), res[j]])
      ids.set(t.toLowerCase(), res[j])
    })
    if (i + SEARCH_BATCH_SIZE < toSearch.length) await sleep(200)
  }
  if (found.length) {
    await env.DB.prepare(
      "INSERT OR REPLACE INTO itad_ids (title_key, itad_id, checked_at) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), ? FROM json_each(?)",
    )
      .bind(Date.now(), JSON.stringify(found))
      .run()
  }
  return { ids, incomplete: missing.length > toSearch.length }
}

async function getPrices(env: Env, gameIds: string[]) {
  const result = new Map<string, ITADPriceDeal[]>()
  for (let i = 0; i < gameIds.length; i += PRICES_CHUNK) {
    const data = await itadFetch<{ id: string; deals: ITADPriceDeal[] }[]>(env, 'https://api.isthereanydeal.com/games/prices/v2', {
      method: 'POST',
      body: JSON.stringify(gameIds.slice(i, i + PRICES_CHUNK)),
    })
    for (const entry of data ?? []) result.set(entry.id, entry.deals)
  }
  return result
}

export async function checkDeals(env: Env, titles: string[], maxSearches = MAX_SEARCHES): Promise<{ deals: DealInfo[]; incomplete: boolean }> {
  if (!env.ISTHEREANYDEAL_API_KEY) throw new HttpError(503, 'Falta el secreto ISTHEREANYDEAL_API_KEY')
  const { ids, incomplete } = await resolveItadIds(env, titles, maxSearches)
  const valid = [...new Set([...ids.values()].filter((id): id is string => !!id))]
  const prices = valid.length ? await getPrices(env, valid) : new Map<string, ITADPriceDeal[]>()

  const deals = titles.map((title) => {
    const gameId = ids.get(title.toLowerCase()) ?? null
    const entry = gameId ? prices.get(gameId) : undefined
    const best = entry?.length ? entry.reduce((min, d) => (d.price.amount < min.price.amount ? d : min), entry[0]) : null
    return {
      title,
      gameId,
      currentPrice: best?.price?.amount ?? null,
      regularPrice: best?.regular?.amount ?? null,
      discount: best?.cut ?? null,
      store: best?.shop?.name ?? null,
      url: best?.url ?? null,
    }
  })
  return { deals, incomplete }
}

const EDITION_SUFFIXES = [
  /goty\s*edition/gi,
  /game\s+of\s+the\s+year/gi,
  /definitive\s+edition/gi,
  /complete\s+edition/gi,
  /enhanced\s+edition/gi,
  /remastered/gi,
  /ultimate\s+edition/gi,
  /deluxe\s+edition/gi,
  /special\s+edition/gi,
  /collector'?s\s+edition/gi,
  / directors'?\s+cut/gi,
  /\s*-\s*\w+\s+edition/gi,
]

function normalizeForCompare(title: string): string {
  let normalized = title.toLowerCase().trim()
  for (const pattern of EDITION_SUFFIXES) normalized = normalized.replace(pattern, '')
  return normalized.replace(/[\s:;,-]+$/, '').trim()
}

// "dishonored 2" empieza con "dishonored" pero es otro juego: si lo que sigue
// al prefijo es un número o numeral romano, no cuenta como el mismo juego.
function isNumberedSequel(shorter: string, longer: string): boolean {
  if (!longer.startsWith(shorter)) return false
  return /^(\d+|i{1,3}|iv|vi{0,3}|ix|x)\b/i.test(longer.slice(shorter.length).trim())
}

export function isSimilarTitle(titleA: string, titleB: string): boolean {
  const a = normalizeForCompare(titleA)
  const b = normalizeForCompare(titleB)
  if (a === b) return true
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a]
  if (isNumberedSequel(shorter, longer)) return false
  if (longer.includes(shorter)) return true
  const wordsA = new Set(a.split(/\s+/))
  const wordsB = new Set(b.split(/\s+/))
  const intersection = [...wordsA].filter((w) => wordsB.has(w))
  return intersection.length / new Set([...wordsA, ...wordsB]).size >= 0.6
}
