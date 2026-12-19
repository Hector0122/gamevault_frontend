import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_SEARCHES } from '../src/deals'
import { escapeApicalypse } from '../src/igdb'
import { createHarness, mockFetch, seedGame, TOKEN } from './fakes'

afterEach(() => vi.unstubAllGlobals())

const TWITCH = { access_token: 'twitch-abc', expires_in: 5_000_000 }
const ZELDA = {
  id: 7346,
  name: 'The Legend of Zelda: Breath of the Wild',
  summary: 'Link despierta',
  cover: { url: '//images.igdb.com/igdb/image/upload/t_thumb/co3p2d.jpg' },
  first_release_date: 1488499200,
  platforms: [{ name: 'Nintendo Switch' }, { name: 'Wii U' }],
  genres: [{ name: 'Adventure' }],
}
const ZELDA_TTB = { game_id: 7346, hastily: 180000, normally: 360000, completely: 720000 }

/** IGDB + Twitch falsos; registra cada consulta Apicalypse. */
function igdbFetch(extra: (url: URL, body: any) => unknown = () => undefined) {
  const queries: string[] = []
  const spy = mockFetch((url, body) => {
    if (url.hostname === 'id.twitch.tv') return TWITCH
    if (url.hostname === 'api.igdb.com') {
      queries.push(body)
      if (url.pathname.endsWith('/games')) return /7346|zelda/i.test(body) ? [ZELDA] : []
      if (url.pathname.endsWith('/game_time_to_beats')) return [ZELDA_TTB]
    }
    return extra(url, body)
  })
  const hosts = () => spy.mock.calls.map(([u]) => new URL(String(u)).hostname)
  return { spy, queries, hosts }
}

describe('llave personal', () => {
  it('sin llave o con otra: 401 y no toca nada', async () => {
    const h = createHarness()
    const spy = mockFetch(() => undefined)
    expect(await h.call('GET', '/games', undefined, null)).toEqual({ status: 401, body: { error: 'Llave incorrecta' } })
    expect((await h.call('GET', '/games', undefined, TOKEN + 'x')).status).toBe(401)
    expect(spy).not.toHaveBeenCalled()
  })

  it('sin SYNC_TOKEN configurada no entra nadie', async () => {
    const h = createHarness({ SYNC_TOKEN: undefined })
    expect((await h.call('GET', '/games')).status).toBe(401)
  })

  it('ruta desconocida de la API: 404 con { error }', async () => {
    expect(await createHarness().call('GET', '/nada')).toEqual({ status: 404, body: { error: 'Ruta no encontrada' } })
  })
})

describe('IGDB', () => {
  it('busca con el texto escapado y junta el time to beat', async () => {
    const h = createHarness()
    const { queries } = igdbFetch()
    const r = await h.call('GET', '/search?q=zelda%20%22botw%22&offset=20')
    expect(r.status).toBe(200)
    expect(r.body).toEqual([{ ...ZELDA, time_to_beat: ZELDA_TTB }])
    expect(queries[0]).toContain('search "zelda \\"botw\\"";')
    expect(queries[0]).toContain('offset 20;')
    expect(queries[1]).toContain('where game_id = (7346);')
  })

  it('guarda el token de Twitch en D1: el siguiente request no lo vuelve a pedir', async () => {
    const h = createHarness()
    const { hosts } = igdbFetch()
    await h.call('GET', '/search?q=zelda')
    await h.call('GET', '/search?q=zelda')
    expect(hosts().filter((x) => x === 'id.twitch.tv')).toHaveLength(1)
    expect(h.sqlite.prepare("SELECT value FROM kv WHERE key = 'twitch_token'").get()).toEqual({ value: 'twitch-abc' })
  })

  it('si IGDB rechaza el token guardado, pide otro una vez', async () => {
    const h = createHarness()
    h.sqlite.prepare("INSERT INTO kv VALUES ('twitch_token', 'viejo', ?)").run(Date.now() + 1e9)
    const auths: string[] = []
    const spy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      if (url.hostname === 'id.twitch.tv') return Response.json(TWITCH)
      const auth = new Headers(init?.headers).get('authorization')!
      auths.push(auth)
      return auth === 'Bearer viejo' ? new Response('no', { status: 401 }) : Response.json([])
    })
    vi.stubGlobal('fetch', spy)
    expect((await h.call('GET', '/search?q=x')).body).toEqual([])
    expect(auths).toEqual(['Bearer viejo', 'Bearer twitch-abc'])
  })

  it('q vacío: 400; detalle inexistente: 404', async () => {
    const h = createHarness()
    igdbFetch()
    expect(await h.call('GET', '/search?q=%20')).toEqual({ status: 400, body: { error: 'Falta el parámetro "q"' } })
    expect((await h.call('GET', '/igdb/7346')).body).toMatchObject({ id: 7346, time_to_beat: ZELDA_TTB })
    expect((await h.call('GET', '/igdb/1')).status).toBe(404)
  })

  it('escapeApicalypse', () => {
    expect(escapeApicalypse('Zelda "TOTK"')).toBe('Zelda \\"TOTK\\"')
    expect(escapeApicalypse('a\\b')).toBe('a\\\\b')
  })
})

