# Sanduq — веб-хранилище

Vite + React + TypeScript (strict). Статика для Cloudflare Pages; решения и требования безопасности — `docs/adr/0007-typescript-everywhere-web-first.md`.

```bash
npm ci
npm run dev        # http://localhost:5173 (без заголовков из _headers)
npm run typecheck
npm test           # _headers, сборка без внешних источников, smoke-рендер
npm run build      # dist/ — то, что выкладывается
```

- `extension/` — расширение Chrome/Edge (ADR 0011): `npm run build:extension` → `dist-extension/`, затем
  `chrome://extensions` → «Режим разработчика» → «Загрузить распакованное расширение».
- `public/_headers` — CSP и прочие заголовки Cloudflare Pages; каждая директива объяснена в комментарии в файле.
  Меняется вместе с `test/headers.test.ts`.
- Никаких CDN, веб-шрифтов, аналитики и сторонних скриптов: всё в бандле. `test/build.test.ts` проверяет это на
  результате `vite build`.
- Зависимости — точные версии, выпущенные не позже чем за 2 недели до добавления (`npm install --before=<дата>`).

## Проверка сайта
Хэш сборки — SHA-256 манифеста: строк `<sha256>  <путь>` по всем файлам `dist/` (`scripts/build-hash.mjs`). Релиз публикует
манифест (`web-SHA256SUMS.txt`) и хэш, «Справка → О программе» на сайте показывает хэш своей сборки. Подменённый сайт
может показать правильный хэш, поэтому проверять надо извне страницы — из клона репозитория, Node 20+, без `npm ci`:

```bash
node web/scripts/verify-site.mjs                    # https://sanduq.pages.dev с последним релизом
node web/scripts/verify-site.mjs --release v3.1.0   # с указанным релизом (манифест есть в релизах после v3.0.1)
node web/scripts/verify-site.mjs --dist web/dist    # с собственной сборкой, без доверия к файлам релиза
```

Скрипт скачивает каждый файл манифеста и сверяет SHA-256 и заголовки из `_headers`. Код выхода: 0 — совпадает,
1 — отличается, 2 — проверить не удалось.

Хэши совпадают только при одинаковых входных данных: коммит, `npm ci` по `package-lock.json`, `VITE_GOOGLE_CLIENT_ID`
(публичен: `client_id` в адресе окна входа Google). Каталог сборки не влияет (проверяет `web.yml`); проверено на Linux, на
Windows клонируйте с `core.autocrlf=false`. Cloudflare Pages собирает сайт сам и сейчас из `main`, поэтому между
релизами сайт может быть новее релиза — тогда «отличается» не значит «взломан»: соберите нужный коммит и сравните с `--dist`.

### Деплой только по релизу (настраивает владелец)
Cloudflare Pages с подключением к Git выкладывает ветку (настройки деплоя по тегу мы не нашли). Чтобы сайт всегда
совпадал с релизом (названия пунктов — по документации Cloudflare, на проекте не проверено):
1. Создать ветку `production` на коммите последнего релиза: `git push origin 'v3.1.0^{commit}:refs/heads/production'`.
2. Cloudflare → Workers & Pages → sanduq → Settings → Builds → Branch control (раньше — Builds & deployments):
   Production branch — `production` вместо `main`; Preview branches — None или по желанию (вход Google на preview-адресах не работает: другой origin).
3. Там же проверить: команда сборки — `npm ci && npm run build -w web` из корня, каталог — `web/dist`, Node 22, переменная
   production `VITE_GOOGLE_CLIENT_ID` равна переменной репозитория `GOOGLE_WEB_CLIENT_ID`.
4. После каждого релиза повторять команду из п. 1 с новым тегом, затем запускать `verify-site.mjs`.

## Общие пакеты (`packages/core`, `packages/sync`)
Логику формата и синхронизации веб не копирует. Когда пакеты появятся, корень репозитория станет npm workspace
(`packages/*`, `web`), а `web/package.json` получит зависимости вида `"@sanduq/core": "*"`. Пакеты — исходники TS без
React/DOM; Vite собирает их в бандл напрямую. libsodium (`libsodium-wrappers-sumo`) приходит транзитивно через
`packages/core` и тоже попадает в бандл, не с CDN; Argon2 будет выполняться в Web Worker.
