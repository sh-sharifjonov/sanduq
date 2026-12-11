# ADR 0009 — Синхронизация в видимый файл Drive (`drive.file`)

**Статус:** принимается мержем этого PR · 2026-12-11 · решение владельца, эксперимент пройден (исход «а», ниже).
Опирается на ADR 0002 (без backend, Google Drive); меняет scope из ADR 0002/0007. Правило «scope — только
`drive.appdata`» в `CLAUDE.md`, `SECURITY.md`, `GOOGLE_SETUP.md`, `SYNC.md` меняется на `drive.file` в PR с кодом.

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
  их само. Файл ищется **не по пути**, а по `appProperties` (`sanduqVault=1`) — свойство видно только нашему
  проекту, другие приложения его не прочтут и не подделают. Эксперимент показал: `appProperties`, выставленное одним
  OAuth-клиентом, находит другой клиент того же проекта. Запрос
  `appProperties has { key='sanduqVault' and value='1' } and trashed = false` проверен вживую.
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

## Эксперимент (2026-12-11, владелец): доступ `drive.file` — на проект
Клиенты web, Desktop (Electron/C#), Android, iOS — разные OAuth-клиенты одного проекта; Picker нам недоступен
(скрипты `apis.google.com` + API key нарушают CSP и сетевое правило). Документация Google не говорит, к чему привязан
доступ, а форумы (rclone 2018 и др.) утверждали «на клиент» — поэтому проверили вживую.

Скрипт вне репозитория (loopback + PKCE, scope `drive.file drive.appdata`): Desktop-клиент №1 создал видимый файл с
`properties` и `appProperties` и файл в `appDataFolder`; **второй Desktop-клиент того же проекта** (создан для
теста, затем удалён) нашёл все четыре: видимый — по `properties`, по `appProperties` и по имени; скрытый — в
`appDataFolder`. Вывод: доступ `drive.file` и `appDataFolder` привязан к **проекту**, а не к OAuth-клиенту.
Заодно подтверждено, что текущая схема (`appDataFolder` общая для всех клиентов) верна.

Не проверено: Android/iOS-клиенты (другой тип клиента; по итогу эксперимента ожидаем то же) — первый живой тест
на телефоне после кода; наследует ли копия файла `appProperties`; нет ли предупреждения «unverified app».

## Миграция
Пользователей нет, поэтому без кода миграции и без переходного запроса двух scope: клиенты запрашивают только
`drive.file`. Видимого файла нет → обычный путь `SyncEngine` «в Drive файла нет» загружает локальную копию.
Старый файл в `appDataFolder` остаётся «сиротой» (недоступен без `drive.appdata`, удаляется при отзыве доступа
приложения в настройках Google-аккаунта). Устройство без локальной копии (мобильный «только Drive») сначала
синхронизирует устройство с копией.
## Последствия по клиентам
- **Web:** `scope=drive.file` в `GoogleAuth.ts` и проверка выданного scope; без Picker.
- **Electron:** scope в `GoogleInstalledAuth.ts`; тот же Desktop-клиент; refresh-токен в `safeStorage`, как раньше.
- **Android / iOS:** scope в `GoogleAuth.ts`/конфиге google-signin; смена scope = новое согласие (`addScopes`).
  Именно здесь критичен шаг 3 эксперимента.
- **Google Cloud / `GOOGLE_SETUP.md`:** на consent screen заменить scope; «In production» без верификации
  по-прежнему возможен (scope non-sensitive). **R1:** «scope — только `drive.file`», проверка бренда.
- **Безопасность:** токен даёт доступ лишь к файлам, созданным/открытым нашим клиентом (не ко всему Drive); видимый
  файл можно случайно удалить, переименовать или предоставить другим — см. выше.

## Что менять в коде
- `packages/sync/src/GoogleDriveRemote.ts`: убрать `spaces=appDataFolder` / `parents:['appDataFolder']`; поиск по
  `appProperties`; папка `Sanduq`, `parents:[folderId]`, `appProperties` при создании; scope `drive.file`;
  «в корзине» / «не найден»; дубликаты по правилу выше.
- C# `Sanduq.Sync.GoogleDriveRemote` и константы — не трогаем: C#-desktop уходит (L1), остаётся на `appDataFolder`
  и перестаёт видеть новые правки — приемлемо, пользователей нет.
- Константы scope и проверка выданного scope: `web/src/google/GoogleAuth.ts`, `packages/sync/src/GoogleInstalledAuth.ts`,
  `mobile/app/src/sync/GoogleAuth.ts`, `googleAuthConfig.android.ts`.
- Тесты на фейках: поиск по `appProperties`, переименование/перемещение, корзина, дубликаты, scope во входе.
- Документы: `CLAUDE.md` (правило scope), `SECURITY.md` (+ «не делитесь файлом»), `SYNC.md`, `GOOGLE_SETUP.md`
  (consent screen: `drive.file` вместо `drive.appdata`), `ARCHITECTURE.md`, пометка в ADR 0002/0007.
