module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: ['<rootDir>/jest.setup.js'],
  // pnpm guarda todo bajo node_modules/.pnpm/...; sin permitir `.pnpm` el
  // patrón por defecto ignora también los paquetes RN que sí hay que transformar.
  transformIgnorePatterns: [
    'node_modules/(?!(\\.pnpm|(jest-)?react-native|@react-native(-community)?|@react-navigation|react-native-.*)/)',
  ],
};
