import ReactTestRenderer from 'react-test-renderer';
import { useLibrary } from '../src/hooks/useGames';
import * as api from '../src/services/api';
import { NetworkError } from '../src/services/api';
import {
  clearUserCache,
  getPendingMutationCount,
} from '../src/services/mutationQueue';
import type { UserGame } from '../src/types';

jest.mock('../src/services/api', () => {
  const actual = jest.requireActual('../src/services/api');
  return {
    ...actual,
    getLibrary: jest.fn(),
    getFacets: jest.fn(async () => ({ platforms: [], genres: [] })),
    updateStatus: jest.fn(),
  };
});
const mockedApi = api as jest.Mocked<typeof api>;

const game = (gameId: string, title: string): UserGame =>
  ({
    id: `ug-${gameId}`,
    gameId,
    status: 'OWNED',
    priority: null,
    rating: null,
    notes: null,
    hoursPlayed: 10,
    startedAt: null,
    completedAt: null,
    createdAt: '',
    updatedAt: '',
    game: { id: gameId, title } as UserGame['game'],
  }) as UserGame;

function renderHook() {
  const ref: { current: ReturnType<typeof useLibrary> | null } = { current: null };
  function Probe() {
    ref.current = useLibrary();
    return null;
  }
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe />);
  });
  return ref as { current: ReturnType<typeof useLibrary> };
}

beforeEach(() => {
  clearUserCache();
  jest.clearAllMocks();
});

test('si dos cargas se cruzan, gana la del último filtro', async () => {
  const lib = renderHook();
  let resolveFirst!: (v: unknown) => void;
  mockedApi.getLibrary
    .mockImplementationOnce(() => new Promise(r => (resolveFirst = r)) as never)
    .mockResolvedValueOnce({ games: [game('2', 'Completado')], total: 1, page: 1, limit: 50 });

  let first!: Promise<void>;
  await ReactTestRenderer.act(async () => {
    first = lib.current.fetchLibrary(true); // filtro "Jugando"
  });
  await ReactTestRenderer.act(async () => {
    await lib.current.fetchLibrary(true); // filtro "Completado" (antes se descartaba)
  });
  await ReactTestRenderer.act(async () => {
    resolveFirst({ games: [game('1', 'Jugando')], total: 1, page: 1, limit: 50 });
    await first;
  });

  expect(mockedApi.getLibrary).toHaveBeenCalledTimes(2);
  expect(lib.current.games.map(g => g.game.title)).toEqual(['Completado']);
});

test('sin red, cambiar estado se encola y se ve en la lista local', async () => {
  mockedApi.getLibrary.mockResolvedValue({ games: [game('1', 'Hades')], total: 1, page: 1, limit: 50 });
  mockedApi.updateStatus.mockRejectedValue(new NetworkError('offline'));
  const lib = renderHook();
  await ReactTestRenderer.act(async () => {
    await lib.current.fetchLibrary(true);
  });

  await ReactTestRenderer.act(async () => {
    await lib.current.changeStatus('1', 'COMPLETED');
  });

  expect(getPendingMutationCount()).toBe(1);
  expect(lib.current.pendingMutationCount).toBe(1);
  expect(lib.current.games[0]).toMatchObject({ status: 'COMPLETED', hoursPlayed: 10 });
});

test('un error del servidor (no de red) se propaga y no se encola', async () => {
  mockedApi.updateStatus.mockRejectedValue(new Error('No encontrado'));
  const lib = renderHook();
  await expect(lib.current.changeStatus('1', 'COMPLETED')).rejects.toThrow('No encontrado');
  expect(getPendingMutationCount()).toBe(0);
});
