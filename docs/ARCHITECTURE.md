# Архитектура Sanduq

## 1. Общая схема

```
┌──── Desktop: Windows · macOS · Linux (C#) ────┐      ┌──── Mobile: Android · iOS (React Native) ─────┐
│ Sanduq.App (Avalonia, MVVM)                   │      │ app/ (Expo Router, экраны, zustand)           │
│   ↓                                           │      │   ↓                                           │
│ Sanduq.Sync  SyncEngine                       │      │ packages/sync SyncEngine (та же логика)       │
│   ├─ LocalVaultStore   (IAppPaths)            │      │   ├─ LocalVaultStore (expo-file-system)       │
│   └─ GoogleDriveRemote (Drive REST v3)        │      │   └─ GoogleDriveRemote (fetch + REST v3)      │
│   ↓                                           │      │   ↓                                           │
│ Sanduq.Core  формат v1, крипто, merge  ◄──── VAULT_FORMAT.md ────►  packages/core (то же ядро)       │
│   └─ libsodium (P/Invoke)                     │      │   └─ react-native-libsodium                   │
└───────────────────────┬───────────────────────┘      └───────────────────────┬───────────────────────┘
                        │  HTTPS, OAuth 2.0 (scope drive.file)              │
                        └──────────────►  Google Drive пользователя  ◄─────────┘
                                          Sanduq/vault.sanduq  (только шифротекст)
```

Сервера нет. Каждый пользователь хранит данные в своём Drive. Разработчик не имеет к ним доступа.
Платформы и уровни поддержки — `adr/0005-platforms.md`.

## 2. Desktop (Windows, macOS, Linux) — проекты

| Проект | Ответственность | Зависимости |
|---|---|---|
| `Sanduq.Core` ✅ | Формат v1, Argon2id/XChaCha20, `Vault`, `VaultData`, `VaultMerger` | libsodium (native) |
| `Sanduq.Sync` | `IRemoteVaultStorage`, `ILocalVaultStore` (`FileLocalVaultStore`), `GoogleDriveRemote`, `GoogleAuth` (OAuth-клиент из `sanduq.oauth.json`, вход), `SyncEngine`, `SyncState` | Core; `Google.Apis.Drive.v3`, `Google.Apis.Auth`. **Не** Platform: каталог, хук прав и `IDataStore` для токена передаёт App/Cli |
| `Sanduq.Platform` | Интерфейсы платформы (§2.2) + реализации для Windows/macOS/Linux; выбор реализации по ОС в одном месте (`PlatformServices.Create()`); `SecretStoreDataStore` (`IDataStore` Google поверх `ISecretStore`) | Core; `Google.Apis.Core` (только интерфейс `IDataStore` и сериализатор) |
| `tools/Sanduq.Cli` | Консольная утилита `sanduq` (`login`, `init`, `list`, `add`, `sync`) для ручной проверки M2 — `tools/Sanduq.Cli/README.md` | Sync, Platform |
| `Sanduq.App` | Avalonia UI, ViewModels | Sync, Platform, Core, Avalonia 11, CommunityToolkit.Mvvm |
| `Sanduq.Sync.Tests`, `Sanduq.Platform.Tests`, `Sanduq.App.Tests` | Тесты; платформенные — с `[SkippableFact]` по ОС, CI гоняет все три ОС | — |

### 2.2 Платформенные сервисы (`Sanduq.Platform`)

```csharp
public interface IAppPaths      { string DataDir { get; } string ConfigDir { get; } }
public interface ISecretStore   // refresh-токен Google
{
    Task SetAsync(string key, byte[] secret); Task<byte[]?> GetAsync(string key); Task DeleteAsync(string key);
    bool IsOsBacked { get; }   // false → используется запасной вариант
}
public interface ISessionLockMonitor { event EventHandler? Locked; bool IsSupported { get; } }  // блокировка экрана / сон
public interface ISecureClipboard    { Task SetSecretAsync(string text, TimeSpan clearAfter); }
```

