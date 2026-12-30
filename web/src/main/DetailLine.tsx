import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { BackupCode, VaultEntry } from 'sanduq-core/src/sanduq';
import { parseTotp, totpCodeFor } from 'sanduq-core/src/totp';
import { strings } from '../strings';
import { Avatar } from './avatar';
import { Icon } from './Icon';
import { safeUrl, type useClipboard } from './useClipboard';

export const MASK = '••••••••'; // fixed: the real password length is not leaked

/** The copy icon becomes a tick for a moment once the value is really in the clipboard. */
function useCopied(copy: () => Promise<boolean>): [ReactNode, () => void] {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1200);
    return () => clearTimeout(t);
  }, [done]);
  return [done ? <span className="copied" key="done"><Icon name="check" size={14} /></span> : <Icon name="copy" size={14} />, () => void copy().then(setDone)];
}
function CopyButton({ label, title, onCopy }: { label: string; title: string; onCopy: () => Promise<boolean> }) {
  const [icon, run] = useCopied(onCopy);
  return <button type="button" className="eyebtn mini" aria-label={label} title={title} onClick={run}>{icon}</button>;
}

/**
 * A field pill: the whole pill is one real button that copies the value (the label never contains the value); the copy icon is a plain hint.
 * `tool` (eye, open-URL arrow) is a sibling laid over the pill's right end, so there is no button inside a button and a click on it never copies.
 */
function Pill({ label, onCopy, tool, children }: { label: string; onCopy: () => Promise<boolean>; tool?: ReactNode; children: ReactNode }) {
  const [icon, run] = useCopied(onCopy);
  return (
    <span className={tool ? 'pillv has-tool' : 'pillv'}>
      <button type="button" className="pillbtn" aria-label={label} onClick={run}>
        {children}
        {icon}
      </button>
      {tool && <span className="pill-tool">{tool}</span>}
    </span>
  );
}

