// Portado de gamevault_server/src/services/igdb.ts: misma consulta y mismos
// filtros; cambia `process.env` por `env` y el token de Twitch se guarda en
// D1 (tabla kv), porque una variable del módulo muere con el isolate.
import { HttpError, type Env } from './env'

const IGDB_URL = 'https://api.igdb.com/v4'
const TOKEN_KEY = 'twitch_token'

export interface IGDBTimeToBeat {
  game_id: number
  hastily: number | null
  normally: number | null
  completely: number | null
}

export interface IGDBGame {
  id: number
  name: string
  summary?: string
  cover?: { url: string }
  first_release_date?: number
  platforms?: { name: string }[]
  genres?: { name: string }[]
  time_to_beat?: IGDBTimeToBeat | null
}

async function getAccessToken(env: Env, fresh = false): Promise<string> {
  if (!fresh) {
    const row = await env.DB.prepare('SELECT value FROM kv WHERE key = ? AND expires_at > ?').bind(TOKEN_KEY, Date.now()).first<{ value: string }>()
    if (row) return row.value
  }
  if (!env.IGDB_CLIENT_ID || !env.IGDB_CLIENT_SECRET) throw new HttpError(503, 'Faltan los secretos IGDB_CLIENT_ID e IGDB_CLIENT_SECRET')
  const q = new URLSearchParams({ client_id: env.IGDB_CLIENT_ID, client_secret: env.IGDB_CLIENT_SECRET, grant_type: 'client_credentials' })
  const res = await fetch(`https://id.twitch.tv/oauth2/token?${q}`, { method: 'POST' })
  if (!res.ok) throw new Error(`No se pudo obtener el token de IGDB: ${res.status}`)
  const data = (await res.json()) as { access_token: string; expires_in: number }
  await env.DB.prepare('INSERT OR REPLACE INTO kv (key, value, expires_at) VALUES (?, ?, ?)')
    .bind(TOKEN_KEY, data.access_token, Date.now() + data.expires_in * 1000 - 60_000)
    .run()
  return data.access_token
}

async function igdbFetch<T>(env: Env, endpoint: string, body: string, retried = false): Promise<T> {
  const token = await getAccessToken(env, retried)
  const res = await fetch(`${IGDB_URL}/${endpoint}`, {
    method: 'POST',
    headers: { 'Client-ID': env.IGDB_CLIENT_ID!, Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
    body,
  })
  // Token revocado antes de caducar: se pide otro una vez.
  if (res.status === 401 && !retried) return igdbFetch(env, endpoint, body, true)
  if (!res.ok) throw new HttpError(502, `IGDB respondió ${res.status}`)
  return res.json() as Promise<T>
}

// category: 0=main_game, 4=standalone_expansion, 8=remake, 9=remaster,
// 10=expanded_game, 11=port. Sin el filtro IGDB mezcla DLCs, expansiones y
// bundles. `| category = null` porque muchos clásicos no tienen category.
const MAIN_GAME_CATEGORIES = '0,4,8,9,10,11'

// El texto del usuario va entre comillas en Apicalypse: sin escapar, una
// comilla rompe la consulta o permite reescribirla.
export function escapeApicalypse(text: string): string {
  return text.replace(/["\\]/g, (c) => `\\${c}`)
}

export async function searchGames(env: Env, query: string, offset = 0): Promise<IGDBGame[]> {
  const games = await igdbFetch<IGDBGame[]>(
    env,
    'games',
    `search "${escapeApicalypse(query)}";
    fields name,summary,cover.url,first_release_date,platforms.name,genres.name;
    where category = (${MAIN_GAME_CATEGORIES}) | category = null;
    limit 20;
    offset ${offset};`,
  )
  if (games.length === 0) return []
  const tts = await igdbFetch<IGDBTimeToBeat[]>(
    env,
    'game_time_to_beats',
    `fields game_id,hastily,normally,completely;
    where game_id = (${games.map((g) => g.id).join(',')});`,
  )
  const ttbMap = new Map(tts.map((tt) => [tt.game_id, tt]))
  return games.map((game) => ({ ...game, time_to_beat: ttbMap.get(game.id) ?? null }))
}

export async function getGameById(env: Env, id: number): Promise<IGDBGame | null> {
  const [game, ttb] = await Promise.all([
    igdbFetch<IGDBGame[]>(env, 'games', `where id = ${id};\nfields name,summary,cover.url,first_release_date,platforms.name,genres.name;\nlimit 1;`),
    igdbFetch<IGDBTimeToBeat[]>(env, 'game_time_to_beats', `fields game_id,hastily,normally,completely;\nwhere game_id = ${id};`),
  ])
  if (!game[0]) return null
  return { ...game[0], time_to_beat: ttb[0] ?? null }
}

export const coverBig = (url?: string) => (url ? `https:${url.replace('t_thumb', 't_cover_big')}` : null)

/** Portada y géneros para una recomendación. Nunca lanza (como el original). */
export async function searchGameByTitle(env: Env, title: string): Promise<{ coverUrl: string | null; genres: string[] } | null> {
  const pick = (games: IGDBGame[]) =>
    (() => {
      const exact = games.find((g) => g.name.toLowerCase() === title.toLowerCase())
      return (exact?.cover?.url ? exact : null) ?? games.find((g) => g.cover?.url) ?? exact ?? games[0]
    })()
  const searchTitle = (q: string) => igdbFetch<IGDBGame[]>(env, 'games', `search "${escapeApicalypse(q)}";\nfields name,cover.url,genres.name;\nlimit 10;`)
  try {
    let best = pick(await searchTitle(title))
    if (!best) {
      const words = title.split(/\s+/).filter((w) => w.length > 2)
      if (words.length > 1) best = pick(await searchTitle(words.slice(0, 3).join(' ')))
    }
    return best ? { coverUrl: coverBig(best.cover?.url), genres: best.genres?.map((g) => g.name) ?? [] } : null
  } catch {
    return null
  }
}
