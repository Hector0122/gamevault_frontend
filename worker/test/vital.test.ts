import { describe, expect, it } from 'vitest'
import { aplicarSesion, juegosParaVital, quitarSesion, validarSesion, Vital } from '../src/vital'
import { createFakeD1, seedGame } from './fakes'

function setup() {
  const { d1, sqlite } = createFakeD1()
  const fila = (id: string) =>
    sqlite.prepare('SELECT status, hours_played, started_at FROM user_games WHERE game_id = ?').get(id) as {
      status: string
      hours_played: number | null
      started_at: string | null
    }
  const sesiones = () => sqlite.prepare('SELECT ref, game_id, minutos FROM vital_sesiones ORDER BY ref').all()
  return { d1, sqlite, fila, sesiones }
}

describe('Vital → GameVault', () => {
  it('una hora de un juego: lo pone en Jugando y le suma la hora', async () => {
    const { d1, sqlite, fila } = setup()
    const hades = seedGame(sqlite, { title: 'Hades', status: 'OWNED' })
    expect(await aplicarSesion(d1, { ref: 'r1', juegoId: hades, minutos: 60, fecha: '2026-12-29' })).toEqual({ ok: true, cambio: 'nueva' })
    expect(fila(hades)).toMatchObject({ status: 'PLAYING', hours_played: 1 })
    expect(fila(hades).started_at).toBeTruthy()
  })

  it('suma a las horas que ya tenía y no toca Terminado', async () => {
    const { d1, sqlite, fila } = setup()
    const id = seedGame(sqlite, { status: 'COMPLETED' })
    sqlite.prepare('UPDATE user_games SET hours_played = 10 WHERE game_id = ?').run(id)
    await aplicarSesion(d1, { ref: 'r1', juegoId: id, minutos: 30 })
    expect(fila(id)).toMatchObject({ status: 'COMPLETED', hours_played: 10.5 })
  })

  it('un reintento con lo mismo no suma dos veces', async () => {
    const { d1, sqlite, fila, sesiones } = setup()
    const id = seedGame(sqlite)
    await aplicarSesion(d1, { ref: 'r1', juegoId: id, minutos: 60 })
    expect(await aplicarSesion(d1, { ref: 'r1', juegoId: id, minutos: 60 })).toEqual({ ok: true, cambio: 'igual' })
    expect(fila(id).hours_played).toBe(1)
    expect(sesiones()).toHaveLength(1)
  })

  it('editar los minutos suma o resta solo la diferencia', async () => {
    const { d1, sqlite, fila } = setup()
    const id = seedGame(sqlite)
    await aplicarSesion(d1, { ref: 'r1', juegoId: id, minutos: 60 })
    await aplicarSesion(d1, { ref: 'r1', juegoId: id, minutos: 90 })
    expect(fila(id).hours_played).toBe(1.5)
    await aplicarSesion(d1, { ref: 'r1', juegoId: id, minutos: 30 })
    expect(fila(id).hours_played).toBe(0.5)
  })

  it('cambiar de juego mueve las horas de uno al otro', async () => {
    const { d1, sqlite, fila } = setup()
    const a = seedGame(sqlite, { status: 'PLAYING' })
    const b = seedGame(sqlite, { status: 'OWNED' })
    await aplicarSesion(d1, { ref: 'r1', juegoId: a, minutos: 60 })
    await aplicarSesion(d1, { ref: 'r1', juegoId: b, minutos: 60 })
    expect(fila(a).hours_played).toBe(0)
    expect(fila(b)).toMatchObject({ status: 'PLAYING', hours_played: 1 })
  })

  it('borrar la sesión resta lo que sumó y deja el estado', async () => {
    const { d1, sqlite, fila, sesiones } = setup()
    const id = seedGame(sqlite)
    sqlite.prepare('UPDATE user_games SET hours_played = 3 WHERE game_id = ?').run(id)
    await aplicarSesion(d1, { ref: 'r1', juegoId: id, minutos: 45 })
    expect(await quitarSesion(d1, 'r1')).toBe(true)
    expect(fila(id)).toMatchObject({ status: 'PLAYING', hours_played: 3 })
    expect(sesiones()).toHaveLength(0)
    expect(await quitarSesion(d1, 'r1')).toBe(false) // otra vez: nada
    expect(fila(id).hours_played).toBe(3)
  })

  it('las horas nunca quedan negativas (si las bajaste a mano)', async () => {
    const { d1, sqlite, fila } = setup()
    const id = seedGame(sqlite)
    await aplicarSesion(d1, { ref: 'r1', juegoId: id, minutos: 120 })
    sqlite.prepare('UPDATE user_games SET hours_played = 1 WHERE game_id = ?').run(id)
    await quitarSesion(d1, 'r1')
    expect(fila(id).hours_played).toBe(0)
  })

  it('un juego que ya no está en la biblioteca no rompe nada', async () => {
    const { d1, sesiones } = setup()
    expect(await aplicarSesion(d1, { ref: 'r1', juegoId: 'no-existe', minutos: 60 })).toEqual({ ok: false, motivo: 'no-esta' })
    expect(sesiones()).toHaveLength(0)
  })

  it('lista los juegos con Jugando primero', async () => {
    const { d1, sqlite } = setup()
    seedGame(sqlite, { title: 'Zeta', status: 'OWNED' })
    seedGame(sqlite, { title: 'Alfa', status: 'WISHLIST' })
    seedGame(sqlite, { title: 'Beta', status: 'PLAYING' })
    expect((await juegosParaVital(d1)).map((j) => [j.titulo, j.estado])).toEqual([
      ['Beta', 'PLAYING'],
      ['Zeta', 'OWNED'],
      ['Alfa', 'WISHLIST'],
    ])
  })

  it('valida lo que llega por el binding', async () => {
    expect(validarSesion({ ref: 'r1', juegoId: 'g', minutos: 59.6 })).toEqual({ ref: 'r1', juegoId: 'g', minutos: 60 })
    for (const mal of [null, { ref: 'r 1', juegoId: 'g', minutos: 1 }, { ref: 'r1', juegoId: '', minutos: 1 }, { ref: 'r1', juegoId: 'g', minutos: -1 }, { ref: 'r1', juegoId: 'g', minutos: 2000 }, { ref: 'r1', juegoId: 'g', minutos: 1, fecha: 'ayer' }])
      expect(validarSesion(mal)).toBeNull()
    const { d1 } = setup()
    const vital = new Vital({} as never, { DB: d1 } as never)
    await expect(vital.sesion({ ref: '', juegoId: 'g', minutos: 1 })).rejects.toThrow('Sesión inválida')
  })
})
