# Roadmap

Цель: бесплатная альтернатива Bitwarden, хранилище — Google Drive пользователя, без backend.
**С 2026-12-09 — TypeScript везде, первым веб-хранилище** (`adr/0007-typescript-everywhere-web-first.md`).
Порядок: T0 → W1 (веб) → D1 (Windows) → A1 (Android) → L1 (Linux, macOS) → F2 (формат v2) → I1 (iOS) → R1 (v1.0).
M0–M6.5 — история (C#-desktop на Avalonia и Expo-mobile работают); их незакрытые пункты перенесены в новые этапы.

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
- [x] Консольная утилита `tools/Sanduq.Cli` — код и автотесты; ручная проверка **отменена** (ADR 0007: C# уходит)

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
- [x] `react-native-libsodium`; самопроверка векторов на устройстве — Android OK (2026-12-01); iOS → I1
- [x] Замер Argon2id 64 MiB — Android 129 мс (2026-12-01); iOS → I1
- [x] Локальное хранилище (`expo-file-system`), создание / unlock
- [x] Навигация по папкам, список, поиск, теги, просмотр, редактор (с выбором папки), генератор (`UI.md` §3)
- [x] CI: сборка Android
  - job `android-build` (`expo prebuild` + `gradlew assembleDebug`)

## M5 — Mobile: синхронизация
- [x] Google Sign-In Android: вход и обновление токена на устройстве (2026-12-01); iOS-клиент → I1
- [x] `GoogleDriveRemote.ts` (fetch, multipart)
- [x] `SyncEngine.ts` — порт C# 1:1, те же 9 тестов (jest, fake remote)
- [x] Триггеры синка: unlock, сохранение (debounce), foreground, таймер, pull-to-refresh
- [x] End-to-end Linux ↔ Android: правки видны в обе стороны (2026-12-01); все клиенты → R1

## M6 — Mobile: безопасность
- [x] Автоблокировка по `AppState`
- [x] Android: `FLAG_SECURE`; iOS: оверлей при `inactive`
- [x] Буфер обмена: Android `IS_SENSITIVE`, iOS `localOnly` + `expirationDate` (при необходимости — Expo-модуль)
- [x] Биометрия (`expo-secure-store` + `expo-local-authentication`), `NSFaceIDUsageDescription`, правила сброса из `SECURITY.md` §4
- Release-сборки → A1 (Android) и I1 (iOS)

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
- [x] **Новый логотип** (сундук с навесным замком, светлый и тёмный — `assets/brand/`, холст «Логотип»):
  пересобрать `.ico`/`.icns`/Linux PNG/трей/`mobile/app/assets/*` из `sanduq-icon-light/-fullbleed/-glyph-*`,
  iOS dark icon из `sanduq-icon-fullbleed-dark.svg`; обновить знак в UI (`mobile/app/src/ui/Brand.tsx`, Desktop)
  - **Sanduq 2.0 (владелец, 2026-12-11; `docs/design/2.0`, UI.md §1): web + Electron переведены — изумрудная палитра, Inter/JetBrains Mono (самохост), новая иконка A (`sanduq-icon-v2.svg`, PNG 16–512, favicon, знак в UI).** Осталось: mobile, C#-desktop, `.ico`/`.icns`, трей
  - Electron сделано: `icon` в `electron-builder.config.mjs` (`sanduq-512.png` → .ico exe/установщика) и `BrowserWindow.icon` в dev; не сделано: знак в UI веба (`favicon.svg`), трей
  - 2026-12-22: знак 3.1 (`docs/design/3.1`) — Windows/macOS/Linux, трей, favicon, Android (adaptive, monochrome), iOS, заставка, знак в UI
  - 2026-12-30: знак 4.0 «Две половины» вместо 3.1 на всех платформах (`assets/brand/sanduq-icon-4.svg`)
  - закрыто 2026-12-14: web, Electron (`.ico`) и mobile (`icon`/`adaptive-icon`, PR #51) на иконке v2. Перенесено: `.icns` и Linux PNG — в L1, iOS dark icon — в I1; трея нет (`UI.md` §5.12); C#-desktop не переделываем (уходит в L1)
- [ ] **Sanduq 3.0 — Mobile по раскладке макета** (`docs/design/3.0/screens`, `UI.md` §3): токены уже 3.0;
  [x] все экраны mobile (главная, запись, редактор, вход и восстановление, «Ещё», папки, листы диалогов);
  [x] слои в одном окне по образцу diram-mobile (`src/ui/motion.tsx`): листы со смахиванием, страницы, диалоги, тост; карточка
  записи, редактор и выбор папки — слои вместо formSheet/modal; панель над безопасной зоной;
  [ ] проверить на устройстве Android и на симуляторе iOS (жесты листа, клавиатура в листах и диалогах, VoiceOver/TalkBack под слоем)
- [ ] ~~Desktop в духе KeePass 2~~ — перенесено в W1 «Главный экран в стиле KeePass 2»: C#-desktop заменяется TS-desktop на UI веба (ADR 0007), в `Sanduq.App` не переделываем

## T0 — Общие TS-пакеты (ADR 0007)
- [x] `mobile/core` → `packages/core` без изменения кода; metro, CI и импорты — на новый путь
- [x] npm workspaces для `packages/*` и `web/` (`mobile/app` остаётся отдельным) — принято владельцем 2026-12-10, сделать до кода веба на пакетах (W1)
- [x] `packages/sync`: `SyncEngine.ts`, `GoogleDriveRemote.ts`, `syncTypes.ts` из `mobile/app/src/sync` (без React/Expo/DOM);
  те же 9 тестов на fake remote; `mobile/app` импортирует пакет относительным путём (`../../../../packages/sync/src/…`)
- [x] `test-vectors/` — эталонные файлы: TS проверяет их без генерации C#-ом (crosscheck C# ↔ TS остаётся, пока жив `desktop/`)

## W1 — Веб-хранилище (`web/`, как vault.bitwarden.com)
- [x] Каркас Vite + React + TS; CSP и заголовки по ADR 0007 в `web/public/_headers`, никаких сторонних скриптов; CI: typecheck, тесты, сборка
- [x] Cloudflare Pages: проект на бесплатном адресе `*.pages.dev` — `https://sanduq.pages.dev` (2026-12-15, заголовки проверены) (решение владельца 2026-12-15: свой домен не обязателен;
  GitHub Pages отклонён — нет своих заголовков, `frame-ancestors` не задать, общий origin `<user>.github.io`), HSTS
  (зона `.dev` целиком в HSTS preload); аналитика и скрипты Cloudflare выключены. Свой домен — по желанию и лучше сразу:
  смена адреса = новый origin (повторный вход Google, локальная копия в браузере не переезжает, правка origins в OAuth)
- [x] Google OAuth: свой popup-поток без gsi-скрипта (клиент «Web application» в том же проекте); тихого обновления нет — popup по клику (`web/src/google/`, `docs/GOOGLE_SETUP.md` §3a); живой тест — после создания клиента владельцем
- [x] Создание и открытие хранилища из Drive; Argon2 в Web Worker (UI не замирает)
- [x] Главный экран: папки, теги, список, поиск, просмотр, редактор, генератор (`UI.md`)
  - просмотр — PR #18; редактор, генератор, удаление — следующий PR. Хвост: создание, переименование и удаление папок в UI
- [x] **Главный экран в стиле KeePass 2 (`UI.md` §5.5) — переделка** (решение владельца 2026-12-10: классический KeePass 2, не KeePassXC; та же раскладка в Electron):
  - [x] строка меню внутри страницы: Файл · Группа · Запись · Поиск · Вид · Сервис · Справка (`menubar` ARIA, клавиатура, `Alt+M`)
  - [x] панель инструментов: «Добавить запись» (шаблоны были, удалены 2026-12-14), порядок кнопок как в `UI.md` §5.5, «Быстрый поиск» справа
  - [x] таблица: сетка, колонки Пароль (`••••••••`) и «Заметки», «Вид → Колонки» (флажки, запоминаются локально), двойной клик по Логин/Пароль/URL копирует, контекстное меню строки
  - [x] панель сведений под таблицей сплошным текстом, кликабельные логин и пароль, разделитель высоты, скрытие в «Вид»
  - [x] строка статуса «Выбрано N из M · Готово» + синхронизация и автоблокировка справа
  - [x] клавиши из `UI.md` §5.10 (`Alt+N`, `Alt+R`, `Alt+K`, `Alt+Shift+N`, `Ctrl+Shift+U`, `Ctrl+A`…); < 768 px остаётся моделью Mobile (§5.5)
  - сделано в PR «feat/w1-web-keepass-main» (≥ 768 px): меню Файл/Правка/Вид/Сервис (только рабочие пункты), панель инструментов, таблица с сортировкой, панель сведений 150 px (скрывается в «Вид», запоминается), строка статуса, `Del` с подтверждением. «Избранное» не делали (решение владельца), добавлено в redesign 3.0 (локально, только id)
  - сделано в PR «feat/w1-web-keepass-tails» (≥ 768 px): меню Группа (создать, изменить, удалить; `F2`, `Alt+Shift+N`), Поиск, Справка (горячие клавиши, о программе), «Добавить запись ▼» с шаблонами (Логин, Wi-Fi, Банковская карта, Заметка — полями формата v1), «Вид → Колонки», двойной клик и контекстное меню строки (`Shift+F10`), разделитель высоты панели, `role=tree` у групп, `Alt+R`, `Alt+M`, `Ctrl+Shift+U`. Мультивыбор, `Alt+K`, «Переместить в…», сворачивание групп, «По тегу…» и «Недавно изменённые» — PR «feat/w1-keepass-tails-2». Хвост: клавиши проверить в Chrome, Firefox, Safari, Edge
- [x] Синхронизация через `packages/sync` (открытие, сохранение, фокус вкладки, таймер); зашифрованная копия в IndexedDB
  - сделано в PR «feat/w1-web-sync-dialogs»: диалоги `needsPassword` (`mergeWithPassword`), `remoteMissing` (`recreateRemote`), `differentVault` («Открыть хранилище из Drive» через `openRemote`, с подтверждением и советом сделать экспорт). Кнопка «Заменить файл в Drive моим» при `differentVault` — сделано в PR «feat/sync-overwrite-remote» (`SyncEngine.overwriteRemote`, веб). Такая же кнопка в mobile — сделано в PR «feat/m-sync-overwrite» (`remoteChanged` → обычный синк; подсказка про корзину Drive при `remoteMissing`, ADR 0009); на устройстве не проверялось
  - «Выбрать прошлую версию» — сделано в «feat/drive-revisions»; хвост: адаптер IndexedDB в живом браузере не запускался (в jsdom его нет), логика хранилища проверена на in-memory fake
- [x] Автоблокировка (бездействие, скрытие вкладки), буфер с очисткой, «что поддерживается»
  - сделано в PR «feat/w1-web-sync-dialogs»: блокировка во всех вкладках (`BroadcastChannel` `sanduq-lock`, сообщение без данных); при блокировке с несохранённой записью на экране разблокировки — «правки не сохранены»
  - хвост: тост «заблокируется через 30 с» при открытом редакторе, остальные разделы настроек (W9)
- [x] Импорт CSV (Chrome, KeePassXC, Bitwarden; группы → папки), экспорт CSV с подтверждением мастер-паролем, экспорт `.sanduq`
  - хвост: Bitwarden `fields`/`totp` не переносятся (карты и личности попадают как записи с названием и заметками); пункты в Настройках — вместе с W9; в живом браузере не запускалось
- [x] `SECURITY.md`: веб в модели угроз (доставка кода), раздел про браузер
- [x] Веб — база только через Drive (решение владельца 2026-12-11): без постоянной копии в браузере; зашифрованные неотправленные правки временно в IndexedDB и удаляются после загрузки (`discardLocalIfClean`); оффлайн — только Electron и мобильное (`SYNC.md`, `UI.md` §5.4)
- [x] Хэш сборки в релизе: `release.yml` собирает `web/` из тега, публикует манифест `web-SHA256SUMS.txt` и хэш; его же показывает «О программе»; сверка сайта — `web/scripts/verify-site.mjs` (`web/README.md`)
- [ ] Деплой по тегу — настройка владельца в Cloudflare Pages (`web/README.md`, «Деплой только по релизу»)
- [x] Автоматический e2e веб ↔ Android на общем фейковом Drive (`mobile/app/e2e`, `npm run test:e2e`, `SYNC.md` «Тесты»): сборка веба в Chromium и сборка синка Android-приложения без экранов; телефон и настоящий Google — ручная проверка в R1
- [x] ADR 0009: синхронизация в видимый файл Drive (`drive.file`) — эксперимент владельца 2026-12-11: доступ на проект; принят
- [x] Видимый файл Drive по ADR 0009: `GoogleDriveRemote` (папка `Sanduq`, `appProperties`), scope `drive.file` на web, Electron, Android; документы и правило scope в `CLAUDE.md`

## D1 — Desktop на TS: Windows
- [x] Electron-каркас по ADR 0007: UI веба из ASAR (`app://`), `contextIsolation`/`sandbox`, узкий IPC, запрет навигации, Fuses, без автообновления
  - [x] `electron/`: `app://` из `web/dist`, жёсткое окно, узкий preload, запреты навигации/окон/разрешений, скрипт Fuses, тесты, CI
  - [x] Упаковка в ASAR (electron-builder, NSIS) и Fuses через `electronFuses`; без автообновления
  - [x] Вход Google в Electron (Desktop-клиент, loopback + PKCE, `GOOGLE_SETUP.md` §4a):
    - [x] платформонезависимый модуль `packages/sync/src/GoogleInstalledAuth.ts` + тесты
    - [x] loopback-сервер, `shell.openExternal`, `RefreshTokenStore` на `safeStorage`, IPC access token (`electron/src/googleSignIn.ts`, `loopback.ts`, `refreshTokenStore.ts`); веб берёт `window.sanduqDesktop.auth` вместо popup (`web/src/google/desktopAuth.ts`); сборка `electron` теперь через esbuild (бандл включает `packages/sync`)
      - [x] хвост (PR #35): показать в UI предупреждение «вход придётся повторять» при `DesktopAuth.persistent === false`; выход (`auth.signOut`) в настройках; в живом Electron не запускалось
    - [x] живой тест 2026-12-14 (результаты — `GOOGLE_SETUP.md` §4a): вход, refresh-токен, повторный старт без входа — ок; предупреждение о неверифицированном приложении есть (→ R1)
    - [ ] после 2026-12-21: вход ещё жив или просит повторный вход (Testing — 7 дней); файл из веба/Android виден Desktop-клиенту
- [x] Desktop offline-first: старт без файла — «Создать» / «Открыть файл…» / «Взять из Google Drive» (с подтверждением), локальное хранилище открывается без Google, Google подключается позже (PR «feat/d1-offline-start»; живой запуск Windows 11 2026-12-14: «Создать хранилище» → главное окно без Google, разблокировка после перезапуска — ок; «Открыть файл…» и «Взять из Google Drive» вживую не проверялись)
- [x] Локальная база — файл `.sanduq` на диске (путь у main, атомарная запись, «Открыть файл…»/«Сохранить как…», разовая миграция из IndexedDB); вживую 2026-12-14: файл создаётся и перечитывается; «Сохранить как…» и миграция вживую не проверялись
- [x] Хранилище секретов, блокировка, буфер (`ARCHITECTURE.md` §2.3)
  - [x] хранилище секретов (`safeStorage`; при `basic_text` или без шифрования — только в памяти) — `electron/src/refreshTokenStore.ts`
  - [x] блокировка при блокировке экрана и сне (`powerMonitor`), закрытие окна = блокировка и выход, «блокировать при сворачивании», один экземпляр — `electron/src/secureShell.ts`
  - [x] буфер с маркерами Windows одной атомарной записью (`clipboard.write([ClipboardItem])`), очистка через 30 с только своего текста; веб идёт через `window.sanduqDesktop.secure`. Вживую на Windows 11 (2026-12-14): после «Копировать пароль» в буфере все три маркера; осталось руками: Win+V не показывает пароль, облачный буфер, очистка через 30 с
- [x] Меню: Electron добавляет нативное `Menu` (с акселераторами `Ctrl+…` из `UI.md` §5.10) вместо строки меню внутри страницы — те же пункты и порядок (`UI.md` §5.1, §5.5); в окне Electron страничное меню скрыто, на macOS — системное
  - спецификация: `UI.md` §5.12 (дерево меню, окно, блокировка, буфер, паритет); перед реализацией — переименовать «Правка» → «Запись» в вебе, preload-флаг `sanduqShell` скрывает `MenuBar`, закрытие окна = блокировка и выход, без трея
- [x] Паритет с `Sanduq.App` на Windows: горячие клавиши, таблица, автоблокировка, настройки (перенос группы — меню и перетаскивание в дереве, `moveFolder` в `packages/core`; блокировка при сне и маркеры буфера сделаны в PR #32, настройки — `localStorage`)
- [ ] Сборка `win-x64`/`win-arm64` и подпись (Azure Trusted Signing или сертификат — иначе SmartScreen)
  - [x] `npm run dist -w electron`: установщик без подписи, CI-артефакт x64 (`.github/workflows/electron.yml`)
  - [x] arm64: `--win nsis:arm64` собирается на x64-Windows (2026-12-14, `Sanduq.exe` — PE `0xAA64`, установщик ~111 МБ); в CI на PR не гоняем (удвоит время), соберёт релизный workflow; на ARM-устройстве не запускалось
  - [x] релизный workflow (`.github/workflows/release.yml`, тег `v*`): установщики Electron x64 + arm64 с `SANDUQ_OAUTH_JSON` из окружения `release`, версия из тега; C# — только Linux/macOS до L1; APK — если есть ключ подписи
  - [ ] подпись (Azure Trusted Signing или сертификат) — делает владелец (решение 2026-12-17)

## A1 — Android
- [x] Мобильный: база только в Drive (копия — по настройке «Хранить копию на устройстве», по умолчанию выкл; `SYNC.md`, `UI.md` §3)
- [x] Мобильный: зеркало локальной копии в выбранной папке (Android — SAF, iOS — «Файлы»; по умолчанию закрытая папка; `SYNC.md`, `UI.md` §3)
  - ответы синка как в вебе: `remoteChanged` → повторный синк, «Заменить файл в Drive моим» при `differentVault`, подсказка про корзину Drive при `remoteMissing` (PR «feat/m-sync-overwrite»)
- [x] Перевести на `packages/sync` (`mobile/app/src/sync/runtime.ts`: `SyncEngine`, `GoogleDriveRemote`, `syncTypes`)
- [ ] Общий с вебом стор и логика экранов, где возможно (низкий приоритет)
- [ ] Release-сборка: подпись, SHA-1 release в Google Cloud — подписывает владелец (решение 2026-12-17; ключ уже подключён в `release.yml`)

## L1 — Linux и macOS (TS-desktop)
- [ ] Linux: AppImage x64/arm64, libsecret + запасной вариант (`SECURITY.md` §4.1), блокировка сессии
  - [x] сборка: `.deb` (ставит профиль AppArmor — песочница Chromium на Ubuntu 24+) и AppImage (другие дистрибутивы; без `--no-sandbox`), x64 + arm64; CI на PR — x64, релиз — обе архитектуры
  - [x] секреты: `safeStorage` (libsecret/KWallet), без связки ключей (`basic_text`) — токен только в памяти (было в D1)
  - [x] блокировка экрана: опрос `powerMonitor.getSystemIdleState` = `locked` раз в 3 с (в Electron нет `lock-screen` на Linux), сон — `suspend`; буфер — `x-kde-passwordManagerHint: secret`; Настройки → «Что поддерживается» — таблица для приложения по ОС
  - [ ] живая проверка на Ubuntu 24.04 (GNOME) и KDE: запуск из `.deb` с песочницей, блокировка экрана, Klipper, вход Google
- [ ] macOS: arm64/x64, нативное меню, ~~`codesign` + нотаризация~~ (платно — не делаем, решение владельца 2026-12-17; только ad-hoc ниже), `.dmg`, иконка `.icns` из `sanduq-icon-v2.svg` (Linux — PNG оттуда же)
  - [x] без Apple Developer (решение владельца 2026-12-14): `.dmg` arm64 + x64, подпись ad-hoc (`identity: '-'`, без hardened runtime), без нотаризации — при первом запуске «Открыть всё равно»; CI на PR — arm64: `codesign --verify` и пробный запуск 20 с; релиз — обе архитектуры
  - [x] меню: на macOS меню приложения (⌘Q) и «Правка» с ролями (⌘C/⌘V/⌘A в полях, в том числе на экране входа), «Выход» из «Файла» убран
  - [ ] подпись Developer ID + нотаризация (нужен аккаунт Apple Developer, 99 $/год); живая проверка на Mac; `.icns` из 1024 px
- [x] Удалить `desktop/` (C#), VectorGen и crosscheck; CI без .NET; обновить `CLAUDE.md`, `ARCHITECTURE.md` (решение владельца 2026-12-14, до живой проверки Linux/macOS: C# хранил файл в `appDataFolder` и не синхронизировался с остальными). `crosscheck.ts` остался — проверяет замороженные C#-векторы; тесты `packages/core` — отдельная задача CI на трёх ОС

## F2 — Формат v2 (до публичного выпуска, пока нет пользователей) — `adr/0008-format-v2.md`
- [x] ADR 0008 принят владельцем 2026-12-14 (решения — в конце ADR; 6: удаление старых ревизий Drive галочкой, по умолчанию вкл.; 9: теги удаляются): код восстановления — второй слот vault key
  (сброс через Google невозможен — `SECURITY.md` §1.1), новый vault key при любом изменении слотов + `keyring`,
  `vaultId`/`kid`, AAD `data` на весь конверт, TOTP (`schema: 2`), `version: 2` с чтением v1, строгий разбор конверта
- [x] Убрать теги из UI (веб, Electron, mobile) и поиска (ADR 0008, решение 9; CSV тегов не касался)
- [x] `VAULT_FORMAT.md` v2 (§7) и `packages/core` по ADR 0008 §1–§3, §5–§6: конверт v2, слоты, keyring до 32, `rotate`,
  код восстановления (`generateRecoveryCode`, `openWithRecoveryCode`, `checkRecoveryCode`), чтение v1, строгий разбор,
  слияние по `kid` (`tryMergeFrom` / `mergeFrom`), `schema: 2` без `tags` и с `totp` в ключе ничьей; векторы `vault-v2*`
  (код, две ротации) + тесты `test/v2.ts`; `packages/sync` пишет/ждёт `version: 2` (`updateRequired` — с 3)
- [x] TOTP: вычисление кода RFC 6238, HMAC — `@noble/hashes` (ADR 0008 §4, решение 8), векторы RFC 6238 приложение B
- [x] Ротация на клиентах: биометрия mobile хранит `{kid, key}` и сверяет с файлом (PR #68); удаление старых ревизий Drive
  после ротации — галочка и «Удалить сейчас» в вебе/Electron, `packages/sync` (PR #69); подсказка `sameVault`
  «пароль сменили» vs «другое хранилище» (PR #69). `google-token.bin` (§3) не нужен: был у C#-desktop на Linux,
  Electron хранит токен через `safeStorage`, не vault key
- [x] UI на веб/Electron (PR #69) и Android (PR #68): «аварийный набор», «Забыли пароль?», смена пароля с кодом,
  код в Настройках (создать/новый/удалить), TOTP-поле и живой код; ревью — исправлены 2 ошибки в #69 и 1 в #68
- [x] Android: галочка «Удалить старые версии из Google Drive» при ротации и восстановлении по коду (видна при входе
  в Google / на устройстве, связанном с Drive), `LocalVaultStore` хранит отметку `rotation`, строка «Старые версии
  в Drive» с «Удалить сейчас» в Настройках
- [ ] Живая проверка F2: смена пароля на одном устройстве → новый пароль на другом, вход по коду, удаление ревизий
  в настоящем Drive, печать «аварийного набора», отпечаток после ротации

## I1 — iOS
> Публикация в App Store / TestFlight требует платного Apple Developer — не делаем (решение владельца 2026-12-17). Код iOS
> остаётся в Expo-проекте, но релизной сборки нет.

- [ ] `react-native-libsodium`: самопроверка векторов на устройстве; замер Argon2id 64 MiB (цель < 1,5 с)
- [ ] Google Sign-In: iOS-клиент (`REVERSED_CLIENT_ID`), обновление токена
- [ ] ~~Release: EAS, bundle ID, TestFlight~~ (платно — не делаем, 2026-12-17); тёмная иконка iOS из `sanduq-icon-fullbleed-dark.svg`

## R1 — v2.0, публичный выпуск (номер версии — решение владельца 2026-12-17; v1.4.0 остался тегом без релиза)
- [x] Лицензия открытого кода — **GPL-3.0-or-later** (`LICENSE`, 2026-12-17; выбор поручен владельцем): копилефт, как у клиентов Bitwarden; AGPL не нужна — сервера нет. Шрифты — OFL (`assets/fonts/licenses`, `docs/design/3.0/fonts`). Репозиторий уже публичный
- [ ] Google OAuth: «In production» (в «Testing» — до 100 пользователей, refresh-токен на 7 дней), проверка бренда:
  - [x] политика конфиденциальности `/privacy.html` (RU + EN, Limited Use), ссылка на главной, шаги владельца — `GOOGLE_SETUP.md` §2a (2026-12-17)
  - [ ] владелец: Search Console (HTML-файл → PR), Branding, Publish, проверка бренда
  политика конфиденциальности, сайт, домен (проверить, примет ли Google `*.pages.dev` в Search Console; иначе — свой домен);
  scope — только `drive.file`
- [ ] E2E: правка на любом клиенте (веб, Windows, Linux, macOS, Android, iOS) видна на остальных. Автоматически покрыто только веб ↔ Android без устройства (W1); живой Drive, телефон, Windows, Linux, macOS, iOS — вручную
- [ ] Ручной QA по чек-листу `SECURITY.md` §8 на всех платформах
- [x] README: установка на каждой платформе, первичная настройка, чем Sanduq отличается от Bitwarden и KeePassXC (2026-12-15: описание для пользователя, веб sanduq.pages.dev; iOS — дописать, когда появится)

## После v1.0
- [x] Расширение для Chrome и Edge с автозаполнением (ADR 0011, `web/extension/`, 2026-12-24): в Edge 159 пройдены вход, разблокировка, заполнение, блокировка на подменённых Google и сайтах
  - [ ] владелец: живой вход в Google и несколько настоящих сайтов; Chrome Web Store (нужен аккаунт разработчика)
  - [x] сохранение и обновление паролей со страницы, генератор (2026-12-24)
  - [x] значок в полях входа по желанию (ADR 0015, 2026-12-31): пройдено в Chrome for Testing 159 на локальных страницах
    - [ ] владелец: Edge и несколько настоящих сайтов
  - [ ] Firefox — по запросу
- [x] Иконки сайтов (ADR 0010, 2026-12-30): загрузка через Google в Electron и mobile, показ везде, поля `icon` / `iconFetchedAt`, переключатель
  - [ ] живая проверка на телефоне
- [x] Резервные коды 2FA в записи (ADR 0012, 2026-12-30): поле `backupCodes`, `version: 3` только при наличии кодов, веб, Electron и mobile
- [x] Синхронизация без лишних загрузок (2026-12-31): слияние, которое не дало Drive ничего нового, не загружается; ревизии не расходуются (`SYNC.md`, «Загрузка после слияния»)
- [x] Автозаполнение на Android (ADR 0014, 2026-12-31): Autofill Service, выбор записи в окне приложения
  - [x] одноразовые коды (TOTP) в помеченных полях (2027-01-01)
  - [ ] проверка на телефоне: Chrome, Firefox, приложение, блокировка; сохранение новых паролей — отдельный ADR
- Раздел «Коды 2FA» (ADR 0016, 2027-01-01)
  - [x] ядро: чтение QR сайта и экспорта Google Authenticator, план переноса в записи
  - [x] mobile: вкладка «Коды», камера (Android), перенос из Google Authenticator
    - [ ] живая проверка: камера, настоящий экспорт Google Authenticator; камера на iOS — вместе с выпуском iOS
  - [x] веб и Electron: раздел «Коды 2FA», QR-код картинкой из файла или буфера
- Автозаполнение на iOS: Credential Provider (ADR: как ядро доступно нативному коду; лимит памяти расширения)
- [x] Восстановление из ревизии Drive (2026-12-31): список версий, просмотр, возврат записей обычными правками, исправление повреждённого файла; веб, Electron, mobile
  - [ ] живая проверка: скачивание ревизии с `drive.file` и CORS в браузере, телефон
- Passkeys
- Быстрая разблокировка на desktop (Windows Hello / Touch ID)
- [x] Корзина: удалённую запись можно вернуть 30 дней (ADR 0013, 2026-12-31), `version: 4`, только пока корзина не пуста; веб, Electron и mobile
  - [ ] живая проверка на телефоне и с настоящим Drive
- [x] Passphrase-генератор (2026-12-31): фразы из слов большого списка EFF в генераторе веба, Electron и mobile (`SECURITY.md` §5)
- Вложения-файлы — не помещаются в модель «один файл», потребуют отдельных файлов в `appDataFolder` (изменение формата)
