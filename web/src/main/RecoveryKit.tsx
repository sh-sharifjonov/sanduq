// Emergency kit (ADR 0008 §2, owner decision 11): the recovery code is shown once, to print or write by hand.
// No copy button, no PDF; the user proves they saved it by typing the last group. The code lives only in props/memory.
import { useState } from 'react';
import { strings } from '../strings';

/** Same normalisation as the core's normalizeRecoveryCode, for one group: case, O->0, I/L->1. */
const norm = (s: string): string => s.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

export function RecoveryKit(props: { code: string; confirmLabel?: string; busy?: boolean; error?: string | null; onConfirm: () => void; onCancel: () => void }) {
  const [typed, setTyped] = useState('');
  const groups = props.code.split('-');
  const last = groups[groups.length - 1] ?? '';
  const ok = norm(typed) === last;
  return (
    <div className="kit">
      <p>{strings.kitWarning}</p>
      <div className="kit-sheet">
        <h3>{strings.kitSheetTitle}</h3>
        <output className="kit-code secret" translate="no" aria-label={strings.kitTitle} data-testid="kit-code">
          {groups.map((g, i) => <span key={i} aria-label={strings.codeGroup(i + 1)}>{g}</span>)}
        </output>
        <p className="kit-note">{strings.kitSheetNote}</p>
        <p className="kit-note">{strings.kitCreatedOn(new Date().toLocaleDateString('ru-RU'))}</p>
      </div>
      <button type="button" onClick={() => window.print()}>{strings.kitPrint}</button>
      <label>{props.confirmLabel ?? strings.kitConfirmLabel}
        <input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={12} autoComplete="off" spellCheck={false} translate="no" disabled={props.busy} />
      </label>
      {typed !== '' && !ok && norm(typed).length >= last.length && <p role="alert">{strings.kitConfirmWrong}</p>}
      {props.error && <p role="alert">{props.error}</p>}
      <div className="modal-acts">
        <button type="button" onClick={props.onCancel} disabled={props.busy}>{strings.kitDiscard}</button>
        <button type="button" className="primary" disabled={!ok || props.busy} onClick={props.onConfirm}>{strings.kitContinue}</button>
      </div>
    </div>
  );
}