| Сервис | Windows | macOS | Linux |
|---|---|---|---|
| `IAppPaths` | `%LOCALAPPDATA%\Sanduq`, `%APPDATA%\Sanduq` | `~/Library/Application Support/Sanduq` (данные и настройки) | `$XDG_DATA_HOME/sanduq` (`~/.local/share`), `$XDG_CONFIG_HOME/sanduq` (`~/.config`); пустые/относительные XDG игнорируются |
| Права на файлы | ACL профиля пользователя (по умолчанию) | каталог `0700`, файлы `0600` (`File.SetUnixFileMode`) | то же |
| `ISecretStore` | DPAPI CurrentUser (`ProtectedData`) | Keychain, generic password (P/Invoke `Security.framework`) | Secret Service API по D-Bus (`Tmds.DBus.Protocol`) — GNOME Keyring / KWallet |
| Запасной `ISecretStore` | — | — | нет Secret Service → токен шифруется **vault key** (XChaCha20, `Vault.SealLocalSecret`) в `DataDir/google-token.bin`; доступен только после разблокировки (формат и AAD — `SECURITY.md` §4.1) |
| `ISessionLockMonitor` | `SystemEvents.SessionSwitch` (`SessionLock`, `SessionLogoff`, `ConsoleDisconnect`, `RemoteDisconnect`) + `PowerModeChanged` (`Suspend`) | `NSDistributedNotificationCenter` `com.apple.screenIsLocked` (доставка `DeliverImmediately`) + `NSWorkspace` `WillSleep`, `SessionDidResignActive` (P/Invoke `libobjc`) | D-Bus: `org.freedesktop.login1` (`Session.Lock`, `Session.LockedHint` → `true`, `Manager.PrepareForSleep(true)`), `org.freedesktop.ScreenSaver` / `org.gnome.ScreenSaver` `ActiveChanged(true)` |
| `ISecureClipboard` | форматы `ExcludeClipboardContentFromMonitorProcessing`, `CanIncludeInClipboardHistory = 0`, `CanUploadToCloudClipboard = 0` (DWORD) — не попадает в историю Win+V и облако | тип `org.nspasteboard.ConcealedType` | MIME `x-kde-passwordManagerHint: secret` (X11; на Wayland — через XWayland, он передаёт все MIME-типы) |

Реализация (`desktop/src/Sanduq.Platform`):
- `PlatformServices.Create(Func<Vault?> unlockedVault)` — единственное место с `OperatingSystem.IsXxx()`;
  выбирает `DpapiSecretStore` / `KeychainSecretStore` / `SecretServiceStore` (или запасной
  `VaultKeySecretStore`, если Secret Service нет на сессионной шине) и создаёт каталоги.
  `unlockedVault` — текущее открытое хранилище для запасного варианта.
- `AppPaths.ForWindows/ForMacOS/ForLinux` — чистые функции от окружения (тестируются на любой ОС).
- `PrivateFileSystem` — каталоги `0700`, файлы `0600`, атомарная запись (tmp → rename); режим Unix
  включает `PlatformServices.Create`, сам класс ОС не проверяет.
- `ISessionLockMonitor` (`SessionLock/`): `WindowsSessionLockMonitor`, `MacSessionLockMonitor.TryCreate()`,
  `LinuxSessionLockMonitor.TryCreateAsync()`; не удалось подключиться (нет D-Bus, logind и хранителя
  экрана; нет Objective-C runtime) → `UnsupportedSessionLockMonitor` (`IsSupported == false`), не исключение.
  Реализации `IDisposable` (их освобождает `PlatformServices.Dispose`). `Locked` приходит **из фонового
  потока** (`SystemEvents`, D-Bus) или главного run loop (macOS) — подписчик сам переходит в UI-поток.
  - Linux: сигналы logind — на системной шине с фильтром отправителя `org.freedesktop.login1`; своя сессия —
    `GetSessionByPID`, иначе `GetSession("auto")` (процесс вне сессии, например запущен из user-сервиса);
    сессия не найдена — остаётся только сон. `LockedHint` нужен для GNOME Shell, который не шлёт
    `org.freedesktop.ScreenSaver.ActiveChanged`. Сигналы хранителя экрана — на сессионной шине, фильтр только
    по интерфейсу (путь у реализаций разный).
  - macOS: создавать на главном потоке при старте (Avalonia крутит главный `NSRunLoop`).
