import * as api from '../src/services/api';
import { NetworkError } from '../src/services/api';

type Reply = { status: number; body?: unknown };
const json = (r: Reply) =>
  ({
    ok: r.status >= 200 && r.status < 300,
    status: r.status,
    statusText: String(r.status),
    json: async () => r.body ?? {},
  }) as Response;

let refreshReply: Reply;
let calls: { url: string; init?: RequestInit }[];
const onTokensRefreshed = jest.fn();
const onSessionExpired = jest.fn();

beforeEach(() => {
  calls = [];
  onTokensRefreshed.mockReset();
  onSessionExpired.mockReset();
  api.setTokens('viejo', 'refresh-1');
  api.setAuthCallbacks({ onTokensRefreshed, onSessionExpired });
  globalThis.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith('/auth/refresh')) return json(refreshReply);
    if (url.endsWith('/auth/logout')) return json({ status: 200 });
    const auth = (init?.headers as Record<string, string>)?.Authorization;
    return auth === 'Bearer nuevo'
      ? json({ status: 200, body: { ids: [1] } })
      : json({ status: 401, body: { error: 'Token inválido' } });
  }) as unknown as typeof fetch;
});

test('token vencido: renueva y reintenta con el token nuevo', async () => {
  refreshReply = { status: 200, body: { token: 'nuevo', refreshToken: 'refresh-2' } };
  await expect(api.getUserGameIds()).resolves.toEqual({ ids: [1] });
  expect(onTokensRefreshed).toHaveBeenCalledWith('nuevo', 'refresh-2');
  expect(onSessionExpired).not.toHaveBeenCalled();
});

test('refresh rechazado (401) cierra la sesión', async () => {
  refreshReply = { status: 401 };
  await expect(api.getUserGameIds()).rejects.toThrow();
  expect(onSessionExpired).toHaveBeenCalledTimes(1);
});

test('refresh con 429 o 5xx NO cierra la sesión', async () => {
  for (const status of [429, 503]) {
    refreshReply = { status };
    await expect(api.getUserGameIds()).rejects.toBeInstanceOf(NetworkError);
  }
  expect(onSessionExpired).not.toHaveBeenCalled();
});

test('varios 401 a la vez hacen un solo refresh', async () => {
  refreshReply = { status: 200, body: { token: 'nuevo', refreshToken: 'refresh-2' } };
  await Promise.all([api.getUserGameIds(), api.getFacets().catch(() => {}), api.getUserGameIds()]);
  expect(calls.filter(c => c.url.endsWith('/auth/refresh'))).toHaveLength(1);
});

test('logout manda el refresh token de este dispositivo', async () => {
  await api.logout();
  const call = calls.find(c => c.url.endsWith('/auth/logout'))!;
  expect(JSON.parse(String(call.init?.body))).toEqual({ refreshToken: 'refresh-1' });
});

test('exportUrl renueva el token antes de ponerlo en la URL', async () => {
  refreshReply = { status: 200, body: { token: 'nuevo', refreshToken: 'refresh-2' } };
  const url = await api.exportUrl({ status: 'OWNED' });
  expect(url).toContain('token=nuevo');
  expect(url).toContain('status=OWNED');
});
