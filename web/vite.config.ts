import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error plain .mjs, shared with release.yml and verify-site.mjs
import { buildHashPlugin } from './scripts/build-hash.mjs';

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react(), buildHashPlugin()],
  build: {
    // oauth/callback.html is Google's redirect_uri (/oauth/callback), a separate page with its own bundled script.
    rolldownOptions: { input: { main: page('index.html'), callback: page('oauth/callback.html') } },
  },
});
