// La biblioteca en D1 con SQL directo. Las respuestas tienen la misma forma que
// devolvía Prisma (UserGame con `game` adentro, fechas ISO, arrays) para que
// los tipos de la PWA (../web/src/types.ts) no cambien.
import { HttpError, type Env } from './env'
import { coverBig, getGameById } from './igdb'

export const STATUSES = ['WISHLIST', 'OWNED', 'PLAYING', 'COMPLETED', 'DROPPED'] as const
export const PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'] as const
/** Tiendas donde puedes tener un juego (las etiquetas están en ../web/src/lib.ts). */
export const STORES = ['STEAM', 'EPIC', 'GOG', 'PLAYSTATION', 'NINTENDO', 'XBOX', 'AMAZON', 'UBISOFT', 'EA', 'BATTLENET', 'ITCH', 'OTHER'] as const
export type GameStatus = (typeof STATUSES)[number]
export type Priority = (typeof PRIORITIES)[number]
export type Store = (typeof STORES)[number]

export interface GamePatch {
  status?: GameStatus
  hoursPlayed?: number
  rating?: number | null
  notes?: string | null
  priority?: Priority | null
  stores?: Store[]
  storeNote?: string | null
}

interface Row {
  id: string
  game_id: string
  status: GameStatus
  priority: Priority | null
  rating: number | null
  notes: string | null
  hours_played: number | null
  stores: string
  store_note: string | null
  started_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
  external_id: number
  title: string
  description: string
  cover_url: string
  release_date: string | null
  platforms: string
  genres: string
  time_to_beat_hastly: number | null
  time_to_beat_normally: number | null
  time_to_beat_completely: number | null
}

const SELECT = `SELECT ug.id, ug.game_id, ug.status, ug.priority, ug.rating, ug.notes, ug.hours_played, ug.stores, ug.store_note, ug.started_at,
  ug.completed_at, ug.created_at, ug.updated_at, g.external_id, g.title, g.description, g.cover_url, g.release_date,
  g.platforms, g.genres, g.time_to_beat_hastly, g.time_to_beat_normally, g.time_to_beat_completely
  FROM user_games ug JOIN games g ON g.id = ug.game_id`

export const toUserGame = (r: Row) => ({
  id: r.id,
  gameId: r.game_id,
  status: r.status,
  priority: r.priority,
  rating: r.rating,
  notes: r.notes,
  hoursPlayed: r.hours_played,
  stores: JSON.parse(r.stores) as Store[],
  storeNote: r.store_note,
  startedAt: r.started_at,
  completedAt: r.completed_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  game: {
    id: r.game_id,
    externalId: r.external_id,
    title: r.title,
    description: r.description,
    coverUrl: r.cover_url,
    releaseDate: r.release_date,
    platforms: JSON.parse(r.platforms) as string[],
    genres: JSON.parse(r.genres) as string[],
    timeToBeatHastly: r.time_to_beat_hastly,
    timeToBeatNormally: r.time_to_beat_normally,
    timeToBeatCompletely: r.time_to_beat_completely,
  },
})
export type UserGame = ReturnType<typeof toUserGame>

export async function listGames(db: D1Database) {
  const { results } = await db.prepare(`${SELECT} ORDER BY ug.updated_at DESC`).all<Row>()
  return results.map(toUserGame)
}

async function getUserGame(db: D1Database, gameId: string) {
  const row = await db.prepare(`${SELECT} WHERE ug.game_id = ?`).bind(gameId).first<Row>()
  if (!row) throw new HttpError(404, 'No encontrado')
  return toUserGame(row)
}

/** Agrega el juego de IGDB a la biblioteca (o cambia su estado si ya estaba). */
export async function addGame(env: Env, externalId: number, status: GameStatus, stores?: Store[]) {
  const now = new Date().toISOString()
  let game = await env.DB.prepare('SELECT id FROM games WHERE external_id = ?').bind(externalId).first<{ id: string }>()
  if (!game) {
    const g = await getGameById(env, externalId)
    if (!g) throw new HttpError(404, `El juego ${externalId} no existe en IGDB`)
    const ttb = g.time_to_beat
    const minutes = (s?: number | null) => (s ? Math.round(s / 60) : null)
    // ON CONFLICT: dos altas simultáneas del mismo juego no fallan.
    game = await env.DB.prepare(
      `INSERT INTO games (id, external_id, title, description, cover_url, release_date, platforms, genres,
        time_to_beat_hastly, time_to_beat_normally, time_to_beat_completely, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(external_id) DO UPDATE SET updated_at = excluded.updated_at RETURNING id`,
    )
      .bind(
        crypto.randomUUID(),
        g.id,
        g.name,
        g.summary ?? '',
        coverBig(g.cover?.url) ?? '',
        g.first_release_date ? new Date(g.first_release_date * 1000).toISOString() : null,
        JSON.stringify(g.platforms?.map((p) => p.name) ?? []),
        JSON.stringify(g.genres?.map((p) => p.name) ?? []),
        minutes(ttb?.hastily),
        minutes(ttb?.normally),
        minutes(ttb?.completely),
        now,
        now,
      )
      .first<{ id: string }>()
  }
  const inserted = await env.DB.prepare(
    `INSERT INTO user_games (id, game_id, status, stores, started_at, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(game_id) DO NOTHING`,
  )
    .bind(crypto.randomUUID(), game!.id, status, JSON.stringify(stores ?? []), status === 'PLAYING' ? now : null, status === 'COMPLETED' ? now : null, now, now)
    .run()
  // Ya estaba: cambia el estado y, si llegan tiendas, las reemplaza.
  if (!inserted.meta.changes) return updateGame(env.DB, game!.id, stores ? { status, stores } : { status })
  return getUserGame(env.DB, game!.id)
}

/** Cambia solo los campos que llegan. Como antes: cambiar el estado conserva
 *  horas, notas y rating; `startedAt` se fija la primera vez que pasa a
 *  PLAYING y `completedAt` cada vez que pasa a COMPLETED. */
export async function updateGame(db: D1Database, gameId: string, patch: GamePatch) {
  const current = await getUserGame(db, gameId)
  const now = new Date().toISOString()
  const next = { ...patch, updatedAt: now } as Record<string, unknown>
  if (patch.status && patch.status !== current.status) {
    next.startedAt = current.startedAt ?? (patch.status === 'PLAYING' ? now : null)
    if (patch.status === 'COMPLETED') next.completedAt = now
  }
  const column: Record<string, string> = {
    status: 'status',
    hoursPlayed: 'hours_played',
    rating: 'rating',
    notes: 'notes',
    priority: 'priority',
    stores: 'stores',
    storeNote: 'store_note',
    startedAt: 'started_at',
    completedAt: 'completed_at',
    updatedAt: 'updated_at',
  }
  const keys = Object.keys(next).filter((k) => k in column)
  await db
    .prepare(`UPDATE user_games SET ${keys.map((k) => `${column[k]} = ?`).join(', ')} WHERE game_id = ?`)
    .bind(...keys.map((k) => (k === 'stores' ? JSON.stringify(next[k]) : next[k])), gameId)
    .run()
  return { ...current, ...Object.fromEntries(keys.map((k) => [k, next[k]])) }
}

export async function removeGame(db: D1Database, gameId: string) {
  const r = await db.prepare('DELETE FROM user_games WHERE game_id = ?').bind(gameId).run()
  if (!r.meta.changes) throw new HttpError(404, 'No encontrado')
}
