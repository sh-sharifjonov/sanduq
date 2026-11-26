# Синхронизация

Одинаковый алгоритм на Desktop (`Sanduq.Sync.SyncEngine`) и Android (`app/src/sync/SyncEngine.ts`).

## Данные
- **Remote**: `appDataFolder/vault.sanduq`. Метаданные Drive: `id`, `version` (монотонно растёт при любом изменении).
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
ставит «ещё один прогон после текущего».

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

## Почему гонки безопасны
Drive v3 не даёт условной записи («загрузить, только если version == N»). Возможна гонка:
A и B одновременно прочитали версию 10, оба загрузили — в Drive осталась версия B.

Изменения A не теряются: они есть в **локальной** копии A. На следующем синке A видит,
что `version` ≠ `lastSyncedVersion`, скачивает версию B, сливает со своей и загружает результат.
Поэтому правило: **локальная копия никогда не перезаписывается удалённой без слияния**.

Дополнительная страховка: Drive хранит ревизии файла (~30 дней / 100 ревизий).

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

## Drive REST — используемые вызовы
- `GET files?spaces=appDataFolder&q=name='vault.sanduq' and trashed=false&fields=files(id,version,modifiedTime)`
- `GET files/{id}?alt=media`
- `POST upload/drive/v3/files?uploadType=multipart` — создание (`parents: ["appDataFolder"]`)
- `PATCH upload/drive/v3/files/{id}?uploadType=media&fields=id,version,modifiedTime` — обновление
- Если найдено несколько файлов с именем `vault.sanduq` (последствие гонки при создании) — взять
  самый старый по `createdTime`, остальные слить в него и удалить.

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
