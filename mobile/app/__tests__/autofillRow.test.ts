// Строка «Sanduq — выбрать запись» рисуется в окне системы (ADR 0014). На устройстве тест не работает, поэтому проверяем разметку:
// фон и текст — свои и контрастные. С системной разметкой в тёмной теме текст был белым на белом.
import * as fs from 'fs';
import * as path from 'path';

const main = path.join(__dirname, '../modules/sanduq-autofill/android/src/main');
const layout = fs.readFileSync(path.join(main, 'res/layout/sanduq_autofill_row.xml'), 'utf8');

function luminance(attribute: string): number {
  const hex = new RegExp(`android:${attribute}="#([0-9A-F]{6})"`).exec(layout)?.[1];   // шесть цифр — непрозрачный цвет
  if (!hex) throw new Error(`${attribute}: нужен непрозрачный цвет в разметке`);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

test('строка автозаполнения: контраст текста и фона не ниже 4,5 в любой теме системы', () => {
  const [low, high] = [luminance('background'), luminance('textColor')].sort((a, b) => a - b);
  expect((high! + 0.05) / (low! + 0.05)).toBeGreaterThanOrEqual(4.5);
});

test('сервис показывает эту разметку, а не системную', () => {
  const kt = fs.readFileSync(path.join(main, 'java/expo/modules/sanduqautofill/SanduqAutofillService.kt'), 'utf8');
  expect(kt).toMatch(/RemoteViews\(context\.packageName, R\.layout\.sanduq_autofill_row\)/);
  expect(kt).not.toMatch(/android\.R\.layout/);
});
