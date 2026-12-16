// Import CSV / export CSV dialogs and the .sanduq download (UI.md §5.9). Plain CSV text lives only in component state and is dropped on close.
import { useState, type FormEvent } from 'react';
import type { FolderNode } from 'sanduq-core/src/sanduq';
import { strings } from '../strings';
import { CsvError } from './csv';
import { exportCsv, MAX_CSV_BYTES, parseImport, type ImportPlan } from './csvImport';
import { Dialog } from './Editor';
import { Icon } from './Icon';
import type { VaultView } from './MainScreen';

/** What the screen needs from the real Vault beyond VaultView. */
export interface TransferPort {
  addFolder(name: string, parentId: string): { id: string };
  /** The current encrypted file. */
  save(): string;
  /** Re-derives the key from the typed master password; false = wrong password. */
  verifyPassword(password: string): Promise<boolean>;
}

export function download(name: string, data: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const stamp = () => new Date().toISOString().slice(0, 10);
export const downloadSanduq = (port: TransferPort) => download(`sanduq-${stamp()}.sanduq`, port.save(), 'application/octet-stream');

const flatten = (nodes: FolderNode[]): FolderNode[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);

/** Adds the entries; folders are created per distinct path (an existing folder of the same name is reused). Returns the count. */
export function runImport(vault: VaultView, port: TransferPort, plan: ImportPlan): number {
  const ids = new Map<string, string>();
  const paths = [...plan.folderPaths].sort((a, b) => a.split('/').length - b.split('/').length);
  for (const p of paths) {
    const parts = p.split('/');
    const name = parts.pop()!;
    const parent = parts.length ? ids.get(parts.join('/')) ?? '' : '';
    const siblings = parent === '' ? vault.folderTree : flatten(vault.folderTree).find((n) => n.folder.id === parent)?.children ?? [];
    ids.set(p, siblings.find((n) => n.folder.name === name)?.folder.id ?? port.addFolder(name, parent).id);
  }
  for (const { path, ...e } of plan.entries) {
    vault.add({ ...e, title: e.title.trim() || strings.untitled, folderId: path.length ? ids.get(path.join('/')) ?? '' : '' });
  }
  return plan.entries.length;
}

export function ImportDialog(props: { vault: VaultView; port: TransferPort; onClose: () => void; onImported: () => void }) {
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [error, setError] = useState<string | null>(null);

  function pick(file: File | undefined) {
    setPlan(null);
    setError(null);
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) return setError(strings.importTooBig);
    const reader = new FileReader();
    reader.onerror = () => setError(strings.importBroken);
    reader.onload = () => {
      try {
        setPlan(parseImport(String(reader.result)));
      } catch (e) {
        setError(e instanceof CsvError && e.message === 'unterminated quote' ? strings.importBroken : strings.importUnknown);
      }
    };
    reader.readAsText(file);
  }
  return (
    <Dialog title={strings.importCsv} size="wide" closable onEscape={props.onClose}>
      <div className="xfer-cols">
        <section className="xcard">
          <p>{strings.importPick}</p>
          <label className="xfile"><Icon name="file" size={18} />{strings.importFile}
            <input type="file" accept=".csv,text/csv" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          {error && <p role="alert" className="field-error">{error}</p>}
          {plan && (
            <>
              <div className="xstats" aria-hidden="true">
                <span><b>{plan.entries.length}</b>{strings.importStatEntries}</span>
                <span><b>{plan.folderPaths.length}</b>{strings.importStatFolders}</span>
                <span><b>{plan.nonHttpUrls}</b>{strings.importStatNonHttp}</span>
              </div>
              <p>{strings.importPreview(strings.importFormat[plan.format], plan.entries.length, plan.folderPaths.length)}</p>
              <p>{strings.importDuplicates}</p>
              {plan.nonHttpUrls > 0 && <p>{strings.importNonHttp(plan.nonHttpUrls)}</p>}
            </>
          )}
          <div className="modal-acts">
            <button type="button" onClick={props.onClose}>{strings.cancel}</button>
            <button type="button" className="primary" disabled={!plan || plan.entries.length === 0}
              onClick={() => { runImport(props.vault, props.port, plan!); props.onImported(); }}><Icon name="download" size={16} />{strings.importRun}</button>
          </div>
        </section>
        <aside className="xcard">
          <p className="xnote warn"><Icon name="warn" size={18} /><span>{strings.importWarn}</span></p>
        </aside>
      </div>
    </Dialog>
  );
}

export function ExportCsvDialog(props: { vault: VaultView; port: TransferPort; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || password === '') return;
    const attempt = password;
    setPassword('');
    setError(null);
    setBusy(true);
    try {
      if (!(await props.port.verifyPassword(attempt))) return setError(strings.wrongPassword);
      const { vault } = props;
      const path = (id: string) => vault.pathOf(id).map((f) => f.name).join('/');
      download(`sanduq-${stamp()}.csv`, exportCsv(vault.entriesList, path), 'text/csv');
      props.onClose();
    } catch {
      setError(strings.exportFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={strings.exportCsv} size="mid" closable onEscape={props.onClose}>
      <form className="xcard" onSubmit={(e) => void submit(e)} noValidate>
        <p role="alert" className="xnote danger"><Icon name="warn" size={18} /><span>{strings.exportWarn}</span></p>
        <label>{strings.exportConfirm}
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" spellCheck={false}
            translate="no" data-1p-ignore data-lpignore="true" aria-label={strings.masterPassword} />
        </label>
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="modal-acts">
          <button type="button" onClick={props.onClose}>{strings.cancel}</button>
          <button type="submit" className="primary" disabled={busy || password === ''}>{busy ? strings.exportChecking : <><Icon name="upload" size={16} />{strings.exportRun}</>}</button>
        </div>
      </form>
    </Dialog>
  );
}
