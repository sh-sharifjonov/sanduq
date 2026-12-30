// Растеризует assets/icon/*.svg в PNG для app.json. Запуск (sharp не входит в зависимости приложения):
//   npm i --no-save sharp && node scripts/make-icons.mjs
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = new URL('../assets/icon/', import.meta.url);
const out = new URL('../assets/', import.meta.url);
const png = (svg, file, opaque = false) => {
  const img = sharp(readFileSync(new URL(svg, dir)), { density: 72 }).resize(1024, 1024);
  return (opaque ? img.removeAlpha() : img).png().toFile(fileURLToPath(new URL(file, out)));
};

await png('icon.svg', 'icon.png', true);           // iOS / общий: квадрат без альфа-канала, углы скругляет ОС
await png('adaptive.svg', 'adaptive-icon.png');    // Android foreground: знак в safe zone
await png('adaptive-background.svg', 'adaptive-background.png', true);   // Android background: градиент плитки
await png('adaptive.svg', 'adaptive-icon-monochrome.png');   // Android 13+ тематическая иконка: берётся только альфа
await png('glyph.svg', 'splash-icon.png');         // заставка: знак без плитки
