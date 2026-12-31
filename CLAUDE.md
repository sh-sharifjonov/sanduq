# CLAUDE.md — инструкции для Claude Code

**Sanduq** («сандуқ» — сундук) — личный zero-knowledge менеджер паролей.
Платформы: **веб**; **Windows, macOS, Linux** — Desktop на Electron (UI веба);
**Android, iOS** — Mobile на React Native (Expo). См. `docs/adr/0005-platforms.md`. Без backend: зашифрованный
файл хранится в Google Drive пользователя (видимый `Sanduq/vault.sanduq`, ADR 0009), синхронизация — клиентская.

**Всё на TypeScript (ADR 0007):** общие пакеты `packages/core` и `packages/sync`. C#-desktop (`desktop/`, Avalonia)
удалён на L1 (2026-12-14) — он остался в истории git; формат теперь одна реализация (`packages/core`) + векторы,
в том числе замороженные векторы C# (`test-vectors/vault-from-csharp*`). Порядок этапов — `docs/ROADMAP.md`.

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
packages/                  общие TS-пакеты (T0); npm workspaces с web/ и electron/ — один корневой package-lock.json; mobile/app — отдельно
  core/                    ядро формата на TS (src/sanduq.ts) + тесты по векторам (crosscheck — замороженные C#-векторы)
  sync/                    SyncEngine, GoogleDriveRemote, syncTypes + jest-тесты на фейках; импортирует ../core
mobile/
  app/                     (M4) Expo-приложение (Android + iOS), импортирует ../../packages/{core,sync}/src
web/                       (W1) веб-хранилище: Vite + React + TS, `public/_headers` — CSP (ADR 0007)
  extension/               расширение Chrome/Edge с автозаполнением (ADR 0011), сборка — `web/dist-extension`
electron/                  (D1, L1) Electron: `app://` отдаёт `web/dist`, жёсткое окно, узкий preload, Fuses; electron-builder —
                           Windows NSIS, Linux .deb/AppImage, macOS .dmg (ad-hoc), без подписи и автообновления
test-vectors/              векторы формата; vault-from-csharp* — от удалённого C#-ядра, не перегенерировать
docs/                      дизайн
```

## Команды
```bash
npm ci && npm run typecheck -w packages/core && npm test -w packages/core   # корень: workspaces
npm run typecheck -w packages/sync && npm test -w packages/sync
(cd mobile/app && npm ci && npm run typecheck && npm test)
(cd mobile/app && npm run test:e2e)   # e2e веб ↔ Android без сети; нужен и `npm ci` в корне, и Chromium (docs/SYNC.md, «Тесты»)
npm run typecheck -w web && npm test -w web && npm run build -w web
npm run build:extension -w web   # расширение; нужен web/extension/.env.local с VITE_GOOGLE_CLIENT_ID
npm run typecheck -w electron && npm test -w electron   # запуск: build -w web, затем npm start -w electron
npm run dist -w electron   # установщики для текущей ОС в electron/release, без подписи
```
Полный набор проверок = то, что делают `.github/workflows/ci.yml`, `web.yml`, `electron.yml` и `e2e.yml`. Перед коммитом — всё зелёное.

## Неприкосновенные правила

### Формат файла — контракт всех клиентов
- Любое изменение того, что пишется в файл или как шифруется, = изменение `VAULT_FORMAT.md`
  **+** `packages/core` **+** векторы в одном PR. Замороженные C#-векторы должны по-прежнему открываться.
- Несовместимое изменение — только с увеличением `version` и чтением старой версии.
- Нельзя менять параметры KDF по умолчанию, AAD, кодировку пароля (NFC+UTF-8), правила merge
  без ADR в `docs/adr/`.

### Безопасность (подробно — `docs/SECURITY.md`)
- Никогда не логировать пароли, мастер-пароль, ключи, расшифрованный JSON, OAuth-токены.
  Даже в Debug. Даже в тестах в выводе.
- Никакой самодельной криптографии. Только libsodium через существующие обёртки
  (`sanduq.ts`). Новая крипто-зависимость — только через ADR.
- Сеть — только к Google API (`oauth2.googleapis.com`, `accounts.google.com`, `www.googleapis.com`; иконки сайтов — `t0.gstatic.com`, только имя сайта, ADR 0010).
  Никакой телеметрии, аналитики, crash-reporting сторонних сервисов.
- OAuth client ID не коммитить: `sanduq.oauth.json` / `.env` — в `.gitignore`, в репо только `*.example`.
- Scope Google — только `drive.file` (только файлы, созданные приложением; ADR 0009). Не расширять.

### Код
- Кроссплатформенность: ветвления по ОС — только в `electron/src` (`process.platform`, пути — `app.getPath`
  + `path.join`) и в mobile `*.android.ts` / `*.ios.ts`; веб узнаёт ОС оболочки через `desktopPlatform()`.
  Новая функция, недоступная на какой-то ОС, — явный запасной вариант
  и пункт в Настройках → «что поддерживается», не тихое отключение.
- CI гоняет тесты на Windows, macOS и Linux — платформенный тест помечай пропуском по ОС, а не удаляй.
- TS: strict, без `any` в публичных API, пакеты (`packages/core`, `packages/sync`) не импортируют React/Expo/DOM (из сети — только `fetch`).
- Каждое поведение — с тестом. Для Sync — тесты на фейковом remote без сети (`packages/sync/test`).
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
