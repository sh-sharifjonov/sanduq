// Entry editor, generator block and generator dialog (UI.md §5.6). The vault itself is changed by the caller.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import {
  DEFAULT_PASSWORD_OPTIONS, MAX_TAG_LENGTH, PASSWORD_LIMITS, passwordEntropyBits,
  type PasswordOptions, type VaultEntry,
} from 'sanduq-core/src/sanduq';
import { strings } from '../strings';

export type Generate = (options: Partial<PasswordOptions>) => string;
export interface FolderOption { id: string; name: string; depth: number }
export type EntryDraft = Pick<VaultEntry, 'title' | 'username' | 'password' | 'url' | 'folderId' | 'notes' | 'tags'>;

/** Same attributes as the secret in the detail view, plus new-password so the browser never fills in its own value. */
const secretProps = {
  className: 'secret', translate: 'no', spellCheck: false, autoComplete: 'new-password',
  'data-1p-ignore': true, 'data-lpignore': 'true',
} as const;

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/** Modal: focus moves in, Tab stays inside, Esc → onEscape. All keys stop here so the main screen's shortcuts stay quiet. */
export function Dialog(props: { title: string; onEscape: () => void; onKey?: (ev: ReactKeyboardEvent) => void; children: ReactNode; role?: 'dialog' | 'alertdialog' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>('input:not([type=range]), select, textarea, button');
    first?.focus();
  }, []);
  function onKeyDown(ev: ReactKeyboardEvent) {
    ev.stopPropagation();
    if (ev.key === 'Escape') return void (ev.preventDefault(), props.onEscape());
    props.onKey?.(ev);
    if (ev.key === 'Tab' && ref.current) {
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      if (ev.shiftKey && document.activeElement === first) return void (ev.preventDefault(), last?.focus());
      if (!ev.shiftKey && document.activeElement === last) return void (ev.preventDefault(), first?.focus());
    }
  }
  return (
    <div className="modal-scrim">
      <div ref={ref} className="modal" role={props.role ?? 'dialog'} aria-modal="true" aria-label={props.title} onKeyDown={onKeyDown}>
        <h2>{props.title}</h2>
        {props.children}
      </div>
    </div>
  );
}

export function Confirm(props: { title: string; text: string; yes: string; no: string; danger?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <Dialog title={props.title} role="alertdialog" onEscape={props.onNo}>
      <p>{props.text}</p>
      <div className="modal-acts">
        <button type="button" onClick={props.onNo}>{props.no}</button>
        <button type="button" className={props.danger ? 'danger' : 'primary'} onClick={props.onYes}>{props.yes}</button>
      </div>
    </Dialog>
  );
}

/** Length, sets, «без похожих», entropy. Shared by the editor and the standalone generator. */
export function GeneratorBlock(props: { options: PasswordOptions; onOptions: (o: PasswordOptions) => void; onRegenerate: () => void }) {
  const o = props.options;
  const [warn, setWarn] = useState(false);
  const toggle = (key: 'lowercase' | 'uppercase' | 'digits' | 'symbols') => {
    const next = { ...o, [key]: !o[key] };
    // The last set cannot be unticked: the generator would have nothing to draw from.
    if (!(next.lowercase || next.uppercase || next.digits || next.symbols)) return setWarn(true);
    setWarn(false);
    props.onOptions(next);
  };
  const set = (key: 'lowercase' | 'uppercase' | 'digits' | 'symbols', label: string) => (
    <label className="inline"><input type="checkbox" checked={o[key]} onChange={() => toggle(key)} /> {label}</label>
  );
  return (
    <div className="gen">
      <label>
        {strings.genLength}: <output>{o.length}</output>
        <input type="range" min={PASSWORD_LIMITS.minLength} max={PASSWORD_LIMITS.maxLength} value={o.length}
          onChange={(e) => props.onOptions({ ...o, length: Number(e.target.value) })} />
      </label>
      <div className="gen-sets">
        {set('uppercase', strings.genUpper)}{set('lowercase', strings.genLower)}{set('digits', strings.genDigits)}{set('symbols', strings.genSymbols)}
      </div>
      <label className="inline">
        <input type="checkbox" checked={o.excludeSimilar} onChange={() => props.onOptions({ ...o, excludeSimilar: !o.excludeSimilar })} /> {strings.genExcludeSimilar}
      </label>
      {warn && <p role="alert" className="field-error">{strings.genOneSet}</p>}
      <p className="muted" data-testid="entropy">{strings.genEntropy(passwordEntropyBits(o))}</p>
      <button type="button" onClick={props.onRegenerate} title="Ctrl+G">{strings.regenerate}</button>
    </div>
  );
}

