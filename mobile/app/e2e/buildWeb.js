// Боевая сборка веба (та же команда, что в релизе) во временную папку: web/dist разработчика не трогаем.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = async () => {
  const web = path.resolve(__dirname, '../../../web');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sanduq-e2e-web-'));
  process.env.SANDUQ_E2E_WEB = out;
  const vite = path.join(path.dirname(require.resolve('vite/package.json', { paths: [web] })), 'bin/vite.js');
  execFileSync(process.execPath, [vite, 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: web,
    stdio: 'inherit',
    // Jest ставит NODE_ENV=test, а нужна production-сборка. Идентификатор вымышленный.
    env: { ...process.env, NODE_ENV: 'production', VITE_GOOGLE_CLIENT_ID: 'e2e-web-client' },
  });
};
