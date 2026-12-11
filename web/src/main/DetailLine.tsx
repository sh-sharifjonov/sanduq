import { useState } from 'react';
import type { VaultEntry } from 'sanduq-core/src/sanduq';
import { strings } from '../strings';
import { avatarColor } from './avatar';
import { Icon } from './Icon';
import { safeUrl, type useClipboard } from './useClipboard';

export const MASK = '••••••••'; // fixed: the real password length is not leaked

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
          {e.url !== '' && <>, <b>{strings.fieldSite}:</b> {href ? <a href={href} target="_blank" rel="noopener noreferrer" translate="no">{e.url}</a> : <span translate="no">{e.url}</span>}</>}
          {e.tags.length > 0 && <>, <b>{strings.fieldTags}:</b> <span className="tagtxt">{e.tags.map((t) => `#${t}`).join(' ')}</span></>}
          , {strings.createdOn(new Date(e.createdAt))}, {strings.changedOn(new Date(e.updatedAt))}
        </div>
        {e.notes !== '' && <p className="notes">{e.notes}</p>}
      </div>
    </div>
  );
}
