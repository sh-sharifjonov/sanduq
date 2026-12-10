import { useEffect, useState } from 'react';
import { GoogleDriveRemote } from 'sanduq-sync/src/GoogleDriveRemote';
import { SyncEngine } from 'sanduq-sync/src/SyncEngine';
import { createGoogleAuth } from './google/GoogleAuth';
import { strings } from './strings';
import { createIndexedDbStorage } from './sync/indexedDbStorage';
import { FallbackLocalStorage } from './sync/kvLocalStorage';
import { generateForOpenVault, getSodium, workerVaultService } from './vault/vaultService';
import { VaultFlow, type FlowDeps } from './VaultFlow';

// Token lives only in this tab's memory (ADR 0007).
const googleAuth = createGoogleAuth();
const noAuth = () => Promise.reject(new Error('Google sign-in is not configured.'));
// With auth === null the sign-in button is disabled, so the remote is never reached.
const remote = new GoogleDriveRemote(googleAuth ?? { getAccessToken: noAuth, refreshAccessToken: noAuth });
const local = new FallbackLocalStorage(createIndexedDbStorage());
const defaultDeps: FlowDeps = {
  auth: googleAuth,
  remote,
  vaults: workerVaultService,
  local,
  engine: new SyncEngine({ remote, local, sodium: getSodium }),
  generate: generateForOpenVault,
};

type Theme = 'system' | 'light' | 'dark';

const themes: { value: Theme; label: string }[] = [
  { value: 'system', label: strings.themeSystem },
  { value: 'light', label: strings.themeLight },
  { value: 'dark', label: strings.themeDark },
];

export function App({ deps = defaultDeps }: { deps?: FlowDeps } = {}) {
  // shortcut: theme choice is not persisted; it moves to settings storage (IndexedDB) in a later W1 task.
  const [theme, setTheme] = useState<Theme>('system');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [theme]);

  return (
    <div className="shell">
      <header className="topbar">
        <img className="logo" src="/favicon.svg" alt="" width={28} height={28} />
        <span className="brand">{strings.appName}</span>
        <div className="theme-switch" role="group" aria-label={strings.themeLabel}>
          {themes.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={theme === t.value}
              onClick={() => setTheme(t.value)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>
      <main className="empty">
        <VaultFlow deps={deps} />
      </main>
    </div>
  );
}
