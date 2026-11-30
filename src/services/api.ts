import type {
  DashboardStats,
  DealRecommendation,
  Game,
  IGDBGameResult,
  UserGame,
} from '../types';

// En dev apunta al server local (10.0.2.2 = localhost del host desde el
// emulador Android) para no crear ni borrar datos reales al probar.
const API_BASE = __DEV__
  ? 'http://10.0.2.2:3001/api'
  : 'https://gamevaultserver-production.up.railway.app/api';

let authToken: string | null = null;
let refreshTokenValue: string | null = null;
// AuthContext se suscribe para persistir el par rotado en Keychain y para
// cerrar sesión cuando el refresh token también expiró/fue revocado.
let onTokensRefreshed: ((token: string, refreshToken: string) => void) | null = null;
let onSessionExpired: (() => void) | null = null;

export function setTokens(token: string | null, refreshToken: string | null) {
  authToken = token;
  refreshTokenValue = refreshToken;
}

export function setAuthCallbacks(callbacks: {
  onTokensRefreshed: (token: string, refreshToken: string) => void;
  onSessionExpired: () => void;
}) {
  onTokensRefreshed = callbacks.onTokensRefreshed;
  onSessionExpired = callbacks.onSessionExpired;
}

// Distingue "no hay conexión / el fetch ni llegó al servidor" de un error
// lógico que el servidor sí respondió (400, 401, etc). Solo el primero tiene
// sentido reintentar más tarde desde una cola de sincronización offline.
export class NetworkError extends Error {}

// 'invalid' = el servidor rechazó el refresh token (sesión terminada).
// 'failed' = no se pudo saber (sin red, 429, 5xx): NO se cierra la sesión.
type RefreshResult = 'ok' | 'invalid' | 'failed';
let refreshInFlight: Promise<RefreshResult> | null = null;

// Único punto que llama a /auth/refresh; de-duplicado entre requests
// concurrentes que fallan con 401 al mismo tiempo.
export function refreshSession(): Promise<RefreshResult> {
  if (!refreshTokenValue) return Promise.resolve('invalid');
  if (!refreshInFlight) {
    refreshInFlight = (async (): Promise<RefreshResult> => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: refreshTokenValue }),
        });
        if (res.status === 401) return 'invalid';
        if (!res.ok) return 'failed';
        const data = await res.json();
        authToken = data.token;
        refreshTokenValue = data.refreshToken;
        onTokensRefreshed?.(data.token, data.refreshToken);
        return 'ok';
      } catch {
        return 'failed';
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

async function request<T>(
  url: string,
  options?: RequestInit,
  _retried = false,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${url}`, { headers, ...options });
  } catch (err) {
    throw new NetworkError(
      err instanceof Error ? err.message : 'Network request failed',
    );
  }

  if (res.status === 401 && !_retried && refreshTokenValue) {
    const result = await refreshSession();
    if (result === 'ok') return request<T>(url, options, true);
    if (result === 'invalid') onSessionExpired?.();
    else throw new NetworkError('No se pudo renovar la sesión');
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error);
  }
  return res.json();
}

// Auth
type AuthResponse = {
  token: string;
  refreshToken: string;
  user: { id: string; email: string };
};

export function login(email: string, password: string) {
  return request<AuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function register(email: string, password: string) {
  return request<AuthResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

// Revoca solo la sesión de este dispositivo. Va directo (sin `request`)
// para no intentar un refresh ni disparar onSessionExpired al cerrar sesión.
export async function logout() {
  if (!refreshTokenValue) return;
  await fetch(`${API_BASE}/auth/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: refreshTokenValue }),
  });
}

// Games
export function searchGames(query: string, offset = 0) {
  return request<IGDBGameResult[]>(
    `/search?q=${encodeURIComponent(query)}&offset=${offset}`,
  );
}

export function addGame(externalId: number) {
  return request<Game>('/games', {
    method: 'POST',
    body: JSON.stringify({ externalId }),
  });
}

export function getLibrary(params?: {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  platform?: string;
  genre?: string;
  sort?: string;
}) {
  const q = new URLSearchParams();
  if (params) {
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));
    if (params.search) q.set('search', params.search);
    if (params.status) q.set('status', params.status);
    if (params.platform) q.set('platform', params.platform);
    if (params.genre) q.set('genre', params.genre);
    if (params.sort) q.set('sort', params.sort);
  }
  return request<{
    games: UserGame[];
    total: number;
    page: number;
    limit: number;
  }>(`/games?${q.toString()}`);
}

export function updateStatus(gameId: string, status: string) {
  return request<{ success: boolean }>(`/games/${gameId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function updateNotes(
  gameId: string,
  data: { rating?: number | null; notes?: string | null },
) {
  return request<{ success: boolean }>(`/games/${gameId}/notes`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export function updateHours(gameId: string, hoursPlayed: number) {
  return request<{ success: boolean }>(`/games/${gameId}/hours`, {
    method: 'PATCH',
    body: JSON.stringify({ hoursPlayed }),
  });
}

export function getDashboard() {
  return request<DashboardStats>('/dashboard');
}

export function getDeals() {
  return request<{
    status?: 'pending' | 'ready' | 'error';
    recommendations: DealRecommendation[];
    message?: string;
  }>('/deals');
}

export function getWishlistDeals() {
  return request<{ deals: import('../types').WishlistDeal[] }>(
    '/deals/wishlist',
  );
}

export function getUserGameIds() {
  return request<{ ids: number[] }>('/games/ids');
}

export function getFacets() {
  return request<{ platforms: string[]; genres: string[] }>('/games/facets');
}

export function removeGame(gameId: string) {
  return request<{ success: boolean }>(`/games/${gameId}`, {
    method: 'DELETE',
  });
}

export function updatePriority(gameId: string, priority: string | null) {
  return request<{ success: boolean }>(`/games/${gameId}/priority`, {
    method: 'PATCH',
    body: JSON.stringify({ priority }),
  });
}

// La URL se abre en el navegador, que no puede renovar el token: se renueva
// antes para que el token de la URL tenga su hora completa de vida.
export async function exportUrl(params?: {
  search?: string;
  status?: string;
  platform?: string;
  genre?: string;
  sort?: string;
}): Promise<string> {
  await refreshSession();
  const q = new URLSearchParams();
  if (params) {
    if (params.search) q.set('search', params.search);
    if (params.status) q.set('status', params.status);
    if (params.platform) q.set('platform', params.platform);
    if (params.genre) q.set('genre', params.genre);
    if (params.sort) q.set('sort', params.sort);
  }
  const token = authToken ? `&token=${encodeURIComponent(authToken)}` : '';
  return `${API_BASE}/export?${q.toString()}${token}`;
}

export function imageProxyUrl(coverUrl: string): string {
  return `${API_BASE}/image-proxy?url=${encodeURIComponent(coverUrl)}`;
}
