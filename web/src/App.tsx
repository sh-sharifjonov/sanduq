import { useEffect, useState } from 'react';
import { strings } from './strings';

type Theme = 'system' | 'light' | 'dark';

const themes: { value: Theme; label: string }[] = [
  { value: 'system', label: strings.themeSystem },
  { value: 'light', label: strings.themeLight },
  { value: 'dark', label: strings.themeDark },
];

export function App() {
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
        <div className="theme-switch" role="radiogroup" aria-label={strings.themeLabel}>
          {themes.map((t) => (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={theme === t.value}
              onClick={() => setTheme(t.value)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>
      <main className="empty">
        <section className="card" aria-labelledby="open-vault-title">
          <img src="/favicon.svg" alt="" width={64} height={64} />
          <h1 id="open-vault-title">{strings.openVaultTitle}</h1>
          <p>{strings.openVaultHint}</p>
          {/* Disabled until the OAuth popup flow lands (ROADMAP W1). */}
          <button type="button" className="primary" disabled>
            {strings.signIn}
          </button>
        </section>
      </main>
    </div>
  );
}
