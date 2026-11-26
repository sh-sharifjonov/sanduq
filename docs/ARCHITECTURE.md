# Архитектура Sanduq

## 1. Общая схема

```
┌──────────── Desktop (Windows, C#) ────────────┐      ┌──────────── Android (React Native) ───────────┐
│ Sanduq.App (Avalonia, MVVM)                   │      │ app/ (Expo Router, экраны, zustand)           │
│   ↓                                           │      │   ↓                                           │
│ Sanduq.Sync  SyncEngine                       │      │ app/src/sync  SyncEngine (та же логика)       │
│   ├─ LocalVaultStore   (%LOCALAPPDATA%)       │      │   ├─ LocalVaultStore (expo-file-system)       │
│   └─ GoogleDriveRemote (Drive REST v3)        │      │   └─ GoogleDriveRemote (fetch + REST v3)      │
│   ↓                                           │      │   ↓                                           │
│ Sanduq.Core  формат v1, крипто, merge  ◄──── VAULT_FORMAT.md ────►  core/sanduq.ts (то же ядро)      │
│   └─ libsodium (P/Invoke)                     │      │   └─ react-native-libsodium                   │
└───────────────────────┬───────────────────────┘      └───────────────────────┬───────────────────────┘
                        │  HTTPS, OAuth 2.0 (scope drive.appdata)              │
                        └──────────────►  Google Drive пользователя  ◄─────────┘
                                          appDataFolder/vault.sanduq  (только шифротекст)
```

Сервера нет. Каждый пользователь хранит данные в своём Drive. Разработчик не имеет к ним доступа.

## 2. Desktop — проекты

| Проект | Ответственность | Зависимости |
|---|---|---|
| `Sanduq.Core` ✅ | Формат v1, Argon2id/XChaCha20, `Vault`, `VaultData`, `VaultMerger` | libsodium (native) |
| `Sanduq.Sync` | `IRemoteVaultStorage`, `ILocalVaultStore`, `GoogleDriveRemote`, `SyncEngine`, `SyncState` | Core, `Google.Apis.Drive.v3`, `Google.Apis.Auth` |
| `Sanduq.App` | Avalonia UI, ViewModels, сервисы платформы (`ISecretStore`, `IClipboardService`, `IIdleMonitor`) | Sync, Core, Avalonia 11, CommunityToolkit.Mvvm |
| `Sanduq.Sync.Tests`, `Sanduq.App.Tests` | Тесты без сети и без UI-потока где возможно | — |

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

public sealed class SyncEngine   // логика — в docs/SYNC.md
{
    public Task<SyncResult> SyncAsync(Vault vault, CancellationToken ct);
}
```

### Изменение Sanduq.Core для синхронизации (milestone M1)
Сейчас `Vault.MergeFrom(remoteJson, masterPassword)` требует пароль. Для фоновой синхронизации нужно:

```csharp
public enum MergeOutcome { Merged, PasswordChangedElsewhere }

// Если kdf+key удалённого файла совпадают с локальными — расшифровывает data ключом из памяти.
// Иначе возвращает PasswordChangedElsewhere: UI просит новый мастер-пароль и вызывает MergeFrom(json, password).
public MergeOutcome TryMergeFrom(string remoteJson);
```
То же — в `sanduq.ts` (`tryMergeFrom`). Плюс в обоих ядрах: генератор паролей (см. `SECURITY.md` §5).

### Хранение на Desktop
- `%LOCALAPPDATA%\Sanduq\vault.sanduq` — локальная копия (тот же зашифрованный формат).
- `%LOCALAPPDATA%\Sanduq\sync-state.json` — `SyncState` (секретов не содержит).
- `%LOCALAPPDATA%\Sanduq\google-token.bin` — OAuth refresh token, зашифрован **DPAPI** (CurrentUser),
  через собственный `IDataStore` для `Google.Apis.Auth`.
- `%APPDATA%\Sanduq\settings.json` — настройки (таймауты, тема).

### OAuth на Desktop
`GoogleWebAuthorizationBroker` (loopback redirect `http://127.0.0.1:<port>` + PKCE), тип клиента
«Desktop app». Client ID/secret — из `sanduq.oauth.json` рядом с exe (не в репозитории, см. `GOOGLE_SETUP.md`).

## 3. Android — структура `mobile/app`

| Задача | Решение |
|---|---|
| Фреймворк | Expo (актуальный SDK), **dev build** (`expo-dev-client`), Expo Router |
| Крипто | `react-native-libsodium` → передаётся в `../core/src/sanduq.ts` как `Sodium` |
| Google вход | `@react-native-google-signin/google-signin`, scope `drive.appdata`, `getTokens()` → access token |
| Drive | REST v3 через `fetch` (multipart upload), без SDK |
| Локальные файлы | `expo-file-system` (`documentDirectory/vault.sanduq`, `sync-state.json`) |
| Быстрая разблокировка | `expo-secure-store` с `requireAuthentication: true` (vault key под биометрией) + `expo-local-authentication` |
| Безопасность экрана | `expo-screen-capture` (запрет скриншотов/превью в Recents) |
| Буфер обмена | `expo-clipboard` + очистка по таймеру |
| Состояние | `zustand`; vault держится только в памяти, не в persist-хранилище |
| Автоблокировка | `AppState` → background дольше N секунд → `vault.lock()` |

Подключение ядра: `metro.config.js` → `watchFolders: [path.resolve(__dirname, '../core')]`,
импорт `../core/src/sanduq`. Ядро не знает про React/Expo.

```
mobile/app/
  app/                      Expo Router: (auth)/welcome, (auth)/unlock, (vault)/index, entry/[id], entry/edit, settings
  src/sync/                 SyncEngine, GoogleDriveRemote, LocalVaultStore — зеркало Sanduq.Sync
  src/services/             sodium.ts, clipboard.ts, biometric.ts, autolock.ts
  src/store/                vaultStore.ts (zustand)
  src/ui/                   компоненты и тема
```

## 4. Принципы
- **Ядро — единый источник истины о формате**; UI и Sync работают только через `Vault`/`VaultData`.
- **Локальная копия первична**: правки сразу пишутся локально, Drive — способ доставки на другие устройства.
  Офлайн-режим работает всегда.
- **Синхронизация идемпотентна и самоисцеляется** (см. `SYNC.md`): любая гонка исправляется следующим синком.
- **Одинаковая логика Sync на двух платформах**: при изменении `SYNC.md` правятся обе реализации и тесты.