- `ISecureClipboard` — интерфейс здесь, реализация — в `Sanduq.App` (`Services/Clipboard`, §2.3): все три маркера —
  обычные дополнительные форматы буфера, Avalonia 11.3 ставит их сама (`DataFormat.CreateBytesPlatformFormat`),
  нативные API не нужны, а Platform не зависит от Avalonia. Здесь — только что ставить:
  `PlatformServices.ClipboardMarker` (`ClipboardSecretMarker.Windows / MacOS / Kde`, выбор по ОС) и
  `SecretClipboardFormats.For(marker)` — имена форматов и байты (чистая функция, тесты на любой ОС).
- `Tmds.DBus.Protocol` закреплён на **0.21.3** — той же версии, от которой зависит Avalonia 11.3
  (`Avalonia.FreeDesktop`): сборка одна на процесс, API 0.9x несовместим, и с ним приложение падает на Linux
  при старте. Поднимать только вместе с Avalonia; страж — `Sanduq.App.Tests/DependencyGuardTests`.

Таймер бездействия — **общий для всех ОС**: отсутствие ввода в окне приложения (события Avalonia)
+ потеря фокуса дольше порога. Системный idle не используем (на Wayland его нет).

`IdleLockTimer` (`Sanduq.Platform`, без зависимости от UI-фреймворка и ОС):
- `new IdleLockTimer(timeout, timeProvider?, focused)` — порог из настроек (`DefaultTimeout` 5 мин,
  `MinTimeout`…`MaxTimeout` = 1…60 мин, вне диапазона — `ArgumentOutOfRangeException`); `TimeProvider` —
  для тестов (`FakeTimeProvider`).
- `Start()` после разблокировки, `Stop()` при блокировке; `IdleTimeout` срабатывает **один раз** и
  останавливает таймер (следующий цикл — снова `Start()`).
- `ReportActivity()` — на каждое событие ввода окна (`KeyDown`, `PointerMoved/Pressed`, `PointerWheelChanged`,
  `TextInput` — подписка через `AddHandler(..., handledEventsToo: true)` на окне); дёшево: сдвигает отметку
  времени, таймер не пересоздаётся. Пока окно без фокуса — игнорируется (мышь над фоновым окном — не работа).
- `SetFocused(bool)` — `Window.Activated` / `Deactivated`. Получение фокуса = активность; потеря фокуса
  отсчёт не сбрасывает, поэтому без фокуса блокировка наступает через порог после последнего ввода.
- `Timeout` можно менять на ходу (смена настройки): отсчёт от последней активности, уменьшение ниже
  прошедшего времени срабатывает сразу.
- Подключение в App: `IdleTimeout` и `ISessionLockMonitor.Locked` → `Dispatcher.UIThread.Post(Lock)`;
  та же блокировка, что и по `Ctrl/Cmd+L`.

Запрещено нарушать запасные варианты молча: если `IsOsBacked == false` или `IsSupported == false` —
показать это в Настройках → Безопасность.

