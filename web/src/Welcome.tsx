import type { ReactNode } from 'react';
import { Logo } from './Logo';
import { strings } from './strings';

// Inline icons as drawn in docs/design/2.0/Welcome.dc.html and Unlock.dc.html.
const svg = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
export const icons = {
  cloud: <svg {...svg}><path d="M7 18a5 5 0 0 1-.6-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z" /><path d="m9 13 2 2 4-4" /></svg>,
  desktop: <svg {...svg}><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>,
  file: <svg {...svg}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>,
  eye: <svg {...svg} width={17} height={17}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>,
  eyeOff: <svg {...svg} width={17} height={17}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM4 4l16 16" /><circle cx="12" cy="12" r="3" /></svg>,
  warn: <svg {...svg} width={16} height={16}><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>,
  arrow: <svg {...svg} width={18} height={18} strokeWidth={2.2}><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  chev: <svg {...svg} width={16} height={16} strokeWidth={2.2}><path d="m9 6 6 6-6 6" /></svg>,
  lock: <svg {...svg} width={24} height={24}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>,
  check: <svg {...svg} width={18} height={18} strokeWidth={2.2}><path d="m5 12 5 5L20 7" /></svg>,
};

/** An option card: the whole card is the button (its ::after covers the card); the description is linked with aria-describedby. */
export function Opt(props: { id: string; icon: ReactNode; label: string; hint: string; primary?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <div className="opt">
      <span className="ico">{props.icon}</span>
      <button type="button" className={props.primary ? 'opt-btn primary' : 'opt-btn'} aria-describedby={`${props.id}-d`} disabled={props.disabled} onClick={props.onClick}>{props.label}</button>
      <p id={`${props.id}-d`}>{props.hint}</p>
      <span className="chev" aria-hidden="true">{icons.chev}</span>
    </div>
  );
}

const REPO = 'https://github.com/sh-sharifjonov/sanduq';
// Absolute: Electron serves the UI from app://, which an external browser cannot open; this is also the URL Google's brand check uses.
const PRIVACY_URL = 'https://sanduq.pages.dev/privacy.html';

/** «Как это устроено · Исходный код»: external (Electron opens them via shell.openExternal after its http(s) check). */
export function WelcomeLinks() {
  return (
    <p className="links">
      <a href={`${REPO}/blob/main/docs/ARCHITECTURE.md`} target="_blank" rel="noopener noreferrer">{strings.linkHow}</a> · <a href={REPO} target="_blank" rel="noopener noreferrer">{strings.linkSource}</a> · <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">{strings.linkPrivacy}</a>
    </p>
  );
}

export function DriveInfo() {
  return (
    <div className="info">
      <b>{strings.driveAccessTitle}</b>
      {strings.driveAccess.map((t) => <span key={t}>{icons.check}{t}</span>)}
    </div>
  );
}

/** First-run frame (3.0): brand panel on the left, the choices on the right; the panel is decoration and hides on narrow windows. */
export function WelcomeFrame(props: { busy?: boolean; children: ReactNode }) {
  return (
    <section className="card welcome" aria-labelledby="flow-title" aria-busy={props.busy}>
      <div className="hero" aria-hidden="true">
        <Logo size={96} />
        <p className="eyebrow">{strings.heroEyebrow}</p>
        <p className="wordmark">{strings.appName}</p>
        <p className="tagline">{strings.heroTagline}</p>
        <ul>{strings.heroPoints.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
      <div className="wbody">{props.children}</div>
    </section>
  );
}
