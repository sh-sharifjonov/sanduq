import { useEffect, useState, type ReactNode } from 'react';
import { strings } from './strings';
import { desktopSecure } from './desktopSecure';
import type { AuthPort } from './VaultFlow';
import { SIGNED_OUT_EVENT } from './google/desktopAuth';
import { normalize, type Settings, type Theme } from './settings';

const themes: { value: Theme; label: string }[] = [
  { value: 'system', label: strings.themeSystem },
  { value: 'light', label: strings.themeLight },
  { value: 'dark', label: strings.themeDark },
];

function usePersist(): string {
  const [text, setText] = useState<string>(strings.persistUnknown);
  useEffect(() => {
    navigator.storage?.persisted?.().then(
      (p) => setText(p ? strings.persistGranted : strings.persistNotGranted),
      () => undefined,
    );
  }, []);
  return text;
}

// Section list, tints and icon paths exactly as drawn in docs/design/2.0/Settings.dc.html.
const SECTIONS = [
  { id: 'gen', label: strings.settingsGeneral, tint: '#8E8E93', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' },
  { id: 'sec', label: strings.settingsSecurity, tint: '#047857', icon: 'M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z' },
  { id: 'sync', label: strings.settingsSync, tint: '#0A84FF', icon: 'M21 12a9 9 0 0 1-15.5 6.2M3 12A9 9 0 0 1 18.5 5.8M21 4v5h-5M3 20v-5h5' },
  { id: 'look', label: strings.settingsAppearance, tint: '#BF5AF2', icon: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.5 0-1-1-1.4-1-2.5 0-1 .8-1.5 1.8-1.5H17a4 4 0 0 0 4-4c0-4.7-4-8.5-9-8.5z' },
  { id: 'gen2', label: strings.settingsGenerator, tint: '#FF9F0A', icon: 'M15 4V2M15 16v-2M8 9h2M20 9h2M3 21l9-9' },
  { id: 'io', label: strings.settingsImportExport, tint: '#5E5CE6', icon: 'M12 3v12M7 10l5 5 5-5M5 21h14' },
  { id: 'sup', label: strings.supportedTitle, tint: '#636366', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16v-4M12 8h.01' },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

const Group = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section className="sgroup-wrap">
    {title && <h2>{title}</h2>}
    <div className="sgroup">{children}</div>
  </section>
);

export function SettingsPage({ settings, onChange, auth = null, onTitle }: { settings: Settings; onChange: (s: Settings) => void; auth?: AuthPort | null; onTitle?: (title: string) => void }) {
  const persist = usePersist();
  const [signedOut, setSignedOut] = useState(false);
  const [section, setSection] = useState<SectionId>('sec');
  const current = SECTIONS.find((s) => s.id === section)!;
  useEffect(() => {
    onTitle?.(current.label);
    return () => onTitle?.(strings.settings);
  }, [current.label, onTitle]);
  const signOut = () => {
    void auth?.signOut?.().then(() => {
      setSignedOut(true);
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    }, () => undefined); // failed: the button stays, nothing changed
  };
  const num = (label: string, key: 'autoLockMin' | 'hiddenLockSec' | 'clipboardClearSec', min: number, max: number) => (
    <label className="srow">
      <span>{label}</span>
      <input type="number" min={min} max={max} step={1} value={settings[key]}
        onChange={(e) => e.target.value !== '' && onChange(normalize({ ...settings, [key]: Number(e.target.value) }))} />
    </label>
  );
  const version = (window as unknown as { sanduqDesktop?: { version?: string } }).sanduqDesktop?.version;
  const pane = (id: SectionId, children: ReactNode) => (
    <div role="tabpanel" id={`sp-${id}`} aria-labelledby={`st-${id}`} hidden={section !== id} className="spane">{children}</div>
  );
  return (
    <div className="settings-page">
      <nav className="snav" aria-label={strings.settingsSections} role="tablist" aria-orientation="vertical">
        <a href="#/" className="sback">{strings.settingsBack}</a>
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" role="tab" id={`st-${s.id}`} aria-selected={section === s.id} aria-controls={`sp-${s.id}`} onClick={() => setSection(s.id)}>
            <span className="stint" aria-hidden="true" style={{ background: s.tint }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={s.icon} /></svg>
            </span>
            {s.label}
          </button>
        ))}
      </nav>
      <div className="smain" role="region" aria-labelledby="settings-title">
        <h1 id="settings-title" className="sr-only">{strings.settings}</h1>
        <div className="scol">
          {pane('gen', <Group title={strings.settingsApp}>
            <div className="srow"><span>{strings.settingsLanguage}</span><span className="pill">{strings.languageRu}</span></div>
            {version && <div className="srow"><span>{strings.settingsVersion}</span><span className="pill">{version}</span></div>}
          </Group>)}
          {pane('sec', <>
            <Group title={strings.settingsLock}>
              {num(strings.settingsAutoLock, 'autoLockMin', 1, 60)}
              {desktopSecure() ? (
                <label className="srow">
                  <span>{strings.settingsLockMinimize}</span>
                  <input type="checkbox" role="switch" checked={settings.lockOnMinimize} onChange={(e) => onChange({ ...settings, lockOnMinimize: e.target.checked })} />
                </label>
              ) : num(strings.settingsHiddenLock, 'hiddenLockSec', 0, 300)}
            </Group>
            <Group title={strings.settingsClipboard}>{num(strings.settingsClipboardClear, 'clipboardClearSec', 10, 300)}</Group>
          </>)}
          {pane('sync', <Group title={strings.settingsGoogle}>
            {auth?.signOut && (<>
              {auth.persistent === false && <p className="srow" role="status">{strings.googleNotPersistent}</p>}
              <div className="srow"><span>{strings.settingsGoogle}</span><button type="button" className="sbtn" disabled={signedOut} onClick={signOut}>{strings.settingsSignOutGoogle}</button></div>
            </>)}
            <p className="srow muted" role="status">{persist}</p>
          </Group>)}
          {pane('look', <Group title={strings.themeLabel}>
            <div className="srow">
              <span>{strings.settingsAppearance}</span>
              <div className="seg" role="group" aria-label={strings.themeLabel}>
                {themes.map((t) => (
                  <button key={t.value} type="button" aria-pressed={settings.theme === t.value} onClick={() => onChange({ ...settings, theme: t.value })}>{t.label}</button>
                ))}
              </div>
            </div>
          </Group>)}
          {pane('gen2', <Group><p className="srow muted">{strings.settingsGeneratorNote}</p></Group>)}
          {pane('io', <Group><p className="srow muted">{strings.settingsImportExportNote}</p></Group>)}
          {pane('sup', <Group title={strings.supportedTitle}>
            <table>
              <thead><tr><th scope="col">{strings.supportedFeature}</th><th scope="col">{strings.supportedBrowser}</th></tr></thead>
              <tbody>{strings.supported.map(([f, v]) => <tr key={f}><th scope="row">{f}</th><td>{v}</td></tr>)}</tbody>
            </table>
          </Group>)}
        </div>
      </div>
    </div>
  );
}