### 2.3 `Sanduq.App` (Avalonia 11.3, CommunityToolkit.Mvvm, Microsoft.Extensions.Hosting)
```
Program.cs            хост (DI, без провайдеров логирования) → Avalonia; SIGTERM хоста закрывает и окно
App.axaml             FluentTheme + Themes/Tokens.axaml (токены UI.md §1, Light/Dark), тема по системе
Services/             AppServices (регистрация), INavigationService, IVaultSession, IVaultFactory, AppOptions,
                      PasswordStrength, RussianPlural
Services/Settings/    ISettingsService (JsonSettingsService, он же IClipboardClearSettings), IThemeService, IFileSaveDialog
Services/AutoLock/    AutoLockService (IVaultLocker), AutoLockWindowBinding, KeyboardShortcuts, IUiDispatcher
Services/Clipboard/   SecureClipboard (ISecureClipboard), SecretDataTransfer, IClipboardBackend, SecretCopyService,
                      IClipboardClearSettings — регистрация одной строкой AddSanduqClipboard()
ViewModels/           MainWindow, Welcome, CreateVault, Unlock, Vault (главный экран; экраны — transient);
                      части главного: FolderNode, TagChip, EntryItem, EntryDetails, FolderDialogs; Toast (singleton); Settings
Views/                MainWindow (ContentControl ← Navigation.Current; DataTemplates в App.axaml) + экраны
Resources/Strings.resx  строки UI (класс Strings генерирует MSBuild)
```
- Первый экран: есть `DataDir/vault.sanduq` → Unlock, нет → Welcome. Хранилище — `FileLocalVaultStore`
  в `IAppPaths.DataDir` (новые файлы `0600` на Unix).
- Argon2id (`Vault.Create`/`Vault.Open`) — через `IVaultFactory` в `Task.Run`; команды `AsyncRelayCommand`
  недоступны, пока идёт проверка (повторный клик/Enter игнорируется). KDF новых хранилищ — `AppOptions.Kdf`
  (по умолчанию `KdfParams.Default`; тесты внедряют быстрый).
- Создание: ≥ 12 символов, совпадение, чекбокс «пароль нельзя восстановить»; существующий файл не
  перезаписывается; после создания `sync-state.json` с `dirty: true`. Unlock: ошибка без подробностей.
- Пароль в ViewModel — `string` (так требует привязка `TextBox`): поля очищаются после каждой попытки и при
  уходе с экрана; затереть память `string` нельзя — известное ограничение .NET.
- Сохранение: `IVaultSession.SaveAsync()` — единственный путь записи правки: `SyncEngine.SaveLocalAsync`
  единственного движка приложения (`Vault.Save()` под его замком на вызывающем потоке, без KDF →
  `ILocalVaultStore` + `sync-state.json` с `dirty: true`, счётчик сохранений — правка во время загрузки в Drive
  не теряет `dirty`, SYNC.md); сохранения и прогоны синка — строго по очереди; после успеха — событие `Saved`
  (по нему `SyncService` ставит синк через 2 с). `VaultSession` берёт `SyncEngine` (→ `ILocalVaultStore`,
  `IGoogleAccount` → `ISecretStore`) из DI, поэтому `PlatformServices` получает сессию лениво (иначе цикл).
- Главный экран (`VaultViewModel` / `VaultView`, UI.md §2): дерево `FolderTree` (раскрытие и выбор
  переживают перестроение), «Все записи», теги `Tags` (топ-10 + «ещё»; выбранные — пересечение, поверх
  папки и поверх поиска), список `EntriesIn(папка, recursive: true)`, поиск `Search` по всему хранилищу
  (путь к папке в результатах), детали с кликабельным путём `PathOf` и скрытым паролем (маска
  фиксированной длины). Копирование — `ISecretCopyService` (безопасный буфер, таймаут из Настроек, toast
  `ToastSlot` над строкой статуса). Вверху — ⚙ Настройки и 🔒 «Заблокировать» (`IVaultLocker.Lock()`, как
  `Ctrl/Cmd+L`). Слияние синком (`ISyncService.VaultChanged`, итог `Merged`) → `Refresh()`: выбранные папка и
  запись, раскрытие и незавершённое переименование сохраняются, если ещё существуют.
- Папки: «+» / «Новая подпапка» создают «Новая папка» (уникальное имя) и сразу открывают переименование
  в дереве (двойной клик / F2, Enter/потеря фокуса — сохранить, Esc — отмена); перенос — drag & drop
  (`CanDrop`/`DropAsync` в ViewModel, формат `sanduq-item`: `folder:<id>` / `entry:<id>`) и диалог
  «Переместить в…»; удаление — с подтверждением (числа — записи в папке и её прямые подпапки).
  Ошибки ядра → сообщения: перенос в потомка проверяется до вызова ядра (у ядра общий
  `InvalidOperationException`), остальной `InvalidOperationException` — глубина > 8,
  `ArgumentException` — имя, `KeyNotFoundException` — папку удалили (экран перестраивается).
