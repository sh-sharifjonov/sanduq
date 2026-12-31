import { useEffect, useState } from 'react';
import { Tooltips } from './Tooltips';
import { FieldMenu } from './FieldMenu';
import { GoogleDriveRemote } from 'sanduq-sync/src/GoogleDriveRemote';
import { SyncEngine } from 'sanduq-sync/src/SyncEngine';
import { createSessionAuth } from './google/desktopAuth';
import { strings } from './strings';
import { SettingsDialog } from './SettingsPage';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Look, type Settings, type Theme } from './settings';
import { createIndexedDbStorage, indexedDbKeyValue } from './sync/indexedDbStorage';
import { ElectronLocalStorage, desktopVaultFile } from './sync/electronLocalStorage';
import { FallbackLocalStorage, type KeyValue } from './sync/kvLocalStorage';
import { generateSecretForOpenVault, getSodium, workerVaultService } from './vault/vaultService';
import { Logo } from './Logo';
import { Titlebar } from './Titlebar';
import { desktopSecure, isDesktopShell } from './desktopSecure';
import { ThemeContext } from './shellContext';
import { VaultFlow, type FlowDeps } from './VaultFlow';
import type { VaultSession } from './main/Rotation';

// Token lives only in this tab's memory (ADR 0007).
const googleAuth = createSessionAuth();
const noAuth = () => Promise.reject(new Error('Google sign-in is not configured.'));
// With auth === null the sign-in button is disabled, so the remote is never reached.
const remote = new GoogleDriveRemote(googleAuth ?? { getAccessToken: noAuth, refreshAccessToken: noAuth });
const vaultFile = desktopVaultFile();
// Electron: the local copy is a .sanduq file (the old IndexedDB copy is migrated once); a browser keeps IndexedDB.
const local = vaultFile ? new ElectronLocalStorage(vaultFile, createIndexedDbStorage()) : new FallbackLocalStorage(createIndexedDbStorage());
export const defaultDeps: FlowDeps = {
  auth: googleAuth,
  remote,
  vaults: workerVaultService,
  local,
  engine: new SyncEngine({ remote, local, sodium: getSodium }),
  generate: generateSecretForOpenVault,
  offlineFirst: !!vaultFile,
  driveOnly: !vaultFile, // browser: the vault comes only from Drive; Electron keeps its .sanduq file
};

const defaultSettingsKv = indexedDbKeyValue();

const themes: { value: Theme; label: string }[] = [
  { value: 'system', label: strings.themeSystem },
  { value: 'light', label: strings.themeLight },
  { value: 'dark', label: strings.themeDark },
];

function useRoute(): string {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export function App({ deps = defaultDeps, settingsKv = defaultSettingsKv }: { deps?: FlowDeps; settingsKv?: KeyValue } = {}) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [session, setSession] = useState<VaultSession | null>(null);
  const onSettings = useRoute() === '#/settings';
  const [preview, setPreview] = useState<Look | null>(null); // look shown while Settings is open, before «Сохранить»
  const { theme, palette } = preview ?? settings;

  useEffect(() => {
    void loadSettings(settingsKv).then(setSettings);
  }, [settingsKv]);

  useEffect(() => { void desktopSecure()?.setCloseToTray?.(settings.closeToTray); }, [settings.closeToTray]);

  function change(s: Settings) {
    setSettings(s);
    void saveSettings(settingsKv, s);
  }

  useEffect(() => {
    // Ctrl+, / Cmd+, opens the settings dialog (the same route as Сервис → Настройки).
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === ',') { e.preventDefault(); window.location.hash = '#/settings'; }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
    root.dataset.palette = palette;
  }, [theme, palette]);

  return (
    <ThemeContext.Provider value={{ theme, palette, setLook: (l) => change({ ...settings, ...l }) }}>
    <div className="shell">
      <Tooltips />
      <FieldMenu key={session ? 'open' : 'locked'} clearSec={settings.clipboardClearSec} />
      {isDesktopShell() && <Titlebar theme={`${theme} ${palette}`} />}
      {/* The open vault's main screen has its own header row (brand, menu, search, settings); the outer bar stays on welcome / unlock / create only. */}
      {!isDesktopShell() && session === null && <header className="topbar">
        <Logo size={28} />
        <span className="brand">{strings.appName}</span>
        <a className="btn" href="#/settings">{strings.settings}</a>
        <div className="theme-switch" role="group" aria-label={strings.themeLabel}>
          {themes.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={theme === t.value}
              onClick={() => change({ ...settings, theme: t.value })}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>}
      <main className="empty">
        {/* Stays mounted while settings are open: navigation must not drop the open vault. */}
        <div className="flow-host">
          <VaultFlow deps={deps} settings={settings} onSession={setSession} />
        </div>
        {onSettings && <SettingsDialog settings={settings} onChange={change} onPreviewLook={setPreview} auth={deps.auth} local={deps.local} session={session} onClose={() => { window.location.hash = '#/'; }} />}
      </main>
    </div>
    </ThemeContext.Provider>
  );
}
