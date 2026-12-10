# Исследование: Google OAuth для веб-хранилища и Electron

**Дата:** 2026-12-10 · **Для:** этап W1 (`docs/ROADMAP.md`), ADR 0007 · **Статус:** исследование, не решение

Все источники прочитаны **2026-12-10**. Метки у утверждений:
- **[док]** — написано в официальной документации Google (ссылка рядом);
- **[наблюдение]** — проверено 2026-12-10 запросом `curl` без учётных данных (только заголовки и коды ошибок,
  выдуманный `client_id=x`, никаких настоящих идентификаторов);
- **[вывод]** — следует из документов/наблюдений, но прямо не написано; сюда же — отчёты сообщества;
- **[живой тест]** — нельзя подтвердить без настоящего OAuth-клиента; см. «Живые тесты» в конце.

Источники (далее — по номеру):
1. OAuth 2.0 for Client-side Web Applications (implicit) — https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow
2. OAuth 2.0 for Web Server Applications — https://developers.google.com/identity/protocols/oauth2/web-server
3. OAuth 2.0 for iOS & Desktop Apps (native) — https://developers.google.com/identity/protocols/oauth2/native-app
4. Using OAuth 2.0 to Access Google APIs (обзор) — https://developers.google.com/identity/protocols/oauth2
5. GIS: Choose a user authorization model — https://developers.google.com/identity/oauth2/web/guides/choose-authorization-model
6. GIS: Use the token model — https://developers.google.com/identity/oauth2/web/guides/use-token-model
7. GIS: Setup (COOP, CSP, FedCM) — https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid
8. OAuth 2.0 Policies — https://developers.google.com/identity/protocols/oauth2/policies
9. Embedded webviews blocked (блог Google, 2021-06) — https://developers.googleblog.com/2021/06/upcoming-security-changes-to-googles-oauth-2.0-authorization-endpoint.html
10. Drive API scopes — https://developers.google.com/workspace/drive/api/guides/api-specific-auth
11. Drive: application data folder — https://developers.google.com/workspace/drive/api/guides/appdata
12. Manage OAuth clients — https://support.google.com/cloud/answer/15549257
13. Manage App Audience (Testing / In production) — https://support.google.com/cloud/answer/15549945
14. Unverified apps — https://support.google.com/cloud/answer/7454865
15. Brand verification — https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification
16. Sensitive scope verification — https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification
17. Restricted scope verification — https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification
18. Сообщество: «Authorization Code Flow without client secret» (2024-09 … 2025-05) — https://discuss.google.dev/t/authorization-code-flow-without-client-secret/168113
19. Блог: Google OAuth2 and PKCE, client secret requirements (2025-07-07) — https://ktaka.blog.ccmp.jp/2025/07/oogle-oauth2-and-pkce-understanding.html

На страницах Google даты «last updated» нет — поэтому для каждого источника указана дата чтения.

---

## 1. Веб-SPA без backend и без JS Google: какой поток

### (a) Implicit / token flow через popup (`response_type=token`)
- Эндпоинт `https://accounts.google.com/o/oauth2/v2/auth`, параметры `client_id`, `redirect_uri` (точное совпадение
  с зарегистрированным), `response_type=token`, `scope`, `state` (рекомендован, против CSRF), необязательные
  `login_hint`, `prompt` (`none` | `consent` | `select_account`), `include_granted_scopes`. Токен возвращается во
  **фрагменте** (`#access_token=…&expires_in=…`) redirect URI. **[док 1]**
- **Статус — «legacy, strongly discouraged», но не выключен.** Цитаты [док 1]: «The OAuth 2.0 Implicit Grant flow
  is considered insecure», «For modern web applications, you should use the Authorization Code flow with PKCE
  instead», «Interacting with Google's OAuth 2.0 endpoints directly to implement the implicit flow is strongly
  discouraged», прямое использование «is provided only for legacy support and troubleshooting». Даты отключения
  нигде не объявлено. **[док 1]**
- При этом **сама библиотека Google (GIS token model) работает на implicit grant**: «It is based upon the OAuth 2.0
  implicit grant flow» **[док 6]**; в сравнении моделей implicit — единственный вариант «Requires backend: No» **[док 5]**.
  Значит, пока жив GIS token model, жив и эндпоинт — отключить его без поломки собственной библиотеки Google не может.
  **[вывод]**
