// QR code from a picture (ADR 0016): decoded on this page, nothing is uploaded or kept. The text in it holds the keys: never log it.
import decodeQR from 'qr/decode.js';
import { strings } from '../strings';

/** The message is for the UI. */
export class QrImageError extends Error {}

export const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
// A phone photo is larger than the decoder needs; a smaller copy also hides the moiré of a photographed screen.
const SIDES = [2400, 1200, 600];

export async function readQrImage(file: Blob): Promise<string> {
  if (file.size > MAX_IMAGE_BYTES) throw new QrImageError(strings.otpTooBig);
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new QrImageError(strings.otpBadImage); }
  const canvas = document.createElement('canvas');
  try {
    const long = Math.max(bitmap.width, bitmap.height);
    for (const side of [...new Set(SIDES.map((s) => Math.min(s, long)))]) {
      canvas.width = Math.max(1, Math.round(bitmap.width * side / long));
      canvas.height = Math.max(1, Math.round(bitmap.height * side / long));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new QrImageError(strings.otpBadImage);
      ctx.fillStyle = '#fff'; // a transparent PNG would turn black
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      try { return decodeQR(ctx.getImageData(0, 0, canvas.width, canvas.height)); } catch { /* try a smaller copy */ }
    }
    throw new QrImageError(strings.otpNoQr);
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}
