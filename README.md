# Sanduq

**Sanduq** (тадж. «сандуқ» — сундук) — личный zero-knowledge менеджер паролей.

- 🔐 Шифрование на устройстве: Argon2id + XChaCha20-Poly1305 (libsodium)
- ☁️ Хранение и синхронизация через **ваш** Google Drive (файл `Sanduq/vault.sanduq`), без собственного сервера
- 🌐 Web и 🖥 Desktop: **Windows, macOS, Linux** — TypeScript / React / Electron
- 📱 Mobile: **Android, iOS** — React Native / Expo

> Статус и план — `docs/ROADMAP.md`. Установщики — в [Releases](https://github.com/sh-sharifjonov/sanduq/releases).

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