/** Ctrl+G outside the editor: a generator with «Копировать». */
export function GeneratorDialog(props: { generate: Generate; onCopy: (password: string) => void; onClose: () => void }) {
  const [options, setOptions] = useState<PasswordOptions>({ ...DEFAULT_PASSWORD_OPTIONS });
  const [password, setPassword] = useState(() => props.generate(DEFAULT_PASSWORD_OPTIONS));
  return (
    <Dialog title={strings.generatorTitle} onEscape={props.onClose}
      onKey={(ev) => { if (ev.ctrlKey && ev.code === 'KeyG') { ev.preventDefault(); setPassword(props.generate(options)); } }}>
      <output className="gen-out secret" translate="no" data-testid="generated">{password}</output>
      <GeneratorBlock options={options} onRegenerate={() => setPassword(props.generate(options))}
        onOptions={(o) => { setOptions(o); setPassword(props.generate(o)); }} />
      <div className="modal-acts">
        <button type="button" onClick={props.onClose}>{strings.close}</button>
        <button type="button" className="primary" onClick={() => props.onCopy(password)}>{strings.copyPassword}</button>
      </div>
    </Dialog>
  );
}

const splitTags = (text: string) => text.split(',').map((t) => t.trim()).filter((t) => t !== '');

export function EntryEditor(props: {
  entry: VaultEntry | null;
  /** Prefill for a new entry («Добавить запись ▼»): only fields of format v1. */
  template?: Partial<Pick<EntryDraft, 'title' | 'notes' | 'tags'>>;
  defaultFolderId: string;
  folders: FolderOption[];
  generate: Generate;
  onSave: (draft: EntryDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
  /** Reports whether the form has unsaved changes (the lock needs it to tell the user the draft is gone). */
  onDirty?: (dirty: boolean) => void;
}) {
  const { entry } = props;
  const [initial] = useState(() => ({
    title: entry?.title ?? props.template?.title ?? '', username: entry?.username ?? '',
    // A new entry gets a generated password at once (UI.md §5.6).
    password: entry?.password ?? props.generate(DEFAULT_PASSWORD_OPTIONS),
    url: entry?.url ?? '', folderId: entry?.folderId ?? props.defaultFolderId,
    tags: (entry?.tags ?? props.template?.tags ?? []).join(', '), notes: entry?.notes ?? props.template?.notes ?? '',
  }));
  const [f, setF] = useState(initial);
  const [options, setOptions] = useState<PasswordOptions>({ ...DEFAULT_PASSWORD_OPTIONS });
  const [showGen, setShowGen] = useState(entry === null);
  const [shown, setShown] = useState(false);
  const [errors, setErrors] = useState<{ title?: string; tags?: string; form?: string }>({});
  const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const confirmed = useRef(false);
  useEffect(() => {
    // After «Продолжить правку» / cancelling the delete confirmation the focus must not fall to <body>.
    if (confirm === null && confirmed.current) formRef.current?.querySelector<HTMLElement>('input')?.focus();
    confirmed.current = confirm !== null;
  }, [confirm]);
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => initial[k] !== f[k]);
  const { onDirty } = props;
  useEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
  const set = (k: keyof typeof initial) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const regenerate = (o: PasswordOptions = options) => setF({ ...f, password: props.generate(o) });

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const tags = splitTags(f.tags);
    const next: typeof errors = {};
    if (f.title.trim() === '') next.title = strings.titleRequired;
    if (tags.some((t) => t.length > MAX_TAG_LENGTH)) next.tags = strings.tagTooLong(MAX_TAG_LENGTH);
    setErrors(next);
    if (next.title || next.tags) return;
    try {
      props.onSave({ title: f.title.trim(), username: f.username, password: f.password, url: f.url.trim(), folderId: f.folderId, notes: f.notes, tags });
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : String(err) });
    }
  }

  const escape = () => (dirty ? setConfirm('discard') : props.onClose());
  const title = entry ? strings.editEntry : strings.newEntry;
  return (
    <>
      <Dialog title={title} onEscape={escape}
        onKey={(ev) => {
          const mod = ev.ctrlKey || ev.metaKey;
          if (mod && ev.code === 'KeyS') return void (ev.preventDefault(), submit());
          if (mod && ev.code === 'KeyG') return void (ev.preventDefault(), setShowGen(true), regenerate());
        }}>
        <form ref={formRef} onSubmit={submit} className="editor" noValidate>
          <label>{strings.fieldTitle}
            <input value={f.title} onChange={set('title')} aria-invalid={errors.title ? true : undefined} autoComplete="off" />
          </label>
          {errors.title && <p role="alert" className="field-error">{errors.title}</p>}
          <label>{strings.fieldLogin}
            <input value={f.username} onChange={set('username')} autoComplete="off" spellCheck={false} translate="no" />
          </label>
          <label>{strings.fieldPassword}
            <span className="pw-row">
              <input type={shown ? 'text' : 'password'} value={f.password} onChange={set('password')} {...secretProps} />
              <button type="button" aria-pressed={shown} aria-label={shown ? strings.hidePassword : strings.showPassword} onClick={() => setShown(!shown)}>👁</button>
              <button type="button" aria-expanded={showGen} onClick={() => setShowGen(!showGen)} title={strings.generatorHint}>{strings.generatorTitle}</button>
            </span>
          </label>
          {showGen && <GeneratorBlock options={options} onRegenerate={() => regenerate()}
            onOptions={(o) => { setOptions(o); regenerate(o); }} />}
          <label>{strings.fieldSite}
            <input value={f.url} onChange={set('url')} autoComplete="off" spellCheck={false} translate="no" inputMode="url" />
          </label>
          <label>{strings.fieldFolder}
            <select value={f.folderId} onChange={set('folderId')}>
              <option value="">{strings.noFolder}</option>
              {props.folders.map((o) => <option key={o.id} value={o.id}>{'  '.repeat(o.depth)}{o.name}</option>)}
            </select>
          </label>
          <label>{strings.fieldTags} <small className="muted">({strings.tagsHint})</small>
            <input value={f.tags} onChange={set('tags')} autoComplete="off" aria-invalid={errors.tags ? true : undefined} />
          </label>
          {errors.tags && <p role="alert" className="field-error">{errors.tags}</p>}
          <label>{strings.fieldNotes}
            <textarea rows={4} value={f.notes} onChange={set('notes')} />
          </label>
          {errors.form && <p role="alert" className="field-error">{errors.form}</p>}
          <div className="modal-acts">
            {entry && props.onDelete && <button type="button" className="danger-text" onClick={() => setConfirm('delete')}>{strings.delete}</button>}
            <span className="spacer" />
            <button type="button" onClick={escape}>{strings.cancel}</button>
            <button type="submit" className="primary" title="Ctrl+S">{strings.save}</button>
          </div>
        </form>
      </Dialog>
      {confirm === 'discard' && (
        <Confirm title={strings.discardTitle} text={strings.discardText} yes={strings.discard} no={strings.keepEditing}
          onYes={props.onClose} onNo={() => setConfirm(null)} />
      )}
      {confirm === 'delete' && entry && (
        <Confirm danger title={strings.deleteTitle(entry.title || strings.untitled)} text={strings.deleteText}
          yes={strings.delete} no={strings.cancel} onYes={() => props.onDelete?.()} onNo={() => setConfirm(null)} />
      )}
    </>
  );
}
