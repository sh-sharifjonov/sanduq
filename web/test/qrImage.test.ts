// @vitest-environment jsdom
// QR codes from a picture (ADR 0016) with the real decoder; jsdom has no canvas, so the pixels come from a stub.
import encodeQR from 'qr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../src/strings';
import { MAX_IMAGE_BYTES, readQrImage } from '../src/main/qrImage';

const SITE = 'otpauth://totp/GitHub:me?secret=JBSWY3DPEHPK3PXP&issuer=GitHub';
function picture(text: string | null, width: number, height: number) {
  const close = vi.fn();
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width, height, close })));
  const sizes: number[] = [];
  const modules = text === null ? [] : encodeQR(text, 'raw', { border: 4 });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
    fillRect: vi.fn(), drawImage: vi.fn(),
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      sizes.push(w);
      const scale = Math.floor(Math.min(w, h) / (modules.length || 1));
      const data = new Uint8ClampedArray(w * h * 4).fill(255);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (modules[Math.floor(y / scale)]?.[Math.floor(x / scale)]) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
      return { data, width: w, height: h };
    },
  })) as never);
  return { close, sizes };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('readQrImage', () => {
  it('reads a code and frees the picture', async () => {
    const { close, sizes } = picture(SITE, 500, 400);
    await expect(readQrImage(new Blob(['x']))).resolves.toBe(SITE);
    expect(sizes).toEqual([500]);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('tries smaller copies before giving up', async () => {
    const { close, sizes } = picture(null, 4000, 3000);
    await expect(readQrImage(new Blob(['x']))).rejects.toThrow(strings.otpNoQr);
    expect(sizes).toEqual([2400, 1200, 600]);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('explains a broken and a huge file', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('bad'); }));
    await expect(readQrImage(new Blob(['x']))).rejects.toThrow(strings.otpBadImage);
    await expect(readQrImage({ size: MAX_IMAGE_BYTES + 1 } as Blob)).rejects.toThrow(strings.otpTooBig);
  });
});
