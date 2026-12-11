# CLAUDE.md — инструкции для Claude Code

**Sanduq** («сандуқ» — сундук) — личный zero-knowledge менеджер паролей.
Платформы: **Windows, macOS, Linux** — Desktop на C# (.NET 8, Avalonia);
**Android, iOS** — Mobile на React Native (Expo). См. `docs/adr/0005-platforms.md`. Без backend: зашифрованный
файл хранится в Google Drive пользователя (видимый `Sanduq/vault.sanduq`, ADR 0009; C#-desktop пока в `appDataFolder`), синхронизация — клиентская.

**Переход (ADR 0007, 2026-12-09):** всё на TypeScript, первым — веб-хранилище `web/`, общие пакеты `packages/core`
и `packages/sync`. C#-desktop работает, пока TS-desktop его не догонит (этап L1), — до тех пор правила про
«обе реализации» ниже действуют. Порядок этапов — `docs/ROADMAP.md`.

## Перед началом работы
1. Прочитай `docs/ROADMAP.md` — бери **первую незакрытую** задачу текущего milestone.
2. Для задачи прочитай релевантные документы:
   - формат файла и криптография → `docs/VAULT_FORMAT.md` (**контракт**, см. правила ниже)
   - слои, проекты, зависимости → `docs/ARCHITECTURE.md`
   - синхронизация → `docs/SYNC.md`
   - экраны и UX → `docs/UI.md`
   - требования безопасности → `docs/SECURITY.md`
   - Google Cloud / OAuth → `docs/GOOGLE_SETUP.md`
   - принятые решения → `docs/adr/`
3. После задачи: отметь чекбокс в `ROADMAP.md`, обнови документы, если поведение изменилось.

## Структура
```
desktop/Sanduq.sln
  src/Sanduq.Core          формат, крипто (P/Invoke libsodium), модель, merge   — ГОТОВО
  src/Sanduq.Platform      (M2) пути, хранилище секретов, блокировка сессии, буфер — Win/macOS/Linux
  src/Sanduq.Sync          (M2) хранилища, Google Drive, SyncEngine
  src/Sanduq.App           (M3) Avalonia UI
  tests/*                  xUnit
  tools/Sanduq.VectorGen   векторы совместимости C# <-> TS
  tools/Sanduq.Cli         (M2) консоль `sanduq`: login/init/list/add/sync — ручная проверка с Drive
packages/                  общие TS-пакеты (T0); npm workspaces с web/ и electron/ — один корневой package-lock.json; mobile/app — отдельно
  core/                    ядро формата на TS (src/sanduq.ts) + crosscheck — ГОТОВО
  sync/                    SyncEngine, GoogleDriveRemote, syncTypes + jest-тесты на фейках; импортирует ../core
mobile/
  app/                     (M4) Expo-приложение (Android + iOS), импортирует ../../packages/{core,sync}/src
web/                       (W1) веб-хранилище: Vite + React + TS, `public/_headers` — CSP (ADR 0007)
electron/                  (D1) Electron-каркас: `app://` отдаёт `web/dist`, жёсткое окно, узкий preload, Fuses; установщик Windows (NSIS, без подписи) — electron-builder
test-vectors/              файлы для перекрёстной проверки
docs/                      дизайн
```

## Команды
```bash
dotnet test desktop/Sanduq.sln
dotnet run --project desktop/tools/Sanduq.VectorGen -- generate test-vectors
npm ci && npm run typecheck -w packages/core && npm test -w packages/core   # корень: workspaces
dotnet run --project desktop/tools/Sanduq.VectorGen -- verify test-vectors
npm run typecheck -w packages/sync && npm test -w packages/sync
(cd mobile/app && npm ci && npm run typecheck && npm test)
npm run typecheck -w web && npm test -w web && npm run build -w web
npm run typecheck -w electron && npm test -w electron   # запуск: build -w web, затем npm start -w electron
npm run dist -w electron   # установщик Windows в electron/release, без подписи (в CI: `-- --x64`)
```
Если libsodium установлен в системе и NuGet-пакет не нужен: `-p:UseSystemSodium=true`.
Полный набор проверок = то, что делают `.github/workflows/ci.yml` и `.github/workflows/web.yml`. Перед коммитом — всё зелёное.

## Неприкосновенные правила

### Формат файла — контракт двух платформ
- Любое изменение того, что пишется в файл или как шифруется, = изменение `VAULT_FORMAT.md`
  **+** обе реализации (C# и TS) **+** векторы **+** crosscheck в одном PR.
- Несовместимое изменение — только с увеличением `version` и чтением старой версии.
- Нельзя менять параметры KDF по умолчанию, AAD, кодировку пароля (NFC+UTF-8), правила merge
  без ADR в `docs/adr/`.

### Безопасность (подробно — `docs/SECURITY.md`)
- Никогда не логировать пароли, мастер-пароль, ключи, расшифрованный JSON, OAuth-токены.
  Даже в Debug. Даже в тестах в выводе.
- Никакой самодельной криптографии. Только libsodium через существующие обёртки
  (`VaultCrypto` / `sanduq.ts`). Новая крипто-зависимость — только через ADR.
- Секреты в C# — `byte[]` + `CryptographicOperations.ZeroMemory`, где возможно.
- Сеть — только к Google API (`oauth2.googleapis.com`, `accounts.google.com`, `www.googleapis.com`).
  Никакой телеметрии, аналитики, crash-reporting сторонних сервисов.
- OAuth client ID не коммитить: `sanduq.oauth.json` / `.env` — в `.gitignore`, в репо только `*.example`.
- Scope Google — только `drive.file` (только файлы, созданные приложением; ADR 0009). Не расширять. C#-desktop остаётся на `drive.appdata` до L1.

### Код
- C#: .NET 8, nullable enable, file-scoped namespaces, records для моделей, без `async void`
  (кроме обработчиков событий UI). Зависимости между проектами: App → Sync, Platform → Core, не наоборот.
- Кроссплатформенность: в общем коде нет `OperatingSystem.IsXxx()` — только в `Sanduq.Platform`
  (`PlatformServices.Create()`) и в mobile `*.android.ts` / `*.ios.ts`. Пути — только через `IAppPaths`,
  разделители — `Path.Combine`. Новая функция, недоступная на какой-то ОС, — явный запасной вариант
  и пункт в Настройках → «что поддерживается», не тихое отключение.
- CI гоняет тесты на Windows, macOS и Linux — платформенный тест помечай пропуском по ОС, а не удаляй.
- TS: strict, без `any` в публичных API, пакеты (`packages/core`, `packages/sync`) не импортируют React/Expo/DOM (из сети — только `fetch`).
- Каждое поведение — с тестом. Для Sync — тесты на `FakeRemoteStorage` без сети.
- Сообщения коммитов: Conventional Commits (`feat(sync): …`, `fix(core): …`, `docs: …`).
- **`main` — только через PR.** Работа в ветке (`feat/…`, `fix/…`, `docs/…`) → push → `gh pr create`. Ревью и мерж делает
  только владелец: агент никогда не пушит в `main` и не выполняет `gh pr merge`. Автор коммитов — GitHub-noreply email
  (репозиторий публичный).

## Команда агентов
Основная сессия Claude — тимлид и архитектор: разбивает этапы `ROADMAP.md` на задачи, раздаёт их ролям,
ревьюит PR (`/code-review`) и докладывает владельцу. Роли — `.claude/agents/`:
`platform-engineer` (монорепо, пакеты, CI), `web-engineer` (`web/`, позже UI Electron),
`security-engineer` (формат, крипто, модель угроз, ADR безопасности), `integration-engineer` (Google OAuth и Drive),
`designer` (UX, `UI.md`, токены, доступность, дизайн-ревью UI-PR). Сторонние skills — `.claude/skills/` (README там).
Каждая роль работает в своей ветке/worktree и открывает PR; мержит только владелец.

## Чего не делать без вопроса пользователю
- Менять архитектурные решения из `docs/adr/` (UI-фреймворк, библиотеки, scope, формат).
- Добавлять backend, облачные функции или любые сторонние сервисы.
- Удалять или переписывать тесты, чтобы они прошли.