- Refresh-токена нет **[док 5]**; приложение обязано проверить, какие scope реально выданы (granular consent —
  пользователь может снять галочку) — поле `scope` в ответе **[док 1]**.
- Отзыв: `POST https://oauth2.googleapis.com/revoke`. Документ пишет, что он «does not support CORS», и показывает
  отправку формой **[док 1]**, но фактически `/revoke` отвечает на preflight и POST с
  `Access-Control-Allow-Origin: <origin>` **[наблюдение]** — значит, `fetch` работает и `form-action` не нужен
  (подтвердить живым тестом с настоящим токеном).
- JavaScript origin и redirect URI — только HTTPS (кроме localhost), без IP, redirect без фрагмента **[док 12]**.

### (b) Authorization code + PKCE с клиентом «Web application»
- Токен-эндпоинт `oauth2.googleapis.com/token` **разрешает CORS** с любого origin: preflight → 200,
  `Access-Control-Allow-Origin` эхом, `POST` → JSON-ошибка с тем же заголовком **[наблюдение]**. Технически обмен
  из браузера возможен.
- Но **секрет для «Web application» обязателен**. В доке web-server PKCE не упоминается, `client_secret` в таблице
  помечен «Optional» **[док 2]**, однако обзор прямо говорит: «a JavaScript application does not require a secret, but
  a web server application does» **[док 4]**. Сообщество последовательно получает
  `{"error":"invalid_request","error_description":"client_secret is missing."}` для Web-клиента с PKCE без секрета
  (2024–2025, ответа Google с другим выводом нет) **[вывод: 18, 19]**.
- Положить секрет Web-клиента в JS-бандл — **нарушение политики**: «Treat your OAuth client credentials with extreme
  care… protect it, especially your client secret», «You must never commit client credentials into publicly available
  code repositories» **[док 8]**. Плюс refresh-токен в браузере пришлось бы где-то хранить (ADR 0007 запрещает токены
  вне памяти вкладки). **Вариант отклоняем.** **[вывод]**
- Клиент «Desktop app» из браузера не подходит: его redirect — только loopback `http://127.0.0.1:port` **[док 3]**,
  веб-страница на нашем домене такой redirect не примет. **[вывод]**

### (c) Что ещё Google документирует для SPA
- Только GIS (token model = implicit в popup; code model = код уходит **на ваш backend**) **[док 5, 6]**. Отдельного
  типа клиента «SPA / public web client» в Console нет: типы — Web application, Android, iOS, Chrome Extension,
  TVs and Limited-input, Desktop **[док 12]**.
- FedCM в GIS — это про вход (One Tap / кнопка «Sign in with Google», ID token), а не про access token к API **[док 7]**.
  Нам не помогает. **[вывод]**

**Итог вопроса 1:** для браузерного приложения без backend у Google есть ровно один рабочий путь — implicit
(`response_type=token`) в popup. Тот же поток, что и в ADR 0007. Риск — «legacy»-статус; страховка — см. «Рекомендация».

## 2. Длительность сессии в вебе

- Access token: `expires_in` в секундах, пример 3600 **[док 1]** → **~1 час**.
- **Тихого продления без пользователя Google не обещает:** «A user gesture such as button press or clicking on a link
  is required to request and obtain a new, valid access token», согласие — «For every token request, including
  replacing expired tokens» **[док 5]**; новый токен — «from a user-driven event such as a button press» **[док 6]**.
- **Скрытый iframe с `prompt=none` невозможен:** эндпоинт авторизации и страницы входа отдают
  `X-Frame-Options: DENY` **[наблюдение]**; к тому же в iframe это были бы сторонние cookie (блокируются Safari/Firefox,
  частично Chrome) **[вывод]**. И CSP ADR 0007 (`default-src 'self'`) фреймы и так запрещает.
