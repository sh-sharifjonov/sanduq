# Архитектура Sanduq

## 1. Общая схема

```
┌─ Web · Desktop (Electron): Win · macOS · Linux ┐      ┌──── Mobile: Android · iOS (React Native) ─────┐
│ web/ (React; в Electron — из app://, §5)      │      │ app/ (Expo Router, экраны, zustand)           │
│   ↓                                           │      │   ↓                                           │
│ packages/sync SyncEngine                      │      │ packages/sync SyncEngine (тот же пакет)       │
│   ├─ локальная копия (IndexedDB / файл .sanduq)│      │   ├─ LocalVaultStore (expo-file-system)       │
│   └─ GoogleDriveRemote (fetch + REST v3)      │      │   └─ GoogleDriveRemote (fetch + REST v3)      │
│   ↓                                           │      │   ↓                                           │
│ packages/core формат v1, крипто, merge ◄──── VAULT_FORMAT.md ────►  packages/core (тот же пакет)     │
│   └─ libsodium-wrappers-sumo (wasm)           │      │   └─ react-native-libsodium                   │
└───────────────────────┬───────────────────────┘      └───────────────────────┬───────────────────────┘
                        │  HTTPS, OAuth 2.0 (scope drive.file)              │
                        └──────────────►  Google Drive пользователя  ◄─────────┘
                                          Sanduq/vault.sanduq  (только шифротекст)
```

Сервера нет. Каждый пользователь хранит данные в своём Drive. Разработчик не имеет к ним доступа.
Платформы и уровни поддержки — `adr/0005-platforms.md`.

## 2. Desktop (Windows, macOS, Linux) — Electron

Desktop — Electron с UI веба (ADR 0007): каркас, окно, IPC, секреты, блокировка, буфер, сборка — §5.
C#-desktop (`desktop/`: `Sanduq.Core`, `Sanduq.Sync`, `Sanduq.Platform`, `Sanduq.App` на Avalonia, `Sanduq.Cli`,
VectorGen) удалён на L1, 2026-12-14; он остаётся в истории git. От него в репозитории — замороженные векторы
`test-vectors/vault-from-csharp*`: `packages/core/test/crosscheck.ts` проверяет, что файлы C#-версии открываются.

## 2a. Ядро и синхронизация (общие для всех клиентов)

Действующая реализация — `packages/core/src/sanduq.ts` и `packages/sync`. Ниже дизайн, принятый для обоих ядер,
пока существовал C#: имена и код C# — исторические, TS-аналоги названы рядом.

Зависимость ядра: `@noble/hashes` 1.8.2 (HMAC для TOTP, `src/totp.ts`; чистый TS, один путь для веба, Electron и mobile; ADR 0008, решение 8) — в `packages/core` и `mobile/app`, версия одна.

### Ключевые интерфейсы (Sanduq.Sync)

```csharp
public sealed record RemoteFileInfo(string FileId, long Version, DateTimeOffset ModifiedTime);

public interface IRemoteVaultStorage
{
    Task<RemoteFileInfo?> GetInfoAsync(CancellationToken ct);              // null — файла нет
    Task<(string Json, RemoteFileInfo Info)> DownloadAsync(CancellationToken ct);
    Task<RemoteFileInfo> UploadAsync(string json, RemoteFileInfo? existing, CancellationToken ct); // create или update
}

public interface ILocalVaultStore
{
    Task<string?> ReadVaultAsync(CancellationToken ct);
    Task WriteVaultAsync(string json, CancellationToken ct);              // атомарно: tmp + rename
    Task<SyncState> ReadStateAsync(CancellationToken ct);
    Task WriteStateAsync(SyncState state, CancellationToken ct);
}

public sealed record SyncState(string? RemoteFileId, long? LastSyncedVersion, DateTimeOffset? LastSyncedAt, bool Dirty);

public sealed class RemoteStorageException : Exception { RemoteErrorKind Kind { get; } }  // Transient | Unauthorized | Forbidden
public sealed record SyncResult(SyncStatus Status) { string? RemoteJson; TimeSpan? RetryAfter; Exception? Error; bool IsSuccess; }

public sealed class FileLocalVaultStore(string directory, Action<string>? protectNewFile = null) : ILocalVaultStore;

public sealed class SyncEngine(IRemoteVaultStorage remote, ILocalVaultStore local, TimeProvider? clock = null)
{   // логика и все итоги — в docs/SYNC.md
    public Task<SyncResult> SyncAsync(Vault vault, CancellationToken ct);
    public Task SaveLocalAsync(Vault vault, CancellationToken ct);                // после каждой правки: локально + dirty
    public Task<SyncResult> MergeWithPasswordAsync(Vault vault, string remoteJson, string password, CancellationToken ct);
    public Task<SyncResult> RecreateRemoteAsync(Vault vault, CancellationToken ct); // после RemoteMissing + подтверждения
    public Task<Vault?> OpenRemoteAsync(string password, CancellationToken ct);   // первый запуск «нет локально, есть в Drive»
    public Task<SyncState> GetStateAsync(CancellationToken ct);
}
```

