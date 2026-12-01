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
- macOS `.icns` — набор 16…1024 по сетке Apple: знак с отступами на скруглённой подложке из `sanduq-icon-fullbleed.svg`
- Linux — PNG 16…512 + `.desktop`
- Android adaptive — background `#3B3BD6`, foreground — знак в safe zone (66%), monochrome — `sanduq-glyph-black.svg`
- iOS — 1024 из `sanduq-icon-fullbleed.svg` (Expo `icon`)
