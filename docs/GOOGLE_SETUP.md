# Настройка Google Cloud (один раз)
> **ADR 0009:** scope `drive.file` вместо `drive.appdata` (файл `Sanduq/vault.sanduq` виден в Drive). На consent screen замените scope; «Google hasn't verified» не ожидается (non-sensitive), но нужен живой тест.

Все клиенты (Desktop на Windows/macOS/Linux, Android, iOS) должны быть OAuth-клиентами **одного** проекта:
доступ `drive.file` (и файл) привязан к проекту, иначе устройства не увидят общий файл.

> Интерфейс Google Cloud Console периодически меняется — сверяйтесь с актуальной документацией
> Google Drive API и `@react-native-google-signin/google-signin`.

## 1. Проект и API
1. https://console.cloud.google.com → New project → `sanduq`.
2. APIs & Services → Library → **Google Drive API** → Enable.

> **Расширение для браузера** (ADR 0011) использует веб-клиент и его redirect URI сайта; отдельный клиент не нужен.
> Для сборки: `web/extension/.env.local` с `VITE_GOOGLE_CLIENT_ID=<веб-клиент>`; для релиза — переменная репозитория
> `GOOGLE_WEB_CLIENT_ID` (Settings → Secrets and variables → Actions → Variables). Без неё релиз выйдет без расширения.

## 2. OAuth consent screen
- User type: **External**.
- App name: Sanduq, support email — ваш.
- Scopes: добавить только `https://www.googleapis.com/auth/drive.file`. Это **non-sensitive** scope (в списке
  Google «Non-sensitive scopes»), поэтому верификация приложения Google для него не требуется; экран
  «Google hasn't verified this app» связан со sensitive/restricted scope и для `drive.file` не ожидается
  (источник: https://developers.google.com/identity/protocols/oauth2/scopes#drive, прочитано 2026-12-10; *проверить живым тестом*).
  Не добавляйте `drive` / `drive.readonly`: они restricted.
- Статус публикации:
  - **Testing** — refresh-токен живёт ~7 дней, придётся периодически входить заново; нужно добавить себя в Test users.
  - **In production** без верификации — для личного использования (до ~100 пользователей) с экраном
    «Google hasn't verified this app» → «Продолжить». Рекомендуется для ежедневного использования.

## 2a. Перевод в «In production» и проверка бренда (R1, решение владельца 2026-12-17)

Что уже есть в репозитории: главная страница https://sanduq.pages.dev (экран «Открыть хранилище» без входа, ссылки
«Как это устроено · Исходный код · Конфиденциальность»), политика конфиденциальности
https://sanduq.pages.dev/privacy.html (`web/public/privacy.html`, RU + EN, заявление Limited Use; тест `web/test/privacy.test.ts`).