- **Popup без жеста пользователя** блокируется браузером (popup blocker требует transient user activation) **[вывод]**.
- **Повторный popup почти без кликов:** согласие нужно «only the first time a user… requests a new scope», и
  вошедшего пользователя «won't be re-prompted to select an account» **[док 6]**. С `login_hint` (почта) и без `prompt`
  popup должен открыться и закрыться сам за ~1 с. **[живой тест]** — особенно при нескольких аккаунтах Google в браузере.
- `prompt=none` в popup: «Don't display any authentication or consent screens» **[док 1]** — если нужен ввод, сразу
  ошибка вместо экрана; полезно как «тихая» первая попытка, но обычный запрос с `login_hint` даёт то же, а при нужде
  ещё и покажет экран. **[вывод]**
- Почта для `login_hint` без лишних scope: `GET drive/v3/about?fields=user(emailAddress)` с токеном `drive.appdata`
  **[живой тест]** (scope `email`/`openid` не добавляем — правило «только `drive.appdata`»).
- **COOP у Google:** страницы входа отдают `Cross-Origin-Opener-Policy: same-origin` (на части страниц —
  `…-Report-Only`) **[наблюдение]**. Как только popup пройдёт через страницу с COOP `same-origin`, связь `window.opener`
  ↔ popup разрывается; Google сама предупреждает, что неверный COOP «breaks communication between windows» **[док 7]**.
  Поэтому **передача токена не через `window.opener.postMessage`, а через `BroadcastChannel`** (callback-страница на
  нашем origin → вкладка хранилища). **[вывод, живой тест]**

**Реалистичный UX** **[вывод]:**
- Первый вход — один раз: экран согласия Google в popup (2–3 клика).
- Дальше токен берётся **на жесте «Разблокировать»**: пользователь вводит мастер-пароль и жмёт кнопку → в том же
  обработчике открываем popup → он мигает и закрывается сам. Автоблокировка по бездействию — 5 мин по умолчанию, максимум 60 (`SECURITY.md`),
  поэтому в типичной сессии **дополнительных кликов нет**.
- Если вкладка разблокирована дольше часа — синк получает 401 → баннер «Синхронизация на паузе — подключить Google»
  (одна кнопка, popup мигает). Правки при этом копятся локально (`SYNC.md`: `AuthRequired`), не теряются.
- Итог: **0 лишних кликов на сессию до 1 ч, 1 клик на каждый следующий час открытой вкладки**; полный экран согласия —
  только при первом входе, после отзыва доступа или очистки cookie Google.

## 3. Electron desktop

- **Тип клиента — «Desktop app», loopback `http://127.0.0.1:<случайный порт>`** (порт свободный, подставляется в
  `redirect_uri`), **всегда PKCE (S256)** **[док 3]**. Refresh-токены для installed apps выдаются всегда **[док 3]**.
  Custom URI scheme и copy/paste (OOB) не поддерживаются **[док 3]**.
- **Только системный браузер** (`shell.openExternal`): «Desktop apps must open the system browser» **[док 3]**;
  «A developer must not direct a Google OAuth 2.0 authorization request to an embedded user-agent. Embedded user-agents
  include, but are not limited to, software libraries» **[док 8]**; при нарушении — ошибка `disallowed_useragent`
  **[док 3, 9]**. Electron прямо не назван, но `BrowserWindow` — встроенный user-agent **[вывод]**; к тому же ADR 0007
  уже запрещает навигацию и новые окна.
- **Существующий Desktop-клиент C#-приложения переиспользовать можно и нужно:** «separate OAuth client for each
  platform» **[док 8]** — Desktop (Win/macOS/Linux) и есть одна платформа; тот же проект → та же `appDataFolder`
  (GOOGLE_SETUP.md §3). Лимит 100 refresh-токенов на аккаунт на клиент **[док 4]** — C# и Electron вместе далеко до
  него не дойдут. **[вывод]**
- `client_secret` Desktop-клиента: «Desktop apps are public clients and cannot keep secrets confidential» **[док 3]**,
  для installed apps он «obviously not treated as a secret» **[док 4]**. На практике Google всё равно требует его в
  обмене кода и у Desktop-клиентов **[вывод: 18]** — поэтому секрет вшивается в сборку из секрета окружения `release`
  (как `SANDUQ_OAUTH_JSON` сейчас), а не коммитится **[док 8]**.
