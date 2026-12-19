// scripts/railway-to-d1.ts contra un backend Express falso: login, páginas de
// GET /api/games y logout. El SQL generado entra al D1 falso (migraciones
// reales) y el Worker devuelve los mismos objetos que daba Railway.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchLibrary, sqlValue, toSql, type ApiUserGame } from '../scripts/railway-to-d1'
import { createHarness, mockFetch } from './fakes'

afterEach(() => vi.unstubAllGlobals())

const BASE = 'https://railway.test/api'

function apiGame(i: number, over: Partial<ApiUserGame> = {}): ApiUserGame {
  const gameId = `cmgame${i}`
  return {
    id: `cmug${i}`,
    gameId,
    status: ['WISHLIST', 'OWNED', 'PLAYING', 'COMPLETED', 'DROPPED'][i % 5],
    rating: i % 6,
    notes: i === 0 ? "notas con 'comillas', \"dobles\";\nsalto y -- guiones" : null,
    hoursPlayed: i === 1 ? 12.5 : null,
    startedAt: i % 2 ? '2026-03-01T10:00:00.000Z' : null,
    completedAt: null,
    priority: i === 2 ? 'HIGH' : null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: new Date(Date.UTC(2026, 5, 1) - i * 1000).toISOString(),
    game: {
      id: gameId,
      externalId: 100 + i,
      title: i === 3 ? "Baldur's Gate 3" : `Juego ${i}`,
      description: i === 3 ? 'Línea 1\nLínea 2 con ñ y emoji 🎮' : '',
      coverUrl: i === 4 ? '' : `https://images.igdb.com/igdb/image/upload/t_cover_big/c${i}.jpg`,
      releaseDate: i === 4 ? null : '2023-08-03T00:00:00.000Z',
      platforms: i === 3 ? ['PC (Microsoft Windows)', 'PlayStation 5'] : [],
      genres: ['Role-playing (RPG)', 'Turn-based strategy (TBS)'],
      timeToBeatHastly: null,
      timeToBeatNormally: i * 60,
      timeToBeatCompletely: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    },
    ...over,
  }
}

function railway(library: ApiUserGame[]) {
  const seen: string[] = []
  const spy = mockFetch((url, body) => {
    seen.push(`${url.pathname}${url.search}`)
    if (url.pathname === '/api/auth/login') return body.password === 'bien' ? { token: 'jwt', refreshToken: 'rt', user: {} } : undefined
    if (url.pathname === '/api/auth/logout') return { success: true }
    if (url.pathname === '/api/games') {
      const page = Number(url.searchParams.get('page'))
      const limit = Number(url.searchParams.get('limit'))
      return { games: library.slice((page - 1) * limit, page * limit), total: library.length, page, limit }
    }
  })
  return { spy, seen }
}

describe('railway-to-d1', () => {
  it('pagina de 100 en 100 con el token y cierra la sesión', async () => {
    const library = Array.from({ length: 230 }, (_, i) => apiGame(i))
    const { spy, seen } = railway(library)
    expect(await fetchLibrary(BASE, 'yo@x.com', 'bien')).toEqual(library)
    expect(seen).toEqual(['/api/auth/login', '/api/games?limit=100&page=1', '/api/games?limit=100&page=2', '/api/games?limit=100&page=3', '/api/auth/logout'])
    const pageCall = spy.mock.calls[1][1]!
    expect(new Headers(pageCall.headers).get('authorization')).toBe('Bearer jwt')
  })

  it('login incorrecto: error claro', async () => {
    railway([])
    await expect(fetchLibrary(BASE, 'yo@x.com', 'mal')).rejects.toThrow(/auth\/login: 404/)
  })

  it('si faltan juegos (se editó a media descarga) falla en vez de migrar incompleto', async () => {
    const library = Array.from({ length: 150 }, (_, i) => apiGame(i))
    const { seen } = railway(library)
    mockFetch((url) => {
      seen.push(url.pathname)
      if (url.pathname === '/api/auth/login') return { token: 'jwt', refreshToken: 'rt' }
      if (url.pathname === '/api/auth/logout') return {}
      // la página 2 repite un juego de la 1
      return url.searchParams.get('page') === '1' ? { games: library.slice(0, 100), total: 150 } : { games: [library[0], ...library.slice(101)], total: 150 }
    })
    await expect(fetchLibrary(BASE, 'yo@x.com', 'bien')).rejects.toThrow(/Bajé 149 juegos pero el servidor dice 150/)
    expect(seen.at(-1)).toBe('/api/auth/logout')
  })

  it('el SQL entra a D1 y el Worker devuelve lo mismo que Railway', async () => {
    const library = Array.from({ length: 7 }, (_, i) => apiGame(i))
    const h = createHarness()
    h.sqlite.exec(toSql(library))
    // Railway no tenía tiendas: los juegos migrados quedan sin tienda.
    const strip = ({ game: { createdAt, updatedAt, ...game }, ...ug }: ApiUserGame) => ({ ...ug, stores: [], storeNote: null, game })
    expect((await h.call('GET', '/games')).body).toEqual(library.map(strip))
  })

  it('sqlValue', () => {
    expect(sqlValue(null)).toBe('NULL')
    expect(sqlValue(12.5)).toBe('12.5')
    expect(sqlValue("it's")).toBe("'it''s'")
    expect(() => sqlValue(NaN)).toThrow()
    expect(() => sqlValue({})).toThrow()
  })
})
