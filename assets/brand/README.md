# Sanduq — логотип

**Актуальный знак — «Sanduq 2.0», вариант A «Сундук-контур»** (холст владельца: `docs/design/2.0/AppIcon.dc.html`, `Brand.dc.html`).
Контур сундука: крышка и корпус разделены, по центру кольцо замка со скважиной. Палитра — изумруд (`docs/UI.md` §1).

| Файл | Для чего |
|---|---|
| `sanduq-icon-v2.svg` | **Основная иконка**: белый знак на изумрудной плитке `#059669`, скругление 228/1024. Источник PNG и фавикона web |
| `sanduq-glyph-v2.svg` | Только знак, градиент `#0E6B45 → #48C891`, прозрачный фон (светлые поверхности) |
| `export/linux/sanduq-{16,24,32,48,64,128,256,512}.png` | PNG из `sanduq-icon-v2.svg`; `sanduq-512.png` — `icon` в electron-builder (`electron/electron-builder.config.mjs`) и иконка окна в dev |

Варианты B «Силуэт» (трей, строка меню) и C «Контур» (документация, сайт) нарисованы в `docs/design/2.0/AppIcon.dc.html`;
как SVG ещё не выгружены.

Регенерация PNG (без зависимостей): Electron рисует SVG в скрытом окне и снимает `webContents.capturePage()` для каждого размера
(`force-device-scale-factor=1`, прозрачный фон). Веб-фавикон — копия `sanduq-icon-v2.svg` в `web/public/favicon.svg`;
знак в интерфейсе — `web/src/Logo.tsx` (тот же контур).

## Прежний знак (индиго) — устарел
Файлы `sanduq-icon-light|dark.svg`, `sanduq-icon-fullbleed*.svg`, `sanduq-glyph*.svg` и артефакты ниже собраны из **прошлой**
индиго-иконки. Они нужны Desktop (C#) и mobile, пока те не перешли на 2.0; пересборка — задача «Иконка приложения» в M6.5
(`.ico`/`.icns`, Android adaptive, iOS, трей) — теперь из `sanduq-icon-v2.svg`.

| Файл | Размеры / назначение |
|---|---|
| `desktop/src/Sanduq.App/Assets/sanduq.ico` | Windows 16–256 |
| `desktop/src/Sanduq.App/Assets/sanduq.icns` | macOS 16–1024 |
| `desktop/src/Sanduq.App/Assets/sanduq-icon-{32,256}.png` | логотип в окнах Desktop |
| `assets/brand/export/tray/tray-{white,black,indigo}-{16,22,32,44,64}.png` | трей и строка меню |
| `mobile/app/assets/icon.png` | iOS 1024 (fullbleed) |
| `mobile/app/assets/adaptive-icon.png` | Android foreground |
| `mobile/app/assets/adaptive-icon-monochrome.png` | Android monochrome |
| `mobile/app/assets/splash-icon.png` | Splash |
