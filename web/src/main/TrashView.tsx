// Trash (ADR 0013): what was deleted in the last 30 days. Restore or delete for good; nothing is copied or shown from here — restore first.
import { useRef, useState } from 'react';
import { trashDaysLeft, type VaultEntry } from 'sanduq-core/src/sanduq';
import { strings } from '../strings';
import { Avatar } from './avatar';
import { Confirm } from './Editor';
import { Icon } from './Icon';

export function TrashView(props: { entries: VaultEntry[]; onRestore: (e: VaultEntry) => void; onDelete: (e: VaultEntry) => void; onEmpty: () => void }) {
  const { entries } = props;
  const [ask, setAsk] = useState<VaultEntry | 'all' | null>(null);
  const ref = useRef<HTMLElement>(null);
  const name = (e: VaultEntry) => e.title || strings.untitled;
  /** The dialog, and after an action the row with its buttons, go away: keep the focus in the section. */
  const act = (run?: () => void) => { setAsk(null); run?.(); ref.current?.focus(); };
  return (
    <section className="trash" aria-label={strings.trashTitle} ref={ref} tabIndex={-1}>
      {entries.length === 0 ? <div className="empty-state"><h2>{strings.trashEmpty}</h2><p>{strings.trashHint}</p></div> : (
        <>
          <div className="trash-head">
            <p>{strings.trashHint}</p>
            <button type="button" className="danger-text" onClick={() => setAsk('all')}>{strings.trashClear}</button>
          </div>
          <ul>
            {entries.map((e) => (
              <li key={e.id}>
                <Avatar className="av" id={e.id} title={e.title} icon={e.icon} />
                <span className="trash-name"><b>{name(e)}</b><small translate="no">{e.username}</small></span>
                <span className="trash-left num">{strings.trashDaysLeft(trashDaysLeft(e))}</span>
                <button type="button" aria-label={strings.trashRestoreOf(name(e))} onClick={() => act(() => props.onRestore(e))}>{strings.trashRestore}</button>
                <button type="button" className="ibtn" aria-label={strings.trashDeleteOf(name(e))} title={strings.deleteForever} onClick={() => setAsk(e)}><Icon name="trash" size={16} /></button>
              </li>
            ))}
          </ul>
        </>
      )}
      {ask === 'all' && (
        <Confirm danger title={strings.trashClearTitle(entries.length)} text={strings.trashClearText}
          yes={strings.trashClearYes} onYes={() => act(props.onEmpty)} onNo={() => act()} />
      )}
      {ask !== null && ask !== 'all' && (
        <Confirm danger title={strings.trashDeleteTitle(name(ask))} text={strings.trashDeleteText}
          yes={strings.deleteForever} onYes={() => act(() => props.onDelete(ask))} onNo={() => act()} />
      )}
    </section>
  );
}