### Изменение Sanduq.Core для синхронизации (milestone M1)
Сейчас `Vault.MergeFrom(remoteJson, masterPassword)` требует пароль. Для фоновой синхронизации нужно:

```csharp
public enum MergeOutcome { Merged, PasswordChangedElsewhere }

// Если kdf+key удалённого файла совпадают с текущими или с прежними заголовками этого экземпляра
// (до ChangePassword / MergeFrom) — расшифровывает data ключом из памяти, сливает, текущий заголовок
// сохраняет. Иначе ничего не меняет и возвращает PasswordChangedElsewhere: UI просит новый мастер-пароль
// и вызывает MergeFrom(json, password). Повреждённый файл — VaultFormatException.
public MergeOutcome TryMergeFrom(string remoteJson);
```
Прежние заголовки нужны для случая «пароль сменили здесь и ещё не загрузили, а на другом устройстве
под старым паролем появились правки»: это не смена пароля «где-то ещё», и `MergeFrom` с чужим
заголовком откатил бы локальную смену пароля. Список живёт в памяти и очищается при `Lock()`.
То же — в `sanduq.ts` (`tryMergeFrom` → `'merged' | 'passwordChangedElsewhere'`). **С формата v2 (ADR 0008)
прежние заголовки заменены `keyring` в файле и слиянием по `kid`** — `VAULT_FORMAT.md` §7.6; смена пароля = `rotate`
(новый ключ). Плюс в обоих ядрах: генератор паролей — `Sanduq.Core.Crypto.PasswordGenerator` / `generatePassword`
(см. `SECURITY.md` §5).

### Папки и теги в ядре (milestone M1, `VAULT_FORMAT.md` §4.1, ADR 0006)
```csharp
public sealed record VaultFolder { Id, Name, ParentId, CreatedAt, UpdatedAt, Deleted }
public sealed record FolderNode(VaultFolder Folder, int Depth, IReadOnlyList<FolderNode> Children,
                                int EntryCount, int TotalEntryCount);   // Total — с подпапками

// VaultData
IReadOnlyList<VaultFolder> Folders / AllFolders { get; }      // живые / с tombstones
VaultFolder? FindFolder(string id);
VaultFolder AddFolder(string name, string? parentId = null);  // ≤ 8 уровней
VaultFolder RenameFolder(string id, string name);
VaultFolder MoveFolder(string id, string? newParentId);      // запрет переноса в себя/потомка и глубже 8
void DeleteFolder(string id);                                 // tombstone, содержимое уходит к предку
VaultEntry MoveEntry(string entryId, string? folderId);
IReadOnlyList<FolderNode> FolderTree { get; }                 // эффективное дерево (§4.1), с числом записей
IReadOnlyList<VaultEntry> EntriesIn(string? folderId, bool recursive);
IReadOnlyList<VaultFolder> PathOf(string? folderId);          // «Работа › Разработка»
IReadOnlyList<(string Tag, int Count)> Tags { get; }          // для фильтра: по частоте, затем по имени
IReadOnlyList<VaultEntry> Search(string? query);              // поиск по всему хранилищу, см. ниже
ResolvedFolders Resolve();                                    // эффективные Parents/Depths, FolderOf(folderId)
```
Ошибки: неизвестная/удалённая папка или запись — `KeyNotFoundException`; неверное имя/тег —
`ArgumentException`; перенос в потомка, превышение глубины — `InvalidOperationException`.

В TS (`sanduq.ts`) те же операции у `Vault` в camelCase: `addFolder`, `renameFolder`, `moveFolder`,
`deleteFolder`, `moveEntry`, `folderTree`, `entriesIn`, `pathOf`, `foldersList` / `allFolders`,
`findFolder`, `resolve()`, `search(query)`; ошибки — `Error` (не найдено) и `RangeError` (нарушение ограничений).

