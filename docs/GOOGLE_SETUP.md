# Настройка Google Cloud (один раз)

Все клиенты (Desktop на Windows/macOS/Linux, Android, iOS) должны быть OAuth-клиентами **одного** проекта:
`appDataFolder` привязана к проекту, иначе устройства не увидят общий файл.

> Интерфейс Google Cloud Console периодически меняется — сверяйтесь с актуальной документацией
> Google Drive API и `@react-native-google-signin/google-signin`.

## 1. Проект и API
1. https://console.cloud.google.com → New project → `sanduq`.
2. APIs & Services → Library → **Google Drive API** → Enable.

## 2. OAuth consent screen
- User type: **External**.
- App name: Sanduq, support email — ваш.
- Scopes: добавить только `https://www.googleapis.com/auth/drive.appdata`.
- Статус публикации:
  - **Testing** — refresh-токен живёт ~7 дней, придётся периодически входить заново; нужно добавить себя в Test users.
  - **In production** без верификации — для личного использования (до ~100 пользователей) с экраном
    «Google hasn't verified this app» → «Продолжить». Рекомендуется для ежедневного использования.

## 3. OAuth-клиенты
| Клиент | Тип | Для чего |
|---|---|---|
| Desktop | **Desktop app** | `Sanduq.App`, `Sanduq.Cli` — один клиент для Windows, macOS, Linux |
| Android debug | **Android**: package `tj.sanduq` + SHA-1 debug-ключа | dev build |
| Android release | **Android**: тот же package + SHA-1 release-ключа | релиз |
| iOS | **iOS**: bundle ID `tj.sanduq` | iOS-приложение; из клиента берётся `REVERSED_CLIENT_ID` для URL scheme |
| Web (необязательно) | **Web application** | `webClientId` для google-signin; нужен лишь для idToken/serverAuthCode, приложение их не использует |

Подробности по Android и iOS — в разделах 5 и 6 ниже. **Все клиенты создаются в том же проекте Google Cloud,
что и Desktop** (иначе `appDataFolder` у устройств разная и они не увидят общий файл).

## 4. Где хранить идентификаторы (не в git)
- Desktop: `desktop/src/Sanduq.App/sanduq.oauth.json` и `desktop/tools/Sanduq.Cli/sanduq.oauth.json`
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
3. Scope — только `https://www.googleapis.com/auth/drive.appdata` (задаётся в коде, не расширять).

## Релизы (GitHub Actions)
Workflow `.github/workflows/release.yml` собирает Desktop по тегу `v*` и создаёт GitHub Release.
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
