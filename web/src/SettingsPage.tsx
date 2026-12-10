import { useEffect, useState } from 'react';
import { strings } from './strings';
import { desktopSecure } from './desktopSecure';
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

export function SettingsPage({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  const persist = usePersist();
  const num = (label: string, key: 'autoLockMin' | 'hiddenLockSec', min: number, max: number) => (
    <label>
      {label}
      <input type="number" min={min} max={max} step={1} value={settings[key]}
        onChange={(e) => e.target.value !== '' && onChange(normalize({ ...settings, [key]: Number(e.target.value) }))} />
    </label>
  );
  return (
    <section className="card settings" aria-labelledby="settings-title">
      <a href="#/" className="btn">{strings.settingsBack}</a>
      <h1 id="settings-title">{strings.settings}</h1>
      <h2>{strings.settingsSecurity}</h2>
      {num(strings.settingsAutoLock, 'autoLockMin', 1, 60)}
      {desktopSecure() ? (
        <label>
          <input type="checkbox" checked={settings.lockOnMinimize} onChange={(e) => onChange({ ...settings, lockOnMinimize: e.target.checked })} />
          {strings.settingsLockMinimize}
        </label>
      ) : num(strings.settingsHiddenLock, 'hiddenLockSec', 0, 300)}
      <h2>{strings.settingsAppearance}</h2>
      <div role="group" aria-label={strings.themeLabel}>
        {themes.map((t) => (
          <button key={t.value} type="button" aria-pressed={settings.theme === t.value} onClick={() => onChange({ ...settings, theme: t.value })}>
            {t.label}
          </button>
        ))}
      </div>
      <h2>{strings.supportedTitle}</h2>
      <table>
        <thead><tr><th scope="col">{strings.supportedFeature}</th><th scope="col">{strings.supportedBrowser}</th></tr></thead>
        <tbody>{strings.supported.map(([f, v]) => <tr key={f}><th scope="row">{f}</th><td>{v}</td></tr>)}</tbody>
      </table>
      <p role="status">{persist}</p>
    </section>
  );
}