`VaultMerger` сливает `folders` и `entries` независимо (`Merge` / `MergeFolders`). Разрешение висячих
ссылок и циклов — одна чистая функция `FolderResolver.Resolve` (C#) / `resolveFolders` (TS), покрытая
общими векторами `test-vectors/folders-and-tags.json`.

**Поиск** `VaultData.Search(query)` (C#) / `Vault.search(query)` (TS) — одинаковое поведение на двух
платформах, общие векторы `test-vectors/search.json`:
- только живые записи; порядок — канонический, как `Entries` / `entriesList`;
- подстрока ищется в `title`, `username`, `url`; **пароль, заметки и теги не ищутся** (тегов в продукте нет — ADR 0008, решение 9)
  (поиск не должен раскрывать секреты);
- сравнение: обе строки — NFC, затем нижний регистр (C# `ToLowerInvariant()`, JS `toLowerCase()`),
  затем ординальное вхождение (`Contains(…, Ordinal)` / `includes`); запрос обрезается по краям (`Trim` / `trim`);
- пустой или пробельный запрос (C#: и `null`) — все живые записи.
- Известные расхождения регистра (редкие символы, не покрыты векторами): JS `toLowerCase` даёт для `İ`
  (U+0130) `i̇` (два символа), C# оставляет `İ`; `Σ` в конце слова JS понижает в `ς`, C# — в `σ`.
  Кириллица, латиница, эмодзи совпадают.

## 2b. Расширение для браузера (`web/extension/`, ADR 0011)
`background.ts` — вход в Google, `Ctrl+Shift+X`, блокировка, очистка буфера; `Popup.tsx` — окно; `store.ts` — всё хранимое
состояние (service worker может остановиться в любой момент); `match.ts` — записи для сайта (правило — `packages/core/src/siteMatch.ts`, общее с Android); `fill.ts` —
`fillPage` выполняется внутри страницы, поэтому не использует ничего снаружи. Ядро, Drive и проверка токена — общие с вебом.

## 3. Mobile (Android, iOS) — структура `mobile/app`

Один Expo-проект на обе платформы.

| Задача | Решение |
|---|---|
| Фреймворк | Expo (актуальный SDK), **dev build** (`expo-dev-client`), Expo Router, сборки через EAS |
| Крипто | `react-native-libsodium` → передаётся в `packages/core/src/sanduq.ts` как `Sodium` |
| Google вход | `@react-native-google-signin/google-signin`, scope `drive.file`, `getTokens()` → access token |
| Drive | REST v3 через `fetch` (multipart upload), без SDK |
| Локальные файлы | `expo-file-system` (`documentDirectory/vault.sanduq`, `sync-state.json`) |
| Быстрая разблокировка | `expo-secure-store` с `requireAuthentication: true` (vault key под биометрией) + `expo-local-authentication` |
| Безопасность экрана | `modules/sanduq-screen-guard` (Android: `FLAG_SECURE` на каждое окно) + `expo-screen-capture` |
| QR-коды 2FA | `modules/sanduq-qr`: CameraX + ZXing, распознавание на устройстве (ADR 0016); iOS — ссылка или ключ текстом |
| Буфер обмена | `expo-clipboard` + очистка по таймеру |
| Состояние | `zustand`; vault держится только в памяти, не в persist-хранилище |
| Автоблокировка | `AppState` → background дольше N секунд → `vault.lock()` |

### 3.2 Различия Android / iOS

| Вопрос | Android | iOS |
|---|---|---|
| Хранилище ключа для биометрии | Android Keystore (через `expo-secure-store`) | Keychain, `kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly` (через `expo-secure-store`) |
| Биометрия | BiometricPrompt (отпечаток/лицо) | Face ID / Touch ID; в `app.json` обязателен `NSFaceIDUsageDescription` |
| Скриншоты | `FLAG_SECURE` — блокирует скриншоты и превью в Recents | Заблокировать нельзя. Скрывать содержимое оверлеем при `AppState` = `inactive` (превью в переключателе приложений), опционально — предупреждение при `userDidTakeScreenshot` |
| Буфер обмена | `ClipDescription.EXTRA_IS_SENSITIVE` (Android 13+) + очистка по таймеру | `UIPasteboard` с `localOnly` (не уходит в Universal Clipboard) и `expirationDate`; если `expo-clipboard` не умеет — небольшой Expo-модуль |
| Google Sign-In | Android-клиент (package + SHA-1) | iOS-клиент (bundle ID) + URL scheme `REVERSED_CLIENT_ID` в `app.json` (config plugin google-signin) |
| Фоновые задачи | не нужны (синк по триггерам) | не нужны; iOS может приостановить синк при уходе в фон — повтор при возврате |
| Автозаполнение | Autofill Service: `modules/sanduq-autofill` + `src/autofill` (ADR 0014) | Нет. План: AutoFill Credential Provider Extension (отдельная цель Xcode) |

Код, зависящий от платформы, — только в `src/services/*.android.ts` / `*.ios.ts` (разрешение по
расширению в Metro). Экраны и `src/sync` — общие.

Подключение общих пакетов (`packages/core`, `packages/sync`): `metro.config.js` → `watchFolders` с их `src/`,
импорт относительным путём `../../../../packages/core/src/sanduq`, `…/packages/sync/src/SyncEngine`. npm workspaces для
`mobile/app` не используются (решение владельца 2026-12-10); у него свой `package-lock.json`.
Пакеты не знают про React/Expo/DOM; `packages/*`, `web/` и `electron/` — npm workspaces с одним корневым `package-lock.json`.

```
mobile/app/
  app/                      Expo Router: (auth)/welcome, (auth)/unlock, (vault)/index, settings, kit; запись, редактор и выбор папки — слои (src/ui/VaultLayers.tsx), не маршруты
  src/sync/                 GoogleAuth, LocalVaultStore, SyncController, runtime (SyncEngine и GoogleDriveRemote —
                            в packages/sync) — зеркало Sanduq.Sync
  src/services/             sodium.ts, clipboard.ts, biometric.ts, autolock.ts
                            + screenGuard(.android|.ios).ts, supportInfo.ts; modules/sanduq-clipboard — локальный Expo-модуль
                            (Kotlin/Swift: IS_SENSITIVE / localOnly+expirationDate; без него — запасной expo-clipboard)
  src/autofill/             окно автозаполнения Android (ADR 0014): выбор записи, строка в Настройках; второй корень React —
                            `index.ts` регистрирует его рядом с expo-router. Нативная часть — modules/sanduq-autofill (Kotlin):
                            сервис находит поля, AutofillActivity показывает окно и возвращает выбранное системе
  src/store/                vaultStore.ts (zustand)
  src/ui/                   компоненты и тема
```

## 4. Принципы
- **Ядро — единый источник истины о формате**; UI и Sync работают только через `Vault`/`VaultData`.
- **Локальная копия первична**: правки сразу пишутся локально, Drive — способ доставки на другие устройства.
  Офлайн-режим работает всегда.
- **Синхронизация идемпотентна и самоисцеляется** (см. `SYNC.md`): любая гонка исправляется следующим синком.
- **Одинаковая логика Sync на двух платформах**: при изменении `SYNC.md` правятся обе реализации и тесты.

## 5. Electron-каркас (`electron/`, ROADMAP D1)
Решения — ADR 0007 «Desktop — Electron». Сейчас это только оболочка; секреты, меню, `powerMonitor`, буфер и вход в Google — следующие пункты D1.
- `src/main.ts` — процесс main. UI — собранный `web/dist`, отдаётся своим протоколом `app://sanduq/` (`registerSchemesAsPrivileged`: standard + secure; `protocol.handle`).
  Заголовки ответа (CSP и др., без HSTS) читаются из `web/dist/_headers` (копия `web/public/_headers`) — единственный источник CSP; тест сверяет разбор с файлом.
- `src/policy.ts` — чистые функции: `resolveAppPath` (только файлы внутри `dist`; отказ на `\`, `..`, NUL, чужой хост/схему), `isSafeExternalUrl` (http/https), `isAppUrl`, `parseHeaders`.
- Окно: `contextIsolation`, `sandbox`, `nodeIntegration: false`, `webSecurity`, без `webview`; `will-navigate`/`will-frame-navigate` только в `app://sanduq`, новые окна запрещены (http/https уходят в системный браузер через `shell.openExternal`); все запросы разрешений отклоняются.
- `src/preload.cts` — `contextBridge`: только `window.sanduqDesktop = { platform, version }`. IPC-каналов пока нет; общий `ipcRenderer` не отдаётся.
- `electron-builder.config.mjs` — `electronFuses` (`@electron/fuses`): Fuses упакованного бинарника, применяются electron-builder после встраивания ASAR-integrity (`scripts/afterPack.mjs`); единственное место набора Fuses.
- Веб в браузере — «только Drive» (`SYNC.md`): `FlowDeps.driveOnly`, `SyncEngine.downloadRemote` при разблокировке, `discardLocalIfClean` после успешной загрузки; IndexedDB держит лишь зашифрованные неотправленные правки и состояние синка.
- Локальная копия хранилища — файл `.sanduq` (`src/vaultFile.ts`, `src/vaultFileIpc.ts`; preload `sanduqDesktop.vaultFile`): путь знает только main, запись атомарная, состояние синхронизации в `userData` по sha256 пути; веб подставляет `ElectronLocalStorage` вместо IndexedDB (`UI.md` §5.12).
- Вход Google (Desktop-клиент, loopback + PKCE, ADR 0007 п. 7) подключается в `main.ts` + узкий `ipcMain.handle`; пока веб-вход в окне не работает.
- Запуск: `npm run build -w web`, затем `npm start -w electron`. Без `electron-updater` и без упаковщика.
