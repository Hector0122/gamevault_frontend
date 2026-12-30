// API de gamevault en un Worker con D1. Sin cuentas: todo /api/* exige la llave
// personal (secreto SYNC_TOKEN). Errores como el errorHandler de Express: `{ error }`.
import { isAuthorized } from './auth'
import { HttpError, type Env } from './env'
import { getGameById, searchGames } from './igdb'
import { addGame, listGames, PRIORITIES, removeGame, STATUSES, STORES, updateGame, type GamePatch, type GameStatus, type Store } from './library'
import { getRecommendations, getWishlistDeals } from './recommendations'

// Service binding para Vital (ver src/vital.ts): sin HTTP, sin llave.
export { Vital } from './vital'
import { avisarTerminado, jugue, reintentarAvisos, validarJugada } from './vital'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

const bad = (message: string) => new HttpError(400, message)
const MAX_NOTES = 10_000
const MAX_STORE_NOTE = 500

async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json()
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>
  } catch {
    /* abajo */
  }
  throw bad('JSON inválido')
}

const isStatus = (v: unknown): v is GameStatus => STATUSES.includes(v as GameStatus)

/** Lista de tiendas conocidas, sin repetidas y en el orden de STORES. */
export function parseStores(v: unknown): Store[] {
  if (!Array.isArray(v) || !v.every((s) => STORES.includes(s as Store))) throw bad(`stores debe ser una lista con: ${STORES.join(', ')}`)
  return STORES.filter((s) => v.includes(s))
}

/** Valida el PATCH (mismas reglas que los controladores de Express) y deja solo los campos conocidos. */
export function parsePatch(body: Record<string, unknown>): GamePatch {
  const out: GamePatch = {}
  const { status, hoursPlayed, rating, notes, priority, stores, storeNote } = body
  if (status !== undefined) {
    if (!isStatus(status)) throw bad(`status debe ser uno de: ${STATUSES.join(', ')}`)
    out.status = status
  }
  if (hoursPlayed !== undefined) {
    if (typeof hoursPlayed !== 'number' || !Number.isFinite(hoursPlayed) || hoursPlayed < 0) throw bad('hoursPlayed debe ser un número no negativo')
    out.hoursPlayed = hoursPlayed
  }
  if (rating !== undefined) {
    if (rating !== null && !(Number.isInteger(rating) && (rating as number) >= 0 && (rating as number) <= 5)) throw bad('rating debe ser un entero entre 0 y 5, o null')
    out.rating = rating as number | null
  }
  if (notes !== undefined) {
    if (notes !== null && (typeof notes !== 'string' || notes.length > MAX_NOTES)) throw bad(`notes debe ser texto de hasta ${MAX_NOTES} caracteres`)
    out.notes = notes as string | null
  }
  if (priority !== undefined) {
    if (priority !== null && !PRIORITIES.includes(priority as never)) throw bad('priority debe ser HIGH, MEDIUM, LOW o null')
    out.priority = priority as GamePatch['priority']
  }
  if (stores !== undefined) out.stores = parseStores(stores)
  if (storeNote !== undefined) {
    if (storeNote !== null && (typeof storeNote !== 'string' || storeNote.length > MAX_STORE_NOTE)) throw bad(`storeNote debe ser texto de hasta ${MAX_STORE_NOTE} caracteres`)
    out.storeNote = storeNote as string | null
  }
  if (Object.keys(out).length === 0) throw bad('Nada que cambiar')
  return out
}

async function route(req: Request, env: Env, url: URL, ctx?: Pick<ExecutionContext, 'waitUntil'>): Promise<Response> {
  const { pathname: path } = url
  const method = req.method
  let m: RegExpMatchArray | null

  if (method === 'GET' && path === '/api/search') {
    const q = url.searchParams.get('q')?.trim()
    if (!q) throw bad('Falta el parámetro "q"')
    const offset = Math.max(parseInt(url.searchParams.get('offset') ?? '') || 0, 0)
    return json(await searchGames(env, q, offset))
  }
  if (method === 'GET' && (m = path.match(/^\/api\/igdb\/(\d+)$/))) {
    const game = await getGameById(env, Number(m[1]))
    if (!game) throw new HttpError(404, 'No encontrado')
    return json(game)
  }
  if (path === '/api/games') {
    if (method === 'GET') {
      // Al abrir la biblioteca se reintenta lo que Vital no recibió antes.
      if (env.VITAL) ctx?.waitUntil(reintentarAvisos(env).catch((e) => console.error('vital: reintento', String(e).slice(0, 100))))
      return json(await listGames(env.DB))
    }
    if (method === 'POST') {
      const { externalId, status = 'OWNED', stores } = await readBody(req)
      if (!Number.isInteger(externalId) || (externalId as number) <= 0) throw bad('externalId debe ser un entero positivo')
      if (!isStatus(status)) throw bad(`status debe ser uno de: ${STATUSES.join(', ')}`)
      return json(await addGame(env, externalId as number, status, stores === undefined ? undefined : parseStores(stores)), 201)
    }
  }
  if ((m = path.match(/^\/api\/games\/([^/]+)$/))) {
    const gameId = decodeURIComponent(m[1])
    if (method === 'PATCH') {
      const patch = parsePatch(await readBody(req))
      const antes = await env.DB.prepare('SELECT ug.status, g.title FROM user_games ug JOIN games g ON g.id = ug.game_id WHERE ug.game_id = ?')
        .bind(gameId)
        .first<{ status: GameStatus; title: string }>()
      const actualizado = await updateGame(env.DB, gameId, patch)
      // Pasó a Terminado: queda anotado en Vital (las horas escritas a mano no crean registros).
      if (antes && patch.status === 'COMPLETED' && antes.status !== 'COMPLETED') await avisarTerminado(env, gameId, antes.title)
      return json(actualizado)
    }
    if (method === 'DELETE') {
      await removeGame(env.DB, gameId)
      return json({ success: true })
    }
  }
  if (method === 'POST' && (m = path.match(/^\/api\/games\/([^/]+)\/jugue$/))) {
    const jugada = validarJugada(await readBody(req))
    if (!jugada) throw bad('minutos debe ser un entero entre 1 y 1440; fecha, AAAA-MM-DD; nota, hasta 300 caracteres')
    const gameId = decodeURIComponent(m[1])
    const r = await jugue(env, gameId, jugada)
    if (!r) throw new HttpError(404, 'No encontrado')
    const juego = (await listGames(env.DB)).find((g) => g.gameId === gameId)
    return json({ juego, vital: r.vital })
  }
  if (method === 'GET' && path === '/api/deals') return json(await getRecommendations(env, url.searchParams.has('refresh')))
  if (method === 'GET' && path === '/api/deals/wishlist') return json(await getWishlistDeals(env))

  throw new HttpError(404, 'Ruta no encontrada')
}

export default {
  async fetch(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(req.url)
    // run_worker_first solo manda /api/* aquí; esto cubre `wrangler dev` y cualquier otra ruta.
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    try {
      if (!(await isAuthorized(req, env.SYNC_TOKEN))) throw new HttpError(401, 'Llave incorrecta')
      return await route(req, env, url, ctx)
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status)
      console.error(e)
      // El detalle queda en el log; al cliente no se le mandan internals.
      return json({ error: 'Error interno del servidor' }, 500)
    }
  },
} satisfies ExportedHandler<Env>
