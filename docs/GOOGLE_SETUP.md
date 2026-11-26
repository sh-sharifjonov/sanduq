# Настройка Google Cloud (один раз)

Все клиенты (Desktop и Android) должны быть OAuth-клиентами **одного** проекта:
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
| Desktop | **Desktop app** | `Sanduq.App`, `Sanduq.Cli` |
| Android debug | **Android**: package `tj.sanduq.app` (уточнить при M4) + SHA-1 debug-ключа | dev build |
| Android release | **Android**: тот же package + SHA-1 release-ключа | релиз |
| Web | **Web application** | `webClientId` для google-signin (если библиотека потребует) |

SHA-1 debug-ключа: `cd mobile/app/android && ./gradlew signingReport` (после `expo prebuild`).

## 4. Где хранить идентификаторы (не в git)
- Desktop: `desktop/src/Sanduq.App/sanduq.oauth.json` (копировать в выходную папку), пример — `sanduq.oauth.example.json`:
  ```json
  { "installed": { "client_id": "….apps.googleusercontent.com", "client_secret": "…",
    "auth_uri": "https://accounts.google.com/o/oauth2/auth", "token_uri": "https://oauth2.googleapis.com/token",
    "redirect_uris": ["http://localhost"] } }
  ```
  (Это формат файла, который скачивается из Console для Desktop-клиента.)
- Android: `mobile/app/.env` → `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=…`, пример — `.env.example`.

Client secret desktop-клиента секретом не является (Google считает такие клиенты публичными),
но в публичный репозиторий его всё равно не кладём.