describe('biblioteca', () => {
  it('POST /games trae el juego de IGDB con la misma forma que Prisma', async () => {
    const h = createHarness()
    igdbFetch()
    const r = await h.call('POST', '/games', { externalId: 7346, status: 'PLAYING' })
    expect(r.status).toBe(201)
    expect(r.body).toMatchObject({
      status: 'PLAYING',
      priority: null,
      rating: null,
      notes: null,
      hoursPlayed: null,
      stores: [],
      storeNote: null,
      completedAt: null,
      game: {
        externalId: 7346,
        title: ZELDA.name,
        description: 'Link despierta',
        coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co3p2d.jpg',
        releaseDate: '2017-03-03T00:00:00.000Z',
        platforms: ['Nintendo Switch', 'Wii U'],
        genres: ['Adventure'],
        timeToBeatHastly: 3000,
        timeToBeatNormally: 6000,
        timeToBeatCompletely: 12000,
      },
    })
    expect(r.body.startedAt).toBe(r.body.createdAt)
    expect(r.body.gameId).toBe(r.body.game.id)
    expect(Object.keys(r.body).sort()).toEqual(
      ['id', 'gameId', 'status', 'priority', 'rating', 'notes', 'hoursPlayed', 'stores', 'storeNote', 'startedAt', 'completedAt', 'createdAt', 'updatedAt', 'game'].sort(),
    )
    expect((await h.call('GET', '/games')).body).toEqual([r.body])
  })

  it('agregar uno que ya está no vuelve a IGDB y solo cambia el estado', async () => {
    const h = createHarness()
    const { hosts } = igdbFetch()
    const first = (await h.call('POST', '/games', { externalId: 7346 })).body
    expect(first.status).toBe('OWNED')
    await h.call('PATCH', `/games/${first.gameId}`, { hoursPlayed: 12.5 })
    const calls = hosts().length
    const again = (await h.call('POST', '/games', { externalId: 7346, status: 'COMPLETED' })).body
    expect(hosts().length).toBe(calls)
    expect(again).toMatchObject({ id: first.id, status: 'COMPLETED', hoursPlayed: 12.5 })
    expect((await h.call('GET', '/games')).body).toHaveLength(1)
  })

  it('valida el alta', async () => {
    const h = createHarness()
    expect((await h.call('POST', '/games', { externalId: '7' })).status).toBe(400)
    expect((await h.call('POST', '/games', { externalId: 7, status: 'X' })).status).toBe(400)
    igdbFetch()
    expect(await h.call('POST', '/games', { externalId: 1 })).toEqual({ status: 404, body: { error: 'El juego 1 no existe en IGDB' } })
  })

  it('PATCH: cambiar estado conserva horas y notas; fechas como antes', async () => {
    const h = createHarness()
    const id = seedGame(h.sqlite, { status: 'OWNED' })
    await h.call('PATCH', `/games/${id}`, { hoursPlayed: 3, notes: "con 'comillas'", rating: 4, priority: 'HIGH' })
    const playing = (await h.call('PATCH', `/games/${id}`, { status: 'PLAYING' })).body
    expect(playing).toMatchObject({ status: 'PLAYING', hoursPlayed: 3, notes: "con 'comillas'", rating: 4, priority: 'HIGH' })
    expect(playing.startedAt).toBeTruthy()
    const done = (await h.call('PATCH', `/games/${id}`, { status: 'COMPLETED' })).body
    expect(done.startedAt).toBe(playing.startedAt)
    expect(done.completedAt).toBeTruthy()
    const dropped = (await h.call('PATCH', `/games/${id}`, { status: 'DROPPED', rating: null, priority: null })).body
    expect(dropped).toMatchObject({ completedAt: done.completedAt, rating: null, priority: null })
    expect((await h.call('GET', '/games')).body).toEqual([dropped])
  })

  it('PATCH valida en el borde', async () => {
    const h = createHarness()
    const id = seedGame(h.sqlite)
    for (const body of [{}, { status: 'X' }, { hoursPlayed: -1 }, { hoursPlayed: '3' }, { rating: 6 }, { rating: 2.5 }, { notes: 5 }, { priority: 'URGENT' }, { notes: 'x'.repeat(10_001) }]) {
      expect((await h.call('PATCH', `/games/${id}`, body)).status).toBe(400)
    }
    expect((await h.call('PATCH', `/games/${id}`, { rating: 0 })).body.rating).toBe(0)
    expect((await h.call('PATCH', '/games/no-existe', { rating: 1 })).status).toBe(404)
  })

  it('DELETE quita el juego de la biblioteca', async () => {
    const h = createHarness()
    const id = seedGame(h.sqlite)
    expect((await h.call('DELETE', `/games/${id}`)).body).toEqual({ success: true })
    expect((await h.call('GET', '/games')).body).toEqual([])
    expect((await h.call('DELETE', `/games/${id}`)).status).toBe(404)
  })

  it('lista de la más reciente a la más vieja', async () => {
    const h = createHarness()
    seedGame(h.sqlite, { title: 'Viejo', updatedAt: '2025-01-01T00:00:00.000Z' })
    seedGame(h.sqlite, { title: 'Nuevo', updatedAt: '2026-01-01T00:00:00.000Z' })
    expect((await h.call('GET', '/games')).body.map((g: any) => g.game.title)).toEqual(['Nuevo', 'Viejo'])
  })
})

