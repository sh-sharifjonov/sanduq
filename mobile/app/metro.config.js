const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const packages = path.resolve(__dirname, '../../packages');

// Общие TS-пакеты (ядро формата, синхронизация) — вне корня приложения.
config.watchFolders = [
  path.join(packages, 'core', 'src'),
  path.join(packages, 'sync', 'src'),
  path.resolve(__dirname, '../../test-vectors'),
];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
// Векторы совместимости встраиваются в самопроверку (.json уже в sourceExts).

module.exports = config;
