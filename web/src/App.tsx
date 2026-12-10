import { useEffect, useState } from 'react';
import { createGoogleAuth, GoogleAuthError, type GoogleAuthReason } from './google/GoogleAuth';
import { strings } from './strings';

// Token lives only in this tab's memory (ADR 0007).
const googleAuth = createGoogleAuth();
type SignInStatus = 'idle' | 'waiting' | 'done' | GoogleAuthReason;

type Theme = 'system' | 'light' | 'dark';

const themes: { value: Theme; label: string }[] = [
  { value: 'system', label: strings.themeSystem },
  { value: 'light', label: strings.themeLight },
  { value: 'dark', label: strings.themeDark },
];

export function App() {
  // shortcut: theme choice is not persisted; it moves to settings storage (IndexedDB) in a later W1 task.
  const [theme, setTheme] = useState<Theme>('system');
  // shortcut: sign-in status only, to exercise the popup flow; W2 (search Drive) is the vault-UI task.
  const [signIn, setSignIn] = useState<SignInStatus>('idle');

  function startSignIn() {
    if (!googleAuth) return;
    setSignIn('waiting');
    // Opened synchronously in the click handler (popup blockers); consent again only after Drive was unticked.
    googleAuth.signIn(signIn === 'scope-denied' ? 'consent' : undefined).then(
      () => setSignIn('done'),
      (e: unknown) => setSignIn(e instanceof GoogleAuthError ? e.reason : 'invalid-token'),
    );
  }

  const signInMessage =
    !googleAuth ? strings.signInNotConfigured
    : signIn === 'idle' ? null
    : signIn === 'waiting' ? strings.signInWaiting
    : signIn === 'done' ? strings.signInDone
    : strings[`signIn:${signIn}`];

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
        <section className="card" aria-labelledby="open-vault-title">
          <img src="/favicon.svg" alt="" width={64} height={64} />
          <h1 id="open-vault-title">{strings.openVaultTitle}</h1>
          <p>{strings.openVaultHint}</p>
          <button
            type="button"
            className="primary"
            disabled={!googleAuth || signIn === 'waiting'}
            onClick={startSignIn}
          >
            {strings.signIn}
          </button>
          {signIn === 'waiting' && (
            <button type="button" onClick={() => googleAuth?.cancel()}>
              {strings.cancel}
            </button>
          )}
          <p role="status">{signInMessage}</p>
        </section>
      </main>
    </div>
  );
}
