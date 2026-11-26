# ADR 0001 — libsodium на обеих платформах

**Статус:** принято · 2026-11-26

## Контекст
Файл, созданный на Android (JS), должен открываться на Desktop (C#) и наоборот. Разные реализации
Argon2/AES в разных библиотеках — источник тонких несовместимостей (parallelism, кодировки, nonce).

## Решение
- KDF: `crypto_pwhash` Argon2id13 (ops=3, mem=64 MiB, parallelism=1 — фиксирован libsodium).
- AEAD: `crypto_aead_xchacha20poly1305_ietf` (24-байтный nonce — безопасно случайный).
- C#: собственный минимальный P/Invoke (4 функции) + NuGet-пакет `libsodium` с нативными бинарниками.
  Обёртка Sodium.Core не используется — меньше зависимостей, полный контроль над вызовами.
- JS: `react-native-libsodium` (Android), `libsodium-wrappers-sumo` (Node, тесты).

## Последствия
- Совместимость гарантируется одной и той же C-библиотекой и векторами `test-vectors/`.
- На Android нужен dev build (нативный модуль), Expo Go не подходит.
