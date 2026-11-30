const release = (tag: string) => ({
  ok: true,
  json: async () => ({
    tag_name: tag,
    assets: [{ name: `gamevault-${tag}.apk`, browser_download_url: `https://x/${tag}.apk` }],
  }),
});

// Cada prueba carga el módulo con otra APP_VERSION; Alert se espía sobre la
// misma instancia de react-native que usa ese módulo recargado.
let Alert: { alert: jest.Mock };
function load(version: string | null) {
  jest.resetModules();
  jest.doMock('../src/appVersion', () => ({ APP_VERSION: version }));
  Alert = require('react-native').Alert;
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  return require('../src/services/updates') as typeof import('../src/services/updates');
}

test('avisa cuando la última release es otra versión', async () => {
  globalThis.fetch = jest.fn(async () => release('v1.1.0')) as never;
  await load('1.0.0').checkForUpdate();
  expect(Alert.alert).toHaveBeenCalledWith(
    '¡Nueva versión de GameVault!',
    'v1.1.0 está lista para instalar.',
    expect.any(Array),
  );
});

test('no avisa si ya tiene la última versión', async () => {
  globalThis.fetch = jest.fn(async () => release('v1.0.0')) as never;
  await load('1.0.0').checkForUpdate();
  expect(Alert.alert).not.toHaveBeenCalled();
});

test('en desarrollo (sin versión) ni siquiera consulta GitHub', async () => {
  globalThis.fetch = jest.fn() as never;
  await load(null).checkForUpdate();
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

test('sin red falla en silencio', async () => {
  globalThis.fetch = jest.fn(async () => {
    throw new Error('offline');
  }) as never;
  await expect(load('1.0.0').checkForUpdate()).resolves.toBeUndefined();
  expect(Alert.alert).not.toHaveBeenCalled();
});
