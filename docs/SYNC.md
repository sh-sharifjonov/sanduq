# Синхронизация

Один алгоритм на всех клиентах — `packages/sync/src/SyncEngine.ts` (веб, Electron, mobile). Прежний C#-порт (`Sanduq.Sync`) удалён на L1, 2026-12-14.

## Данные
- **Remote**: видимый файл `Sanduq/vault.sanduq` в «Моём диске» (ADR 0009; находится по `appProperties`, не по пути; C#-desktop пока `appDataFolder/vault.sanduq`). Метаданные Drive: `id`, `version` (монотонно растёт при любом изменении).
- **Local**: `vault.sanduq` + `sync-state.json`:
  ```json
  { "remoteFileId": "1AbC…", "lastSyncedVersion": 42, "lastSyncedAt": "2026-11-26T09:00:00Z", "dirty": true }
  ```
  `dirty = true` — есть локальные изменения, ещё не загруженные в Drive.

## Когда синхронизировать
- сразу после разблокировки;
- после сохранения изменений (debounce 2 с);
- при возврате приложения на передний план;
- каждые 5 минут, пока хранилище разблокировано;
- кнопкой «Синхронизировать».

Одновременно выполняется только один синк (мьютекс / флаг); повторный запрос во время синка
ставит «ещё один прогон после текущего». Несколько запросов во время одного прогона схлопываются
в **один** дополнительный прогон; все они получают его результат.

### Desktop App (C# `SyncService`, удалён на L1) — исходные правила клиента; веб и Electron — `UI.md` §5.7
- Один `SyncEngine` на приложение (singleton), удалённое хранилище — текущий вход в Google
  (`IGoogleAccount`); без входа синк не запускается, статус «не выполнен вход в Google».
- Старт — при показе главного экрана после разблокировки (строка статуса), стоп — при блокировке любым путём
  (`IVaultSession.Locked`): таймеры снимаются, текущий прогон отменяется. Уход в Настройки синк не останавливает.
- Правка → `IVaultSession.SaveAsync` → `SyncEngine.SaveLocalAsync` (dirty; единственный путь записи, поэтому
  счётчик сохранений движка видит и правки во время загрузки) → `Saved` → синк через 2 с после **последнего**
  сохранения. Сохраняет локально всегда, даже без входа в Google.
- Итог `Merged` → `ISyncService.VaultChanged` → главный экран перестраивается, сохраняя выбор.
- Выход из Google (Настройки) — `SignOutAsync`: токен удаляется, вход в памяти забывается, текущий прогон
  отменяется, статус «не выполнен вход в Google».
- Активация окна запускает синк не чаще раза в 30 с (фокус переключается часто, каждый синк — запрос к Drive).
- `Offline` → повтор через `RetryAfter` (`SyncBackoff`); любой другой итог снимает таймер повтора.
- `NeedsPassword` → диалог пароля → `MergeWithPasswordAsync`; неверный пароль — диалог остаётся.
  Если файл оказался чужим (`DifferentVault`), тот же удалённый файл пароль больше не спрашивает.
  Argon2 здесь идёт в UI-потоке (`MergeFrom` правит открытый vault) — окно на долю секунды не отвечает.
- `RemoteMissing` → подтверждение «загрузить заново» → `RecreateRemoteAsync`.
- Веб: те же три диалога (`mergeWithPassword`, `recreateRemote`, `openRemote` для «Открыть хранилище из Drive» и `overwriteRemote` для «Заменить файл в Drive моим» при `differentVault`) — `docs/UI.md` §5.7.
- Welcome «Войти через Google»: вход в браузере → в Drive есть файл — экран пароля → `OpenRemoteAsync`
  (существующий локальный файл не перезаписывается); нет — подсказка создать хранилище (первый синк загрузит его).

### TS: `packages/sync` (общий пакет) и Mobile App (`mobile/app/src/sync`)
- `packages/sync/src/SyncEngine.ts` — порт `SyncEngine.cs` 1:1 (те же итоги, `dirty` со снимком, дубликаты, один прогон + один
  дополнительный; отмена — `AbortSignal`, итоги — строки `'upToDate' | 'uploaded' | …`). Тесты — `packages/sync/test/syncEngine.test.ts`.
- `packages/sync/src/GoogleDriveRemote.ts`, `syncTypes.ts` — там же; тесты Drive-уровня — `packages/sync/test/googleDriveRemote.test.ts`.
  `GoogleAuth.ts`, `LocalVaultStore.ts`, `SyncController.ts`, `runtime.ts` — в `mobile/app/src/sync`.
- `GoogleDriveRemote.ts` — Drive v3 через `fetch` (только `https://www.googleapis.com`), загрузка `uploadType=multipart`
  (создание `POST`, обновление `PATCH`), таблица ошибок выше; на 401 токен обновляется один раз
  (`clearCachedAccessToken` + `getTokens`), таймаут запроса 30 с → `Transient`.
- `GoogleAuth.ts` — `@react-native-google-signin/google-signin`, scope только `drive.file`; токены хранит SDK.
- `SyncController.ts` — триггеры и статус: после разблокировки; через 2 с после последнего сохранения; при возврате
  в foreground (`AppState`, не чаще раза в 30 с, как на Desktop); таймер 5 мин; pull-to-refresh на корне хранилища.
  `Offline` → повтор через `retryAfterMs` (`SyncBackoff`), любой другой итог снимает таймер. `NeedsPassword` → диалог
  пароля; `DifferentVault` — тот же удалённый файл пароль больше не спрашивает; `RemoteMissing` → подтверждение.
  Блокировка (`vaultStore.lock`) останавливает таймеры, отменяет прогон и очищает буфер обмена, если там ещё наш текст.
- Без идентификаторов OAuth-клиента (`.env`) или без входа синк не запускается: хранилище работает локально,
  в шапке — «Вход в Google не настроен» / «Не выполнен вход в Google».
- Welcome: «Войти в Google и открыть хранилище из Drive» → в Drive есть файл — экран пароля → `OpenRemoteAsync`
  (`vaultStore.openFromDrive`); нет — подсказка создать хранилище.

## Алгоритм `SyncAsync(vault)`

```
info = remote.GetInfo()

if info == null:                                   # в Drive файла нет
    info = remote.Upload(vault.Save(), existing: null)
    state = {fileId: info.id, lastSyncedVersion: info.version, dirty: false}
    return Uploaded

if info.version == state.lastSyncedVersion:        # удалённо ничего не менялось
    if state.dirty:
        info = remote.Upload(vault.Save(), info)
        state.lastSyncedVersion = info.version; state.dirty = false
        return Uploaded
    return UpToDate

# удалённо есть изменения
(json, info) = remote.Download()
outcome = vault.TryMergeFrom(json)
if outcome == PasswordChangedElsewhere:
    return NeedsPassword(json)                     # UI спросит новый пароль → vault.MergeFrom(json, pwd) → повторить SyncAsync
# Merged — в том числе когда пароль сменили здесь, а в Drive ещё старый заголовок: новый пароль сохраняется

local.WriteVault(vault.Save())                     # результат слияния — сразу локально
info = remote.Upload(vault.Save(), info)           # и в Drive (даже если локально не было правок — дешевле, чем сравнивать)
state.lastSyncedVersion = info.version; state.dirty = false
return Merged
```

Каждое изменение `state` сохраняется в `sync-state.json` сразу.

### Уточнения (реализация `SyncEngine`; TS-пакет — порт C# 1:1)
- **«Удалённо ничего не менялось»** = совпали и `version`, и `fileId` с `state`. Номер версии
  у пересозданного файла может совпасть случайно — другой `fileId` считается удалённым изменением.
- **`state` читается после `GetInfo`** — чтобы правка, сохранённая во время запроса, уже была видна как `dirty`.
- **`dirty` и правки во время загрузки.** Локальные сохранения идут через движок (`SaveLocalAsync`:
  записать `vault.Save()` локально, `dirty = true`). Движок считает сохранения; после загрузки `dirty`
  снимается, **только если** с момента снимка `vault.Save()` новых сохранений не было. Иначе правка,
  сделанная, пока шёл upload, осталась бы с `dirty = false` и не попала бы в Drive.
  Запись локального файла и снимок для загрузки выполняются под одним замком, `vault.Save()` — внутри
  него: более старый снимок не может перезаписать локально результат слияния.
- **`lastSyncedAt`** обновляется при любом успешном итоге, включая `UpToDate` («проверено N минут назад»).
- **Файл пропал из Drive** (`info == null`, но `state.remoteFileId` задан): **не** загружать молча —
  итог `RemoteMissing`; после подтверждения пользователя `RecreateRemoteAsync` забывает старый
  `fileId` и загружает локальную копию (строка «есть / нет» таблицы первого запуска). Если
  `remoteFileId` ещё не было (хранилище только что создано) — загрузка сразу, как в алгоритме.
- **Формат v2:** слияние без пароля и с паролем идёт по `kid` и `keyring` (`VAULT_FORMAT.md` §7.6): свои ротации
  принимаются, чужое хранилище — `DifferentVault`; `sameVault` (по `vaultId`, без расшифровки) выбирает подсказку UI.
- **`NeedsPassword` → пароль** — `MergeWithPasswordAsync(vault, json, pwd)`: `vault.MergeFrom`,
  локальное сохранение (уже с заголовком нового пароля), затем `SyncAsync`. Неверный пароль —
  `WrongPassword`, ничего не изменено.
- **Другой vault key** без пароля не отличить от смены пароля: `TryMergeFrom` вернёт
  `PasswordChangedElsewhere` → `NeedsPassword`. Различие видно после ввода пароля: `MergeFrom`
  бросает «different vault» → итог `DifferentVault`, локальные данные и Drive не тронуты.
  (Если пароль чужого хранилища другой — это неотличимо от `WrongPassword`.)
- **«Нет локально, есть в Drive»** — `OpenRemoteAsync(pwd)`: download → `Vault.Open` → локальный файл
  и `state = {fileId, version, dirty: false}` (без лишнего upload).
- **Отмена** (`CancellationToken`) — исключение `OperationCanceledException`, `state` не меняется
  (если upload успел пройти, следующий синк увидит новую `version`, скачает и сольёт — без потерь).
- Движок не потокобезопасен относительно `Vault`: обращения к vault идут в контексте вызывающего
  (без `ConfigureAwait(false)`), App вызывает синк с UI-потока.

### Итоги `SyncAsync`
`UpToDate`, `Uploaded`, `Merged` — успех; `NeedsPassword` (+ удалённый JSON), `WrongPassword`,
`DifferentVault`, `RemoteMissing`; ошибки из таблицы ниже — `Offline` (+ `RetryAfter`),
`AuthRequired`, `AccessRevoked`, `RemoteCorrupted`, `UpdateRequired`. Ошибки сети и формата
возвращаются итогом, а не исключением.

## Почему гонки безопасны
Drive v3 не даёт условной записи («загрузить, только если version == N»). Возможна гонка:
A и B одновременно прочитали версию 10, оба загрузили — в Drive осталась версия B.

Изменения A не теряются: они есть в **локальной** копии A. На следующем синке A видит,
что `version` ≠ `lastSyncedVersion`, скачивает версию B, сливает со своей и загружает результат.
Поэтому правило: **локальная копия никогда не перезаписывается удалённой без слияния**.

Дополнительная страховка: Drive хранит ревизии файла (~30 дней / 100 ревизий).

Единственное исключение из правила — явное «Заменить файл в Drive моим» при `differentVault` (`SyncEngine.overwriteRemote`): после подтверждения пользователя локальная копия записывается поверх файла в Drive без слияния. Файла нет — `remoteMissing`; файл изменился между двумя чтениями `getInfo` перед записью (или идёт синк) — `remoteChanged`, ничего не записано, клиент запускает обычный синк. Drive v3 не даёт условной записи по etag, поэтому окно гонки сужено, но не закрыто. Прежняя версия остаётся в ревизиях Drive на тот же срок (по документации Drive; на живом аккаунте не проверено), так что это не гарантированный откат.

### Mobile: режим «только Drive» (настройка «Хранить копию на устройстве» выкл, по умолчанию)
Формат, `SyncEngine` и правила слияния те же; меняется только то, как долго живёт локальный файл.
- Разблокировка: локального файла нет → `SyncEngine.downloadRemote` (файл в память, версия — в `sync-state.json`,
  секретов там нет) → `Vault.open`. Нет связи / нет файла в Drive → хранилище не открывается, сообщение пользователю.
  Если на устройстве лежат неотправленные правки — открывается этот файл, затем обычный синк сливает его с Drive.
- Правка: `saveLocal` как всегда пишет **зашифрованный** файл и ставит `dirty` (расшифрованное на диск не пишется никогда);
  после успешной загрузки (`upToDate` / `uploaded` / `merged`) `SyncEngine.discardLocalIfClean` удаляет файл — под тем же
  замком, что и `saveLocal`, и только при `!dirty` и известном `remoteFileId`. Пока файл есть — «Изменения не отправлены в Drive».
- Переключатель: выкл → то же удаление, если уже отправлено, иначе после ближайшей загрузки; вкл → текущий зашифрованный файл
  пишется на устройство. Первый запуск «в Drive есть» не сохраняет файл (`openRemote(…, persistLocal = false)`).
- Без `vault.sanduq` устройство «знает» хранилище по `remoteFileId` в `sync-state.json` (экран Unlock, а не Welcome).

### Mobile: зеркало локальной копии (владелец, 2026-12-11)
Когда «Хранить копию на устройстве» вкл, пользователь может выбрать папку, куда дублируется зашифрованный `vault.sanduq`.
**Источник правды — всегда файл в закрытой папке приложения** (атомарно: tmp → move, как раньше). Выбранная папка — только зеркало:
после каждой успешной локальной записи туда пишется тот же файл. `sync-state.json` и `settings.json` в зеркало не попадают.
- **Android:** «Папка для базы…» — системный выбор папки (SAF, `StorageAccessFramework.requestDirectoryPermissionsAsync` из
  `expo-file-system/legacy`; постоянное разрешение берёт модуль). URI — в `settings.json` (`localFolderUri`). SAF не умеет
  rename, запись в зеркало идёт прямо в файл и при обрыве может оставить обрезанный файл — поэтому это не источник. Существующий
  файл находится по имени (`readDirectoryAsync`) и перезаписывается; `vault.sanduq (1)` не создаётся.
- **iOS:** произвольная папка в Expo ненадёжна; Documents открыт в «Файлы → На iPhone → Sanduq» (`UIFileSharingEnabled`,
  `LSSupportsOpeningDocumentsInPlace` в app.json). Файл в Documents — сам источник.
- **Сбой зеркала** (доступ отозван, папка удалена, диск): сохранение не падает, приватный файл не трогается, в Настройках сообщение.
- **Смена папки:** текущая копия пишется в новую, читается обратно и сверяется, затем удаляется файл в старой; ошибка — зеркало прежнее.
  «Не дублировать в папку» удаляет файл в папке.
- **Импорт:** если приватной копии нет (переустановка, очистка данных), а в выбранной папке лежит файл — он принимается, когда это
  JSON с `format: sanduq`, `version: 1`; настоящая проверка — расшифровка мастер-паролем при разблокировке.
  Ограничение: после переустановки настройки сброшены, поэтому папку нужно выбрать заново (Настройки → «Папка для базы…»).

### Electron: offline-first (решение владельца 2026-12-11)
Хранилище — локальный `.sanduq`, Google необязателен. Файл есть → открывается без Google; синхронизация идёт только если Google подключён (нет токена — индикатор «Только на этом компьютере», «Подключить Google Drive»). Файла нет → «Создать» (без Google, без upload), «Открыть файл…» или «Взять из Google Drive»: вход, затем показ найденного файла (имя, время) и скачивание **только после подтверждения**; локальный файл пишется после успешного ввода мастер-пароля. Если после подключения в Drive другое хранилище — диалоги differentVault, молчаливой замены нет.

### Веб: только Drive (решение владельца 2026-12-11)
Только desktop (Electron, файл `.sanduq`) и mobile хранят хранилище локально и работают без сети. Браузер получает базу **только** из Drive — тот же механизм, что у mobile в режиме «только Drive», но без переключателя:
- Старт: вход в Google обязателен. Drive отвечает и файл есть → `SyncEngine.downloadRemote` (в память, версия — в IndexedDB `sync-state`, секретов нет) → Unlock → `Vault.open` (Argon2 в worker). Файла нет → создание, сразу upload. Drive недоступен → «Веб-версия работает только через Google Drive — нет связи…», ничего не открывается.
- Правка: `saveLocal` пишет **зашифрованный** файл в IndexedDB (`dirty`), после успешной загрузки `discardLocalIfClean` удаляет его (под замком движка). Пока файл есть — «Изменения не отправлены в Drive»; при блокировке или закрытии вкладки с неотправленными правками копия остаётся и при следующем старте открывается и синхронизируется первой.
- Старая копия в IndexedDB (прежнее поведение) считается такой же неотправленной копией: открыть, синк, удалить, когда `!dirty`.
- Если создание не смогло загрузить файл, новое зашифрованное хранилище остаётся как неотправленная копия.

## Первый запуск на устройстве

| Локально | В Drive | Действие |
|---|---|---|
| нет | нет | «Создать хранилище» → мастер-пароль ×2 → `Vault.Create` → upload |
| нет | есть | «Открыть хранилище» → мастер-пароль → download → `Vault.Open` → сохранить локально |
| есть | нет | Загрузить локальное (вход в другой Google-аккаунт / удалили в Drive) — с подтверждением |
| есть | есть, тот же vault key | Обычный синк |
| есть | есть, **другой** vault key | Ошибка «В этом Google-аккаунте другое хранилище». Варианты: открыть удалённое (локальное сохраняется как `vault.backup-<дата>.sanduq`) или отмена |

## Ошибки
| Ошибка | Поведение |
|---|---|
| Нет сети / 5xx / 429 | `dirty` остаётся, повтор с экспоненциальной задержкой (5 с → 5 мин), индикатор «офлайн» |
| 401 | Обновить токен; не вышло → статус «Нужен вход в Google», данные локально доступны |
| 403 (scope отозван) | Статус «Доступ к Drive отозван», кнопка «Войти снова» |
| `VaultFormatException` удалённого файла | **Не** перезаписывать Drive. Показать ошибку, предложить восстановить из ревизии Drive |
| Неизвестная `version` формата (новее) | «Обновите приложение», запись в Drive запрещена |

Реализация `IRemoteVaultStorage` переводит HTTP-ошибки в `RemoteStorageException(Kind)`:
`Transient` (нет сети, 5xx, 429, таймаут; `HttpRequestException` / `TimeoutException` движок тоже
считает `Transient`) → `Offline`; `Unauthorized` (401 и токен не обновился — обновление делает сама
реализация) → `AuthRequired`; `Forbidden` (403) → `AccessRevoked`. Во всех случаях `state` не меняется,
`dirty` остаётся. Задержка повтора — `SyncBackoff`: 5 с, 10 с, 20 с … ≤ 5 мин по числу временных
ошибок подряд, сброс после любого ответа Drive; таймер повтора — забота App. Повреждённый и «новый»
удалённый файл различаются по полю `version` (`format = "sanduq"`, `version` > поддерживаемой →
`UpdateRequired`, иначе `RemoteCorrupted`).

## Drive REST — используемые вызовы
- `GET files?spaces=drive&q=appProperties has { key='sanduqVault' and value='1' } and trashed = false&fields=nextPageToken,files(id,version,modifiedTime,createdTime)&pageSize=100`
  — все страницы (`pageToken`), пока есть `nextPageToken`
- `GET files/{id}?alt=media`
- Папка: `GET files?spaces=drive&q=appProperties has { key='sanduqFolder' and value='1' } and mimeType = 'application/vnd.google-apps.folder' and trashed = false`; нет — `POST files` (`name: "Sanduq"`, папка, `appProperties: {sanduqFolder: "1"}`).
- Создание — `POST upload/drive/v3/files` (`name: "vault.sanduq"`, `parents: [folderId]`, `appProperties: {sanduqVault: "1"}`,
  `mimeType: application/octet-stream`), обновление — `PATCH upload/drive/v3/files/{id}`; оба с
  `fields=id,version,modifiedTime,createdTime`. Desktop (`Google.Apis.Drive.v3`) загружает протоколом
  `uploadType=resumable` (так делает библиотека; файл — один чанк), Mobile может использовать
  `multipart` / `media` — на результат это не влияет.
- `DELETE files/{id}` — только для лишних файлов (ниже); 404 — не ошибка.
- `GET about?fields=user/emailAddress` — адрес аккаунта для строки статуса (доступен со scope `drive.file`,
  scope не расширяется). Ошибка не мешает входу и синку; не получен — повтор перед следующим синком.
- `DownloadAsync` сначала читает метаданные (`version`), потом содержимое: содержимое может оказаться
  новее версии, но не старее — худший случай — лишнее слияние на следующем синке.

### Несколько файлов хранилища в Drive
Переименование и перенос файла пользователем допустимы (поиск по свойству). Файл в корзине не находится — для `SyncEngine` это «файла нет»
(`remoteMissing`); отдельное сообщение «в корзине Drive» пока не реализовано (нужен второй запрос с `trashed = true`). Удалять чужие
дубликаты автоматически нельзя — правило ниже.
Возникают при гонке создания (два устройства одновременно увидели пустой Drive) или при повторе
создания после таймаута, когда первый запрос на самом деле прошёл.
- **Основной файл** — самый старый по `createdTime`, при равенстве — меньший `id` (Ordinal). Все
  обычные операции (`GetInfo` / `Download` / `Upload`) работают только с ним; остальные — «лишние»
  (`IRemoteVaultStorage.ListDuplicatesAsync`).
- В начале каждого прогона `SyncEngine` скачивает лишние файлы и сливает их в vault **без пароля**
  (`TryMergeFrom`). Если хоть один слит — локальное сохранение (`dirty = true`), и обычный алгоритм
  загружает результат в основной файл. Слитые лишние файлы удаляются **только** после итога
  `Uploaded` / `Merged` (их содержимое уже в основном файле); ошибка удаления игнорируется — следующий
  прогон сольёт и удалит их снова.
- Лишний файл, который без пароля не сливается (`PasswordChangedElsewhere`: другое хранилище или другой
  пароль) или не читается (`VaultFormatException`), **не трогается** — ни слияния, ни удаления. Его можно
  восстановить вручную; автоматическое удаление чужих данных запрещено.

### Ошибки HTTP → `RemoteStorageException` (`GoogleDriveRemote`)
| Ответ | `Kind` | Итог синка |
|---|---|---|
| 401 (после попытки обновить access token) | `Unauthorized` | `AuthRequired` |
| refresh-токен отклонён (`invalid_grant`, `invalid_client` …) | `Unauthorized` | `AuthRequired` |
| 403 с причиной `rateLimitExceeded` / `userRateLimitExceeded` | `Transient` | `Offline` |
| 403 прочие (scope отозван, нет доступа) | `Forbidden` | `AccessRevoked` |
| 404 (файл удалили между запросами) | `Transient` | `Offline`; следующий синк увидит, что файла нет → `RemoteMissing` |
| 429, 5xx, 408, прочие коды; нет сети; таймаут; 5xx/429 от token endpoint | `Transient` | `Offline` |

Отмена вызывающим (`CancellationToken`) не переводится — `OperationCanceledException`. Повторов внутри
библиотеки нет (`ExponentialBackOffPolicy.None`): задержку задаёт `SyncBackoff`.

## Ревизии Drive и ротация vault key (ADR 0008, решение 6)
Любая смена слотов (пароль, KDF, код восстановления) — ротация: новый vault key и `kid`. Старые ревизии файла в Drive остаются зашифрованы
прежним ключом, поэтому пользователь в диалоге ротации выбирает, удалять ли их (галочка «Удалить старые версии из Google Drive», по умолчанию да).
- **Интерфейс** `RemoteVaultStorage` (необязательные методы): `listRevisions(fileId)` → `{id, modifiedTime}[]` по времени Drive; `deleteRevision(fileId, id)`
  (404 — не ошибка). Drive REST v3: `GET files/{id}/revisions?fields=nextPageToken,revisions(id,modifiedTime)` и `DELETE files/{id}/revisions/{revId}`;
  scope по-прежнему `drive.file`. Текущую ревизию Drive удалить не даёт — мы её и не трогаем.
- **Отметка в `sync-state.json`** (секретов нет): `rotation: { uploadedAt, purge }`. `SyncEngine.saveRotated(vault, purge)` под замком записывает
  ротированный файл локально, ставит dirty и отметку `{ uploadedAt: null, purge }`. Первая загрузка снимка, взятого **после** ротации, записывает
  `uploadedAt` = `modifiedTime` Drive этой загрузки (снимок, снятый до ротации и ушедший в Drive позже, не считается).
- **Удаление:** `purge` = true и `uploadedAt` известен → после синка удаляются все ревизии с `modifiedTime < uploadedAt`, затем отметка снимается.
  Сеть/403 не отменяют ротацию: отметка остаётся, повтор при следующем синке.
- **Галочка снята:** `oldRevisions()` → `{ count, until }` (`until` = `uploadedAt` + 30 дней), Настройки показывают «В Drive N версий до смены пароля,
  Google удалит их сам до <дата>»; `deleteOldRevisions()` («Удалить сейчас») ставит `purge` и удаляет, ошибки Drive — исключением.
- **Не под контролем приложения:** экспорт `.sanduq`, сделанный пользователем, и локальные файлы устройств, ещё не получивших ротацию.
- **needsPassword:** `SyncResult.sameVault` — `vaultId` удалённого файла совпадает с нашим (пароль сменили на другом устройстве), иначе в Drive другое хранилище.
- Тесты: `packages/sync/test/revisions.test.ts`.

## Локальное хранилище (`FileLocalVaultStore`)
`DataDir/vault.sanduq` и `DataDir/sync-state.json`. Запись атомарная: `<имя>.<guid>.tmp` в том же
каталоге → flush на диск → `File.Move(tmp, target, overwrite: true)`; при ошибке tmp удаляется,
прежний файл цел. Оставшийся от сбоя `*.tmp` чтение игнорирует. Испорченный `sync-state.json` читается
как состояние по умолчанию (без `lastSyncedVersion` следующий синк скачает и сольёт — безопасно).
Права `0600`: Sync не знает про ОС, поэтому принимает хук `protectNewFile(path)` — он вызывается для
каждого нового tmp до записи содержимого, rename сохраняет права. На Unix C#-`Sanduq.Platform` (удалён на L1) передавал
`File.SetUnixFileMode(p, UserRead | UserWrite)`, на Windows — ничего (ACL профиля). Права каталога
`0700` выставляет Platform при создании `DataDir`.

## Тесты (обязательные)
`FakeRemoteStorage` (в памяти, с управляемой `version`) + два `Vault` = два устройства:
1. Создание, когда в Drive пусто.
2. UpToDate без лишних загрузок.
3. Локальная правка → upload.
4. Удалённая правка → merge без потери локальной.
5. Гонка: оба загрузили — после следующего синка у обоих все изменения.
6. Смена пароля на другом устройстве → `NeedsPassword` → после ввода — успех.
7. Ошибка сети → `dirty` сохранён, следующий синк догоняет.
8. Повреждённый удалённый файл → Drive не перезаписан.
9. Другой vault key → ошибка, локальные данные целы.

`GoogleDriveRemote` — на фейковом HTTP (`FakeDriveHandler`: `HttpMessageHandler` через
`IHttpClientFactory` библиотеки, без сети):
10. Маппинг ответов 200/401/403/404/429/5xx и ошибок транспорта/токена в `RemoteErrorKind`; отмена не маппится.
11. Пагинация списка; выбор основного файла по `createdTime` / `id`.
12. Лишний файл того же хранилища сливается в основной и удаляется; файл другого хранилища не трогается.

### Межклиентский e2e «веб ↔ Android» (`mobile/app/e2e`)
`npm run test:e2e` в `mobile/app` (нужны `npm ci` в корне и в `mobile/app` и Chromium: `npx playwright-core install --only-shell chromium`);
в CI — `.github/workflows/e2e.yml`. Сеть, секреты и аккаунт Google не нужны.
- **Веб** — боевая сборка (`vite build` во временную папку) в headless Chromium с заголовками из `_headers`, то есть с настоящей CSP;
  действия — через интерфейс. Сайт, вход Google и Drive подставляются перехватом запросов браузера, в сборке тестового кода нет.
- **Android** — настоящие `runtime.ts` / `installSync`, `vaultStore`, `SyncController`, `LocalVaultStore`, `GoogleAuth` (файлы `*.android.ts`) под jest;
  подменены только нативные SDK (`nativeMocks.ts`: libsodium, файлы, Google Sign-In) и `fetch`.
- **Drive** — один `FakeDrive` на двоих: то же подмножество HTTP, что в «Drive REST», `version`, `appProperties`, ревизии, проверка токена;
  неизвестный запрос роняет тест. KDF — боевой (64 МиБ, 3 прохода).

Сценарии: создание и правка в обе стороны; правки разных записей; одновременная загрузка; конфликт в одной записи; удаление; смена
мастер-пароля с каждой стороны; TOTP, коды восстановления, папки; избранное (оно своё на каждом клиенте и не синхронизируется, проверяется,
что чужие правки его не сбивают). Открытого текста в загруженных файлах нет.

Не покрыто: экраны Android, нативные модули и сборка APK, настоящие Google-вход и Drive, иконки сайтов, Electron и iOS.

