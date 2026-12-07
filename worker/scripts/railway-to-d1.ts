// Baja tu biblioteca del backend actual (Express en Railway) y genera el SQL
// para cargarla en D1 con `wrangler d1 execute --file`. Usa tu login normal y
// pagina GET /api/games?limit=100, que ya trae UserGame + Game completos.
// Conserva los ids (cuid) de Postgres. No toca la base de datos.
//
//   read -rs GAMEVAULT_PASSWORD; export GAMEVAULT_PASSWORD
//   GAMEVAULT_EMAIL=tu@correo node scripts/railway-to-d1.ts > ~/gamevault-d1.sql
//
// GAMEVAULT_API cambia el servidor (por defecto, el de Railway).

export interface ApiGame {
  id: string
  externalId: number
  title: string
  description: string
  coverUrl: string
  releaseDate: string | null
  platforms: string[]
  genres: string[]
  timeToBeatHastly: number | null
  timeToBeatNormally: number | null
  timeToBeatCompletely: number | null
  createdAt: string
  updatedAt: string
}

export interface ApiUserGame {
  id: string
  gameId: string
  status: string
  rating: number | null
  notes: string | null
  hoursPlayed: number | null
  startedAt: string | null
  completedAt: string | null
  priority: string | null
  createdAt: string
  updatedAt: string
  game: ApiGame
}

const DEFAULT_API = 'https://gamevaultserver-production.up.railway.app/api'
const PAGE = 100

async function call<T>(base: string, path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  })
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text().catch(() => '')}`)
  return res.json() as Promise<T>
}

/** Inicia sesión, baja todas las páginas y cierra la sesión de este "dispositivo". */
export async function fetchLibrary(base: string, email: string, password: string): Promise<ApiUserGame[]> {
  const { token, refreshToken } = await call<{ token: string; refreshToken: string }>(base, '/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
  try {
    const byId = new Map<string, ApiUserGame>()
    let total = 0
    for (let page = 1; ; page++) {
      const data = await call<{ games: ApiUserGame[]; total: number }>(base, `/games?limit=${PAGE}&page=${page}`, {}, token)
      total = data.total
      for (const g of data.games) byId.set(g.id, g)
      if (data.games.length < PAGE || page * PAGE >= total) break
    }
    // El orden es por updatedAt: si editas un juego mientras corre, una página puede saltarse o repetir uno.
    if (byId.size !== total) throw new Error(`Bajé ${byId.size} juegos pero el servidor dice ${total}. No edites la biblioteca mientras corre y vuelve a intentar.`)
    return [...byId.values()]
  } finally {
    await call(base, '/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }).catch(() => {})
  }
}

export function sqlValue(v: unknown): string {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error(`Número inválido: ${v}`)
    return String(v)
  }
  if (typeof v === 'string') return `'${v.replaceAll("'", "''")}'`
  throw new Error(`Valor inesperado: ${JSON.stringify(v)}`)
}

const row = (values: unknown[]) => `(${values.map(sqlValue).join(', ')})`

/** SQL para D1 (sin BEGIN/COMMIT: `wrangler d1 execute --file` no los acepta). */
export function toSql(library: ApiUserGame[]): string {
  const games = new Map(library.map((ug) => [ug.game.id, ug.game]))
  const lines = ['-- Generado por scripts/railway-to-d1.ts']
  for (const g of games.values()) {
    lines.push(
      `INSERT INTO games (id, external_id, title, description, cover_url, release_date, platforms, genres, time_to_beat_hastly, time_to_beat_normally, time_to_beat_completely, created_at, updated_at) VALUES ${row([
        g.id, g.externalId, g.title, g.description ?? '', g.coverUrl ?? '', g.releaseDate, JSON.stringify(g.platforms ?? []), JSON.stringify(g.genres ?? []),
        g.timeToBeatHastly, g.timeToBeatNormally, g.timeToBeatCompletely, g.createdAt, g.updatedAt,
      ])};`,
    )
  }
  for (const ug of library) {
    lines.push(
      `INSERT INTO user_games (id, game_id, status, rating, notes, hours_played, started_at, completed_at, priority, created_at, updated_at) VALUES ${row([
        ug.id, ug.gameId, ug.status, ug.rating, ug.notes, ug.hoursPlayed, ug.startedAt, ug.completedAt, ug.priority, ug.createdAt, ug.updatedAt,
      ])};`,
    )
  }
  return lines.join('\n') + '\n'
}

if (import.meta.main) {
  const email = process.env.GAMEVAULT_EMAIL
  const password = process.env.GAMEVAULT_PASSWORD
  if (!email || !password) {
    console.error('Faltan GAMEVAULT_EMAIL y GAMEVAULT_PASSWORD (ver el comentario al inicio de este archivo).')
    process.exit(1)
  }
  const library = await fetchLibrary(process.env.GAMEVAULT_API ?? DEFAULT_API, email, password)
  process.stdout.write(toSql(library))
  const count = (s: string) => library.filter((ug) => ug.status === s).length
  console.error(
    `${new Set(library.map((ug) => ug.gameId)).size} juegos, ${library.length} en la biblioteca ` +
      `(${['WISHLIST', 'OWNED', 'PLAYING', 'COMPLETED', 'DROPPED'].map((s) => `${s} ${count(s)}`).join(', ')})`,
  )
}
