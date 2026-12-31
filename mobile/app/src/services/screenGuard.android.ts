// Android: FLAG_SECURE через expo-screen-capture (preventScreenCaptureAsync ставит WindowManager.LayoutParams.FLAG_SECURE):
// скриншоты и запись экрана запрещены, миниатюра в списке недавних приложений пустая.
// Это второй слой: библиотека ставит флаг один раз за жизнь JS, а окно Android пересоздаёт. Каждое новое окно защищает
// modules/sanduq-screen-guard. Снимающие вызовы библиотеки не использовать: они сняли бы и нативный флаг.
import { preventScreenCaptureAsync } from 'expo-screen-capture';
import type { ScreenGuard } from './screenGuardCommon';

export { screenGuardSupportText } from './screenGuardCommon';
export type { ScreenGuard } from './screenGuardCommon';

export const screenGuard: ScreenGuard = {
  blocksScreenshots: true,
  coversWhenInactive: false,
  async enable() { await preventScreenCaptureAsync(); },
};
