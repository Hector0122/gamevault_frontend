import ReactTestRenderer from 'react-test-renderer';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import {
  enqueueMutation,
  getPendingMutationCount,
} from '../src/services/mutationQueue';

test('cerrar sesión borra la caché y los cambios pendientes del usuario', async () => {
  globalThis.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })) as never;
  enqueueMutation({ type: 'status', gameId: 'g1', status: 'OWNED' });
  expect(getPendingMutationCount()).toBe(1);

  let auth!: ReturnType<typeof useAuth>;
  function Probe() {
    auth = useAuth();
    return null;
  }
  await ReactTestRenderer.act(async () => {
    ReactTestRenderer.create(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
  });
  await ReactTestRenderer.act(async () => {
    await auth.logout();
  });

  expect(getPendingMutationCount()).toBe(0);
});
