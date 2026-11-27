module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/__tests__/**/*.test.{ts,tsx}'],
  testTimeout: 60000,
  // ядро лежит вне mobile/app: его зависимости (babel runtime и т.п.) ищем в node_modules приложения
  modulePaths: ['<rootDir>/node_modules'],
};
