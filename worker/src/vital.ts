// Conexión con Vital (otro Worker de la misma cuenta). Vital llama por service binding
// a la clase `Vital` de abajo: no pasa por internet ni necesita la llave SYNC_TOKEN.
//
// Cada registro de Vital con un juego es una sesión (ref = id del registro). Vital
// manda la sesión completa cada vez que el registro se crea o se edita, y la quita
// cuando se borra. Aquí se guarda cuántos minutos de cada sesión ya se sumaron a
// hours_played, para que:
//   - un reintento con los mismos datos no sume nada,
//   - una edición sume o reste solo la diferencia (o mueva las horas a otro juego),
//   - un borrado reste lo que esa sesión había sumado.
import { WorkerEntrypoint } from 'cloudflare:workers'
import type { Env } from './env'
import type { GameStatus } from './library'

export interface JuegoVital {
  id: string // games.id (el mismo gameId de /api/games/:id)
  titulo: string
  estado: GameStatus
  horas: number | null
}

export interface SesionVital {
  ref: string
  juegoId: string
  minutos: number
  fecha?: string
}

export type ResultadoSesion = { ok: true; cambio: 'nueva' | 'editada' | 'igual' } | { ok: false; motivo: 'no-esta' }

const REF = /^[\w.-]{1,80}$/
const FECHA = /^\d{4}-\d{2}-\d{2}$/
const MAX_MINUTOS = 24 * 60
/** Estados que pasan a "Jugando" cuando registras una sesión. Jugando y Terminado se quedan. */
const A_JUGANDO: GameStatus[] = ['OWNED', 'WISHLIST', 'DROPPED']

const horasMas = (horas: number | null, minutos: number) => Math.max(0, Math.round(((horas ?? 0) + minutos / 60) * 100) / 100)

export async function juegosParaVital(db: D1Database): Promise<JuegoVital[]> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.title, ug.status, ug.hours_played FROM user_games ug JOIN games g ON g.id = ug.game_id
       ORDER BY CASE ug.status WHEN 'PLAYING' THEN 0 WHEN 'OWNED' THEN 1 WHEN 'DROPPED' THEN 2 WHEN 'COMPLETED' THEN 3 ELSE 4 END, g.title`,
    )
    .all<{ id: string; title: string; status: GameStatus; hours_played: number | null }>()
  return results.map((r) => ({ id: r.id, titulo: r.title, estado: r.status, horas: r.hours_played }))
}

export function validarSesion(s: unknown): SesionVital | null {
  const x = s as Partial<SesionVital> | null
  if (!x || typeof x.ref !== 'string' || !REF.test(x.ref) || typeof x.juegoId !== 'string' || !x.juegoId || x.juegoId.length > 80) return null
  const minutos = typeof x.minutos === 'number' && Number.isFinite(x.minutos) ? Math.round(x.minutos) : NaN
  if (!(minutos >= 0 && minutos <= MAX_MINUTOS)) return null
  if (x.fecha !== undefined && (typeof x.fecha !== 'string' || !FECHA.test(x.fecha))) return null
  return { ref: x.ref, juegoId: x.juegoId, minutos, ...(x.fecha ? { fecha: x.fecha } : {}) }
}

type Fila = { game_id: string; status: GameStatus; hours_played: number | null; started_at: string | null }

async function juego(db: D1Database, gameId: string): Promise<Fila | null> {
  return db.prepare('SELECT game_id, status, hours_played, started_at FROM user_games WHERE game_id = ?').bind(gameId).first<Fila>()
}

/** Guarda o actualiza una sesión. Si el juego ya no está en la biblioteca, no hace nada. */
export async function aplicarSesion(db: D1Database, s: SesionVital, ahora = new Date().toISOString()): Promise<ResultadoSesion> {
  const previa = await db.prepare('SELECT game_id, minutos FROM vital_sesiones WHERE ref = ?').bind(s.ref).first<{ game_id: string; minutos: number }>()
  const destino = await juego(db, s.juegoId)
  if (!destino) {
    // Se quitó el juego de la biblioteca: lo ya sumado a otro juego se respeta.
    if (previa && previa.game_id !== s.juegoId) return quitarSesion(db, s.ref, ahora).then(() => ({ ok: false, motivo: 'no-esta' }))
    return { ok: false, motivo: 'no-esta' }
  }
  if (previa && previa.game_id === s.juegoId && previa.minutos === s.minutos) return { ok: true, cambio: 'igual' }

  const stmts: D1PreparedStatement[] = []
  let horasDestino = destino.hours_played
  if (previa && previa.game_id === s.juegoId) horasDestino = horasMas(horasDestino, s.minutos - previa.minutos)
  else {
    if (previa) {
      const anterior = await juego(db, previa.game_id)
      if (anterior)
        stmts.push(
          db.prepare('UPDATE user_games SET hours_played = ?, updated_at = ? WHERE game_id = ?').bind(horasMas(anterior.hours_played, -previa.minutos), ahora, previa.game_id),
        )
    }
    horasDestino = horasMas(horasDestino, s.minutos)
  }
  const jugando = A_JUGANDO.includes(destino.status)
  stmts.push(
    db
      .prepare('UPDATE user_games SET hours_played = ?, status = ?, started_at = ?, updated_at = ? WHERE game_id = ?')
      .bind(horasDestino, jugando ? 'PLAYING' : destino.status, destino.started_at ?? (jugando ? ahora : null), ahora, s.juegoId),
    db
      .prepare(
        `INSERT INTO vital_sesiones (ref, game_id, minutos, fecha, actualizado) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (ref) DO UPDATE SET game_id = excluded.game_id, minutos = excluded.minutos, fecha = excluded.fecha, actualizado = excluded.actualizado`,
      )
      .bind(s.ref, s.juegoId, s.minutos, s.fecha ?? null, ahora),
  )
  await db.batch(stmts)
  return { ok: true, cambio: previa ? 'editada' : 'nueva' }
}

/** Quita una sesión y resta sus minutos. El estado del juego no se toca. Sin sesión, no hace nada. */
export async function quitarSesion(db: D1Database, ref: string, ahora = new Date().toISOString()): Promise<boolean> {
  if (!REF.test(ref)) return false
  const previa = await db.prepare('SELECT game_id, minutos FROM vital_sesiones WHERE ref = ?').bind(ref).first<{ game_id: string; minutos: number }>()
  if (!previa) return false
  const stmts: D1PreparedStatement[] = [db.prepare('DELETE FROM vital_sesiones WHERE ref = ?').bind(ref)]
  const anterior = await juego(db, previa.game_id)
  if (anterior && previa.minutos)
    stmts.push(
      db.prepare('UPDATE user_games SET hours_played = ?, updated_at = ? WHERE game_id = ?').bind(horasMas(anterior.hours_played, -previa.minutos), ahora, previa.game_id),
    )
  await db.batch(stmts)
  return true
}

/** Lo que Vital puede llamar por su service binding (entrypoint "Vital"). */
export class Vital extends WorkerEntrypoint<Env> {
  juegos(): Promise<JuegoVital[]> {
    return juegosParaVital(this.env.DB)
  }
  async sesion(s: SesionVital): Promise<ResultadoSesion> {
    const v = validarSesion(s)
    if (!v) throw new Error('Sesión inválida')
    return aplicarSesion(this.env.DB, v)
  }
  quitarSesion(ref: string): Promise<boolean> {
    return quitarSesion(this.env.DB, ref)
  }
}
