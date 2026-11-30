/* global jest */
// Módulos nativos: en jest no hay JSI/Keychain, se reemplazan por versiones
// en memoria con la misma API que usa la app.
jest.mock('react-native-mmkv', () => {
  const stores = new Map();
  return {
    createMMKV: ({ id }) => {
      if (!stores.has(id)) {
        const data = new Map();
        stores.set(id, {
          getString: k => data.get(k),
          set: (k, v) => data.set(k, v),
          remove: k => data.delete(k),
          clearAll: () => data.clear(),
        });
      }
      return stores.get(id);
    },
  };
});

jest.mock('react-native-keychain', () => {
  let saved = false;
  return {
    ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x' },
    getGenericPassword: jest.fn(async () => saved),
    setGenericPassword: jest.fn(async (username, password) => {
      saved = { username, password };
      return true;
    }),
    resetGenericPassword: jest.fn(async () => {
      saved = false;
      return true;
    }),
  };
});

// Reanimated 4 / worklets traen sus propios mocks para jest.
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'));
