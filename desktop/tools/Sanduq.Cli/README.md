# Sanduq CLI (`sanduq`)

Консольная утилита M2: проверить вход в Google, создание хранилища и синхронизацию с Drive до
появления UI. Использует те же `SyncEngine`, `FileLocalVaultStore`, `GoogleDriveRemote` и
`PlatformServices`, что и `Sanduq.App`.

```
sanduq login                 войти в Google (системный браузер, loopback + PKCE, scope drive.appdata)
sanduq init                  создать хранилище или открыть существующее из Drive
sanduq list [запрос]         показать записи (название, логин, адрес, папка) — без паролей
sanduq add <название> [--username <логин>] [--url <адрес>]
                             добавить запись; пароль записи вводится без эха (пусто — сгенерировать)
sanduq sync                  синхронизировать с Drive
```

- Мастер-пароль и пароли записей **никогда** не передаются аргументами (`--password` отклоняется) —
  только ввод с консоли без эха. Если stdin перенаправлен, строка читается из stdin.
- Подсказки и ошибки — в stderr, вывод команды — в stdout. Коды выхода: `0` — успех, `1` — ошибка,
  `2` — неверные аргументы, `130` — отменено (Ctrl+C).
- `add` сохраняет только локально (`dirty`), в Drive изменения попадают по `sanduq sync`.
- Данные — в `DataDir` (`IAppPaths`): `vault.sanduq`, `sync-state.json`.
  Windows `%LOCALAPPDATA%\Sanduq`, macOS `~/Library/Application Support/Sanduq`,
  Linux `$XDG_DATA_HOME/sanduq` (по умолчанию `~/.local/share/sanduq`).
- Refresh-токен Google — в хранилище секретов ОС (`ISecretStore`: DPAPI / Keychain / Secret Service,
  через `SecretStoreDataStore`). На Linux без Secret Service токен шифруется ключом хранилища
  (`google-token.bin`), поэтому там `login` требует уже созданного хранилища, а первый вход делает `init`.

## Настройка

1. Создайте OAuth-клиент **Desktop app** по [`docs/GOOGLE_SETUP.md`](../../../docs/GOOGLE_SETUP.md)
   (scope только `drive.appdata`, себя — в Test users, если приложение в статусе Testing).
2. Скачанный JSON сохраните как `desktop/tools/Sanduq.Cli/sanduq.oauth.json` (формат — как в
   `sanduq.oauth.example.json`). Файл в `.gitignore`; при сборке он копируется рядом с exe.
   Нет файла — `sanduq` пишет, где его ждёт, и ссылается на `GOOGLE_SETUP.md`.
3. Сборка и запуск:
   ```bash
   dotnet build desktop/tools/Sanduq.Cli
   # дальше вместо `sanduq` — путь к исполняемому файлу:
   #   Windows: desktop\tools\Sanduq.Cli\bin\Debug\net8.0\sanduq.exe
   #   macOS/Linux: desktop/tools/Sanduq.Cli/bin/Debug/net8.0/sanduq
   ```
   `dotnet run --project desktop/tools/Sanduq.Cli -- <команда>` тоже работает.

## Ручная проверка с реальным Drive

Выполняется на каждой ОС: **Windows, macOS, Linux** (на Linux — дважды: с GNOME Keyring/KWallet и
без Secret Service, см. шаг 9). Для «второго устройства» на одной машине подменяется каталог данных
(шаг 6). Перед началом: в https://drive.google.com → Настройки → Управление приложениями у Sanduq нет
скрытых данных (или удалите их там: «Удалить скрытые данные приложения»).

