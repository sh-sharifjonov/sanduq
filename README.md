<p align="center"><img src="assets/brand/sanduq-icon-4.svg" width="112" alt="Иконка Sanduq"></p>
<h1 align="center">Sanduq</h1>

**Sanduq** (тадж. «сандуқ» — сундук) — бесплатный менеджер паролей, который хранит ваши пароли
в **вашем же Google Drive** в виде одного зашифрованного файла. Своего сервера у Sanduq нет, аккаунт заводить не нужно.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-dark.png">
  <img src="docs/images/desktop-light.png" alt="Главное окно Sanduq на компьютере: разделы, таблица записей и сведения о записи">
</picture>
<p align="center">
  <img src="docs/images/mobile-list.png" width="240" alt="Sanduq на телефоне: список записей">
  <img src="docs/images/mobile-entry.png" width="240" alt="Sanduq на телефоне: карточка записи">
  <img src="docs/images/mobile-aurora.png" width="240" alt="Sanduq на телефоне: палитра «Аврора», тёмная тема">
</p>

**Как это устроено.** Всё шифруется прямо на устройстве вашим мастер-паролем (Argon2id + XChaCha20-Poly1305, libsodium).
В Drive попадает только шифротекст: ни Google, ни автор Sanduq прочитать его не могут. Остальные ваши файлы
в Drive приложению недоступны — оно видит только свой `Sanduq/vault.sanduq`.

