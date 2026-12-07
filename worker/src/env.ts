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
}

/** Error con estado HTTP; index.ts lo convierte en `{ error }` como el errorHandler de Express. */
export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}
