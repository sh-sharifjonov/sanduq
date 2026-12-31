// Browser extension (ADR 0011): `npm run build:extension -w web` → web/dist-extension, loaded as an unpacked extension.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from '../package.json' with { type: 'json' };
import { HINT_SCRIPT } from './hint';
import { manifest } from './manifest';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode }) => {
  if (!loadEnv(mode, at('.')).VITE_GOOGLE_CLIENT_ID)
    throw new Error('VITE_GOOGLE_CLIENT_ID is not set (web/extension/.env.local): without it the extension cannot sign in to Google.');
  return {
    root: at('.'),
    envDir: at('.'),
    publicDir: false,
    plugins: [react(), {
      name: 'sanduq-manifest',
      generateBundle(_, bundle) {
        const page = bundle[HINT_SCRIPT];
        if (page?.type !== 'chunk' || page.imports.length > 0 || page.exports.length > 0)
          throw new Error(`${HINT_SCRIPT} must be one classic script: pages cannot load its imports.`);
        const m = manifest(pkg.version);
        this.emitFile({ type: 'asset', fileName: 'manifest.json', source: JSON.stringify(m, null, 2) });
        for (const [size, fileName] of Object.entries(m.icons))
          this.emitFile({ type: 'asset', fileName, source: readFileSync(at(`../../assets/brand/export/linux/sanduq-${size}.png`)) });
      },
    }],
    build: {
      outDir: at('../dist-extension'),
      emptyOutDir: true,
      modulePreload: false,
      rolldownOptions: {
        input: { popup: at('popup.html'), offscreen: at('offscreen.html'), background: at('background.ts'), 'hint-page': at('hintPage.ts') },
        output: { entryFileNames: (c) => (c.name === 'background' || c.name === 'hint-page' ? '[name].js' : 'assets/[name]-[hash].js') },
      },
    },
  };
});
