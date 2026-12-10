# Sanduq

**Sanduq** (тадж. «сандуқ» — сундук) — личный zero-knowledge менеджер паролей.

- 🔐 Шифрование на устройстве: Argon2id + XChaCha20-Poly1305 (libsodium)
- ☁️ Хранение и синхронизация через **ваш** Google Drive (скрытая папка приложения), без собственного сервера
- 🖥 Desktop: **Windows, macOS, Linux** — C# / .NET 8 / Avalonia
- 📱 Mobile: **Android, iOS** — React Native / Expo

> Статус: **M0 готов** — формат файла, ядро на C# и TS, проверка совместимости. Дальше — `docs/ROADMAP.md`.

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
desktop/            Sanduq.sln — Sanduq.Core, тесты, VectorGen
packages/core/      ядро формата на TypeScript (общее для клиентов)
packages/sync/      SyncEngine и GoogleDriveRemote на TypeScript (без React/Expo/DOM)
mobile/app/         Expo-приложение (Android, iOS)
test-vectors/       файлы для перекрёстной проверки C# ↔ TS
docs/               дизайн
```

## Сборка и проверка
```bash
dotnet test desktop/Sanduq.sln
dotnet run --project desktop/tools/Sanduq.VectorGen -- generate test-vectors
npm ci   # корень: npm workspaces packages/* + web
npm run typecheck -w packages/core && npm test -w packages/core
dotnet run --project desktop/tools/Sanduq.VectorGen -- verify test-vectors
npm run typecheck -w packages/sync && npm test -w packages/sync
(cd mobile/app && npm ci && npm run typecheck && npm test)
```
Если libsodium уже установлен в системе: добавьте `-p:UseSystemSodium=true` к командам dotnet.
