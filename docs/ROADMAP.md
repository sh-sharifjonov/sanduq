# Roadmap

Работаем по порядку. Задача закрыта, когда: код + тесты + CI зелёный + документы актуальны.
Отмечай `[x]` в этом файле в том же коммите.

## M0 — Формат и ядро ✅
- [x] Спецификация формата v1 (`VAULT_FORMAT.md`)
- [x] `Sanduq.Core`: Argon2id + XChaCha20-Poly1305 через P/Invoke libsodium, `Vault`, `VaultData`, merge
- [x] 25 тестов ядра
- [x] `mobile/core/src/sanduq.ts` — та же логика на TS
- [x] Векторы совместимости C# ↔ TS + crosscheck

## M1 — Доработка ядра и CI
- [x] CI (`.github/workflows/ci.yml`) зелёный на GitHub (dotnet test с NuGet `libsodium`, npm test, crosscheck)
- [ ] `Vault.TryMergeFrom(json)` → `MergeOutcome` (без пароля, если kdf+key совпадают) — C# и TS, тесты (`ARCHITECTURE.md` §2)
- [ ] Генератор паролей (`SECURITY.md` §5) — C# и TS, тесты на распределение и гарантию наборов
- [ ] `VaultEntry.ToString()` / `PrintMembers` не выводит пароль и заметки
- [ ] Поиск: `VaultData.Search(query)` (регистронезависимо: title, username, url, tags) — C# и TS
- [ ] Векторы: добавить файл с паролем, сменённым через `ChangePassword`, и с пустым хранилищем

## M2 — Desktop: синхронизация (`Sanduq.Sync`)
- [ ] Проект `Sanduq.Sync` + `Sanduq.Sync.Tests`, интерфейсы из `ARCHITECTURE.md` §2
- [ ] `FileLocalVaultStore` (атомарная запись tmp → rename, `%LOCALAPPDATA%\Sanduq`)
- [ ] `SyncEngine` строго по `SYNC.md` + все 9 обязательных тестов на `FakeRemoteStorage`
- [ ] `GoogleDriveRemote` (Drive v3, appDataFolder) + обработка ошибок из `SYNC.md`
- [ ] `DpapiDataStore : IDataStore` для токена Google
- [ ] Консольная утилита `tools/Sanduq.Cli` (`login`, `init`, `list`, `add`, `sync`) — ручная проверка с реальным Drive до UI

## M3 — Desktop: UI (`Sanduq.App`, Avalonia)
- [ ] Каркас Avalonia 11 + CommunityToolkit.Mvvm + DI (`Microsoft.Extensions.Hosting`)
- [ ] Welcome / создание / unlock (Argon2 в фоне)
- [ ] Главное окно: теги, список, поиск, детали (`UI.md` §2)
- [ ] Редактор + генератор
- [ ] Копирование с очисткой буфера, toast
- [ ] Автоблокировка (idle, блокировка Windows), `Ctrl+L`
- [ ] Строка статуса синхронизации + все состояния
- [ ] Настройки: таймауты, тема, смена мастер-пароля, выход из Google, экспорт `.sanduq`
- [ ] Горячие клавиши
- [ ] Публикация: `dotnet publish` self-contained win-x64, single file

## M4 — Android: основа (`mobile/app`)
- [ ] Expo-приложение (TypeScript, Expo Router, dev build), подключение `../core` через metro `watchFolders`
- [ ] `react-native-libsodium`; на устройстве прогнать open/save векторов `test-vectors/` (dev-экран или jest + native)
- [ ] Замер Argon2id 64 MiB на реальном телефоне (цель < 1,5 с)
- [ ] Локальное хранилище (`expo-file-system`), создание / unlock
- [ ] Список, поиск, теги, просмотр, редактор, генератор (`UI.md` §3)

## M5 — Android: синхронизация
- [ ] Google Sign-In, scope `drive.appdata`, обновление токена
- [ ] `GoogleDriveRemote.ts` (fetch, multipart)
- [ ] `SyncEngine.ts` — порт C# 1:1, те же 9 тестов (jest, fake remote)
- [ ] Триггеры синка: unlock, сохранение (debounce), foreground, таймер, pull-to-refresh
- [ ] Проверка end-to-end: правка на Desktop → видна на Android и наоборот

## M6 — Android: безопасность
- [ ] Автоблокировка по `AppState`, `FLAG_SECURE` (`expo-screen-capture`)
- [ ] Буфер обмена с очисткой и флагом sensitive
- [ ] Биометрическая разблокировка (`expo-secure-store` + `expo-local-authentication`), правила сброса из `SECURITY.md` §4
- [ ] Release-сборка, подпись, SHA-1 release-ключа в Google Cloud

## M7 — v1.0
- [ ] Импорт CSV (Chrome, KeePassXC, Bitwarden) — Desktop
- [ ] Экспорт CSV с подтверждением мастер-паролем
- [ ] Восстановление из ревизии Drive (список ревизий, открыть, слить)
- [ ] Ручной QA по чек-листу `SECURITY.md` §8, README для пользователя

## Позже (v1.1+)
- Android Autofill Service (нативный модуль)
- TOTP (2FA-коды) в записях — потребует `schema: 2`
- Корзина (мягкое удаление с восстановлением 30 дней)
- Passphrase-генератор, «аварийный набор»
- Windows Hello для разблокировки Desktop
- Расширение для браузера