- Внизу главного экрана — слот `StatusBarSlot` (`VaultViewModel.StatusBarContent` = `StatusBarViewModel`):
  `Attach` при показе экрана (запускает синк, если ещё не запущен), `Detach` при уходе (отписка, диалоги
  закрываются). Синк останавливает блокировка (`IVaultSession.Locked` → `SyncService.Stop`), а не уход в Настройки.
- **Настройки** (`Services/Settings/`, `SettingsViewModel`): `JsonSettingsService` — `ConfigDir/settings.json`
  (`idleLockMinutes` 1–60, `clipboardClearSeconds` 10–300, `theme` `system|light|dark`; вне пределов —
  ближайшая граница, битый файл — значения по умолчанию; запись атомарная через `PrivateFileSystem`).
  Буфер обмена читает таймаут через `IClipboardClearSettings` — его реализует `ISettingsService` (одна
  регистрация, раньше `AddSanduqClipboard`, `TryAdd`). Тема — `IThemeService` (`RequestedThemeVariant`),
  применяется при старте и сразу при смене. Смена мастер-пароля: проверка текущего через `Vault.Open` по
  локальному файлу (Argon2id в фоне), затем `Vault.ChangePassword` (параметры KDF прежние) + `Save` в фоне,
  запись файла и `sync-state.json` с `dirty: true`; если хранилище заблокировали во время Argon2 — не пишется.
  Выход из Google — `ISyncService.SignOutAsync` → `IGoogleAccount.SignOutAsync`: вход в памяти и подключение к
  Drive забываются, токен удаляется (`SecretStoreDataStore.DeleteAsync<TokenResponse>(GoogleAuth.UserId)`),
  текущий прогон отменяется, строка статуса — «не выполнен вход». Экспорт — копия зашифрованного локального
  файла через `IFileSaveDialog`. «Что поддерживается»: `ISecretStore.IsOsBacked`,
  `ISessionLockMonitor.IsSupported`, `SecureClipboard.Support` (`Description`, `IsMarkerApplied`).
- **Автоблокировка** (`Services/AutoLock/`): `AutoLockService` (он же `IVaultLocker`) владеет `IdleLockTimer`;
  `AutoLockWindowBinding` подключает к нему ввод/фокус окна (в `App.CreateMainWindow`). Таймер стартует, когда
  после смены экрана хранилище открыто, и останавливается при закрытии; порог меняется вместе с настройками.
  `IdleTimeout` и `ISessionLockMonitor.Locked` → `IUiDispatcher.Post(Lock)`. `Lock()`: `IVaultSession.Lock()`,
  событие `Locked`, переход на Unlock (уходящий экран стирает состояние в `OnNavigatedFrom`). На
  `IVaultSession.Locked` подписаны буфер (очистка, если там наш текст) и `SyncService` (стоп) — так любой путь
  блокировки (таймер, монитор ОС, `Ctrl/Cmd+L`, 🔒) делает одно и то же. `Ctrl+L` / `Cmd+L` —
  tunnel-обработчик `KeyDown` окна (работает и из полей ввода); модификатор — `PlatformServices.CommandModifier`
  → `KeyboardShortcuts`, App ОС не проверяет.
- Синхронизация: `Services/Sync/` — `GoogleAccount` (как `GoogleConnector` в Cli: `sanduq.oauth.json` рядом с exe,
  токен в `SecretStoreDataStore`), `SyncService` (триггеры SYNC.md поверх единственного `SyncEngine`),
  `StatusBarViewModel`/`StatusBarView` в слоте внизу главного экрана, `OpenRemoteViewModel` (открыть из Drive).
  Строки — `Resources/SyncStrings.resx`.
- `Sanduq.App.Tests`: ViewModel'и на временном каталоге + headless-окно (`Avalonia.Headless.XUnit`);
  автоблокировка — на `FakeTimeProvider`, фейковом мониторе и очереди вместо UI-потока.

