const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const core = path.resolve(__dirname, '../core');

// Ядро формата — общий TS-код вне корня приложения.
config.watchFolders = [core, path.resolve(__dirname, '../../test-vectors')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
// Векторы совместимости встраиваются в самопроверку (.json уже в sourceExts).

module.exports = config;
