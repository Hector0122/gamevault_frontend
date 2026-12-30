export interface Env {
  DB: D1Database
  /** La PWA (../web/dist). */
  ASSETS: Fetcher
  /** Llave personal: todo /api/* exige `Authorization: Bearer <SYNC_TOKEN>`. */
  SYNC_TOKEN?: string
  IGDB_CLIENT_ID?: string
  IGDB_CLIENT_SECRET?: string
  ISTHEREANYDEAL_API_KEY?: string
  GROQ_API_KEY?: string
  /** Buzón de Vital (service binding a vital-cloud, entrypoint "Buzon"). Sin él, los avisos esperan. */
  VITAL?: BuzonVital
}

/** Lo que expone el buzón de Vital (vital_frontend, cloud-worker/src/buzon.ts). */
export interface BuzonVital {
  dejar(aviso: AvisoVital): Promise<{ ok: true; id: string; nuevo: boolean } | { ok: false; motivo: string }>
}

export interface AvisoVital {
  app: 'gamevault'
  ref: string
  actividad: string
  fecha?: string
  duracionMin?: number
  nota?: string
  juego?: { id: string; titulo: string }
}

/** Error con estado HTTP; index.ts lo convierte en `{ error }` como el errorHandler de Express. */
export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}
