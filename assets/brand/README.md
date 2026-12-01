# Sanduq — знак

Минималистичный сундук (крышка-купол, линия крышки, скважина). Палитра — индиго (`docs/UI.md` §1).

| Файл | Для чего |
|---|---|
| `sanduq-icon.svg` | Мастер-иконка 1024×1024 со скруглением (iOS-подобный squircle, документация, сайт) |
| `sanduq-icon-square.svg` | Скругление меньше — Windows, Linux |
| `sanduq-icon-fullbleed.svg` | Без скругления — источник для iOS (маску накладывает система), macOS-шаблона и Android adaptive (фон `#3B3BD6` + знак как foreground) |
| `sanduq-glyph.svg` | Только знак, индиго, прозрачный фон |
| `sanduq-glyph-white.svg` / `sanduq-glyph-black.svg` | Иконка трея / строки меню (macOS — template image из чёрного) |

Знак построен из обычных фигур без масок, поэтому переносится в Android vector drawable.

Сборка (задача M6.5 в `docs/ROADMAP.md`):
- Windows `.ico` — 16, 24, 32, 48, 64, 128, 256 из `sanduq-icon-square.svg`
- macOS `.icns` — набор 16…1024 по сетке Apple из `sanduq-icon.svg`
- Linux — PNG 16…512 из `sanduq-icon.svg` + `.desktop` (в M8)
- Android adaptive — background `#3B3BD6`, foreground — знак в safe zone (66%), monochrome — `sanduq-glyph-black.svg`
- iOS — 1024 из `sanduq-icon-fullbleed.svg` (Expo `icon`)

## Готовые артефакты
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
