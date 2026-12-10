import { useState } from 'react';
import type { VaultEntry } from 'sanduq-core/src/sanduq';
import { strings } from '../strings';
import type { useClipboard } from './useClipboard';

export const MASK = '••••••••'; // fixed: the real password length is not leaked

/** Details under the table (UI.md §5.5): plain text; login and password are copy chips, the secret stays masked until «показать». */
export function DetailLine({ entry: e, path, clip }: { entry: VaultEntry; path: string; clip: ReturnType<typeof useClipboard> }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="kd d">
      <div className="kline">
        {path && <>{strings.fieldGroup}: {path}, </>}{strings.fieldName}: <h2>{e.title || strings.untitled}</h2>,{' '}
        {strings.fieldLogin}: <button type="button" className="chipbtn" aria-label={strings.copyField(strings.fieldLogin)} onClick={() => void clip.copyLogin(e.username)}>
          <span translate="no" spellCheck={false}>{e.username}</span> ⧉</button>,{' '}
        {strings.fieldPassword}: <button type="button" className="chipbtn" aria-label={strings.copyField(strings.fieldPassword)} onClick={() => void clip.copyPassword(e.password)}>
          <span className="secret" translate="no" spellCheck={false} data-testid="password">{shown ? e.password : MASK}</span> ⧉</button>{' '}
        <button type="button" className="linkbtn" aria-pressed={shown} aria-label={shown ? strings.hidePassword : strings.showPassword} onClick={() => setShown(!shown)}>
          {shown ? strings.hide : strings.show}</button>
        {e.url !== '' && <>, {strings.fieldSite}: <span translate="no">{e.url}</span></>}
        {e.tags.length > 0 && <>, {strings.fieldTags}: {e.tags.map((t) => `#${t}`).join(' ')}</>}
        , {strings.changedOn(new Date(e.updatedAt))}, {strings.createdOn(new Date(e.createdAt))}
      </div>
      {e.notes !== '' && <p className="notes">{e.notes}</p>}
    </div>
  );
}