Шаги владельца (Google Cloud Console → Google Auth Platform):
1. **Search Console** (https://search.google.com/search-console) → «Добавить ресурс» → **Ресурс с префиксом в URL**
   `https://sanduq.pages.dev/` → способ **HTML-файл**. Скачать файл `google….html` и передать его в PR в `web/public/`
   (DNS-способ недоступен: зона `pages.dev` не наша). После выкладки — «Подтвердить». Аккаунт Search Console должен быть
   владельцем или редактором проекта Google Cloud.
2. **Branding**: App name «Sanduq»; User support email; **App home page** `https://sanduq.pages.dev`; **Privacy policy**
   `https://sanduq.pages.dev/privacy.html`; **Authorized domains** `sanduq.pages.dev` (`pages.dev` в Public Suffix List,
   поэтому домен верхнего уровня для Google — `sanduq.pages.dev`); Developer contact email. Логотип не загружать: без
   него проверка проще, а экран согласия покажет имя приложения.
3. **Audience** → **Publish app** → статус **In production**. Refresh-токены перестают истекать через 7 дней, лимит
   тестовых пользователей снимается.
4. **Verification Center** → отправить на **проверку бренда**. Для non-sensitive scope `drive.file` нужна только она
   (без security assessment); обычно несколько рабочих дней. До её завершения экран согласия может показывать
   предупреждение — «Продолжить».
5. Если Google не примет `*.pages.dev` (домен или Search Console), нужен свой домен — ROADMAP W1, новая origin.

Клиенты Desktop и Android используют тот же экран согласия: отдельно публиковать их не нужно.

## 3. OAuth-клиенты
| Клиент | Тип | Для чего |
|---|---|---|
| Desktop | **Desktop app** | Electron (`electron/`) — один клиент для Windows, macOS, Linux (§4a) |
| Android debug | **Android**: package `tj.sanduq` + SHA-1 debug-ключа | dev build |
| Android release | **Android**: тот же package + SHA-1 release-ключа | релиз |
| iOS | **iOS**: bundle ID `tj.sanduq` | iOS-приложение; из клиента берётся `REVERSED_CLIENT_ID` для URL scheme |
| Web | **Web application** | веб-хранилище `web/`: popup-поток implicit (см. §3a). Тот же клиент подходит как `webClientId` для google-signin на mobile (необязательно) |

Подробности по Android и iOS — в разделах 5 и 6 ниже. **Все клиенты создаются в том же проекте Google Cloud,
что и Desktop** (иначе доступ к файлу у устройств разная и они не увидят общий файл).

## 3a. Web-клиент (веб-хранилище)
Владелец в Google Cloud Console (проект тот же, что у остальных клиентов): Credentials → Create credentials →
OAuth client ID → **Web application**.
- **Authorized JavaScript origins**: `https://<домен-хранилища>` и `http://localhost:5173` (dev).
- **Authorized redirect URIs**: `https://<домен-хранилища>/oauth/callback` и `http://localhost:5173/oauth/callback`.
  Должны совпадать с `location.origin + '/oauth/callback'` до символа.
- Client ID → `web/.env.local`: `VITE_GOOGLE_CLIENT_ID=…` (пример — `web/.env.example`; `web/.env*` в `.gitignore`).
  Переменная подставляется при сборке; в CI/Cloudflare Pages задаётся как build variable. Секрет не нужен и не используется.
  В переменной репозитория `GOOGLE_WEB_CLIENT_ID` и в Cloudflare Pages значение должно совпадать до символа: оно входит в
  бандл, иначе хэш сборки в релизе не сойдётся с сайтом (`web/README.md`, «Проверка сайта»).

Как работает (`web/src/google/GoogleAuth.ts`): без скриптов Google (CSP `script-src 'self'`). По клику открывается popup
на `accounts.google.com/o/oauth2/v2/auth` с `response_type=token`, `scope=drive.file`, случайным `state`
(256 бит, CSPRNG). Страница `/oauth/callback` (собранный скрипт, без inline JS) читает фрагмент URL, стирает его из
адресной строки и передаёт результат вкладке хранилища через `BroadcastChannel`, затем закрывается. Вкладка
проверяет `state`, вызывает `https://oauth2.googleapis.com/tokeninfo` и сверяет `aud` (= наш client ID) и выданный
scope (при гранулярном согласии пользователь мог снять галочку Drive → состояние `scope-denied`). Токен хранится только в
памяти вкладки. **Тихого обновления нет**: implicit-поток не выдаёт refresh-токен, а `prompt=none` в скрытом iframe
зависит от сторонних cookie. Токен живёт ~1 час; после истечения — состояние «нужен клик» (`needs-user-gesture`,
«Переподключить Google»), popup открывается только из обработчика клика. Заблокированный popup — отдельное
состояние `popup-blocked`.

Источник (прочитано 2026-12-10): https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow
(implicit flow, `state`, проверка токена через tokeninfo, гранулярное согласие).
**Выведено, не задокументировано:** что Google продолжает принимать прямой implicit-запрос от Web-клиента без GIS
(в документации поток описан, но Google рекомендует GIS; мы его отвергли в ADR 0007); поведение COOP/`window.close()`.

**Нужен живой тест:** (1) доходит ли результат через `BroadcastChannel` от callback-окна к вкладке после COOP-страниц
Google в Chrome, Firefox, Safari; (2) закрывается ли callback-окно само, иначе пользователь видит подсказку на странице;
(3) закрытие popup крестиком не детектируется: вход завершается по «Отмена» или таймауту 10 мин; (4) нет предупреждения о
неверифицированном приложении для `drive.file`; (5) реальный `expires_in`; (6) доступ `drive.file` к одному файлу у Web- и
Desktop-клиентов проекта.

## 4. Где хранить идентификаторы (не в git)
- Desktop (Electron): `sanduq.oauth.json` в корне репозитория (разработка) или в userData — §4a
  (один и тот же файл; копируется в выходную папку при сборке), пример — `sanduq.oauth.example.json`:
  ```json
  { "installed": { "client_id": "….apps.googleusercontent.com", "client_secret": "…",
    "auth_uri": "https://accounts.google.com/o/oauth2/auth", "token_uri": "https://oauth2.googleapis.com/token",
    "redirect_uris": ["http://localhost"] } }
  ```
  (Это формат файла, который скачивается из Console для Desktop-клиента.)
- Mobile: `mobile/app/.env` (в `.gitignore`) → `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=…`
  (обязательно для iOS) и необязательный `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=…`; **на Android `.env` не нужен**; пример — `mobile/app/.env.example`. URL scheme для config plugin
  (`app.config.ts`) выводится из iOS client ID; при необходимости его можно задать явно:
  `GOOGLE_IOS_URL_SCHEME=com.googleusercontent.apps.…`. Переменные `EXPO_PUBLIC_*` подставляются в JS при сборке,
  поэтому после их изменения приложение нужно пересобрать (`expo prebuild`/`expo run:*`).
  На iOS без `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` приложение работает локально, а вместо входа в Google показывает «Вход в Google не настроен».

Client secret desktop-клиента секретом не является (Google считает такие клиенты публичными),
но в публичный репозиторий его всё равно не кладём.

## 4a. Electron-desktop (D1): Desktop-клиент, loopback + PKCE
Тот же клиент типа **Desktop app**, что и у C#-приложения (тот же проект; нового клиента создавать не нужно).
Модуль — `packages/sync/src/GoogleInstalledAuth.ts` (источник: https://developers.google.com/identity/protocols/oauth2/native-app,
прочитано 2026-12-10).
- **Поток:** main-процесс Electron поднимает одноразовый HTTP-сервер на `127.0.0.1` (случайный порт), открывает системный
  браузер (`shell.openExternal`, не `BrowserWindow`), принимает `?code&state`, обменивает код на `oauth2.googleapis.com/token`
  с PKCE (S256) и `client_secret`. Контракт сервера — в doc-комментарии модуля. В renderer по IPC уходит только access token.
- **Параметры:** `scope` строго `drive.file`; `access_type=offline`; `prompt=consent` (вход запускается, только когда
  refresh-токена нет, а Google надёжно выдаёт refresh-токен при показе согласия); `state` 256 бит; `redirect_uri`
  в обмене кода точно равен переданному при входе.
- **Проверки:** `state` (постоянное время), `scope` в ответе (гранулярное согласие: галочку Drive могли снять),
  наличие refresh-токена. `invalid_grant` при refresh -> `GoogleAuthError('reauth_required')` -> «нужен повторный вход»
  (refresh-токен стирается); сеть/5xx/429 -> `transient`; `invalid_client` -> `misconfigured`.
- **Куда положить client ID/secret локально:** тот же файл и формат, что у C#-desktop, — `sanduq.oauth.json`
  (`{"installed": {"client_id": …, "client_secret": …}}`, как скачан из Cloud Console; в `.gitignore`). Electron
  (`electron/src/googleSignIn.ts`) ищет его по порядку: (1) папка userData приложения (`%APPDATA%\sanduq-electron\` на
  Windows; свой файл пользователя), (2) `resources/` рядом с приложением (сюда упаковщик кладёт файл из секрета), (3) корень
  репозитория (разработка: `npm start -w electron`). Берётся первый найденный валидный. Нет файла — вход
  завершается ошибкой «Вход в Google не настроен: нет файла sanduq.oauth.json», в лог ничего не пишется. Установщик из CI
  для PR собран без файла — положите свой в userData (`%APPDATA%\sanduq-electron\`). Секрет Desktop-клиента Google секретом не считает,
  но в git он не попадает.
- **CI/релиз:** содержимое секрета **`SANDUQ_OAUTH_JSON`** окружения **`release`** шаг сборки записывает в
  `resources/sanduq.oauth.json` упакованного приложения (упаковщик — отдельный пункт ROADMAP D1); из PR и веток секретов нет.
- **Refresh-токен:** `safeStorage` (DPAPI/Keychain/libsecret), файл `google-refresh-token.bin` в userData. Если шифрование
  недоступно или на Linux выбран `basic_text` — на диск не пишется, живёт в памяти до выхода (вход придётся повторять);
  `window.sanduqDesktop.auth.signIn()` возвращает `persistent: false`.
- **Нужен живой тест:** (1) Google требует `client_secret` у Desktop-клиента в обмене с PKCE (по обзору - да; не проверено);
  (2) `refresh_token` приходит при каждом входе с `prompt=consent`; (3) нет предупреждения о неверифицированном
  приложении для `drive.file`; (4) refresh-токен в статусе Testing живёт 7 дней; (5) доступ `drive.file` к одному файлу у Desktop-
  и Web-клиентов проекта; (6) redirect на `http://127.0.0.1:{port}` не блокируют прокси/антивирус.
- **Живой тест 2026-12-14** (Windows 11, `npm start -w electron`, проект в статусе Testing, «Взять из Google Drive»):
  (1) обмен кода с PKCE + `client_secret` проходит (без секрета не пробовали); (2) refresh-токен пришёл и сохранён
  (`google-refresh-token.bin`, `safeStorage`), после перезапуска вход не нужен — браузер не открывается;
  (3) **предупреждение «Google hasn't verified this app» показывается** — уйдёт только после проверки бренда (R1);
  (6) loopback на `127.0.0.1` работает. Не проверено: (4) срок 7 дней — повторить вход после 2026-12-21;
  (5) общий файл Desktop- и Web-клиентов — в Drive пока нет `Sanduq/vault.sanduq` (ответ «нет хранилища» верный).

## 5. Android-клиент
1. Console → APIs & Services → Credentials → Create credentials → OAuth client ID → **Android**.
2. Package name: **`tj.sanduq`** (как `android.package` в `mobile/app/app.json`).
3. SHA-1 certificate fingerprint:
   - **debug** — берётся из лога CI: job **Android debug APK**, шаг «Debug keystore SHA-1» печатает строку
     `SHA1: AA:BB:…` (отладочный ключ `androiddebugkey`, пароль `android`). Тот же отпечаток даёт локально
     `keytool -list -v -keystore mobile/app/android/app/debug.keystore -alias androiddebugkey -storepass android -keypass android | grep SHA1`
     (после `npx expo prebuild --platform android`) или `cd mobile/app/android && ./gradlew signingReport`.
     Отпечаток публичного ключа секретом не является.
   - **release** — SHA-1 release-ключа (M6); отдельным Android-клиентом с тем же package.
4. Больше ничего не нужно: на Android клиент Google находит по package и SHA-1, `.env` не требуется. Web-клиент
   в том же проекте — необязательно (`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, передаётся в `configure`; нужен только для
   idToken/serverAuthCode, которые мы не используем).
5. Если после входа Google возвращает `DEVELOPER_ERROR` — не совпали package или SHA-1 (проверьте, что debug-APK
   подписан тем ключом, чей отпечаток внесён в клиент).

## 6. iOS-клиент
1. Credentials → Create credentials → OAuth client ID → **iOS**, Bundle ID: **`tj.sanduq`**
   (`ios.bundleIdentifier` в `app.json`).
2. Скопируйте **Client ID** в `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`. Из него config plugin
   (`@react-native-google-signin/google-signin`, `app.config.ts`) выводит `REVERSED_CLIENT_ID` —
   `com.googleusercontent.apps.<число-хэш>` — и добавляет его в `Info.plist` как URL scheme. Явно задать его можно
   через `GOOGLE_IOS_URL_SCHEME`. Если вы скачали `GoogleService-Info.plist`, `REVERSED_CLIENT_ID` лежит в нём.
3. Scope — только `https://www.googleapis.com/auth/drive.file` (задаётся в коде, не расширять).

## Релизы (GitHub Actions)
Workflow `.github/workflows/release.yml` собирает Desktop по тегу `v*` и создаёт GitHub Release.
Сначала — PR с новой версией: `npm version X.Y.Z -w web -w electron --no-git-tag-version` и ссылки в README. Её показывает
«О программе» на сайте и в Desktop; если версия в `package.json` не равна тегу, релиз не собирается.
OAuth-клиент «Desktop app» в репозиторий не попадает: положите содержимое скачанного JSON
(`{"installed": {...}}`) в секрет **`SANDUQ_OAUTH_JSON`** окружения **`release`**
(`gh secret set SANDUQ_OAUTH_JSON --env release < sanduq.oauth.json`). Без секрета сборка падает с ошибкой.

Все секреты релиза — только в окружении `release` (Settings → Environments), не на уровне репозитория:
окружение доступно только тегам `v*`, а создавать теги `v*` может только владелец (ruleset). Поэтому workflow
из чужой ветки или PR секреты не получит.
Для Desktop-клиента Google не считает client secret конфиденциальным — он поставляется вместе с приложением.

### Android release APK
Release-сборка подписывается своим ключом (PKCS12), не отладочным: отладочный ключ шаблона React Native
публичный, им может подписать «обновление» кто угодно. Ключ хранится вне репозитория, у владельца;
**потеря ключа = нельзя выпустить обновление поверх установленного приложения** — держите резервную копию.
- Секреты окружения `release`: `SANDUQ_ANDROID_KEYSTORE` — содержимое `release.p12` в base64,
  `SANDUQ_ANDROID_KEYSTORE_PASSWORD` — пароль (`gh secret set … --env release`; пароль — скрытым вводом).
- У release-ключа свой SHA-1 → отдельный OAuth-клиент типа Android (package `tj.sanduq`, SHA-1 release-ключа)
  в том же проекте Google Cloud. Клиент для отладочного SHA-1 оставьте — он нужен dev build.
