// Запасной вариант защиты экрана (тесты, платформы без неё): ничего не включает и честно об этом говорит.
// Платформенные реализации — screenGuard.android.ts / screenGuard.ios.ts (Metro выбирает по расширению).
import type { ScreenGuard } from './screenGuardCommon';

export { screenGuardSupportText } from './screenGuardCommon';
export type { ScreenGuard } from './screenGuardCommon';

export const screenGuard: ScreenGuard = {
  blocksScreenshots: false,
  coversWhenInactive: false,
  enable: async () => undefined,
};
