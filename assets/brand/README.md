# Sanduq — логотип

Сундук с выпуклой крышкой, боковыми полосами, рамкой на корпусе и навесным замком со скважиной.
Палитра — индиго (`docs/UI.md` §1). Макет — холст «Sanduq — дизайн интерфейса», лист «Логотип».

| Файл | Для чего |
|---|---|
| `sanduq-icon-light.svg` | Основная иконка: индиго-знак на белом (лёгкий градиент), скругление 1024-сетки |
| `sanduq-icon-dark.svg` | Тёмный вариант: светлый индиго на тёмном фоне (iOS 18 dark icon, тёмные сайты/доки) |
| `sanduq-icon-fullbleed.svg` / `-dark.svg` | Без скругления — источник для iOS (маску ставит система), macOS-шаблона, Android adaptive |
| `sanduq-glyph.svg` | Только знак индиго, прозрачный фон (линии прорезаны насквозь) |
| `sanduq-glyph-white.svg` / `sanduq-glyph-black.svg` | Трей Windows/Linux, строка меню macOS (template image — из чёрного), Android monochrome |

Все файлы — обычные контуры без масок и фильтров (кроме градиента фона в `icon-light/dark`),
поэтому переносятся в Android vector drawable.

Сборка (задача M6.5 в `docs/ROADMAP.md`):
- Windows `.ico` — 16, 24, 32, 48, 64, 128, 256 из `sanduq-icon-light.svg`
- macOS `.icns` — 16…1024 по сетке Apple (знак с отступами на скруглённой подложке) из `sanduq-icon-fullbleed.svg`
- Linux — PNG 16…512 + `.desktop`
- Android adaptive — background `#FFFFFF`, foreground — знак в safe zone (66%), monochrome — `sanduq-glyph-black.svg`
- iOS — `icon` 1024 из `sanduq-icon-fullbleed.svg`, dark — из `sanduq-icon-fullbleed-dark.svg` (Expo `ios.icon.dark`)

## Готовые артефакты
> ⚠️ Сейчас собраны из **прошлой** иконки (минималистичный белый сундук на индиго).
> Нужно пересобрать из новых SVG выше — задача «Иконка приложения» в M6.5.

| Файл | Размеры / назначение |
|---|---|
| `desktop/src/Sanduq.App/Assets/sanduq.ico` | Windows 16–256 |
| `desktop/src/Sanduq.App/Assets/sanduq.icns` | macOS 16–1024 |
| `desktop/src/Sanduq.App/Assets/sanduq-icon-{32,256}.png` | логотип в окнах Desktop |
| `assets/brand/export/linux/sanduq-{16,24,32,48,64,128,256,512}.png` | Linux hicolor (M8) |
| `assets/brand/export/tray/tray-{white,black,indigo}-{16,22,32,44,64}.png` | трей и строка меню |
| `mobile/app/assets/icon.png` | iOS 1024 (fullbleed) |
| `mobile/app/assets/adaptive-icon.png` | Android foreground |
| `mobile/app/assets/adaptive-icon-monochrome.png` | Android monochrome |
| `mobile/app/assets/splash-icon.png` | Splash |

Регенерация: master-SVG растеризуется `sharp` (librsvg), `.ico`/`.icns` собираются `Pillow`.
