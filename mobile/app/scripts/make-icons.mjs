// Растеризует assets/icon/*.svg в PNG для app.json. Запуск (sharp не входит в зависимости приложения):
//   npm i --no-save sharp && node scripts/make-icons.mjs
import sharp from 'sharp';
import { readFileSync } from 'node:fs';

const dir = new URL('../assets/icon/', import.meta.url);
const out = new URL('../assets/', import.meta.url);
const png = (svg, file) => sharp(readFileSync(new URL(svg, dir)), { density: 72 }).resize(1024, 1024).png().toFile(new URL(file, out).pathname);

await png('icon.svg', 'icon.png');                 // iOS / общий (без прозрачности, углы режет ОС)
await png('glyph.svg', 'adaptive-icon.png');       // Android foreground (знак в safe zone) + monochrome
await png('glyph.svg', 'splash-icon.png');
