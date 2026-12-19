// Cambios sin señal: se aplican en pantalla, quedan guardados y se mandan juntos al volver la red.
import { afterEach, beforeEach, vi } from 'vitest'
import type { UserGame } from './types'

const game = (id: string, status = 'OWNED') => ({ id: `ug-${id}`, gameId: id, status, rating: null, notes: null, hoursPlayed: null, game: { title: id } }) as unknown as UserGame

let mem: Record<string, string>
let online: boolean
let server: UserGame[]
const patches: [string, unknown][] = []

beforeEach(() => {
  vi.resetModules()
  mem = { 'gamevault.llave': 'k' }
  online = true
  server = [game('a'), game('b')]
  patches.length = 0
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem[k] ?? null,
    setItem: (k: string, v: string) => void (mem[k] = v),
    removeItem: (k: string) => void delete mem[k],
  })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (!online) throw new TypeError('Failed to fetch')
    if (init.method === 'PATCH') {
      const id = url.split('/').pop()!
      const body = JSON.parse(String(init.body))
      patches.push([id, body])
      server = server.map((g) => (g.gameId === id ? { ...g, ...body } : g))
      return Response.json(server.find((g) => g.gameId === id))
    }
    return Response.json(server)
  })
})
afterEach(() => vi.unstubAllGlobals())

it('sin señal: se ve al instante, sobrevive a recargar la página y se manda junto al volver', async () => {
  let store = await import('./store')
  await store.refresh()
  online = false
  await store.updateGame('a', { status: 'PLAYING' })
  await store.updateGame('a', { hoursPlayed: 3 })
  await store.updateGame('b', { notes: 'x' })
  expect(store.getLibrary()).toMatchObject({ offline: true, pending: 2 })
  const snapshot = () => JSON.parse(mem['gamevault.biblioteca']) as UserGame[]
  expect(snapshot().find((g) => g.gameId === 'a')).toMatchObject({ status: 'PLAYING', hoursPlayed: 3 })
  expect(patches).toEqual([])

  // Se cierra la app y se vuelve a abrir, ya con señal.
  vi.resetModules()
  store = await import('./store')
  online = true
  await store.refresh()
  expect(patches).toEqual([
    ['a', { status: 'PLAYING', hoursPlayed: 3 }],
    ['b', { notes: 'x' }],
  ])
  expect(JSON.parse(mem['gamevault.pendientes'])).toEqual({})
  expect(snapshot().find((g) => g.gameId === 'a')).toMatchObject({ status: 'PLAYING', hoursPlayed: 3 })
})

it('si el servidor rechaza un cambio, se deshace en pantalla y avisa', async () => {
  const store = await import('./store')
  await store.refresh()
  vi.stubGlobal('fetch', async () => Response.json({ error: 'rating debe ser un entero entre 0 y 5, o null' }, { status: 400 }))
  await expect(store.updateGame('a', { rating: 9 })).rejects.toThrow('rating debe ser')
  expect(store.getLibrary().games[0].rating).toBeNull()
})

it('un 401 borra la llave para volver a pedirla', async () => {
  const store = await import('./store')
  vi.stubGlobal('fetch', async () => Response.json({ error: 'Llave incorrecta' }, { status: 401 }))
  await expect(store.refresh()).rejects.toThrow('Llave incorrecta')
  expect(mem['gamevault.llave']).toBeUndefined()
})

it('una copia del caché de antes de las tiendas abre sin tiendas; los cambios de tienda se guardan sin señal', async () => {
  mem['gamevault.biblioteca'] = JSON.stringify([game('a')])
  const store = await import('./store')
  expect(store.getLibrary().games[0]).toMatchObject({ stores: [], storeNote: null })
  online = false
  await store.updateGame('a', { stores: ['STEAM', 'GOG'], storeNote: 'GOG: regalo' })
  expect(store.getLibrary().games[0]).toMatchObject({ stores: ['STEAM', 'GOG'], storeNote: 'GOG: regalo' })
  online = true
  await store.refresh()
  expect(patches).toEqual([['a', { stores: ['STEAM', 'GOG'], storeNote: 'GOG: regalo' }]])
})