| # | Действие | Ожидается |
|---|---|---|
| 1 | `sanduq sync` без `sanduq.oauth.json` | «Google OAuth не настроен…», путь к файлу и ссылка на GOOGLE_SETUP.md; код 1; **нет** стека исключения |
| 2 | Положить `sanduq.oauth.json`, пересобрать. `sanduq login` | Открывается системный браузер; на экране согласия — только доступ к «собственным данным приложения в Drive». После «Разрешить» — «Вход выполнен», «В Drive хранилища пока нет» |
| 3 | Проверить, где лежит токен | Windows: `%LOCALAPPDATA%\Sanduq\secrets\*.dpapi` (DPAPI); macOS: «Связка ключей» → элементы службы `Sanduq`; Linux: Seahorse → «Вход» → `sanduq-key=google-oauth/…`. Токена нет ни в выводе, ни в файлах `DataDir` открытым текстом |
| 4 | `sanduq init`, дважды мастер-пароль (символы не отображаются) | «Хранилище создано и загружено в Drive», путь к `vault.sanduq`; на Unix `ls -l` — права `-rw-------` |
| 5 | `sanduq add "Почта" --username me@example.com --url https://mail.example.com`, пароль записи; затем `sanduq add "Банк"` с пустым паролем; `sanduq list`; `sanduq list банк` | `list` показывает названия/логины/адреса, **паролей нет**; поиск оставляет только «Банк». `sanduq sync` → «Изменения загружены в Drive»; повторный `sanduq sync` → «Всё синхронизировано» |
| 6 | «Второе устройство»: другой каталог данных. Windows (PowerShell): `$env:LOCALAPPDATA="$env:TEMP\sanduq-b"`; macOS: `HOME=/tmp/sanduq-b sanduq …` (Keychain — тот же, это нормально); Linux: `XDG_DATA_HOME=/tmp/sanduq-b XDG_CONFIG_HOME=/tmp/sanduq-b-cfg sanduq …`. В этом окружении `sanduq init` (если просит — `sanduq login` в нём же) | «В Drive найдено хранилище — открываю», мастер-пароль, «записей — 2» |
| 7 | На B: `sanduq add "Только на B"`; на A: `sanduq add "Только на A"`. Затем `sync` на B, `sync` на A, `sync` на B | Второй и третий синк — «Изменения из Drive слиты…»; `sanduq list` на обоих показывает 4 записи |
| 8 | Отключить сеть, `sanduq add "Офлайн"`, `sanduq sync` | «Drive недоступен…», код 1; после включения сети `sanduq sync` загружает запись |
| 9 | Только Linux, без Secret Service (например, `env -u DBUS_SESSION_BUS_ADDRESS` или в сессии без keyring), чистый каталог данных: `sanduq login` | Сообщение, что токен шифруется ключом хранилища и нужен `sanduq init`. `sanduq init` открывает браузер, затем спрашивает пароль; появляется `DataDir/google-token.bin` (`0600`); следующий `sanduq sync` работает без браузера |
| 10 | В https://myaccount.google.com/permissions удалить доступ Sanduq, затем `sanduq sync` | «Нужен вход в Google» (или «Доступ к Drive отозван»); `sanduq login` восстанавливает работу |
| 11 | Удалить данные приложения в Drive (Управление приложениями → Sanduq → «Удалить скрытые данные»), затем `sanduq sync` | «Файл хранилища пропал из Drive…», вопрос `[y/N]`; `N` — Drive не изменён, код 1; `y` — локальная копия загружена заново |
| 12 | Смена пароля «на другом устройстве»: пока нет команды — пропустить до M3 (покрыто автотестом `Sync_asks_drive_password_when_changed_elsewhere`) | — |

Уборка: удалить скрытые данные Sanduq в Drive, `DataDir` обоих «устройств» и токен
(Windows — `%LOCALAPPDATA%\Sanduq\secrets`, macOS — элементы службы `Sanduq` в «Связке ключей»,
Linux — запись `sanduq` в Seahorse).

## Автотесты

`desktop/tests/Sanduq.Cli.Tests` — разбор аргументов и команды `init` / `list` / `add` / `sync` / `login`
на временном каталоге и Drive в памяти (без сети и без входа в Google). `GoogleDriveRemote` проверяется
на фейковом HTTP в `Sanduq.Sync.Tests/GoogleDriveRemoteTests.cs`.
