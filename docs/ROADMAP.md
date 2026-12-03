# Roadmap

Платформы: **Windows, macOS, Linux** (Desktop, Avalonia) и **Android, iOS** (Mobile, Expo) — `adr/0005-platforms.md`.

Работаем по порядку. Задача закрыта, когда: код + тесты + CI зелёный (на всех ОС матрицы) + документы актуальны.
Отмечай `[x]` в этом файле в том же коммите.

## M0 — Формат и ядро ✅
- [x] Спецификация формата v1 (`VAULT_FORMAT.md`)
- [x] `Sanduq.Core`: Argon2id + XChaCha20-Poly1305 через P/Invoke libsodium, `Vault`, `VaultData`, merge
- [x] 25 тестов ядра
- [x] `mobile/core/src/sanduq.ts` — та же логика на TS
- [x] Векторы совместимости C# ↔ TS + crosscheck

## M1 — Доработка ядра и CI
- [x] CI (`.github/workflows/ci.yml`) зелёный на GitHub
- [x] CI-матрица: тесты ядра на `windows-latest`, `ubuntu-latest`, `macos-latest` зелёные
- [x] **Папки и теги** (ADR 0006, `VAULT_FORMAT.md` §4.1, §5.2, API — `ARCHITECTURE.md` §2):
  `VaultFolder`, `folderId` в записи, операции с папками, `FolderResolver`, нормализация тегов,
  merge папок — C# и TS; векторы: дерево, висячая ссылка, цикл, удалённая папка с содержимым;
  тесты на каждое правило §4.1. После — снять «Статус папок» в шапке `VAULT_FORMAT.md`
- [x] `Vault.TryMergeFrom(json)` → `MergeOutcome` (без пароля, если kdf+key совпадают) — C# и TS, тесты (`ARCHITECTURE.md` §2)
- [x] Генератор паролей (`SECURITY.md` §5) — C# и TS, тесты на распределение и гарантию наборов
- [x] `VaultEntry.ToString()` / `PrintMembers` не выводит пароль и заметки
- [x] Поиск: `VaultData.Search(query)` (регистронезависимо: title, username, url, tags) — C# и TS
- [x] Векторы: добавить файл с паролем, сменённым через `ChangePassword`, и с пустым хранилищем

## M2 — Desktop: платформа и синхронизация
- [x] `Sanduq.Platform` + `Sanduq.Platform.Tests`: интерфейсы из `ARCHITECTURE.md` §2.2, `PlatformServices.Create()`
- [x] `IAppPaths` для Windows / macOS / Linux (XDG), права `0700`/`0600` на Unix
- [x] `ISecretStore`: DPAPI (Windows), Keychain (macOS), Secret Service (Linux), запасной вариант на vault key
- [x] Проект `Sanduq.Sync` + `Sanduq.Sync.Tests`, интерфейсы из `ARCHITECTURE.md` §2
- [x] `FileLocalVaultStore` (атомарная запись tmp → rename; на всех трёх ОС)
- [x] `SyncEngine` строго по `SYNC.md` + все 9 обязательных тестов на `FakeRemoteStorage`
- [x] `GoogleDriveRemote` (Drive v3, appDataFolder) + обработка ошибок из `SYNC.md`
- [x] `SecretStoreDataStore : IDataStore` для токена Google поверх `ISecretStore`
- [ ] Консольная утилита `tools/Sanduq.Cli` (`login`, `init`, `list`, `add`, `sync`) — ручная проверка с реальным Drive на Windows, macOS и Linux
  - код и автотесты готовы; осталась ручная проверка по `desktop/tools/Sanduq.Cli/README.md`

## M3 — Desktop: UI (`Sanduq.App`, Avalonia)
- [x] Каркас Avalonia 11 + CommunityToolkit.Mvvm + DI (`Microsoft.Extensions.Hosting`)
- [x] Welcome / создание / unlock (Argon2 в фоне)
- [x] Главное окно: дерево папок, теги, список, поиск, детали (`UI.md` §2)
- [x] Папки: создание, переименование, drag & drop, «Переместить в…», удаление с подтверждением
- [x] Редактор + генератор
- [x] `ISecureClipboard` (маркеры для Windows / macOS / KDE) + очистка, toast
- [x] Автоблокировка: общий таймер бездействия + `ISessionLockMonitor` для трёх ОС, `Ctrl/Cmd+L`
- [x] Строка статуса синхронизации + все состояния
- [x] Настройки: таймауты, тема, смена мастер-пароля, выход из Google, экспорт `.sanduq`, блок «что поддерживается на этом устройстве»
- [x] Горячие клавиши: `Ctrl` на Windows/Linux, `Cmd` на macOS; меню приложения на macOS (`NativeMenu`), включая `Cmd+G` и «Выход»
- [x] Клавиатура таблицы (`UI.md` §2): `Del` / `Enter` / `F2`, type-to-search, CanExecute команд выделения, копирование при мультивыборе, плитки-буквы в строках

## M4 — Mobile: основа (`mobile/app`, Android + iOS)
- [x] Expo-приложение (TypeScript, Expo Router, dev build), подключение `../core` через metro `watchFolders`
- [ ] `react-native-libsodium`; на устройстве прогнать open/save векторов `test-vectors/` — Android и iOS
  - Android: самопроверка OK (2026-12-01); осталось iOS
