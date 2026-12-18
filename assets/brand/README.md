# Sanduq — логотип

**Актуальный знак — «Sanduq 3.0»** (`docs/design/3.0/screens/04-бренд.png`, `08-знак-sanduq.png`, `src/components/Mark.dc.html`):
тот же контур сундука (крышка и корпус разделены, по центру кольцо замка со скважиной), чернильный знак `#0E0F0C` на мятной
плитке `#6BE3A4`, скругление 232/1024, знак в масштабе 0.86. Mobile — `mobile/app/assets/icon/*.svg` (`scripts/make-icons.mjs`).

| Файл | Для чего |
|---|---|
| `sanduq-icon-3.svg` | **Основная иконка 3.0**: чернильный знак на мятной плитке. Источник PNG и фавикона web (`web/public/favicon.svg` — копия) |
| `sanduq-icon-v2.svg` | Прежняя иконка 2.0: белый знак на изумрудной плитке `#059669` (история) |
| `sanduq-glyph-v2.svg` | Только знак, градиент `#0E6B45 → #48C891`, прозрачный фон (светлые поверхности) |
| `export/linux/sanduq-{16,24,32,48,64,128,256,512}.png` | PNG из `sanduq-icon-3.svg`; `sanduq-512.png` — `icon` в electron-builder (`electron/electron-builder.config.mjs`) и иконка окна в dev |

Варианты B «Силуэт» (трей, строка меню) и C «Контур» (документация, сайт) нарисованы в `docs/design/2.0/AppIcon.dc.html`;
как SVG ещё не выгружены.

Регенерация PNG: `npm i --no-save sharp && node assets/brand/make-png.mjs` (из корня; sharp в зависимости не входит).
Веб-фавикон — копия `sanduq-icon-3.svg` в `web/public/favicon.svg`;
знак в интерфейсе — `web/src/Logo.tsx` (тот же контур).

## Прежний знак (индиго) — устарел
Файлы `sanduq-icon-light|dark.svg`, `sanduq-icon-fullbleed*.svg`, `sanduq-glyph*.svg` и артефакты ниже собраны из **прошлой**
индиго-иконки. Они нужны mobile, пока тот не перешёл на 2.0 (C#-desktop удалён на L1); пересборка — задача «Иконка приложения» в M6.5
(`.ico`/`.icns`, Android adaptive, iOS, трей) — теперь из `sanduq-icon-v2.svg`.

| Файл | Размеры / назначение |
|---|---|
| `assets/brand/export/tray/tray-{white,black,indigo}-{16,22,32,44,64}.png` | трей и строка меню |
| `mobile/app/assets/icon.png` | iOS 1024 (fullbleed) |
| `mobile/app/assets/adaptive-icon.png` | Android foreground |
| `mobile/app/assets/adaptive-icon-monochrome.png` | Android monochrome |
| `mobile/app/assets/splash-icon.png` | Splash |