- Срок refresh-токена: до отзыва, 6 месяцев без использования, превышения лимита, истечения «time-based access»
  (если пользователь выдал доступ на время) **[док 2, 4]**; в статусе **Testing — 7 дней** **[док 4, 13]**.
- **Где что выполнять** **[вывод]:** loopback-сервер, обмен кода и обновление токена — в **main-процессе** (Node,
  CORS не участвует); refresh-токен — через `safeStorage` (при `basic_text` — не сохранять, а входить заново при
  запуске, либо шифровать vault key — как `SECURITY.md` §4.1). Renderer по IPC получает только access token и сам
  ходит в Drive. Drive отвечает CORS-заголовками и для origin `app://sanduq` (preflight → 200,
  `Access-Control-Allow-Origin: app://sanduq`) **[наблюдение]** — для зарегистрированной схемы `app://` с
  `corsEnabled` это должно работать **[живой тест]**.
- UX: вход один раз; потом без кликов, пока refresh-токен жив.

## 4. Публикация

- **`drive.appdata` — non-sensitive** (таблица «non-sensitive», «recommended for most use cases») **[док 10]**.
  Значит:
  - **проверка данных (sensitive/restricted verification) не нужна** — триггеры только sensitive/restricted **[док 14, 16]**;
  - **экрана «Google hasn't verified this app» и лимита 100 пользователей нет** — они применяются при
    «unapproved sensitive or restricted scopes» **[док 13, 14]**. ⚠ Это расходится с текущим `GOOGLE_SETUP.md` §2
    («до ~100 пользователей… с экраном “Google hasn't verified this app”») — там стоит поправить формулировку
    (в этом PR не трогаю, по условиям задачи) **[вывод]**;
  - **платная security assessment (CASA) не нужна** — только для restricted scopes с доступом к данным через сервер
    **[док 17]**; Drive-scope'ов среди restricted для нас нет **[док 10]**.
- **Testing:** до 100 test users, авторизация истекает через **7 дней** от согласия (с refresh-токеном) **[док 13]**.
  Для веба (refresh-токена нет) это почти не заметно; для desktop — повторный вход раз в неделю **[вывод]**.
- **In production без brand verification:** работать будет, но без логотипа/«проверенного» имени **[док 15]**.
- **Brand verification** (лёгкая, нужна для имени и логотипа на экране согласия) **[док 15]**:
  публичная домашняя страница, описывающая приложение и со ссылкой на privacy policy; privacy policy **на том же
  домене**, раскрывающая, как используются данные Google; все домены (homepage, policy, terms, redirect, JS origins)
  — в Authorized domains и **подтверждены в Google Search Console**; имя/логотип/почта поддержки соответствуют
  приложению; автоматическая проверка — минуты, ручная — 2–3 рабочих дня.
  «Only use redirect URIs and JavaScript origins that refer to domains that you own» **[док 8]** → `*.pages.dev`
  в production-клиент не регистрировать, только свой домен (как и решено в ADR 0007) **[вывод]**.
- Прочее, важное для владельца:
  - **Client secret показывается один раз**, при создании; потом — последние 4 символа, иначе только ротация **[док 12]**.
  - **Неиспользуемые 6 месяцев клиенты удаляются автоматически** (письмо за 30 дней; восстановление в течение
    30 дней) **[док 8, 12]** — Web-клиент, созданный «на будущее», может исчезнуть до W1.
  - Политика рекомендует **отдельные проекты для dev и prod** **[док 8]**, но `appDataFolder` общая только внутри
    проекта **[вывод: 11, GOOGLE_SETUP.md]** — dev-проект = отдельное тестовое хранилище, это нормально.
  - Personal mode: если пользователь один — без экрана непроверенного приложения и без проверки **[док 14]**;
    для публичного продукта не подходит.

## 5. CSP и сеть

Что реально нужно вебу:

| Что | Куда | Директива CSP |
|---|---|---|
| Popup авторизации | `window.open('https://accounts.google.com/o/oauth2/v2/auth?…')` | **никакая** — навигация окна не подпадает под `connect-src`/`default-src`; `navigate-to` в браузерах не реализован **[вывод]** |
| Возврат токена | `https://<наш домен>/oauth/callback` (страница на нашем origin, внешний `callback.js`) | `script-src 'self'` — уже есть |
| Проверка токена (`aud`, `scope`) | `GET https://oauth2.googleapis.com/tokeninfo?access_token=…` — CORS есть **[наблюдение]** | `connect-src https://oauth2.googleapis.com` — уже есть |
| Отзыв при выходе | `POST https://oauth2.googleapis.com/revoke` — CORS есть **[наблюдение]** | то же |
| Drive: список, скачивание, удаление | `https://www.googleapis.com/drive/v3/files…` (`alt=media` без редиректа — **[живой тест]**) | `connect-src https://www.googleapis.com` — уже есть |
| Drive: загрузка | `https://www.googleapis.com/upload/drive/v3/files…` — тот же origin, CORS для `PATCH` + `Authorization` есть **[наблюдение]** | то же |
| Токен-эндпоинт `/token` | вебу **не нужен** (нет code flow) | — |

**Вывод: `connect-src` в ADR 0007 верный, `frame-src` не нужен.** Нужны дополнения (см. «Что изменить в ADR 0007»).

---

## Рекомендация

### Веб (W1)
1. **Implicit flow в popup, без JS Google**, клиент «Web application» в том же проекте, scope только `drive.appdata`,
   `state` (случайный, проверять), `login_hint` после первого входа, без `prompt` (первый вход — `prompt=consent`
   не нужен).
2. Redirect URI — отдельная статическая страница `/oauth/callback` на нашем домене: читает фрагмент, сразу стирает его
   (`history.replaceState`), шлёт `{state, access_token, expires_in, scope}` через `BroadcastChannel` в вкладку и
   закрывается. Сервер (Cloudflare) фрагмент не видит — фрагмент не отправляется в HTTP-запросе **[вывод]**.
   `Referrer-Policy: no-referrer` уже в ADR.
3. Вкладка: проверяет `state`, что в `scope` есть `drive.appdata`, и `aud` через `tokeninfo` (защита от подсунутого
   чужого токена); токен — только в памяти, `TokenProvider` как в `GoogleDriveRemote.ts`.
4. Токен запрашивать **на жесте «Разблокировать»** и по кнопке после 401; фоновых попыток popup не делать.
5. **Страховка от «legacy»:** если Google отключит прямой implicit, запасной путь — GIS token model **на отдельном
   origin** (например, `auth.<домен>`), где нет расшифрованных данных: popup открывает нашу страницу-«шлюз» с GIS,
   та возвращает токен через `postMessage`/redirect. Требование ADR 0007 «нет чужого JS там, где ключ» сохраняется.
   Сейчас не строить. **[вывод]**

Ожидаемый UX: один экран согласия при первом входе; дальше popup мигает при разблокировке; лишний клик — раз в час
только если вкладка разблокирована дольше часа.

### Electron
Клиент «Desktop app» — **тот же, что у C#**; системный браузер через `shell.openExternal`, loopback
`127.0.0.1:<случайный порт>` в main-процессе, PKCE S256, `state`; refresh-токен в `safeStorage`; access token
renderer'у по IPC. Встроенное окно для входа — нельзя. UX: вход один раз (в Testing — раз в 7 дней).

## Что изменить в ADR 0007 (для архитектора, сам ADR не правлю)
1. **CSP:** `connect-src` оставить как есть. Добавить `base-uri 'none'` и `form-action 'none'` (не следуют из
   `default-src`; OAuth их не требует — чистое ужесточение, т.к. отзыв токена работает через `fetch`). `frame-src` не
   добавлять.
2. **COOP:** зафиксировать заголовок для страниц веба после живого теста: либо без COOP / `same-origin-allow-popups`,
   либо `same-origin` + `BroadcastChannel` (тогда ссылка на popup теряется, закрывать его будет сама callback-страница).
3. **Формулировка OAuth:** «повторный тихий запрос при истечении» — неточно. Google требует жест пользователя
   **[док 5, 6]**, iframe невозможен (`X-Frame-Options: DENY`). Предлагаю: «новый токен — popup на жесте пользователя
   (разблокировка, кнопка “Подключить Google”); без жеста не запрашивается».
4. Отметить в ADR, что implicit у Google — «legacy / strongly discouraged» **[док 1]**, и записать запасной вариант
   (GIS на изолированном origin) как условие пересмотра.
5. Electron: дописать «вход через `shell.openExternal` + loopback в main-процессе, клиент — существующий Desktop app».
6. Отдельно (не ADR): `GOOGLE_SETUP.md` §2 неверно описывает экран непроверенного приложения и лимит 100 пользователей
   для нашего scope — см. §4.

## Что сделать владельцу в Google Cloud Console (без секретов в репозитории)
1. Купить/выбрать свой домен для веба, подключить к Cloudflare Pages.
2. **Google Search Console** → добавить домен как Domain property → подтвердить DNS-записью TXT.
3. Console → проект `sanduq` → **Google Auth Platform → Branding**: имя Sanduq, почта поддержки, логотип (по желанию),
   **Application home page** `https://<домен>/`, **Privacy policy** `https://<домен>/privacy` (на том же домене;
   страница должна описывать: доступ только к `appDataFolder`, только шифротекст, без серверов и аналитики),
   **Authorized domains** — `<домен>`.
4. **Data Access**: убедиться, что указан только `…/auth/drive.appdata`.
5. **Clients → Create client → Web application**, имя `Sanduq Web`:
   - Authorized JavaScript origins: `https://<домен>`, `http://localhost:5173` (dev);
   - Authorized redirect URIs: `https://<домен>/oauth/callback`, `http://localhost:5173/oauth/callback`;
   - секрет Web-клиента нам не нужен — нигде не использовать; client ID не секретен, но по правилам проекта
     — в `.env` веба, не в git.
   - Создать **ближе к началу W1**: неиспользуемый 6 месяцев клиент удаляется.
6. Desktop-клиент **не трогать**: Electron использует существующий. Если локальный JSON утерян — секрет можно только
   ротировать (Console показывает его один раз).
7. **Audience**: пока идёт разработка — Testing + себя в Test users; перед публичным релизом — **Publish app**
   (In production). Для нашего non-sensitive scope проверки данных не будет; затем **Verify branding**.
8. (Необязательно, по политике Google) — отдельный dev-проект для localhost; помнить, что у него своя `appDataFolder`.

## Живые тесты перед реализацией auth в W1
Делать на настоящем Web-клиенте в статусе Testing; токены и client ID не логировать и не публиковать.
1. Popup implicit-потока на `localhost:5173`: получен `access_token`, `expires_in` ≈ 3600, `scope` содержит `drive.appdata`.
2. Повторный запрос с `login_hint`, без `prompt`: popup закрывается сам, без кликов (один аккаунт и **несколько**
   аккаунтов Google в браузере; Chrome, Firefox, Safari).
3. `prompt=none` в popup при отсутствии сессии Google: какая ошибка возвращается (`login_required` / `interaction_required`).
4. Связь popup → вкладка: работает ли `window.opener` после страниц Google с COOP; работает ли `BroadcastChannel`;
   может ли callback-страница закрыть себя (`window.close()`) после смены browsing context group — при разных COOP
   нашей страницы.
5. Popup-блокировщик: открывается ли popup, если `window.open` вызван после `await` (KDF при разблокировке длится
   секунды — transient activation может истечь; возможно, открывать popup **до** KDF).
6. `tokeninfo` из браузера: CORS и поле `aud` == наш client ID.
7. `fetch` на `/revoke` из браузера с настоящим токеном (документ говорит «no CORS», наблюдение — CORS есть).
8. `about?fields=user(emailAddress)` со scope `drive.appdata` — для `login_hint`.
9. `files/{id}?alt=media` из браузера: нет ли редиректа на другой origin (иначе расширять `connect-src`).
10. **Общая `appDataFolder`:** файл, созданный C#-desktop (Desktop-клиент), виден вебу (Web-клиент) того же проекта.
11. Granular consent: если пользователь снял галочку Drive — приложение показывает понятную ошибку.
12. Electron: loopback + PKCE с существующим Desktop-клиентом; Drive из renderer'а с origin `app://…`
    (`corsEnabled`); поведение без `client_secret` (ожидаем `client_secret is missing`).