/** Live one-time code with the seconds left; a stored value that cannot be read says so instead of vanishing. Nothing here is logged or kept. */
function TotpField({ stored, clip }: { stored: string; clip: ReturnType<typeof useClipboard> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const parsed = parseTotp(stored);
  if (!parsed.ok) return <span className="pillv"><span className="pv muted" role="status">{strings.totpUnrecognized}</span></span>;
  const c = totpCodeFor(parsed.params, now);
  const half = Math.ceil(c.code.length / 2);
  return (
    <Pill label={strings.copyTotp} onCopy={() => clip.copyTotp(c.code)}>
      <span className="pv secret totp" translate="no" spellCheck={false} data-testid="totp-code">{c.code.slice(0, half)} {c.code.slice(half)}</span>
      <span className="muted num" data-testid="totp-left" title={strings.totpSecondsLeft(c.secondsRemaining)}>{strings.totpSecondsLeft(c.secondsRemaining)}</span>
    </Pill>
  );
}

/** Backup codes (ADR 0012): masked until the eye; a click on a code copies it like a password, the tick next to it marks it as used. */
function BackupCodes({ codes, clip, onToggle }: { codes: BackupCode[]; clip: ReturnType<typeof useClipboard>; onToggle: (code: string) => void }) {
  const [shown, setShown] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { if (shown) list.current?.scrollIntoView?.({ block: 'nearest' }); }, [shown]); // the panel is low: the list opens below its edge
  const label = shown ? strings.hideBackupCodes : strings.showBackupCodes;
  return (
    <>
      <div className="kv"><b>{strings.fieldBackupCodes}</b><span className="pillv codes">
        <button type="button" className="pillbtn" aria-expanded={shown} aria-label={label} title={label} onClick={() => setShown(!shown)}>
          <span className="pv secret" aria-hidden="true">{MASK}</span>
          <span className="muted num" data-testid="backup-left" title={strings.backupCodesLeftTitle}>{strings.backupCodesLeft(codes.filter((c) => !c.used).length, codes.length)}</span>
          <span className="go" aria-hidden="true"><Icon name={shown ? 'eyeOff' : 'eye'} size={14} /></span>
        </button>
      </span></div>
      {shown && (
        <ul className="bcodes" ref={list} aria-label={strings.fieldBackupCodes}>
          {codes.map((c, i) => (
            <li key={c.code} className={c.used ? 'used' : undefined}>
              <button type="button" className="bcode secret" translate="no" spellCheck={false} aria-label={strings.copyBackupCode(i + 1, c.used)} title={strings.editCopy} onClick={() => void clip.copyBackupCode(c.code)}>{c.code}</button>
              <button type="button" className="eyebtn mini" aria-pressed={c.used} aria-label={strings.backupCodeUsed(i + 1)} title={c.used ? strings.backupCodeUnmark : strings.backupCodeMark} onClick={() => onToggle(c.code)}><Icon name="check" size={14} /></button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Details under the table (UI.md §5.5, design 3.0): avatar, title + group path, field pills with round copy / eye / open buttons; the secret stays masked until the eye. Empty fields have no copy button. */
export function DetailLine({ entry: e, path, clip, fav, onToggleFav, onToggleCode }: { entry: VaultEntry; path: string; clip: ReturnType<typeof useClipboard>; fav?: boolean; /** Without it there is no star. */ onToggleFav?: () => void; onToggleCode: (code: string) => void }) {
  const [shown, setShown] = useState(false);
  const none = <span className="muted" aria-label={strings.emptyField}>—</span>;
  const href = safeUrl(e.url);
  const when = (t: number) => new Date(t).toLocaleDateString('ru-RU');
  return (
    <div className="kd d">
      <Avatar className="kav" id={e.id} title={e.title} icon={e.icon} />
      <div className="kbody">
        <div className="kd-head">
          <h2>{e.title || strings.untitled}</h2>
          {path && <span className="kd-path" title={strings.fieldGroup}>· {path}</span>}
          {onToggleFav && <button type="button" className="starbtn" aria-pressed={fav === true} aria-label={fav ? strings.favRemove : strings.favAdd} title={fav ? strings.favRemove : strings.favAdd} onClick={onToggleFav}><Icon name="star" size={18} filled={fav === true} /></button>}
        </div>
        <div className="kd-grid">
          <div className="kv"><b>{strings.fieldLogin}</b>
            {e.username === '' ? <span className="pillv"><span className="pv">{none}</span></span> : (
              <Pill label={strings.copyLogin} onCopy={() => clip.copyLogin(e.username)}><span className="pv" translate="no" spellCheck={false}>{e.username}</span></Pill>
            )}
          </div>
          <div className="kv"><b>{strings.fieldPassword}</b>
            {e.password === '' ? <span className="pillv"><span className="pv">{none}</span></span> : (
              <Pill label={strings.copyPassword} onCopy={() => clip.copyPassword(e.password)}
                tool={<button type="button" className="eyebtn mini" aria-pressed={shown} aria-label={shown ? strings.hidePassword : strings.showPassword} title={shown ? strings.hide : strings.show} onClick={() => setShown(!shown)}>
                  <Icon name={shown ? 'eyeOff' : 'eye'} size={14} /></button>}>
                <span className={shown ? 'pv secret shown' : 'pv secret'} translate="no" spellCheck={false} data-testid="password">{shown ? e.password : MASK}</span>
              </Pill>
            )}
          </div>
          {e.url !== '' && (
            <div className="kv"><b>{strings.fieldSite}</b>
              {href ? (
                // The pill opens the site (http/https only, same link as the toolbar); copying is the plain icon button before the arrow.
                <span className="pillv has-tool site">
                  <a className="pillbtn" href={href} target="_blank" rel="noopener noreferrer" aria-label={strings.openSite} title={strings.openSiteHint}>
                    <span className="pv" translate="no">{e.url}</span>
                    <span className="pill-gap" aria-hidden="true" />
                    <span className="go" aria-hidden="true"><Icon name="arrow" size={14} /></span>
                  </a>
                  <span className="pill-tool"><CopyButton label={strings.copySite} title={strings.copyUrl} onCopy={() => clip.copyUrl(e.url)} /></span>
                </span>
              ) : (
                <Pill label={strings.copySite} onCopy={() => clip.copyUrl(e.url)}><span className="pv" translate="no">{e.url}</span></Pill>
              )}
            </div>
          )}
          {e.totp !== '' && <div className="kv"><b>{strings.fieldTotp}</b><TotpField stored={e.totp} clip={clip} /></div>}
          {e.backupCodes.length > 0 && <BackupCodes codes={e.backupCodes} clip={clip} onToggle={onToggleCode} />}
          {e.notes !== '' && <div className="kv"><b>{strings.fieldNotes}</b><span className="notes">{e.notes}</span></div>}
          <div className="kv"><b>{strings.colChanged}</b><span>{when(e.updatedAt)}</span></div>
          <div className="kv"><b>{strings.colCreated}</b><span>{when(e.createdAt)}</span></div>
        </div>
      </div>
    </div>
  );
}
