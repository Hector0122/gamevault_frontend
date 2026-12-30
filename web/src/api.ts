// Llamadas al Worker (mismo origen, /api). Sin tokens ni refresh: solo la llave personal.
import { guardarLlave, leerLlave } from './llave'
import type { DealRecommendation, GamePatch, GameStatus, IGDBGameResult, Store, UserGame, WishlistDeal } from './types'

/** No llegó al servidor (sin señal): tiene sentido reintentar después. */
export class NetworkError extends Error {}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${leerLlave() ?? ''}` },
    })
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : 'Sin conexión')
  }
  // Llave cambiada o borrada en el Worker: se vuelve a pedir.
  if (res.status === 401) guardarLlave(null)
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `Error ${res.status}`)
  }
  return res.json() as Promise<T>
}

const send = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) })

export const searchGames = (q: string, offset = 0) => request<IGDBGameResult[]>(`/search?q=${encodeURIComponent(q)}&offset=${offset}`)
export const getIgdbGame = (externalId: number) => request<IGDBGameResult>(`/igdb/${externalId}`)
export const getLibrary = () => request<UserGame[]>('/games')
export const addGame = (externalId: number, status: GameStatus, stores?: Store[]) => request<UserGame>('/games', send('POST', { externalId, status, stores }))
export const updateGame = (gameId: string, patch: GamePatch) => request<UserGame>(`/games/${encodeURIComponent(gameId)}`, send('PATCH', patch))
export const removeGame = (gameId: string) => request<{ success: boolean }>(`/games/${encodeURIComponent(gameId)}`, { method: 'DELETE' })
export const getRecommendations = (refresh = false) =>
  request<{ recommendations: DealRecommendation[]; message?: string; generatedAt?: string }>(refresh ? '/deals?refresh' : '/deals')
export const getWishlistDeals = () => request<{ deals: WishlistDeal[]; incomplete: boolean }>('/deals/wishlist')

/** Botón Jugué: suma el tiempo aquí y lo deja en Vital. `vital` false = Vital lo recibe después. */
export const jugue = (gameId: string, jugada: { minutos: number; fecha?: string; nota?: string }) =>
  request<{ juego: UserGame; vital: boolean }>(`/games/${encodeURIComponent(gameId)}/jugue`, send('POST', jugada))
