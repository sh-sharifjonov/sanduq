module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // не '<rootDir>/…': на Windows jest не находит тесты, если в пути есть папка с точкой (.claude/worktrees)
  testMatch: ['**/test/**/*.test.ts'],
  testTimeout: 60000,
};
