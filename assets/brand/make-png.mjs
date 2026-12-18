// PNG основной иконки из sanduq-icon-3.svg: export/linux/sanduq-{16…512}.png (sanduq-512 — icon electron-builder и окно в dev).
// sharp не входит в зависимости: npm i --no-save sharp && node assets/brand/make-png.mjs
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const svg = readFileSync(new URL('./sanduq-icon-3.svg', import.meta.url));
for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
  const out = fileURLToPath(new URL(`./export/linux/sanduq-${size}.png`, import.meta.url));
  await sharp(svg, { density: Math.max(72, (72 * size) / 1024 * 4) }).resize(size, size).png().toFile(out);
}
