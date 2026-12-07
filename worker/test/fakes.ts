// Dobles de prueba: un D1 sobre node:sqlite que corre las migraciones reales
// (como veya) y un fetch falso para Twitch/IGDB/ITAD/Groq.
// Solo implementa lo que usa el Worker.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { vi } from 'vitest'
import worker from '../src/index'
import type { Env } from '../src/env'

class FakeStatement {
  args: SQLInputValue[] = []
  constructor(private db: DatabaseSync, private sql: string) {}
  bind(...args: unknown[]) {
    this.args = args as SQLInputValue[]
    return this
  }
  async first<T>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.args) as T | undefined) ?? null
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.args) as T[] }
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args)
    return { meta: { changes: Number(r.changes) } }
  }
}

export function createFakeD1() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  const dir = fileURLToPath(new URL('../migrations/', import.meta.url).href)
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) db.exec(readFileSync(dir + f, 'utf-8'))
  const d1 = {
    prepare: (sql: string) => new FakeStatement(db, sql),
    async batch(stmts: FakeStatement[]) {
      db.exec('BEGIN')
      try {
        const out = []
        for (const s of stmts) out.push(await s.all())
        db.exec('COMMIT')
        return out
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
  return { d1: d1 as unknown as D1Database, sqlite: db }
}

/** Responde a cada fetch con lo que devuelva `handler` (JSON), o 404 si devuelve undefined. El body llega parseado si es JSON. */
export type FetchHandler = (url: URL, body: any) => unknown
export function mockFetch(handler: FetchHandler) {
  const spy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const raw = typeof init?.body === 'string' ? init.body : undefined
    let body: unknown = raw
    try {
      body = raw === undefined ? undefined : JSON.parse(raw)
    } catch {
      /* IGDB manda texto plano (Apicalypse) */
    }
    const out = handler(url, body)
    return out === undefined ? new Response('no', { status: 404 }) : Response.json(out)
  })
  vi.stubGlobal('fetch', spy)
  return spy
}


export const TOKEN = 'test-token-0123456789'

export function createHarness(env: Partial<Env> = {}) {
  const { d1, sqlite } = createFakeD1()
  const fullEnv: Env = {
    DB: d1,
    ASSETS: { fetch: async () => new Response('<!doctype html>PWA', { headers: { 'content-type': 'text/html' } }) } as unknown as Fetcher,
    SYNC_TOKEN: TOKEN,
    IGDB_CLIENT_ID: 'igdb-id',
    IGDB_CLIENT_SECRET: 'igdb-secret',
    ISTHEREANYDEAL_API_KEY: 'itad-key',
    GROQ_API_KEY: 'groq-key',
    ...env,
  }
  const call = async (method: string, path: string, body?: unknown, token: string | null = TOKEN) => {
    const headers: Record<string, string> = {}
    if (token !== null) headers.authorization = `Bearer ${token}`
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await worker.fetch(
      new Request(`https://gamevault.test/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      fullEnv,
    )
    return { status: res.status, body: (await res.json()) as any }
  }
  return { env: fullEnv, call, sqlite }
}

/** Mete un juego directo en D1 (sin IGDB) y devuelve su game_id. */
let n = 0
export function seedGame(
  sqlite: DatabaseSync,
  g: { title?: string; status?: string; genres?: string[]; rating?: number | null; updatedAt?: string; timeToBeatNormally?: number } = {},
) {
  const id = `game-${++n}`
  const at = g.updatedAt ?? new Date(Date.UTC(2026, 0, n)).toISOString()
  sqlite
    .prepare(
      `INSERT INTO games (id, external_id, title, genres, time_to_beat_normally, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, 1000 + n, g.title ?? `Juego ${n}`, JSON.stringify(g.genres ?? []), g.timeToBeatNormally ?? null, at, at)
  sqlite
    .prepare(`INSERT INTO user_games (id, game_id, status, rating, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(`ug-${n}`, id, g.status ?? 'OWNED', g.rating ?? null, at, at)
  return id
}
