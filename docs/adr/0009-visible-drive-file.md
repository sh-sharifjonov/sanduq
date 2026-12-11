# ADR 0009 — Синхронизация в видимый файл Drive (`drive.file`)

**Статус:** предложено · 2026-12-11 · решает владелец. Опирается на ADR 0002 (без backend, Google Drive); меняет
scope из ADR 0002/0007. Пока ADR не принят, правило «scope — только `drive.appdata`» в `CLAUDE.md`, `SECURITY.md`,
`GOOGLE_SETUP.md`, `SYNC.md` остаётся в силе; после принятия — обновить их в том же PR, что и код.

## Контекст
Решение владельца 2026-12-11: хранилище лежит в **видимом** файле «Моего диска», а не в скрытой `appDataFolder`
(пользователь сам видит файл, может скачать его и восстановить версию). `appDataFolder` — скрытый раздел, `drive.file`
его не показывает, поэтому нужен другой scope.

## Решение
- **Scope:** `https://www.googleapis.com/auth/drive.file` вместо `drive.appdata`. Ничего шире не добавляем
  (`drive`, `drive.readonly`, `drive.metadata*` запрещены). По документации
  (https://developers.google.com/workspace/drive/api/guides/api-specific-auth, прочитано 2026-12-11): «The `drive.file`
  OAuth scope lets users choose which files they want to share with your app»; «Since `drive.file` is non-sensitive, it
  allows for a more streamlined verification process»; в таблице: «Create new Drive files, or modify existing files,
  that you open with an app». Предупреждение «Google hasn't verified this app» не ожидается (*нужен живой тест*).
- **Место и имя:** папка `Sanduq` в «Моём диске», файл `vault.sanduq` (формат не меняется); приложение создаёт
  их само. Файл ищется **не по пути**, а по свойству и имени. Свойство — публичное `properties` (`sanduqVault=1`),
  не `appProperties`: Google описывает `appProperties` как «restricted to your app», а `properties` как «visible to
  all applications» (https://developers.google.com/workspace/drive/api/guides/properties, прочитано 2026-12-11);
  «app» может означать OAuth-клиент, а наши клиенты разные. Лимит: ≤ 124 байт на пару ключ+значение.
  Запрос `properties has { key='sanduqVault' and value='1' } and trashed=false` — синтаксис сверить с
  https://developers.google.com/workspace/drive/api/guides/search-files (*нужен живой тест*).
- **Что если файл изменили:**
  - Переименован или перемещён — находим по свойству, имя не обязательно.
  - В корзине — «файла нет»: сообщение «Файл хранилища в корзине Drive», предложение восстановить его вручную или
    создать новый. Не молча.
  - Удалён насовсем — «файл не найден», локальная копия остаётся, предлагаем загрузить заново.
  - Дубликаты (копия из Drive, гонка создания): основной — самый старый по `createdTime`, при равенстве меньший `id`
    (как в `SYNC.md`); остальные **сливаются**, но автоматически удаляем только то, что создали сами в этом же
    запуске. Чужие дубликаты не трогаем и показываем «в Drive несколько файлов хранилища». Наследует ли копия
    `properties` — *нужен живой тест*; если нет, она просто не находится.
  - Пользователь может **поделиться** файлом. Он зашифрован, но получатель сможет скачать его и подбирать пароль
    офлайн — та же угроза, что кража копии файла. Добавить в `SECURITY.md`; в UI — подсказка «не делитесь файлом».
    Права доступа мы никогда не меняем.

## Ключевой открытый риск: доступ `drive.file` — на проект или на OAuth-клиент?
Клиенты web, Desktop (Electron/C#), Android, iOS — **разные OAuth-клиенты одного проекта**. Файл, созданный одним,
должен находиться остальными **без Google Picker**: Picker требует скриптов `apis.google.com` и API key, что нарушает
CSP `script-src 'self'` и сетевое правило `CLAUDE.md`.

**Документировано:** страница выбора scope не говорит, к чему привязан доступ (приложение, проект, клиент); только что
пользователь выбирает файлы «with your app» (прочитано 2026-12-11).

**Косвенные свидетельства (не официальные), все против «на проект»:**
- rclone-форум, 2018: «The `drive.file` and `drive.appfolder` scopes will only grant permissions to the app (client)
  that creates them»; после проверки: «rclone can definitely only see the files and folders that were initially created
  by the matching client_id» — https://forum.rclone.org/t/google-drive-changing-client-id-and-scope-drive-file-write-access/6693
  (прочитано 2026-12-11). Мнение участника, давно, не Google.
- Форум Google Developers: 404 на файл, который приложение не создавало и не открывало, — штатное поведение при
  `drive.file`; предлагается Picker — https://discuss.google.dev/t/how-to-download-file-from-google-drive-with-drive-file-scope/332290
- Сообщество: сборки с разными client ID на одном аккаунте видят разные файлы (про app folder) —
  https://community.latenode.com/t/google-drive-api-app-folder-shows-no-files-when-using-listchildren-across-different-devices/30367

**Выведено:** вероятнее всего доступ **на OAuth-клиент**. Это ставит под сомнение и утверждение `GOOGLE_SETUP.md`
«`appDataFolder` привязана к проекту» (живой тест §3a п.6 / §4a п.5 уже в списке). Гарантий нет — **эксперимент нужен
до принятия ADR**.

### Эксперимент владельца (~30 мин; код в репозиторий не коммитится)
Тестовый аккаунт, тот же проект Cloud; токены не печатать.
1. Consent screen: временно добавить scope `drive.file`.
2. Скрипт `exp.mjs` вне репозитория (Node 20, без зависимостей): взять `client_id`/`client_secret` из локального
   `sanduq.oauth.json` (Desktop-клиент), пройти loopback + PKCE как в `GoogleInstalledAuth.ts` со `scope=drive.file`;
   `POST https://www.googleapis.com/drive/v3/files` с `{"name":"vault.sanduq","properties":{"sanduqVault":"1"}}` и
   вторым файлом `vault-app.sanduq` с `appProperties` `{"sanduqVault":"1"}`; вывести только `id`.
3. С **другого клиента** того же проекта и аккаунта (Web-клиент через `web/` с временным scope или Android debug с
   `drive.file`): `GET /drive/v3/files?q=properties has { key='sanduqVault' and value='1' }`, потом то же с
   `appProperties has {…}`, потом `GET /drive/v3/files/{id}` по id из шага 2.
4. Исход: (а) оба клиента видят файл по `properties` — **доступ на проект**, ADR можно принимать; (б) пусто/404 —
   **на клиент**; (в) `properties` виден, `appProperties` нет — принимаем с `properties`.
5. Удалить тестовые файлы, вернуть consent screen.

### Если доступ на клиент
| Вариант | Цена |
|---|---|
| Остаться на `appDataFolder` | решение владельца не выполнено; сначала проверить, не действует ли «на клиент» и там |
| Picker только в вебе, остальные создают файл сами | файлы разные у разных клиентов — синхронизации нет |
| Ручное «Открыть файл в Drive» (Picker) на каждом устройстве | `gapi`/`apis.google.com` + API key: в вебе отдельная страница без расшифрованных данных, исключение из CSP (ADR 0007); Electron — отдельное окно со скриптом; mobile — WebView или нативный выбор; дорого, хрупко, ломает сетевое правило |
| Один OAuth-клиент для всех | Android/iOS-клиенты и Web — разные типы клиентов; без backend или общего секрета не получается |
| Файл вручную (скачать/загрузить) | не синхронизация; только как резерв |

Рекомендация при исходе (б): ADR не принимать, остаться на `appDataFolder`, в UI усилить экспорт `.sanduq`.

## Миграция
- Файл есть в `appDataFolder`, видимого нет: при первом синке клиент (запрашивает оба scope, оба non-sensitive)
  копирует содержимое в видимый файл и дальше работает только с ним. Старый файл **не удаляется**; удаляет владелец.
  После миграции `drive.appdata` убирается из запроса.
- Старый клиент (только `drive.appdata`) продолжает писать в старый файл и не видит новых правок. Метка в старом файле:
  `properties` старого файла `migratedTo=<id>` (содержимое v1 менять нельзя); новые клиенты предупреждают
  «старая копия изменилась». Пользователей пока нет — приемлемо.

## Последствия по клиентам
- **Web:** `scope=drive.file` в `GoogleAuth.ts` и проверка выданного scope; без Picker.
- **Electron:** scope в `GoogleInstalledAuth.ts`; тот же Desktop-клиент; refresh-токен в `safeStorage`, как раньше.
- **Android / iOS:** scope в `GoogleAuth.ts`/конфиге google-signin; смена scope = новое согласие (`addScopes`).
  Именно здесь критичен шаг 3 эксперимента.
- **Google Cloud / `GOOGLE_SETUP.md`:** на consent screen заменить scope; «In production» без верификации
  по-прежнему возможен (scope non-sensitive). **R1:** «scope — только `drive.file`», проверка бренда.
- **Безопасность:** токен даёт доступ лишь к файлам, созданным/открытым нашим клиентом (не ко всему Drive); видимый
  файл можно случайно удалить, переименовать или предоставить другим — см. выше.

## Что менять в коде (только перечень, не в этом PR)
- `packages/sync/src/GoogleDriveRemote.ts`: убрать `spaces=appDataFolder` / `parents:['appDataFolder']`; поиск по
  `properties`; папка `Sanduq`, `parents:[folderId]`, `properties` при создании; `DRIVE_FILE_SCOPE`; «в корзине» /
  «не найден»; осторожное удаление дубликатов; миграция.
- C# `Sanduq.Sync.GoogleDriveRemote` и константы (`GoogleAccount.cs`, `Abstractions.cs`, `CliArgs.cs`) — пока жив C#.
- Константы scope и проверка выданного scope: `web/src/google/GoogleAuth.ts`, `packages/sync/src/GoogleInstalledAuth.ts`,
  `mobile/app/src/sync/GoogleAuth.ts`, `googleAuthConfig.android.ts`.
- Тесты на фейках: поиск по `properties`, переименование/перемещение, корзина, дубликаты, миграция, scope во входе.
- Документы: `CLAUDE.md` (правило scope — только после принятия), `SECURITY.md`, `SYNC.md`, `GOOGLE_SETUP.md`,
  `ARCHITECTURE.md`, пометка в ADR 0002/0007.

## Вопросы владельцу
1. Провести эксперимент и сообщить исход (а/б/в).
2. Разрешён ли переходный запрос двух scope (`drive.appdata` + `drive.file`)?
