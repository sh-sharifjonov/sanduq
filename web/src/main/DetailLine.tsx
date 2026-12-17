import { useEffect, useState, type CSSProperties } from 'react';
import type { VaultEntry } from 'sanduq-core/src/sanduq';
import { parseTotp, totpCodeFor } from 'sanduq-core/src/totp';
import { strings } from '../strings';
import { avatarColor } from './avatar';
import { Icon } from './Icon';
import { safeUrl, type useClipboard } from './useClipboard';

export const MASK = '••••••••'; // fixed: the real password length is not leaked

/** Live one-time code with the seconds left; a stored value that cannot be read says so instead of vanishing. Nothing here is logged or kept. */
function TotpField({ stored, clip }: { stored: string; clip: ReturnType<typeof useClipboard> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const parsed = parseTotp(stored);
  if (!parsed.ok) return <span className="muted" role="status">{strings.totpUnrecognized}</span>;
  const c = totpCodeFor(parsed.params, now);
  const half = Math.ceil(c.code.length / 2);
  return (
    <>
      <span className="pv secret totp" translate="no" spellCheck={false} data-testid="totp-code">{c.code.slice(0, half)} {c.code.slice(half)}</span>
      <span className="muted num" data-testid="totp-left" title={strings.totpSecondsLeft(c.secondsRemaining)}>{strings.totpSecondsLeft(c.secondsRemaining)}</span>
      <button type="button" className="chipbtn mini" aria-label={strings.copyTotp} onClick={() => void clip.copyTotp(c.code)}><Icon name="copy" size={14} /></button>
    </>
  );
}

/** Details under the table (UI.md §5.5, design 3.0): avatar, title + group path, field pills with round copy / eye / open buttons; the secret stays masked until the eye. Empty fields have no copy button. */
export function DetailLine({ entry: e, path, clip, fav, onToggleFav }: { entry: VaultEntry; path: string; clip: ReturnType<typeof useClipboard>; fav?: boolean; /** Without it there is no star. */ onToggleFav?: () => void }) {
  const [shown, setShown] = useState(false);
  const none = <span className="muted" aria-label={strings.emptyField}>—</span>;
  const href = safeUrl(e.url);
  const when = (t: number) => new Date(t).toLocaleDateString('ru-RU');
  return (
    <div className="kd d">
      <span className="kav" aria-hidden="true" style={{ '--av': avatarColor(e.id) } as CSSProperties}>{(e.title || '?').slice(0, 1).toUpperCase()}</span>
      <div className="kbody">
        <div className="kd-head">
          <h2>{e.title || strings.untitled}</h2>
          {path && <span className="kd-path" title={strings.fieldGroup}>· {path}</span>}
          {onToggleFav && <button type="button" className="starbtn" aria-pressed={fav === true} aria-label={fav ? strings.favRemove : strings.favAdd} title={fav ? strings.favRemove : strings.favAdd} onClick={onToggleFav}><Icon name="star" size={18} filled={fav === true} /></button>}
        </div>
        <div className="kd-grid">
          <div className="kv"><b>{strings.fieldLogin}</b>
            <span className="pillv">
              {e.username === '' ? none : <span className="pv" translate="no" spellCheck={false}>{e.username}</span>}
              {e.username !== '' && (
                <button type="button" className="chipbtn mini" aria-label={strings.copyField(strings.fieldLogin)} onClick={() => void clip.copyLogin(e.username)}><Icon name="copy" size={14} /></button>
              )}
            </span>
          </div>
          <div className="kv"><b>{strings.fieldPassword}</b>
            <span className="pillv">
              {e.password === '' ? none : <span className="pv secret" translate="no" spellCheck={false} data-testid="password">{shown ? e.password : MASK}</span>}
              {e.password !== '' && (
                <>
                  <button type="button" className="eyebtn mini" aria-pressed={shown} aria-label={shown ? strings.hidePassword : strings.showPassword} title={shown ? strings.hide : strings.show} onClick={() => setShown(!shown)}>
                    <Icon name="eye" size={14} /></button>
                  <button type="button" className="chipbtn mini accent" aria-label={strings.copyField(strings.fieldPassword)} onClick={() => void clip.copyPassword(e.password)}><Icon name="copy" size={14} /></button>
                </>
              )}
            </span>
          </div>
          {e.url !== '' && (
            <div className="kv"><b>{strings.fieldSite}</b>
              <span className="pillv">
                <span className="pv" translate="no">{e.url}</span>
                {href && <a className="mini" href={href} target="_blank" rel="noopener noreferrer" aria-label={strings.openSite} title={strings.openSiteHint}><Icon name="arrow" size={14} /></a>}
              </span>
            </div>
          )}
          {e.totp !== '' && <div className="kv"><b>{strings.fieldTotp}</b><span className="pillv"><TotpField stored={e.totp} clip={clip} /></span></div>}
          {e.notes !== '' && <div className="kv"><b>{strings.fieldNotes}</b><span className="notes">{e.notes}</span></div>}
          <div className="kv"><b>{strings.colChanged}</b><span>{when(e.updatedAt)}</span></div>
          <div className="kv"><b>{strings.colCreated}</b><span>{when(e.createdAt)}</span></div>
        </div>
      </div>
    </div>
  );
}
