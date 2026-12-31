// Защита экрана на Android (SECURITY.md §4). На устройстве тест не работает, поэтому проверяем подключение нативной части.
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as ScreenCapture from 'expo-screen-capture';
import { screenGuard } from '../src/services/screenGuard.android';

jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: jest.fn(async () => undefined), allowScreenCaptureAsync: jest.fn(async () => undefined),
}));

const app = path.join(__dirname, '..');
const guardModule = path.join(app, 'modules/sanduq-screen-guard');

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? sources(p) : /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

/** Ровно то, что Gradle получает от автолинковки Expo при сборке. */
function autolinked(platform: 'android' | 'apple'): { packageName: string; projects?: { packages: string[] }[] }[] {
  const cli = require.resolve('expo-modules-autolinking/bin/expo-modules-autolinking.js', { paths: [app] });
  const out = execFileSync(process.execPath, [cli, 'resolve', '--platform', platform, '--json'], { cwd: app, encoding: 'utf8' });
  return JSON.parse(out).modules;
}

test('JS включает защиту и не снимает её', async () => {
  await screenGuard.enable();
  expect(ScreenCapture.preventScreenCaptureAsync).toHaveBeenCalledWith();
  expect(ScreenCapture.allowScreenCaptureAsync).not.toHaveBeenCalled();
});

test('в приложении нет вызовов, снимающих FLAG_SECURE', () => {
  // allowScreenCaptureAsync и размонтирование usePreventScreenCapture сняли бы и нативный флаг.
  const offenders = [...sources(path.join(app, 'src')), ...sources(path.join(app, 'app')), ...sources(path.join(app, 'modules'))]
    .filter((f) => /allowScreenCapture|usePreventScreenCapture/.test(fs.readFileSync(f, 'utf8')));
  expect(offenders).toEqual([]);
});

test('автолинковка Android включает SanduqScreenGuardPackage, iOS модуль не получает', () => {
  const found = autolinked('android').find((m) => m.packageName === 'sanduq-screen-guard');
  expect(found?.projects?.flatMap((p) => p.packages)).toEqual(['expo.modules.sanduqscreenguard.SanduqScreenGuardPackage']);
  expect(autolinked('apple').some((m) => m.packageName === 'sanduq-screen-guard')).toBe(false);
});

test('флаг ставится в onCreate каждого окна, а не через currentActivity', () => {
  const kt = fs.readFileSync(
    path.join(guardModule, 'android/src/main/java/expo/modules/sanduqscreenguard/SanduqScreenGuardPackage.kt'), 'utf8',
  ).replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  expect(kt).toMatch(/override fun onCreate\(activity: Activity, savedInstanceState: Bundle\?\) \{\s*activity\.window\.addFlags\(WindowManager\.LayoutParams\.FLAG_SECURE\)/);
  expect(kt).toMatch(/createReactActivityLifecycleListeners[\s\S]*SecureWindowListener\(\)/);
  expect(kt).not.toMatch(/currentActivity|clearFlags/);
});