#### Буфер обмена и toast (`Services/Clipboard`)
- `SecureClipboard.SetSecretAsync(text, clearAfter)` кладёт один элемент: `DataFormat.Text` + маркеры
  `SecretClipboardFormats.For(PlatformServices.ClipboardMarker)` (`SecretDataTransfer.Create`) через
  `IClipboardBackend` (`AvaloniaClipboardBackend` — буфер главного окна, вызовы в UI-потоке).
- Буфер отверг дополнительный формат (исключение) → **запасной вариант**: только текст до конца сессии,
  `Support.IsMarkerApplied = false` + `SupportChanged`. Без `PlatformServices` (тесты) маркер `None`.
  `SecureClipboardSupport.Description` — строка для Настроек → Безопасность → «что поддерживается».
- Очистка: таймер `TimeProvider.CreateTimer` на `clearAfter`; повторное копирование перезапускает его.
  Очищается, **только если в буфере всё ещё наш текст** (сравнение HMAC-SHA256 со случайным ключом процесса —
  сам текст сервис не хранит). Сразу — по `IVaultSession.Locked` и при выходе
  (`ClipboardServices.ClearOnExit` из `desktop.Exit`, ждёт ≤ 1 с: на Windows/macOS буфер переживает процесс).
  Ошибки чтения/очистки глотаются без логирования. `Released` — секрет больше не отслеживается.
- Таймаут — `IClipboardClearSettings`: в приложении — `ISettingsService` (`clipboardClearSeconds`);
  `DefaultClipboardClearSettings` (30 с) — только в контейнере без сервиса настроек (`TryAdd`).
- `ISecretCopyService.CopyAsync(text, CopiedItem)` — для экранов: буфер + `ToastViewModel.ShowCountdown`
  («Пароль скопирован · очистится через 30 с», полоса 1 → 0, шаг 100 мс); `Released` скрывает toast;
  ошибка буфера — `ShowMessage` без отсчёта (3 с). `ToastView` — через DataTemplate (`ContentControl
  Content="{Binding Toast}"` внизу главного экрана).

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
То же — в `sanduq.ts` (`tryMergeFrom` → `'merged' | 'passwordChangedElsewhere'`). Плюс в обоих ядрах: генератор паролей — `Sanduq.Core.Crypto.PasswordGenerator` / `generatePassword`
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
`deleteFolder`, `moveEntry`, `folderTree`, `entriesIn`, `pathOf`, `tags`, `foldersList` / `allFolders`,
`findFolder`, `resolve()`, `search(query)`; ошибки — `Error` (не найдено) и `RangeError` (нарушение ограничений).

