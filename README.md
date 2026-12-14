# Sanduq

**Sanduq** (тадж. «сандуқ» — сундук) — личный zero-knowledge менеджер паролей.

- 🔐 Шифрование на устройстве: Argon2id + XChaCha20-Poly1305 (libsodium)
- ☁️ Хранение и синхронизация через **ваш** Google Drive (файл `Sanduq/vault.sanduq`), без собственного сервера
- 🌐 Web и 🖥 Desktop: **Windows, macOS, Linux** — TypeScript / React / Electron
- 📱 Mobile: **Android, iOS** — React Native / Expo

> Статус и план — `docs/ROADMAP.md`. Установщики — в [Releases](https://github.com/sh-sharifjonov/sanduq/releases).

## Установка
Все файлы — в последнем [релизе](https://github.com/sh-sharifjonov/sanduq/releases/latest); `SHA256SUMS.txt` там же.
Сборки пока **без подписи** издателя — система один раз переспросит.

| Платформа | Файл | Как поставить |
|---|---|---|
| Windows 10/11 | `Sanduq-Setup-<версия>-x64.exe` (на ARM — `-arm64.exe`) | Запустить. SmartScreen: «Подробнее» → «Выполнить в любом случае» |
| macOS | `Sanduq-<версия>-mac-arm64.dmg` (Apple Silicon) или `-mac-x64.dmg` (Intel) | Открыть `.dmg`, перетащить Sanduq в «Программы». Первый запуск macOS заблокирует: «Системные настройки» → «Конфиденциальность и безопасность» → «Открыть всё равно» |
| Ubuntu, Debian | `Sanduq-<версия>-amd64.deb` (на ARM — `-arm64.deb`) | `sudo apt install ./Sanduq-<версия>-amd64.deb`. На Ubuntu 24.04+ нужен именно `.deb`: он ставит профиль AppArmor для песочницы |
| Другие Linux | `Sanduq-<версия>-x86_64.AppImage` (на ARM — `-arm64.AppImage`) | `chmod +x Sanduq-*.AppImage` и запустить. Нужны непривилегированные user namespaces (Fedora, Arch — по умолчанию есть) |
| Android (arm64) | `Sanduq-<версия>-android-arm64.apk` | Открыть APK на телефоне, разрешить установку из этого источника |
| iOS | — | Пока нет (`docs/ROADMAP.md`, I1) |

## Первый запуск
1. **Создать хранилище** — придумать мастер-пароль. Sanduq и Google его не знают и сбросить не могут. Вместо сброса —
   **код восстановления**: Sanduq предложит его при создании (или позже, в Настройках). Распечатайте или перепишите и
   храните отдельно от устройств: забыли пароль — «Забыли пароль?» и этот код. Нет ни пароля, ни кода — данные потеряны.
   Или **«Взять из Google Drive»**, если хранилище уже создано на другом устройстве.
2. **Подключить Google Drive** (на компьютере — можно позже, в баннере или Настройках). Sanduq получает доступ
   только к своему файлу: в «Моём диске» появится `Sanduq/vault.sanduq` — в нём только шифротекст. Остальные ваши
   файлы приложению недоступны.
3. Перенести пароли: «Файл → Импорт CSV…» (Bitwarden, KeePassXC, Chrome).
4. На втором устройстве: «Взять из Google Drive» и тот же мастер-пароль. Правки сливаются автоматически.

## Чем отличается
| | Sanduq | Bitwarden | KeePassXC |
|---|---|---|---|
| Где лежат данные | Ваш Google Drive, один зашифрованный файл | Сервер Bitwarden (или свой сервер) | Локальный файл `.kdbx` |
| Синхронизация между устройствами | Встроена, через ваш Drive | Встроена, через сервер | Сами: облачная папка, Syncthing… |
| Свой сервер или аккаунт у разработчика | Не нужен | Аккаунт Bitwarden или self-host | Не нужен |
| Клиенты | Windows, macOS, Linux, Android; веб и iOS — в планах | Все, включая расширения браузеров | Desktop; мобильные — сторонние (KeePassDX, Strongbox) |
| Автозаполнение в браузере | Нет | Есть | Есть (KeePassXC-Browser) |
| Общий доступ, организации | Нет | Есть | Нет |
| Коды 2FA (TOTP) | Есть | Есть (платно) | Есть |

Sanduq подойдёт, если нужны пароли на компьютере и телефоне без чужого сервера и без настройки синхронизации.
Если нужны автозаполнение в браузере или общий доступ — Bitwarden.

## Документация
| Документ | О чём |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Правила разработки (для Claude Code и людей) |
| [docs/VAULT_FORMAT.md](docs/VAULT_FORMAT.md) | Формат файла v1 — контракт платформ |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Слои, проекты, библиотеки |
| [docs/SYNC.md](docs/SYNC.md) | Алгоритм синхронизации и обработка ошибок |
| [docs/SECURITY.md](docs/SECURITY.md) | Модель угроз и требования |
| [docs/UI.md](docs/UI.md) | Экраны Desktop и Android |
| [docs/ROADMAP.md](docs/ROADMAP.md) | План работ по milestones |
| [docs/GOOGLE_SETUP.md](docs/GOOGLE_SETUP.md) | Настройка Google Cloud / OAuth |
| [docs/adr/](docs/adr/) | Принятые архитектурные решения |

## Структура
```
packages/core/      ядро формата на TypeScript (общее для клиентов)
packages/sync/      SyncEngine и GoogleDriveRemote на TypeScript (без React/Expo/DOM)
web/                веб-хранилище (Vite + React)
electron/           Desktop: Windows, macOS, Linux на UI веба
mobile/app/         Expo-приложение (Android, iOS)
test-vectors/       векторы формата (vault-from-csharp* — от прежнего C#-ядра)
docs/               дизайн
```

## Сборка и проверка
```bash
npm ci   # корень: npm workspaces packages/* + web + electron
npm run typecheck -w packages/core && npm test -w packages/core
npm run typecheck -w packages/sync && npm test -w packages/sync
npm run typecheck -w web && npm test -w web && npm run build -w web
npm run typecheck -w electron && npm test -w electron   # запуск: npm start -w electron
(cd mobile/app && npm ci && npm run typecheck && npm test)
```
