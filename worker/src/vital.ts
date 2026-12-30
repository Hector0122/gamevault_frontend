// Conexión con Vital (otro Worker de la misma cuenta), en los dos sentidos y por service
// binding: no pasa por internet ni necesita la llave SYNC_TOKEN.
//
// Vital → GameVault: Vital llama a la clase `Vital` de abajo.
// GameVault → Vital: el botón Jugué y terminar un juego dejan un registro en el buzón de
// Vital (binding VITAL). Jugué suma aquí sus minutos como una sesión más, con el mismo id
// que tendrá el registro en Vital; así, cuando lo edites o lo borres en Vital, la sesión
// se corrige igual que cualquier otra y nunca se suma dos veces.
//
// Cada registro de Vital con un juego es una sesión (ref = id del registro). Vital
// manda la sesión completa cada vez que el registro se crea o se edita, y la quita
// cuando se borra. Aquí se guarda cuántos minutos de cada sesión ya se sumaron a
// hours_played, para que:
//   - un reintento con los mismos datos no sume nada,
//   - una edición sume o reste solo la diferencia (o mueva las horas a otro juego),
//   - un borrado reste lo que esa sesión había sumado.
import { WorkerEntrypoint } from 'cloudflare:workers'
import type { AvisoVital, Env } from './env'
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

// --- GameVault → Vital ---

const ZONA = 'America/Tijuana'

/** Fecha de hoy en Tijuana (el Worker corre en UTC: de noche ya sería mañana). */
export function hoyEn(zona = ZONA, ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)
}

/**
 * El id que tendrá en Vital el registro de este aviso: el mismo cálculo que `idDeAviso` del
 * buzón de Vital (vital_frontend, cloud-worker/src/buzon.ts). Las dos pruebas usan el mismo ejemplo.
 */
export async function idEnVital(app: string, ref: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${app}\n${ref}`)))
  return `${app}-${[...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('')}`
}

/** Le deja el aviso a Vital; si no contesta, espera en D1 y se reintenta después. true si llegó. */
export async function avisarVital(env: Env, aviso: AvisoVital, ahora = new Date().toISOString()): Promise<boolean> {
  try {
    if (!env.VITAL) throw new Error('sin binding VITAL')
    const r = await env.VITAL.dejar(aviso)
    // Vital lo rechazó (p. ej. no tiene actividad de videojuegos): reintentar no lo arregla.
    if (!r.ok) console.error('vital: rechazó el aviso', r.motivo)
    await env.DB.prepare('DELETE FROM vital_avisos_pendientes WHERE ref = ?').bind(aviso.ref).run()
    return r.ok
  } catch (e) {
    console.error('vital: no contestó', String(e).slice(0, 100))
    await env.DB.prepare(
      `INSERT INTO vital_avisos_pendientes (ref, aviso, intentos, actualizado) VALUES (?, ?, 1, ?)
       ON CONFLICT (ref) DO UPDATE SET intentos = intentos + 1, actualizado = excluded.actualizado`,
    )
      .bind(aviso.ref, JSON.stringify(aviso), ahora)
      .run()
    return false
  }
}

/** Reintenta lo que Vital no recibió (unos pocos a la vez). */
export async function reintentarAvisos(env: Env, max = 20): Promise<void> {
  if (!env.VITAL) return
  const { results } = await env.DB.prepare('SELECT aviso FROM vital_avisos_pendientes ORDER BY actualizado LIMIT ?').bind(max).all<{ aviso: string }>()
  for (const r of results) if (!(await avisarVital(env, JSON.parse(r.aviso) as AvisoVital))) return // sigue caído
}

export interface Jugada {
  minutos: number
  fecha?: string
  nota?: string
}

export function validarJugada(b: Record<string, unknown>): Jugada | null {
  const minutos = typeof b.minutos === 'number' && Number.isFinite(b.minutos) ? Math.round(b.minutos) : NaN
  if (!(minutos >= 1 && minutos <= MAX_MINUTOS)) return null
  if (b.fecha !== undefined && (typeof b.fecha !== 'string' || !FECHA.test(b.fecha))) return null
  if (b.nota !== undefined && b.nota !== null && (typeof b.nota !== 'string' || b.nota.length > 300)) return null
  return { minutos, ...(typeof b.fecha === 'string' ? { fecha: b.fecha } : {}), ...(typeof b.nota === 'string' && b.nota.trim() ? { nota: b.nota.trim() } : {}) }
}

/**
 * Botón Jugué: suma los minutos aquí (y pone el juego en Jugando) y deja el registro en
 * Vital. La sesión usa el id que tendrá el registro en Vital, así que cuando Vital avise de
 * él (al editarlo o borrarlo) se corrige esta misma sesión.
 */
export async function jugue(env: Env, gameId: string, j: Jugada, ahora = new Date()): Promise<{ vital: boolean } | null> {
  const titulo = await env.DB.prepare('SELECT g.title FROM user_games ug JOIN games g ON g.id = ug.game_id WHERE ug.game_id = ?')
    .bind(gameId)
    .first<{ title: string }>()
  if (!titulo) return null
  const fecha = j.fecha ?? hoyEn(ZONA, ahora)
  const ref = `jugue-${crypto.randomUUID()}`
  await aplicarSesion(env.DB, { ref: await idEnVital('gamevault', ref), juegoId: gameId, minutos: j.minutos, fecha }, ahora.toISOString())
  const vital = await avisarVital(
    env,
    {
      app: 'gamevault',
      ref,
      actividad: 'Videojuegos',
      fecha,
      duracionMin: j.minutos,
      ...(j.nota ? { nota: j.nota } : {}),
      juego: { id: gameId, titulo: titulo.title },
    },
    ahora.toISOString(),
  )
  return { vital }
}

/** Terminaste un juego: queda anotado en Vital (sin minutos: no suma horas). Una vez por juego y día. */
export async function avisarTerminado(env: Env, gameId: string, titulo: string, ahora = new Date()): Promise<boolean> {
  const fecha = hoyEn(ZONA, ahora)
  return avisarVital(
    env,
    { app: 'gamevault', ref: `terminado-${gameId}-${fecha}`, actividad: 'Videojuegos', fecha, nota: `Terminé ${titulo}`, juego: { id: gameId, titulo } },
    ahora.toISOString(),
  )
}
