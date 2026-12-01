// Android: FLAG_SECURE через expo-screen-capture (preventScreenCaptureAsync ставит WindowManager.LayoutParams.FLAG_SECURE):
// скриншоты и запись экрана запрещены, миниатюра в списке недавних приложений пустая.
import { preventScreenCaptureAsync } from 'expo-screen-capture';
import type { ScreenGuard } from './screenGuardCommon';

export { screenGuardSupportText } from './screenGuardCommon';
export type { ScreenGuard } from './screenGuardCommon';

export const screenGuard: ScreenGuard = {
  blocksScreenshots: true,
  coversWhenInactive: false,
  async enable() { await preventScreenCaptureAsync(); },
};
