// Безопасные отступы в тестах: официальный мок библиотеки (нулевые отступы, провайдер не нужен).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
