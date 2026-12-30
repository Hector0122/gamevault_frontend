import { describe, expect, it } from 'vitest'
import type { AvisoVital, BuzonVital } from '../src/env'
import { aplicarSesion, avisarTerminado, idEnVital, juegosParaVital, jugue, quitarSesion, reintentarAvisos, validarSesion, Vital } from '../src/vital'
import { createFakeD1, createHarness, seedGame } from './fakes'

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


function conVital() {
  const h = createHarness()
  const avisos: AvisoVital[] = []
  let caido = false
  const vital: BuzonVital = {
    async dejar(a) {
      if (caido) throw new Error('caído')
      avisos.push(a)
      return { ok: true, id: await idEnVital(a.app, a.ref), nuevo: true }
    },
  }
  h.env.VITAL = vital
  const fila = (id: string) => h.sqlite.prepare('SELECT status, hours_played FROM user_games WHERE game_id = ?').get(id) as { status: string; hours_played: number | null }
  const enEspera = () => h.sqlite.prepare('SELECT ref, intentos FROM vital_avisos_pendientes').all() as { ref: string; intentos: number }[]
  return { h, avisos, fila, enEspera, caer: (v: boolean) => (caido = v) }
}

describe('GameVault → Vital', () => {
  it('el id del registro en Vital se calcula igual que en el buzón de Vital', async () => {
    // Mismo ejemplo que en vital_frontend/cloud-worker/test/enlaces.test.ts
    expect(await idEnVital('gamevault', 'jugue-abc')).toBe('gamevault-ded26ddd8a954220359f9d02')
  })

  it('Jugué: suma la hora aquí, pone Jugando y deja el registro en Vital', async () => {
    const { h, avisos, fila } = conVital()
    const id = seedGame(h.sqlite, { title: 'Hades', status: 'OWNED' })
    const r = await h.call('POST', `/games/${id}/jugue`, { minutos: 60, fecha: '2026-12-29', nota: 'Llegué al Elíseo' })
    expect(r.status).toBe(200)
    expect(r.body.vital).toBe(true)
    expect(r.body.juego).toMatchObject({ status: 'PLAYING', hoursPlayed: 1 })
    expect(fila(id)).toMatchObject({ status: 'PLAYING', hours_played: 1 })
    expect(avisos).toEqual([
      { app: 'gamevault', ref: expect.stringMatching(/^jugue-/), actividad: 'Videojuegos', fecha: '2026-12-29', duracionMin: 60, nota: 'Llegué al Elíseo', juego: { id, titulo: 'Hades' } },
    ])
  })

  it('cuando Vital avisa de ese mismo registro, no se suma otra vez; editarlo o borrarlo en Vital corrige', async () => {
    const { h, avisos, fila } = conVital()
    const id = seedGame(h.sqlite, { status: 'OWNED' })
    await h.call('POST', `/games/${id}/jugue`, { minutos: 60 })
    const enVital = await idEnVital('gamevault', avisos[0].ref) // el id del registro que quedó en Vital
    const vital = new Vital({} as never, h.env)
    expect(await vital.sesion({ ref: enVital, juegoId: id, minutos: 60 })).toEqual({ ok: true, cambio: 'igual' })
    expect(fila(id).hours_played).toBe(1)
    await vital.sesion({ ref: enVital, juegoId: id, minutos: 90 }) // lo editaste en Vital
    expect(fila(id).hours_played).toBe(1.5)
    await vital.quitarSesion(enVital) // lo borraste en Vital
    expect(fila(id).hours_played).toBe(0)
  })

  it('si Vital no contesta, las horas se suman igual y el aviso espera hasta abrir la biblioteca', async () => {
    const { h, avisos, fila, enEspera, caer } = conVital()
    const id = seedGame(h.sqlite)
    caer(true)
    const r = await h.call('POST', `/games/${id}/jugue`, { minutos: 30 })
    expect(r.body.vital).toBe(false)
    expect(fila(id).hours_played).toBe(0.5)
    expect(enEspera()).toHaveLength(1)
    caer(false)
    await reintentarAvisos(h.env)
    expect(enEspera()).toHaveLength(0)
    expect(avisos).toHaveLength(1)
    expect(fila(id).hours_played).toBe(0.5) // el reintento no suma
  })

  it('terminar un juego queda anotado en Vital, sin minutos; las horas a mano no avisan', async () => {
    const { h, avisos } = conVital()
    const id = seedGame(h.sqlite, { title: 'Scorn', status: 'PLAYING' })
    await h.call('PATCH', `/games/${id}`, { hoursPlayed: 7 })
    expect(avisos).toEqual([])
    await h.call('PATCH', `/games/${id}`, { status: 'COMPLETED' })
    expect(avisos).toEqual([{ app: 'gamevault', ref: expect.stringMatching(/^terminado-/), actividad: 'Videojuegos', fecha: expect.any(String), nota: 'Terminé Scorn', juego: { id, titulo: 'Scorn' } }])
    await h.call('PATCH', `/games/${id}`, { status: 'COMPLETED', rating: 5 }) // ya estaba terminado
    expect(avisos).toHaveLength(1)
  })

  it('el mismo juego terminado dos veces el mismo día manda el mismo ref (Vital no lo duplica)', async () => {
    const { h, avisos } = conVital()
    const id = seedGame(h.sqlite)
    const dia = new Date('2026-12-30T06:00:00Z') // 29 de diciembre en Tijuana
    await avisarTerminado(h.env, id, 'X', dia)
    await avisarTerminado(h.env, id, 'X', dia)
    expect(avisos[0].ref).toBe(avisos[1].ref)
    expect(avisos[0].fecha).toBe('2026-12-29')
  })

  it('valida Jugué y no deja jugar un juego que no está', async () => {
    const { h } = conVital()
    const id = seedGame(h.sqlite)
    for (const mal of [{}, { minutos: 0 }, { minutos: 2000 }, { minutos: 30, fecha: 'hoy' }]) expect((await h.call('POST', `/games/${id}/jugue`, mal)).status).toBe(400)
    expect((await h.call('POST', '/games/no-existe/jugue', { minutos: 30 })).status).toBe(404)
    expect((await h.call('POST', `/games/${id}/jugue`, { minutos: 30 }, null)).status).toBe(401)
    expect(await jugue(h.env, 'no-existe', { minutos: 5 })).toBeNull()
  })
})
