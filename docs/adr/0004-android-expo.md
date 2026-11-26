# ADR 0004 — Android на Expo (React Native), dev build

**Статус:** принято · 2026-11-26

## Решение
Expo (актуальный SDK) + Expo Router + TypeScript, сборка через `expo-dev-client` / EAS или локальный prebuild.
Ядро формата — `mobile/core` (чистый TS без зависимостей от React), подключается через metro `watchFolders`.
Библиотеки: `react-native-libsodium`, `@react-native-google-signin/google-signin`, `expo-file-system`,
`expo-secure-store`, `expo-local-authentication`, `expo-clipboard`, `expo-screen-capture`, `zustand`.

## Последствия
Expo Go не используется. iOS в будущем получается почти бесплатно (тот же код), но не входит в v1.
