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

## Общие пакеты (`packages/core`, `packages/sync`)
Логику формата и синхронизации веб не копирует. Когда пакеты появятся, корень репозитория станет npm workspace
(`packages/*`, `web`), а `web/package.json` получит зависимости вида `"@sanduq/core": "*"`. Пакеты — исходники TS без
React/DOM; Vite собирает их в бандл напрямую. libsodium (`libsodium-wrappers-sumo`) приходит транзитивно через
`packages/core` и тоже попадает в бандл, не с CDN; Argon2 будет выполняться в Web Worker.