`VaultMerger` сливает `folders` и `entries` независимо (`Merge` / `MergeFolders`). Разрешение висячих
ссылок и циклов — одна чистая функция `FolderResolver.Resolve` (C#) / `resolveFolders` (TS), покрытая
общими векторами `test-vectors/folders-and-tags.json`.

**Поиск** `VaultData.Search(query)` (C#) / `Vault.search(query)` (TS) — одинаковое поведение на двух
платформах, общие векторы `test-vectors/search.json`:
- только живые записи; порядок — канонический, как `Entries` / `entriesList`;
- подстрока ищется в `title`, `username`, `url` и каждом теге; **пароль и заметки не ищутся**
  (поиск не должен раскрывать секреты);
- сравнение: обе строки — NFC, затем нижний регистр (C# `ToLowerInvariant()`, JS `toLowerCase()`),
  затем ординальное вхождение (`Contains(…, Ordinal)` / `includes`); запрос обрезается по краям (`Trim` / `trim`);
- пустой или пробельный запрос (C#: и `null`) — все живые записи.
- Известные расхождения регистра (редкие символы, не покрыты векторами): JS `toLowerCase` даёт для `İ`
  (U+0130) `i̇` (два символа), C# оставляет `İ`; `Σ` в конце слова JS понижает в `ς`, C# — в `σ`.
  Кириллица, латиница, эмодзи совпадают.

### Хранение на Desktop
- `DataDir/vault.sanduq` — локальная копия (тот же зашифрованный формат).
- `DataDir/sync-state.json` — `SyncState` (секретов не содержит).
- OAuth refresh token — через `ISecretStore`: `Sanduq.Platform.OAuth.SecretStoreDataStore` (`IDataStore` для
  `Google.Apis.Auth`), ключи `google-oauth/{тип}/{ключ}` + индекс `google-oauth/index` для `ClearAsync`.
  Класс в Platform, потому что там `ISecretStore`, а Sync от Platform не зависит; App и Cli берут его оттуда.
  С запасным хранилищем (Linux без Secret Service) токен доступен только при открытом vault: Cli в этом
  случае входит во временное хранилище в памяти и переносит токен после открытия/создания vault.
- `ConfigDir/settings.json` — настройки (таймауты, тема), без секретов; формат — §2.3 «Настройки».

### OAuth на Desktop
`GoogleWebAuthorizationBroker` (loopback redirect `http://127.0.0.1:<port>` + PKCE), тип клиента
«Desktop app» — один клиент для всех трёх ОС. Браузер открывается системный (`Process.Start` /
`open` / `xdg-open`). Client ID/secret — из `sanduq.oauth.json` рядом с исполняемым файлом
(в `.app` — `Contents/Resources`), не в репозитории (см. `GOOGLE_SETUP.md`). Реализация —
`Sanduq.Sync.GoogleAuth`: `AuthorizeAsync(…, usePkce: true, …)` с `LocalServerCodeReceiver`
(`http://127.0.0.1:<свободный порт>/authorize/`), scope только `drive.file`; без сохранённого входа
`LoadAsync` возвращает `null` (браузер не открывается). Нет файла / не тот формат — `OAuthConfigException`
с понятным сообщением и ссылкой на `GOOGLE_SETUP.md`.

### Сборка Desktop
| ОС | RID | Артефакт |
|---|---|---|
| Windows | `win-x64`, `win-arm64` | self-contained single-file `.exe` (zip); позже MSIX |
| macOS | `osx-arm64`, `osx-x64` | `Sanduq.app` (Info.plist, иконка `.icns`), `codesign` + `notarytool`, `.dmg` |
| Linux | `linux-x64`, `linux-arm64` | AppImage; `.desktop`-файл и иконка; опционально `.deb` |

NuGet-пакет `libsodium` содержит нативные библиотеки для всех этих RID.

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
| Безопасность экрана | `expo-screen-capture` (запрет скриншотов/превью в Recents) |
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
| Автозаполнение (v1.1) | Autofill Service | AutoFill Credential Provider Extension (отдельная цель Xcode) |

Код, зависящий от платформы, — только в `src/services/*.android.ts` / `*.ios.ts` (разрешение по
расширению в Metro). Экраны и `src/sync` — общие.

Подключение общих пакетов (`packages/core`, `packages/sync`): `metro.config.js` → `watchFolders` с их `src/`,
импорт относительным путём `../../../../packages/core/src/sanduq`, `…/packages/sync/src/SyncEngine`. npm workspaces для
`mobile/app` не используются (решение владельца 2026-12-10); у него свой `package-lock.json`.
Пакеты не знают про React/Expo/DOM; `packages/*`, `web/` и `electron/` — npm workspaces с одним корневым `package-lock.json`.

```
mobile/app/
  app/                      Expo Router: (auth)/welcome, (auth)/unlock, (vault)/index, entry/[id], entry/edit, settings
  src/sync/                 GoogleAuth, LocalVaultStore, SyncController, runtime (SyncEngine и GoogleDriveRemote —
                            в packages/sync) — зеркало Sanduq.Sync
  src/services/             sodium.ts, clipboard.ts, biometric.ts, autolock.ts
                            + screenGuard(.android|.ios).ts, supportInfo.ts; modules/sanduq-clipboard — локальный Expo-модуль
                            (Kotlin/Swift: IS_SENSITIVE / localOnly+expirationDate; без него — запасной expo-clipboard)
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
