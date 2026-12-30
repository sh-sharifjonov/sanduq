// Writes the OAuth client config next to the app (process.resourcesPath/sanduq.oauth.json) when SANDUQ_OAUTH_JSON is set
// at build time. Never logged, never committed. Without it the build still succeeds and the app shows "not configured".
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function resourcesDir(context) {
  // macOS: <out>/Sanduq.app/Contents/Resources; Windows and Linux: <out>/resources.
  return context.electronPlatformName === 'darwin' || context.electronPlatformName === 'mas'
    ? join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
    : join(context.appOutDir, 'resources');
}

export default async function afterPack(context) {
  const json = process.env.SANDUQ_OAUTH_JSON;
  if (!json) return;
  writeFileSync(join(resourcesDir(context), 'sanduq.oauth.json'), json);
}