describe('tiendas', () => {
  it('un juego sin tienda trae [] y null', async () => {
    const h = createHarness()
    seedGame(h.sqlite)
    expect((await h.call('GET', '/games')).body[0]).toMatchObject({ stores: [], storeNote: null })
  })

  it('PATCH guarda varias tiendas (sin repetidas, en orden fijo) y la nota; cambiar el estado las conserva', async () => {
    const h = createHarness()
    const id = seedGame(h.sqlite)
    const r = await h.call('PATCH', `/games/${id}`, { stores: ['GOG', 'STEAM', 'GOG'], storeNote: 'GOG: regalo de Prime' })
    expect(r.body).toMatchObject({ stores: ['STEAM', 'GOG'], storeNote: 'GOG: regalo de Prime' })
    expect(h.sqlite.prepare('SELECT stores FROM user_games WHERE game_id = ?').get(id)).toEqual({ stores: '["STEAM","GOG"]' })
    const playing = (await h.call('PATCH', `/games/${id}`, { status: 'PLAYING' })).body
    expect(playing).toMatchObject({ stores: ['STEAM', 'GOG'], storeNote: 'GOG: regalo de Prime' })
    expect((await h.call('GET', '/games')).body).toEqual([playing])
    const cleared = (await h.call('PATCH', `/games/${id}`, { stores: [], storeNote: null })).body
    expect(cleared).toMatchObject({ stores: [], storeNote: null })
  })

  it('PATCH valida las tiendas y la nota', async () => {
    const h = createHarness()
    const id = seedGame(h.sqlite)
    for (const body of [{ stores: 'STEAM' }, { stores: ['STEAM', 'ORIGIN'] }, { stores: [1] }, { stores: null }, { storeNote: 3 }, { storeNote: 'x'.repeat(501) }]) {
      expect((await h.call('PATCH', `/games/${id}`, body)).status).toBe(400)
    }
  })

  it('POST acepta tiendas; si ya estaba las reemplaza solo cuando llegan', async () => {
    const h = createHarness()
    igdbFetch()
    const first = (await h.call('POST', '/games', { externalId: 7346, stores: ['EPIC'] })).body
    expect(first).toMatchObject({ status: 'OWNED', stores: ['EPIC'] })
    expect((await h.call('POST', '/games', { externalId: 7346, status: 'PLAYING' })).body).toMatchObject({ status: 'PLAYING', stores: ['EPIC'] })
    expect((await h.call('POST', '/games', { externalId: 7346, stores: ['STEAM', 'EPIC'] })).body).toMatchObject({ stores: ['STEAM', 'EPIC'] })
    expect((await h.call('POST', '/games', { externalId: 7346, stores: ['NOPE'] })).status).toBe(400)
  })

  it('la migración deja sin tienda los juegos que ya estaban', () => {
    const db = new DatabaseSync(':memory:')
    const dir = fileURLToPath(new URL('../migrations/', import.meta.url).href)
    db.exec(readFileSync(dir + '0001_init.sql', 'utf-8'))
    db.prepare("INSERT INTO games (id, external_id, title, created_at, updated_at) VALUES ('g', 1, 'Scorn', 'x', 'x')").run()
    db.prepare("INSERT INTO user_games (id, game_id, status, notes, created_at, updated_at) VALUES ('u', 'g', 'OWNED', 'mi nota', 'x', 'x')").run()
    db.exec(readFileSync(dir + '0002_tiendas.sql', 'utf-8'))
    expect(db.prepare('SELECT status, notes, stores, store_note FROM user_games').get()).toEqual({ status: 'OWNED', notes: 'mi nota', stores: '[]', store_note: null })
  })
})

