// Lo que antes hacía el server con SQL (filtros, orden, facets, dashboard y
// export) ahora corre en el cliente sobre la biblioteca completa.
import type { DashboardStats, Game, GameStatus, IGDBGameResult, Priority, UserGame } from './types'

export const STATUSES: { key: GameStatus; label: string }[] = [
  { key: 'WISHLIST', label: 'Deseado' },
  { key: 'OWNED', label: 'Comprado' },
  { key: 'PLAYING', label: 'Jugando' },
  { key: 'COMPLETED', label: 'Completado' },
  { key: 'DROPPED', label: 'Abandonado' },
]
export const statusLabel = (s: GameStatus) => STATUSES.find((x) => x.key === s)!.label

export const PRIORITIES: { key: Priority | null; label: string }[] = [
  { key: null, label: 'Sin prioridad' },
  { key: 'HIGH', label: '!! Alta' },
  { key: 'MEDIUM', label: '! Media' },
  { key: 'LOW', label: '↓ Baja' },
]

export type SortKey = 'recent' | 'title' | 'hours' | 'rating'
export interface Filters {
  search: string
  status: GameStatus | null
  platform: string | null
  genre: string | null
  sort: SortKey
}

/** Sin acentos ni mayúsculas: "pokemon" encuentra "Pokémon" (antes unaccent ILIKE en Postgres). */
export const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const desc = (a: number | null, b: number | null) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : b - a)

export function filterAndSort(games: UserGame[], f: Filters): UserGame[] {
  const q = normalize(f.search.trim())
  const out = games.filter(
    (ug) =>
      (!q || normalize(ug.game.title).includes(q)) &&
      (!f.status || ug.status === f.status) &&
      (!f.platform || ug.game.platforms.includes(f.platform)) &&
      (!f.genre || ug.game.genres.includes(f.genre)),
  )
  const cmp: Record<SortKey, (a: UserGame, b: UserGame) => number> = {
    recent: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    title: (a, b) => a.game.title.localeCompare(b.game.title, 'es', { sensitivity: 'base' }),
    hours: (a, b) => desc(a.hoursPlayed, b.hoursPlayed),
    rating: (a, b) => desc(a.rating, b.rating),
  }
  return out.sort(cmp[f.sort])
}

export function facets(games: UserGame[]) {
  const sorted = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b, 'es'))
  return { platforms: sorted(games.flatMap((g) => g.game.platforms)), genres: sorted(games.flatMap((g) => g.game.genres)) }
}

export function dashboard(games: UserGame[]): DashboardStats {
  const count = (s: GameStatus) => games.filter((g) => g.status === s).length
  // Minutos de "normal" de lo que falta jugar, en horas con un decimal (como /dashboard).
  const minutes = games
    .filter((g) => g.status === 'WISHLIST' || g.status === 'OWNED' || g.status === 'PLAYING')
    .reduce((sum, g) => sum + (g.game.timeToBeatNormally ?? 0), 0)
  return {
    total: games.length,
    WISHLIST: count('WISHLIST'),
    OWNED: count('OWNED'),
    PLAYING: count('PLAYING'),
    COMPLETED: count('COMPLETED'),
    DROPPED: count('DROPPED'),
    estimatedHoursRemaining: Math.round((minutes / 60) * 10) / 10,
  }
}

/** CSV con las mismas columnas que el Excel de /export. */
export function toCsv(games: UserGame[]): string {
  const cell = (v: string | number | null) => {
    let s = v === null ? '' : String(v)
    // Una celda que empieza con = + - @ sería una fórmula en Excel.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  const rows = games.map((ug) => [
    ug.game.title,
    statusLabel(ug.status),
    ug.rating,
    ug.hoursPlayed,
    ug.notes,
    ug.game.platforms.join(', '),
    ug.game.genres.join(', '),
    ug.game.releaseDate ? new Date(ug.game.releaseDate).getUTCFullYear() : null,
  ])
  // BOM: sin él, Excel abre el UTF-8 como Latin-1 y rompe los acentos.
  return '﻿' + [['Título', 'Estado', 'Rating', 'Horas', 'Notas', 'Plataformas', 'Géneros', 'Año'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

export const coverBig = (url?: string) => (url ? `https:${url.replace('t_thumb', 't_cover_big')}` : '')

/** Resultado de búsqueda de IGDB → la forma de Game (como hacía SearchScreen). */
export function igdbToGame(r: IGDBGameResult): Game {
  const min = (s?: number | null) => (s ? Math.round(s / 60) : null)
  return {
    id: '',
    externalId: r.id,
    title: r.name,
    description: r.summary ?? '',
    coverUrl: coverBig(r.cover?.url),
    releaseDate: r.first_release_date ? new Date(r.first_release_date * 1000).toISOString() : null,
    platforms: r.platforms?.map((p) => p.name) ?? [],
    genres: r.genres?.map((g) => g.name) ?? [],
    timeToBeatHastly: min(r.time_to_beat?.hastily),
    timeToBeatNormally: min(r.time_to_beat?.normally),
    timeToBeatCompletely: min(r.time_to_beat?.completely),
  }
}

export function fmtMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m}m`
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

export const fmtDate = (d: string | null) =>
  d ? new Date(d).toLocaleDateString('es-MX', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'

export const fmtPrice = (n: number) => `$${n.toFixed(2)}`
