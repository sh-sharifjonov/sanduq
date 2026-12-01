// iOS: запретить скриншоты нельзя (SECURITY.md §4). Закрываем содержимое заглушкой, пока AppState не active,
// чтобы снимок в переключателе приложений не показывал данные (см. ui/PrivacyCover.tsx).
import type { ScreenGuard } from './screenGuardCommon';

export { screenGuardSupportText } from './screenGuardCommon';
export type { ScreenGuard } from './screenGuardCommon';

export const screenGuard: ScreenGuard = {
  blocksScreenshots: false,
  coversWhenInactive: true,
  enable: async () => undefined,
};
