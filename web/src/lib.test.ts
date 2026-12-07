import { dashboard, facets, filterAndSort, igdbToGame, normalize, toCsv, type Filters } from './lib'
import { href, parse } from './router'
import type { UserGame } from './types'

let n = 0
function ug(title: string, over: Partial<UserGame> = {}, game: Partial<UserGame['game']> = {}): UserGame {
  n++
  return {
    id: `ug${n}`,
    gameId: `g${n}`,
    status: 'OWNED',
    priority: null,
    rating: null,
    notes: null,
    hoursPlayed: null,
    startedAt: null,
    completedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: `2026-01-${String(n).padStart(2, '0')}T00:00:00.000Z`,
    ...over,
    game: {
      id: `g${n}`,
      externalId: n,
      title,
      description: '',
      coverUrl: '',
      releaseDate: null,
      platforms: [],
      genres: [],
      timeToBeatHastly: null,
      timeToBeatNormally: null,
      timeToBeatCompletely: null,
      ...game,
    },
  }
}

const ALL: Filters = { search: '', status: null, platform: null, genre: null, sort: 'recent' }

describe('filterAndSort', () => {
  const pokemon = ug('Pokémon Leyendas: Z-A', { status: 'PLAYING', hoursPlayed: 10, rating: 4 }, { platforms: ['Nintendo Switch'], genres: ['RPG'] })
  const zelda = ug('Zelda', { status: 'COMPLETED', hoursPlayed: null, rating: 5 }, { platforms: ['Nintendo Switch', 'Wii U'], genres: ['Adventure'] })
  const hades = ug('hades', { status: 'COMPLETED', hoursPlayed: 60, rating: null }, { platforms: ['PC'], genres: ['RPG'] })
  const games = [pokemon, zelda, hades]
  const titles = (f: Partial<Filters>) => filterAndSort(games, { ...ALL, ...f }).map((g) => g.game.title)

  it('busca sin acentos ni mayúsculas', () => {
    expect(normalize('Pokémon')).toBe('pokemon')
    expect(titles({ search: 'POKEMON' })).toEqual(['Pokémon Leyendas: Z-A'])
    expect(titles({ search: '  ' })).toHaveLength(3)
  })

  it('filtra por estado, plataforma y género a la vez', () => {
    expect(titles({ status: 'COMPLETED' })).toEqual(['hades', 'Zelda'])
    expect(titles({ platform: 'Nintendo Switch', genre: 'RPG' })).toEqual(['Pokémon Leyendas: Z-A'])
  })

  it('ordena como el server: reciente, A-Z, horas y rating con nulos al final', () => {
    expect(titles({ sort: 'recent' })).toEqual(['hades', 'Zelda', 'Pokémon Leyendas: Z-A'])
    expect(titles({ sort: 'title' })).toEqual(['hades', 'Pokémon Leyendas: Z-A', 'Zelda'])
    expect(titles({ sort: 'hours' })).toEqual(['hades', 'Pokémon Leyendas: Z-A', 'Zelda'])
    expect(titles({ sort: 'rating' })).toEqual(['Zelda', 'Pokémon Leyendas: Z-A', 'hades'])
  })

  it('no muta la lista original', () => {
    filterAndSort(games, { ...ALL, sort: 'title' })
    expect(games).toEqual([pokemon, zelda, hades])
  })

  it('facets de toda la biblioteca, sin repetir', () => {
    expect(facets(games)).toEqual({ platforms: ['Nintendo Switch', 'PC', 'Wii U'], genres: ['Adventure', 'RPG'] })
  })
})

it('dashboard: conteos y horas restantes de deseados, comprados y jugando', () => {
  const stats = dashboard([
    ug('a', { status: 'WISHLIST' }, { timeToBeatNormally: 600 }),
    ug('b', { status: 'OWNED' }, { timeToBeatNormally: 90 }),
    ug('c', { status: 'PLAYING' }),
    ug('d', { status: 'COMPLETED' }, { timeToBeatNormally: 6000 }),
    ug('e', { status: 'DROPPED' }, { timeToBeatNormally: 6000 }),
  ])
  expect(stats).toEqual({ total: 5, WISHLIST: 1, OWNED: 1, PLAYING: 1, COMPLETED: 1, DROPPED: 1, estimatedHoursRemaining: 11.5 })
})

it('toCsv: BOM, comillas, saltos y sin fórmulas', () => {
  const csv = toCsv([
    ug('Baldur\'s Gate 3', { status: 'PLAYING', rating: 5, hoursPlayed: 85.5, notes: 'Acto 2, "el bueno"\nsigue' }, { platforms: ['PC', 'PS5'], genres: ['RPG'], releaseDate: '2023-08-03T00:00:00.000Z' }),
    ug('=HYPERLINK("x")', { notes: '+1' }),
  ])
  expect(csv.startsWith('﻿Título,Estado,Rating,Horas,Notas,Plataformas,Géneros,Año\r\n')).toBe(true)
  const lines = csv.slice(1).split('\r\n')
  expect(lines[1]).toBe('Baldur\'s Gate 3,Jugando,5,85.5,"Acto 2, ""el bueno""\nsigue","PC, PS5",RPG,2023')
  expect(lines[2]).toBe('"\'=HYPERLINK(""x"")",Comprado,,,\'+1,,,')
})

it('igdbToGame: misma conversión que el server', () => {
  expect(
    igdbToGame({
      id: 7,
      name: 'X',
      cover: { url: '//images.igdb.com/igdb/image/upload/t_thumb/a.jpg' },
      first_release_date: 1488499200,
      genres: [{ name: 'RPG' }],
      time_to_beat: { hastily: 3600, normally: null, completely: 90 },
    }),
  ).toMatchObject({
    externalId: 7,
    coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big/a.jpg',
    releaseDate: '2017-03-03T00:00:00.000Z',
    platforms: [],
    genres: ['RPG'],
    timeToBeatHastly: 60,
    timeToBeatNormally: null,
    timeToBeatCompletely: 2,
  })
})

it('router: ida y vuelta', () => {
  for (const r of [{ p: 'biblioteca' }, { p: 'buscar' }, { p: 'buscar', q: 'zelda & link' }, { p: 'juego', id: 7346 }, { p: 'ofertas' }, { p: 'dashboard' }] as const) {
    const url = new URL(href(r), 'https://x')
    expect(parse(url.pathname, url.search)).toEqual(r)
  }
  expect(parse('/nada')).toEqual({ p: 'biblioteca' })
  expect(parse('/juego/abc')).toEqual({ p: 'biblioteca' })
})
