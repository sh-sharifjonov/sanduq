# ADR 0007 — TypeScript везде, первым — веб-хранилище

**Статус:** принято · 2026-12-09 · заменяет ADR 0003 (после паритета TS-desktop), дополняет ADR 0002 и 0005

## Контекст
Цель продукта — бесплатная альтернатива Bitwarden с хранилищем в Google Drive пользователя.
Сейчас два стека: C# (Avalonia, desktop) и TS (Expo, mobile), два ядра формата и два `SyncEngine`.
Пользователей пока нет — миграция не нужна.

## Решение
1. **Один язык — TypeScript** на всех клиентах. Код не удаляется разом: C#-desktop работает, пока TS-desktop
   не догонит его по функциям, затем `desktop/` удаляется.
2. **Порядок:** веб-хранилище (как vault.bitwarden.com) → Windows → Android → Linux, macOS, iOS.
3. **Общие пакеты:** `packages/core` (из `mobile/core`) и `packages/sync`
   (`SyncEngine.ts`, `GoogleDriveRemote.ts`, типы из `mobile/app/src/sync`). Ни React, ни Expo, ни DOM в них.
   npm workspaces — только для `packages/*` и `web/`; `mobile/app` подключает пакеты относительными путями
   и держит свой lockfile (поправка 2026-12-10, см. ниже).
4. **Веб:** Vite + React + TypeScript (React — как в mobile, общие подходы и `zustand`), libsodium.js
   (`libsodium-wrappers-sumo`, нужен `crypto_pwhash`) — в бандле, не с CDN.
5. **Формат не меняется** этим решением. `test-vectors/` замораживаются как эталонные файлы до удаления C#
   (сейчас CI генерирует их C#-кодом заново — после удаления генератор не нужен, эталоны остаются).

## Веб-хранилище: безопасность (обязательно)
- **Доставка кода — главный риск:** при каждом открытии браузер загружает JS с хостинга; взлом хостинга =
  подменённый код, который прочитает мастер-пароль. Этот риск принимается (как у Bitwarden) и записывается в
  `SECURITY.md` §1. Снижение: статический хостинг, свой домен, HSTS, никаких сторонних скриптов, воспроизводимая
  сборка из тега, хэш сборки публикуется в релизе.
- **Заголовки:** CSP `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src https://www.googleapis.com
  https://oauth2.googleapis.com; frame-ancestors 'none'`. Нужен хостинг с собственными HTTP-заголовками
  (`frame-ancestors` через `<meta>` не работает) — поэтому не GitHub Pages, а Cloudflare Pages (файл `_headers`).
- **OAuth без скрипта Google:** не подключать `accounts.google.com/gsi/client` — чужой JS в origin с расшифрованными
  данными. Свой popup-поток к `accounts.google.com/o/oauth2/v2/auth` (token model, тип клиента «Web application»,
  тот же Google Cloud проект, scope только `drive.appdata`; изменён ADR 0009 на `drive.file`). Access token ~1 ч, refresh-токена нет; **тихого
  обновления нет** — новый токен только через popup по действию пользователя (поправка 2026-12-10).
- **Хранение в браузере:** в IndexedDB — только зашифрованный файл и настройки; vault key и токен — только в памяти
  вкладки. Автоблокировка по бездействию и через 30 с после скрытия вкладки; очистка буфера — пока вкладка жива
  (ограничение браузера → пункт «что поддерживается»). Service worker не используется (поправка 2026-12-10).

## Поправка 2026-12-10 (по исследованию `docs/research/google-oauth-web-electron.md` и `UI.md` §5)
Принято владельцем 2026-12-10.
1. **Вход в Google в вебе** — implicit/token-поток в своём popup (`response_type=token`), клиент «Web application».
   Code + PKCE недоступен: веб-клиенту Google нужен `client_secret`, а его нельзя отдавать в браузер.
   Google называет token-поток «legacy», даты отключения нет. Токен из popup передаётся во вкладку через
   `BroadcastChannel` (страница Google ставит COOP, `window.opener` рвётся); перед использованием проверяются
   `state`, выданный `scope` и `aud` (`tokeninfo`). COOP на нашем сайте не ставим до живого теста.
2. **Тихого обновления токена нет.** Скрытый iframe блокируется (`X-Frame-Options: DENY` у Google), поэтому
   `frame-src` в CSP нет. Новый токен — popup по клику: при разблокировке **только если токена нет или он истёк**,
   иначе спокойная плашка «Переподключить Google»; правки копятся локально и синхронизируются после.
3. **Запасной план**, если Google отключит token-поток: скрипт Google Identity на **отдельном origin** без
   расшифрованных данных, который отдаёт только access token (через `postMessage` с проверкой origin).
4. **Автоблокировка скрытой вкладки** — через 30 с (как в Mobile), а не сразу: иначе Argon2 при каждом переключении.
5. **Service worker не используем** до v1.0: он закрепляется в браузере, и подменённый код пережил бы исправление сайта.
6. **npm workspaces** — только `packages/*` и `web/` (п. 3 решения).
7. **Electron** — существующий Desktop-клиент Google, системный браузер + loopback `127.0.0.1` + PKCE;
   refresh-токен в `safeStorage`, в renderer — только access token через IPC.

## Хостинг веба — Cloudflare Pages (решено 2026-12-09)
- Статика из сборки по тегу; заголовки (CSP выше, HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`)
  — в `web/public/_headers`, проверяются тестом сборки.
- Свой домен (нужен и для проверки OAuth-приложения в Google). Cloudflare Web Analytics и прочие скрипты Cloudflare
  не включать — правило «никакой аналитики» действует и для хостинга.
- Cloudflare видит только IP и запросы статики; данные хранилища и токены через него не идут.

## Desktop — Electron (решено 2026-12-09)
Чистый TS; встроенные API закрывают `Sanduq.Platform`; так сделан Bitwarden desktop. Цена — ~100 МБ сборки.
- **UI из пакета приложения, не с сайта:** desktop грузит собранный `web/` из ASAR (свой протокол `app://`),
  никогда не URL Cloudflare — иначе наследует риск доставки кода.
- **Жёсткая конфигурация:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`; preload с узким
  IPC-списком; запрет навигации и новых окон (`will-navigate`, `setWindowOpenHandler`); та же CSP; Electron Fuses
  (`RunAsNode` off, ASAR integrity on, `EnableNodeCliInspectArguments` off).
- **Секреты:** `safeStorage` (DPAPI / Keychain / libsecret). Если `getSelectedStorageBackend()` == `basic_text`
  (Linux без Secret Service) — это не защита: запасной вариант на vault key, как `SECURITY.md` §4.1.
- **Блокировка:** `powerMonitor` (`lock-screen`, `suspend`); где события нет (проверить Linux) — пункт в «что поддерживается».
- **Буфер:** маркеры «секрет» через `clipboard.writeBuffer` с форматами из `ARCHITECTURE.md` §2.3 — проверить на каждой ОС.
- **Без автообновления:** `electron-updater` не подключать (`SECURITY.md` §7 — обновления вручную).
- Сборка — `electron-builder` (NSIS/zip для Windows, AppImage для Linux, `.dmg` для macOS).

## Последствия
- `CLAUDE.md`: пока C# жив, правило «обе реализации формата» действует; после удаления — одна TS-реализация + эталонные векторы.
- Cloudflare Pages — новый сторонний сервис (только раздаёт статику веба; в рантайме сеть — по-прежнему только Google API).
- Веб без защиты от скриншотов и с ограниченной очисткой буфера — честно показывается в «что поддерживается».
- Расширение для браузера и TS-desktop переиспользуют UI и пакеты веба.
