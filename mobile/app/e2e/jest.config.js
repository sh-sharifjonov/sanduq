// Межклиентские e2e «веб ↔ Android» (docs/SYNC.md, «Тесты»): отдельный прогон, `npm test` их не запускает.
// Пресет Android: берутся *.android.ts, как в приложении.
process.env.EXPO_NO_TELEMETRY = '1';   // инструменты Expo при запуске: сеть этому прогону не нужна

module.exports = {
  rootDir: '..',
  preset: 'jest-expo/android',
  testMatch: ['<rootDir>/e2e/**/*.e2e.ts'],
  modulePaths: ['<rootDir>/node_modules'],
  globalSetup: '<rootDir>/e2e/buildWeb.js',
  globalTeardown: '<rootDir>/e2e/removeWeb.js',
  setupFiles: ['<rootDir>/e2e/nativeMocks.ts'],
  testTimeout: 120000,
};