/** ITAD falso: cada título "X" tiene id "id-x" y precio 10 en Steam, salvo los que no existen. */
function itadFetch(unknown: string[] = []) {
  const searched: string[] = []
  const spy = mockFetch((url, body) => {
    if (url.pathname === '/games/search/v1') {
      const t = url.searchParams.get('title')!
      searched.push(t)
      return unknown.includes(t) ? [] : [{ id: `id-${t.toLowerCase()}`, title: t, slug: t }]
    }
    if (url.pathname === '/games/prices/v2')
      return (body as string[]).map((id) => ({
        id,
        deals: [
          { shop: { name: 'GOG' }, price: { amount: 12 }, regular: { amount: 20 }, cut: 40, url: `https://gog/${id}` },
          { shop: { name: 'Steam' }, price: { amount: 10 }, regular: { amount: 20 }, cut: 50, url: `https://steam/${id}` },
        ],
      }))
    return undefined
  })
  return { spy, searched }
}

describe('ofertas de la wishlist', () => {
  it('el mejor precio por juego y los ids de ITAD quedan en D1', async () => {
    const h = createHarness()
    seedGame(h.sqlite, { title: 'Hades', status: 'WISHLIST', genres: ['Roguelike'] })
    seedGame(h.sqlite, { title: 'Desconocido', status: 'WISHLIST' })
    seedGame(h.sqlite, { title: 'Comprado', status: 'OWNED' })
    const { searched } = itadFetch(['Desconocido'])
    const r = (await h.call('GET', '/deals/wishlist')).body
    expect(r.incomplete).toBe(false)
    expect(r.deals).toEqual([
      { title: 'Desconocido', coverUrl: null, genres: [], currentPrice: null, regularPrice: null, discount: null, store: null, url: null },
      { title: 'Hades', coverUrl: null, genres: ['Roguelike'], currentPrice: 10, regularPrice: 20, discount: 50, store: 'Steam', url: 'https://steam/id-hades' },
    ])
    expect(searched.sort()).toEqual(['Desconocido', 'Hades'])

    // Segunda vez: ninguna búsqueda, solo precios.
    await h.call('GET', '/deals/wishlist')
    expect(searched).toHaveLength(2)
    expect(h.sqlite.prepare('SELECT title_key, itad_id FROM itad_ids ORDER BY 1').all()).toEqual([
      { title_key: 'desconocido', itad_id: null },
      { title_key: 'hades', itad_id: 'id-hades' },
    ])
  })

  it('una wishlist grande no pasa de 50 subrequests: avisa incomplete y la siguiente vuelta termina', async () => {
    const h = createHarness()
    const total = MAX_SEARCHES + 15
    for (let i = 0; i < total; i++) seedGame(h.sqlite, { title: `Juego ${i}`, status: 'WISHLIST' })
    const { spy } = itadFetch()
    // Sin timers falsos: son 1,8 s de pausas reales entre tandas (200 ms, como antes).
    const run = async () => {
      const before = spy.mock.calls.length
      const r = (await h.call('GET', '/deals/wishlist')).body
      return { r, subrequests: spy.mock.calls.length - before }
    }
    const first = await run()
    expect(first.subrequests).toBeLessThan(50)
    expect(first.r.incomplete).toBe(true)
    expect(first.r.deals.filter((d: any) => d.currentPrice !== null)).toHaveLength(MAX_SEARCHES)
    const second = await run()
    expect(second.r.incomplete).toBe(false)
    expect(second.r.deals.every((d: any) => d.currentPrice === 10)).toBe(true)
    expect(second.subrequests).toBe(15 + 1)
  }, 10_000)

  it('los que ITAD no conocía se vuelven a buscar a los 7 días', async () => {
    const h = createHarness()
    seedGame(h.sqlite, { title: 'Futuro', status: 'WISHLIST' })
    h.sqlite.prepare("INSERT INTO itad_ids VALUES ('futuro', NULL, ?)").run(Date.now() - 8 * 24 * 3600 * 1000)
    const { searched } = itadFetch()
    expect((await h.call('GET', '/deals/wishlist')).body.deals[0].currentPrice).toBe(10)
    expect(searched).toEqual(['Futuro'])
  })
})