- [ ] Замер Argon2id 64 MiB на реальных телефонах (цель < 1,5 с; если медленнее — ADR о параметрах)
  - Android: 129 мс (2026-12-01); осталось iOS
- [x] Локальное хранилище (`expo-file-system`), создание / unlock
- [x] Навигация по папкам, список, поиск, теги, просмотр, редактор (с выбором папки), генератор (`UI.md` §3)
- [x] CI: сборка Android
  - job `android-build` (`expo prebuild` + `gradlew assembleDebug`)

## M5 — Mobile: синхронизация
- [ ] Google Sign-In: Android-клиент и iOS-клиент (`REVERSED_CLIENT_ID`), scope `drive.appdata`, обновление токена
  - Android: клиент создан, вход и обновление токена работают на устройстве (2026-12-01); осталось iOS
- [x] `GoogleDriveRemote.ts` (fetch, multipart)
- [x] `SyncEngine.ts` — порт C# 1:1, те же 9 тестов (jest, fake remote)
- [x] Триггеры синка: unlock, сохранение (debounce), foreground, таймер, pull-to-refresh
- [ ] End-to-end: правка на любом из 5 клиентов видна на остальных
  - Linux ↔ Android: правки видны в обе стороны, общий файл в Drive (2026-12-01)

## M6 — Mobile: безопасность
- [x] Автоблокировка по `AppState`
- [x] Android: `FLAG_SECURE`; iOS: оверлей при `inactive`
- [x] Буфер обмена: Android `IS_SENSITIVE`, iOS `localOnly` + `expirationDate` (при необходимости — Expo-модуль)
- [x] Биометрия (`expo-secure-store` + `expo-local-authentication`), `NSFaceIDUsageDescription`, правила сброса из `SECURITY.md` §4
- [ ] Release-сборки: Android (подпись, SHA-1 release в Google Cloud), iOS (EAS, bundle ID, TestFlight)

## M6.5 — UX 2.0 (редизайн по макетам, `UI.md` §2–3)
Макеты: холст «Sanduq — дизайн интерфейса». Палитра и иконка — `UI.md` §1.
- [x] Тема по токенам бренда — **индиго** (`UI.md` §1, заменяет бирюзово-мятную палитру): Desktop (ресурсы Avalonia) и Mobile (theme-объект), светлая/тёмная/системная
- [x] Иконка приложения из `assets/brand/` (индиго, минималистичный сундук) → `.ico`, `.icns`, Linux PNG, Android adaptive, iOS; иконка трея — `sanduq-glyph-white/black.svg`
- [x] Desktop: меню (на macOS — `NativeMenu`) и панель инструментов с подсказками и горячими клавишами
- [x] Desktop: таблица записей — колонки, сортировка, настройка колонок, чередование строк, множественный выбор, контекстное меню
- [x] Desktop: панель просмотра снизу с вкладками «Общие» / «Сведения», регулируемый разделитель, скрытие через «Вид»
- [x] Desktop: диалог записи (создание/правка) со встроенным генератором; генератор `Ctrl+G` отдельным окном
- [x] Desktop: строка статуса — синхронизация, сообщения о копировании, число записей, аккаунт, таймер автоблокировки
- [x] Mobile: главная — недавние, чипы папок (фильтр), список A–Z, копирование пароля одним касанием, поиск и «+» внизу; убрать нижнюю панель разделов
- [x] Mobile: карточка записи как bottom sheet (копировать пароль / логин / открыть сайт, касание поля = копирование)
- [x] Mobile: создание записи с автогенерацией пароля и настройками генератора в форме
- [x] Mobile: недавние записи — хранить локально (только id, не данные) в настройках приложения
- [x] Аудит UI по `UI.md`: Mobile — Е/Ё-разделы, избранное, чипы темы, «Ввод мастер-пароль», «Сайт», тексты Drive;
  Desktop — `Del`/`Enter`/type-to-search/`F2`, CanExecute, мультивыбор-копирование, `Cmd+G` в NativeMenu, «Выход», плитки-буквы

## M7 — Импорт, экспорт, восстановление
- [ ] Импорт CSV (Chrome, KeePassXC, Bitwarden) — Desktop; папки/группы из CSV → папки Sanduq
- [ ] Экспорт CSV с подтверждением мастер-паролем
- [ ] Восстановление из ревизии Drive (список ревизий, открыть, слить)

## M8 — Сборки Desktop
- [ ] Windows: `win-x64`, `win-arm64` self-contained single-file, zip
- [ ] macOS: `osx-arm64`, `osx-x64` → `Sanduq.app`, `codesign` + нотаризация, `.dmg`
- [ ] Linux: `linux-x64`, `linux-arm64` → AppImage + `.desktop`-файл
- [ ] GitHub Actions: workflow `release` по тегу `v*` собирает все артефакты Desktop и Android APK

## M9 — v1.0
- [ ] Ручной QA по чек-листу `SECURITY.md` §8 на всех пяти платформах
- [ ] README для пользователя: установка на каждой платформе, первичная настройка

## Позже (v1.1+)
- Автозаполнение: Android Autofill Service, iOS Credential Provider Extension
- Windows Hello / Touch ID на Desktop
- TOTP (2FA-коды) в записях — потребует `schema: 2`
- Корзина (мягкое удаление с восстановлением 30 дней)
- Passphrase-генератор, «аварийный набор»
- Расширение для браузера
