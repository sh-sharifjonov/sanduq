# ADR 0004 — Mobile (Android и iOS) на Expo (React Native), dev build

**Статус:** принято · 2026-11-26

## Решение
Expo (актуальный SDK) + Expo Router + TypeScript, сборка через `expo-dev-client` / EAS или локальный prebuild.
Ядро формата — `mobile/core` (с 2026-12 — `packages/core`) (чистый TS без зависимостей от React), подключается через metro `watchFolders`.
Библиотеки: `react-native-libsodium`, `@react-native-google-signin/google-signin`, `expo-file-system`,
`expo-secure-store`, `expo-local-authentication`, `expo-clipboard`, `expo-screen-capture`, `zustand`.

## Последствия
Expo Go не используется. Android и iOS — один код; платформенные различия — в `src/services/*.android.ts` / `*.ios.ts`
(см. `ARCHITECTURE.md` §3.2). iOS-сборки — через EAS Build (Mac не обязателен), нужен Apple Developer Program.
