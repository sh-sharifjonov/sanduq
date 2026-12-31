import type { ReactNode } from 'react';

export function Ask({ label, children, yes, onYes, onNo }: { label: string; children: ReactNode; yes: string; onYes: () => void; onNo: () => void }) {
  return (
    <div className="ask" role="alertdialog" aria-label={label}>
      <p>{children}</p>
      <div>
        <button type="button" className="btn" autoFocus onClick={onNo}>Отмена</button>
        <button type="button" className="btn danger" onClick={onYes}>{yes}</button>
      </div>
    </div>
  );
}