describe('recomendaciones', () => {
  function recFetch(groq: unknown) {
    const { spy } = igdbFetch((url, body) => {
      if (url.hostname === 'api.groq.com') return groq
      if (url.pathname === '/games/search/v1') {
        const t = url.searchParams.get('title')!
        return [{ id: `id-${t}`, title: t }]
      }
      if (url.pathname === '/games/prices/v2') return (body as string[]).map((id) => ({ id, deals: [{ shop: { name: 'Steam' }, price: { amount: 5 }, regular: { amount: 25 }, cut: 80, url: `https://steam/${id}` }] }))
    })
    return spy
  }
  const groqSays = (titles: string[]) => ({ choices: [{ message: { content: `Aquí van: ${JSON.stringify(titles)}` } }] })

  it('sin juegos completados no llama a la IA', async () => {
    const h = createHarness()
    seedGame(h.sqlite, { status: 'OWNED' })
    const spy = recFetch(groqSays([]))
    expect((await h.call('GET', '/deals')).body).toEqual({ recommendations: [], message: 'Completa al menos un juego para recibir recomendaciones' })
    expect(spy).not.toHaveBeenCalled()
  })

  it('quita lo que ya tienes, trae portada y precio y guarda 24 h', async () => {
    const h = createHarness()
    seedGame(h.sqlite, { title: 'Hades', status: 'COMPLETED', rating: 5, genres: ['Roguelike'] })
    const spy = recFetch(groqSays(['Hades II', 'Zelda', 'Hades: Definitive Edition']))
    const r = (await h.call('GET', '/deals')).body
    const groqBody = JSON.parse(String(spy.mock.calls.find(([u]) => String(u).includes('groq'))![1]!.body))
    expect(groqBody.messages[0].content).toContain('MIS FAVORITOS ABSOLUTOS (5★')
    expect(r.recommendations).toEqual([
      { title: 'Hades II', inLibrary: false, coverUrl: null, genres: [], platforms: [], deal: { currentPrice: 5, regularPrice: 25, discount: 80, store: 'Steam', url: 'https://steam/id-Hades II' } },
      {
        title: 'Zelda',
        inLibrary: false,
        coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co3p2d.jpg',
        genres: ['Adventure'],
        platforms: [],
        deal: { currentPrice: 5, regularPrice: 25, discount: 80, store: 'Steam', url: 'https://steam/id-Zelda' },
      },
    ])
    expect(r.generatedAt).toBeTruthy()

    const calls = spy.mock.calls.length
    expect((await h.call('GET', '/deals')).body).toEqual(r)
    expect(spy.mock.calls.length).toBe(calls)
    await h.call('GET', '/deals?refresh')
    expect(spy.mock.calls.length).toBeGreaterThan(calls)
  })

  it('si Groq falla: 502 con mensaje y no se guarda en caché', async () => {
    const h = createHarness()
    seedGame(h.sqlite, { status: 'COMPLETED' })
    recFetch(undefined)
    expect(await h.call('GET', '/deals')).toEqual({ status: 502, body: { error: 'No se pudieron generar recomendaciones. Intenta de nuevo.' } })
    expect(h.sqlite.prepare("SELECT * FROM kv WHERE key = 'recommendations'").all()).toEqual([])
  })
})

describe('secretos faltantes', () => {
  it('503 que dice cuál falta', async () => {
    const h = createHarness({ IGDB_CLIENT_SECRET: undefined, ISTHEREANYDEAL_API_KEY: undefined })
    mockFetch(() => undefined)
    seedGame(h.sqlite, { status: 'WISHLIST' })
    expect(await h.call('GET', '/search?q=x')).toEqual({ status: 503, body: { error: 'Faltan los secretos IGDB_CLIENT_ID e IGDB_CLIENT_SECRET' } })
    expect(await h.call('GET', '/deals/wishlist')).toEqual({ status: 503, body: { error: 'Falta el secreto ISTHEREANYDEAL_API_KEY' } })
  })
})

it('lo que no es /api lo sirve la PWA, sin pedir llave', async () => {
  const h = createHarness()
  const res = await (await import('../src/index')).default.fetch(new Request('https://gamevault.test/biblioteca'), h.env)
  expect(await res.text()).toBe('<!doctype html>PWA')
})