**Где работает:** в браузере — [sanduq.pages.dev](https://sanduq.pages.dev), на **Windows, macOS, Linux** и **Android**.
iOS — в планах. Правки с любого устройства сливаются автоматически, без потери записей.

**Что умеет:**
- логины, пароли, заметки, папки, поиск; генератор паролей и фраз из слов;
- раздел «Коды 2FA» (TOTP): QR-код камерой на Android или картинкой на компьютере, перенос из Google Authenticator;
- коды восстановления сайтов (резервные коды 2FA): список одной вставкой, отметка «использован»;
- **код восстановления** на случай, если забыли мастер-пароль, и смена пароля или кода в любой момент;
- автозаполнение и сохранение паролей на сайтах — расширение для Chrome и Edge (щелчок по записи или `Ctrl+Shift+X`, по желанию — значок в поле входа);
- автозаполнение на Android 8+ — в приложениях и браузерах, включая одноразовые коды; запись выбираете вы;
- корзина: удалённую запись можно вернуть 30 дней; прошлые версии хранилища из истории Google Drive;
- импорт из Bitwarden, KeePassXC и Chrome (CSV), экспорт в CSV и в `.sanduq` — на компьютере и в браузере;
- светлая и тёмная тема, три палитры: «Изумруд», «Графит», «Аврора»;
- автоблокировка, очистка буфера обмена, вход по отпечатку на Android;
- работает без интернета: на компьютере и телефоне хранится зашифрованная копия, синхронизация — когда появится связь.

> ⚠️ **Ранняя версия.** Делайте резервный экспорт (`.sanduq`) и храните код восстановления.
> Приложение Google пока в режиме тестирования: войти может только аккаунт, который автор добавил в список тестировщиков;
> Google покажет предупреждение «приложение не проверено» («Дополнительно» → «Перейти»), а на компьютере вход
> в Google придётся повторять раз в 7 дней.

## Установка
> **Обновите Sanduq на всех устройствах.** Версии 3.0.1 и старше не откроют хранилище, пока в корзине есть записи.

Текущая версия — [**v3.2.0**](https://github.com/sh-sharifjonov/sanduq/releases/tag/v3.2.0) (ссылки ниже — прямые на файлы; новые версии — в [последнем релизе](https://github.com/sh-sharifjonov/sanduq/releases/latest)). Контрольные суммы — [`SHA256SUMS.txt`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/SHA256SUMS.txt).
Сборки пока **без подписи** издателя — система один раз переспросит.

| Платформа | Файл | Как поставить |
|---|---|---|
| Windows 10/11 | [`Sanduq-Setup-3.2.0-x64.exe`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/Sanduq-Setup-3.2.0-x64.exe) (на ARM — [`Sanduq-Setup-3.2.0-arm64.exe`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/Sanduq-Setup-3.2.0-arm64.exe)) | Запустить. SmartScreen: «Подробнее» → «Выполнить в любом случае» |
| macOS | [`Sanduq-3.2.0-mac-arm64.dmg`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/Sanduq-3.2.0-mac-arm64.dmg) (Apple Silicon) или [`Sanduq-3.2.0-mac-x64.dmg`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/Sanduq-3.2.0-mac-x64.dmg) (Intel) | Открыть `.dmg`, перетащить Sanduq в «Программы». Первый запуск macOS заблокирует: «Системные настройки» → «Конфиденциальность и безопасность» → «Открыть всё равно» |
| Ubuntu, Debian | [`Sanduq-3.2.0-amd64.deb`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/Sanduq-3.2.0-amd64.deb) (на ARM — [`Sanduq-3.2.0-arm64.deb`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/Sanduq-3.2.0-arm64.deb)) | `sudo apt install ./Sanduq-3.2.0-amd64.deb`. На Ubuntu 24.04+ нужен именно `.deb`: он ставит профиль AppArmor для песочницы |
| Другие Linux | [`Sanduq-3.2.0-x86_64.AppImage`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/Sanduq-3.2.0-x86_64.AppImage) (на ARM — [`Sanduq-3.2.0-arm64.AppImage`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/Sanduq-3.2.0-arm64.AppImage)) | `chmod +x Sanduq-*.AppImage` и запустить. Нужны непривилегированные user namespaces (Fedora, Arch — по умолчанию есть) |
| Браузер | — | Открыть [sanduq.pages.dev](https://sanduq.pages.dev). Ничего не ставится; хранилище открывается из Google Drive |
| Расширение для Chrome и Edge | [`Sanduq-3.2.0-extension.zip`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/Sanduq-3.2.0-extension.zip) | Распаковать в постоянную папку, открыть `chrome://extensions`, включить «Режим разработчика» → «Загрузить распакованное расширение» |
| Android (arm64) | [`Sanduq-3.2.0-android-arm64.apk`](https://github.com/sh-sharifjonov/sanduq/releases/download/v3.2.0/Sanduq-3.2.0-android-arm64.apk) | Открыть APK на телефоне, разрешить установку из этого источника |
| iOS | — | Пока нет (`docs/ROADMAP.md`, I1) |

## Первый запуск
1. **Создать хранилище** — придумать мастер-пароль. Sanduq и Google его не знают и сбросить не могут. Вместо сброса —
   **код восстановления**: Sanduq предложит его при создании (или позже, в Настройках). Распечатайте или перепишите и
   храните отдельно от устройств: забыли пароль — «Забыли пароль?» и этот код. Нет ни пароля, ни кода — данные потеряны.
   Или **«Взять из Google Drive»**, если хранилище уже создано на другом устройстве.
2. **Подключить Google Drive** (на компьютере — можно позже, в баннере или Настройках). Sanduq получает доступ
   только к своему файлу: в «Моём диске» появится `Sanduq/vault.sanduq` — в нём только шифротекст. Остальные ваши
   файлы приложению недоступны.
3. Перенести пароли (на компьютере или в браузере): «Файл → Импорт CSV…» (Bitwarden, KeePassXC, Chrome).
4. На втором устройстве: «Взять из Google Drive» и тот же мастер-пароль. Правки сливаются автоматически.
   В браузере войти в Google и открыть хранилище тем же паролем.
5. Сменили пароль на одном устройстве — на остальных Sanduq попросит новый пароль при следующей синхронизации.

## Чем отличается
| | Sanduq | Bitwarden | KeePassXC |
|---|---|---|---|
| Где лежат данные | Ваш Google Drive, один зашифрованный файл | Сервер Bitwarden (или свой сервер) | Локальный файл `.kdbx` |
| Синхронизация между устройствами | Встроена, через ваш Drive | Встроена, через сервер | Сами: облачная папка, Syncthing… |
| Свой сервер или аккаунт у разработчика | Не нужен | Аккаунт Bitwarden или self-host | Не нужен |
| Клиенты | Браузер, Windows, macOS, Linux, Android; iOS — в планах | Все, включая расширения браузеров | Desktop; мобильные — сторонние (KeePassDX, Strongbox) |
| Автозаполнение в браузере | Есть (Chrome, Edge) | Есть | Есть (KeePassXC-Browser) |
| Общий доступ, организации | Нет | Есть | Нет |
| Коды 2FA (TOTP) | Есть | Есть (платно) | Есть |

Sanduq подойдёт, если нужны пароли на компьютере и телефоне без чужого сервера и без настройки синхронизации.
Если нужен общий доступ к паролям — Bitwarden.

## Для разработчиков
Всё на TypeScript: клиенты используют общее ядро формата и синхронизации (`packages/`).

### Документация
| Документ | О чём |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Правила разработки (для Claude Code и людей) |
| [docs/VAULT_FORMAT.md](docs/VAULT_FORMAT.md) | Формат файла (v2) — контракт платформ |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Слои, проекты, библиотеки |
| [docs/SYNC.md](docs/SYNC.md) | Алгоритм синхронизации и обработка ошибок |
| [docs/SECURITY.md](docs/SECURITY.md) | Модель угроз и требования |
| [docs/UI.md](docs/UI.md) | Экраны веба, Desktop и Android |
| [docs/ROADMAP.md](docs/ROADMAP.md) | План работ по milestones |
| [docs/GOOGLE_SETUP.md](docs/GOOGLE_SETUP.md) | Настройка Google Cloud / OAuth |
| [docs/adr/](docs/adr/) | Принятые архитектурные решения |

### Структура
```
packages/core/      ядро формата на TypeScript (общее для клиентов)
packages/sync/      SyncEngine и GoogleDriveRemote на TypeScript (без React/Expo/DOM)
web/                веб-хранилище (Vite + React)
electron/           Desktop: Windows, macOS, Linux на UI веба
mobile/app/         Expo-приложение (Android, iOS)
test-vectors/       векторы формата (vault-from-csharp* — от прежнего C#-ядра)
docs/               дизайн
```

### Сборка и проверка
```bash
npm ci   # корень: npm workspaces packages/* + web + electron
npm run typecheck -w packages/core && npm test -w packages/core
npm run typecheck -w packages/sync && npm test -w packages/sync
npm run typecheck -w web && npm test -w web && npm run build -w web
npm run typecheck -w electron && npm test -w electron   # запуск: npm start -w electron
(cd mobile/app && npm ci && npm run typecheck && npm test)
```

## Лицензия

Sanduq — свободная программа: [GNU GPL v3](LICENSE) или любая более поздняя версия (GPL-3.0-or-later). Её можно
использовать, изучать, менять и распространять; изменённые версии распространяются на тех же условиях и с исходным кодом.
Шрифты Onest и JetBrains Mono — SIL Open Font License 1.1.
Список слов для фраз — [EFF Large Wordlist](https://www.eff.org/dice), © Electronic Frontier Foundation, [CC BY 3.0 US](https://creativecommons.org/licenses/by/3.0/us/).
