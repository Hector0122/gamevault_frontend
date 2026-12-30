// La biblioteca completa en memoria, con copia en localStorage para abrir sin
// internet. Los cambios (estado, horas, notas, rating, prioridad, tiendas) se aplican
// al instante; si no hay señal quedan pendientes y se mandan al volver a
// cargar o al recuperar la conexión (antes services/mutationQueue.ts).
// Agregar y borrar sí necesitan red, como en la app.
import { useSyncExternalStore } from 'react'
import * as api from './api'
import { NetworkError } from './api'
import type { GamePatch, GameStatus, Store, UserGame } from './types'

const LIB_KEY = 'gamevault.biblioteca'
const PENDING_KEY = 'gamevault.pendientes'

export interface LibraryState {
  games: UserGame[]
  loaded: boolean // ya llegó del servidor o del caché
  loading: boolean
  offline: boolean
  pending: number
}

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* sin espacio o modo privado: sigue en memoria */
  }
}

/** Cambios pendientes por juego; varios cambios al mismo juego se juntan (gana el último por campo). */
let pending: Record<string, GamePatch> = read(PENDING_KEY, {})
// Una copia guardada antes de las tiendas no trae `stores` ni `storeNote`.
const cached = read<UserGame[] | null>(LIB_KEY, null)?.map((g) => ({ ...g, stores: g.stores ?? [], storeNote: g.storeNote ?? null })) ?? null
let state: LibraryState = { games: cached ?? [], loaded: !!cached, loading: false, offline: false, pending: Object.keys(pending).length }

const listeners = new Set<() => void>()
function set(patch: Partial<LibraryState>) {
  state = { ...state, ...patch, pending: Object.keys(pending).length }
  listeners.forEach((f) => f())
}

export const getLibrary = () => state

export function useLibrary() {
  return useSyncExternalStore((f) => {
    listeners.add(f)
    return () => listeners.delete(f)
  }, getLibrary)
}

const applyLocal = (games: UserGame[], gameId: string, patch: GamePatch) => games.map((g) => (g.gameId === gameId ? { ...g, ...patch } : g))

function savePending() {
  write(PENDING_KEY, pending)
}

/** Manda los cambios pendientes. Devuelve false si sigue sin señal. */
async function flush(): Promise<boolean> {
  for (const [gameId, patch] of Object.entries(pending)) {
    try {
      await api.updateGame(gameId, patch)
    } catch (err) {
      if (err instanceof NetworkError) return false
      // El servidor lo rechazó (juego borrado en otro dispositivo, dato inválido): reintentarlo no lo arregla.
      console.warn('[pendientes] descartado:', gameId, err)
    }
    delete pending[gameId]
    savePending()
  }
  return true
}

let refreshing: Promise<void> | null = null
/** Manda lo pendiente y vuelve a bajar la biblioteca (la fuente de verdad es D1). */
export function refresh(): Promise<void> {
  refreshing ??= (async () => {
    set({ loading: true })
    try {
      if (!(await flush())) throw new NetworkError('sin señal')
      const games = await api.getLibrary()
      write(LIB_KEY, games)
      set({ games, loaded: true, offline: false })
    } catch (err) {
      if (!(err instanceof NetworkError)) throw err
      set({ offline: true, loaded: true })
    } finally {
      set({ loading: false })
      refreshing = null
    }
  })()
  return refreshing
}

/** Cambia campos de un juego de la biblioteca. Sin señal queda pendiente (no lanza); otros errores sí. */
export async function updateGame(gameId: string, patch: GamePatch) {
  const before = state.games
  set({ games: applyLocal(state.games, gameId, patch) })
  try {
    const updated = await api.updateGame(gameId, patch)
    const games = state.games.map((g) => (g.gameId === gameId ? updated : g))
    write(LIB_KEY, games)
    set({ games, offline: false })
  } catch (err) {
    if (!(err instanceof NetworkError)) {
      set({ games: before })
      throw err
    }
    pending[gameId] = { ...pending[gameId], ...patch }
    savePending()
    write(LIB_KEY, state.games)
    set({ offline: true })
  }
}

/** Jugué: necesita señal (las horas se suman en el Worker y van a Vital desde ahí). */
export async function jugue(gameId: string, jugada: { minutos: number; fecha?: string; nota?: string }) {
  const r = await api.jugue(gameId, jugada)
  const games = state.games.map((g) => (g.gameId === gameId ? r.juego : g))
  write(LIB_KEY, games)
  set({ games, offline: false })
  return r
}

export async function addGame(externalId: number, status: GameStatus, stores?: Store[]) {
  const added = await api.addGame(externalId, status, stores)
  const games = [added, ...state.games.filter((g) => g.gameId !== added.gameId)]
  write(LIB_KEY, games)
  set({ games })
  return added
}

export async function removeGame(gameId: string) {
  await api.removeGame(gameId)
  delete pending[gameId]
  savePending()
  const games = state.games.filter((g) => g.gameId !== gameId)
  write(LIB_KEY, games)
  set({ games })
}

/** Al olvidar la llave: la biblioteca y lo pendiente son de esa llave. */
export function clearLocal() {
  pending = {}
  try {
    localStorage.removeItem(LIB_KEY)
    localStorage.removeItem(PENDING_KEY)
  } catch {
    /* nada */
  }
  set({ games: [], loaded: false, offline: false })
}

if (typeof window !== 'undefined') window.addEventListener('online', () => void refresh())
