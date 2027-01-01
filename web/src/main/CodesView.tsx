// «Коды 2FA» (ADR 0016): every entry with a TOTP key, its live code and the seconds left. A view of the entries, not a second store.
import { useEffect, useState } from 'react';
import type { VaultEntry } from 'sanduq-core/src/sanduq';
import { parseTotp, totpCodeFor } from 'sanduq-core/src/totp';
import { strings } from '../strings';
import { Avatar } from './avatar';
import { Icon } from './Icon';

const SOON = 5;

export function CodesView(props: { entries: VaultEntry[]; onCopy: (code: string) => void; onOpen: (e: VaultEntry) => void; onAdd: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const add = <button type="button" className="primary" onClick={props.onAdd}>{strings.otpAdd}…</button>;
  if (props.entries.length === 0) return <div className="empty-state"><h2>{strings.codesEmpty}</h2><p>{strings.codesEmptyText}</p>{add}</div>;
  return (
    <section className="trash codes" aria-label={strings.codesTitle}>
      <div className="trash-head"><p>{strings.codesHint}</p>{add}</div>
      <ul>
        {props.entries.map((e) => {
          const name = e.title || strings.untitled;
          const key = parseTotp(e.totp);
          const c = key.ok ? totpCodeFor(key.params, now) : null;
          const half = c ? Math.ceil(c.code.length / 2) : 0;
          return (
            <li key={e.id}>
              <Avatar className="av" id={e.id} title={e.title} icon={e.icon} />
              <span className="trash-name"><b>{name}</b><small translate="no">{e.username}</small></span>
              {key.ok && c ? (
                // The code is computed again on the click: the one on screen may be a second too old.
                <button type="button" className="code-btn" aria-label={strings.copyCodeOf(name)} onClick={() => props.onCopy(totpCodeFor(key.params, Date.now()).code)}>
                  <b className="secret" translate="no">{c.code.slice(0, half)} {c.code.slice(half)}</b>
                  <small data-soon={c.secondsRemaining <= SOON || undefined}>{strings.totpSecondsLeft(c.secondsRemaining)}</small>
                </button>
              ) : <span className="trash-left">{strings.totpUnrecognized}</span>}
              <button type="button" className="ibtn" aria-label={strings.openEntryOf(name)} title={strings.openEntry} onClick={() => props.onOpen(e)}><Icon name="arrow" size={16} /></button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
