// Writes the OAuth client config next to the app (resources/sanduq.oauth.json) when SANDUQ_OAUTH_JSON is set at build time.
// Never logged, never committed. Without it the build still succeeds and the app shows "not configured".
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default async function afterPack(context) {
  const json = process.env.SANDUQ_OAUTH_JSON;
  if (!json) return;
  writeFileSync(join(context.appOutDir, 'resources', 'sanduq.oauth.json'), json);
}
