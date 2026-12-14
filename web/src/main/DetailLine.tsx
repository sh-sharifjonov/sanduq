import { useEffect, useState } from 'react';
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
      <button type="button" className="chipbtn" aria-label={strings.copyTotp} onClick={() => void clip.copyTotp(c.code)}>
        <span className="secret" translate="no" spellCheck={false} data-testid="totp-code">{c.code.slice(0, half)} {c.code.slice(half)}</span></button>
      {' '}<span className="muted" data-testid="totp-left" title={strings.totpSecondsLeft(c.secondsRemaining)}>{strings.totpSecondsLeft(c.secondsRemaining)}</span>
    </>
  );
}

/** Details under the table (UI.md §5.5, design Main): avatar + one flowing line «Группа: …, Название: …»; login and password are copy chips (none for empty fields), the secret stays masked until the eye. */
export function DetailLine({ entry: e, path, clip }: { entry: VaultEntry; path: string; clip: ReturnType<typeof useClipboard> }) {
  const [shown, setShown] = useState(false);
  const none = <span className="muted" aria-label={strings.emptyField}>—</span>;
  const href = safeUrl(e.url);
  return (
    <div className="kd d">
      <span className="kav" aria-hidden="true" style={{ background: avatarColor(e.id) }}>{(e.title || '?').slice(0, 1).toUpperCase()}</span>
      <div className="kbody">
        <div className="kline">
          {path && <><b>{strings.fieldGroup}:</b> {path}, </>}
          <b>{strings.fieldName}:</b> <h2>{e.title || strings.untitled}</h2>,{' '}
          <b>{strings.fieldLogin}:</b>{' '}
          {e.username === '' ? none : (
            <button type="button" className="chipbtn" aria-label={strings.copyField(strings.fieldLogin)} onClick={() => void clip.copyLogin(e.username)}>
              <span translate="no" spellCheck={false}>{e.username}</span></button>
          )},{' '}
          <b>{strings.fieldPassword}:</b>{' '}
          {e.password === '' ? none : (
            <>
              <button type="button" className="chipbtn" aria-label={strings.copyField(strings.fieldPassword)} onClick={() => void clip.copyPassword(e.password)}>
                <span className="secret" translate="no" spellCheck={false} data-testid="password">{shown ? e.password : MASK}</span></button>
              <button type="button" className="eyebtn" aria-pressed={shown} aria-label={shown ? strings.hidePassword : strings.showPassword} title={shown ? strings.hide : strings.show} onClick={() => setShown(!shown)}>
                <Icon name="eye" size={14} /></button>
            </>
          )}
          {e.totp !== '' && <>, <b>{strings.fieldTotp}:</b> <TotpField stored={e.totp} clip={clip} /></>}
          {e.url !== '' && <>, <b>{strings.fieldSite}:</b> {href ? <a href={href} target="_blank" rel="noopener noreferrer" translate="no">{e.url}</a> : <span translate="no">{e.url}</span>}</>}
          , {strings.createdOn(new Date(e.createdAt))}, {strings.changedOn(new Date(e.updatedAt))}
        </div>
        {e.notes !== '' && <p className="notes">{e.notes}</p>}
      </div>
    </div>
  );
}
