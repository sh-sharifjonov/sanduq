# Sanduq — логотип

**Актуальный знак — «Две половины», 4.0** (выбран владельцем 2026-12-30): крышка (мятный градиент) и корпус (белый) сундука
складываются в букву S на тёмно-зелёной плитке `#12805A → #07432F`, скругление 232/1024. Mobile —
`mobile/app/assets/icon/*.svg` (`scripts/make-icons.mjs`). Прежний знак 3.1 — в истории git и `docs/design/3.1`.

| Файл | Для чего |
|---|---|
| `sanduq-icon-4.svg` | **Основная иконка 4.0**. Источник PNG, знака в вебе, Electron и расширении (`web/src/Logo.tsx`) и фавикона (`web/public/favicon.svg` — копия) |
| `sanduq-icon-v2.svg` | Прежняя иконка 2.0: белый знак на изумрудной плитке `#059669` (история) |
| `sanduq-glyph-v2.svg` | Только знак, градиент `#0E6B45 → #48C891`, прозрачный фон (светлые поверхности) |
| `export/linux/sanduq-{16,24,32,48,64,128,256,512}.png` | PNG из `sanduq-icon-4.svg`; `sanduq-512.png` — `icon` в electron-builder (`electron/electron-builder.config.mjs`) и иконка окна в dev; `sanduq-32.png` — значок в трее |

Варианты B «Силуэт» (трей, строка меню) и C «Контур» (документация, сайт) нарисованы в `docs/design/2.0/AppIcon.dc.html`;
как SVG ещё не выгружены.

Регенерация PNG: `npm i --no-save sharp && node assets/brand/make-png.mjs` (из корня; sharp в зависимости не входит).
Веб-фавикон — копия `sanduq-icon-4.svg` в `web/public/favicon.svg`; знак в mobile — те же контуры в `mobile/app/src/ui/Brand.tsx`.
Совпадение проверяет `web/test/brand.test.ts`.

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
