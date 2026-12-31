// Entry editor, generator block and generator dialog (UI.md §5.6). The vault itself is changed by the caller.
import { useDialogDrag } from '../dialogDrag';
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { PASSWORD_LIMITS, type VaultEntry } from 'sanduq-core/src/sanduq';
import {
  DEFAULT_GENERATOR_OPTIONS, PASSPHRASE_LIMITS, PASSPHRASE_SEPARATORS, generatorEntropyBits,
  type GeneratorOptions, type PassphraseOptions,
} from 'sanduq-core/src/passphrase';
import { TotpError, normalizeTotpInput } from 'sanduq-core/src/totp';
import { backupCodesText, editBackupCodes } from 'sanduq-core/src/backupCodes';
import { strings } from '../strings';
import { Select } from '../Select';
import { Avatar } from './avatar';
import { Icon } from './Icon';
import { levelOfScore, scoreOfBits, strengthLevel, strengthScore } from '../passwordStrength';

export type Generate = (options: GeneratorOptions) => string;
export interface FolderOption { id: string; name: string; depth: number }
export type EntryDraft = Pick<VaultEntry, 'title' | 'username' | 'password' | 'url' | 'folderId' | 'notes' | 'totp' | 'backupCodes'>;

/** Same attributes as the secret in the detail view, plus new-password so the browser never fills in its own value. */
const secretProps = {
  className: 'secret', translate: 'no', spellCheck: false, autoComplete: 'new-password',
  'data-1p-ignore': true, 'data-lpignore': 'true',
} as const;

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/** Modal: focus moves in, Tab stays inside, Esc → onEscape. All keys stop here so the main screen's shortcuts stay quiet. */
export function Dialog(props: { title: string; onEscape: () => void; onKey?: (ev: ReactKeyboardEvent) => void; children: ReactNode; role?: 'dialog' | 'alertdialog'; lead?: ReactNode; subtitle?: string;
  /** 3.0 dialog: modal width (wide = two cards, mid = one card). Every dialog has the round × in the header (same as Esc) and drags by its title; there is no «Отмена» button. */
  size?: 'wide' | 'mid' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A field first (tabs and buttons come before it in the DOM), otherwise the first button.
    const first = ref.current?.querySelector<HTMLElement>('input:not([type=range]), select, textarea') ?? ref.current?.querySelector<HTMLElement>('button');
    first?.focus();
  }, []);
  const onHeadDown = useDialogDrag(ref);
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
      <div ref={ref} className={props.size ? `modal ${props.size}` : 'modal'} role={props.role ?? 'dialog'} aria-modal="true" aria-label={props.title} onKeyDown={onKeyDown}>
        <header className="dlg-head dlg-drag" onPointerDown={onHeadDown}>
          {props.lead}
          <div className="dlg-titles"><h2>{props.title}</h2>{props.subtitle && <span className="dlg-sub">{props.subtitle}</span>}</div>
          <button type="button" className="dlg-x" aria-label={strings.close} title={strings.close} onClick={props.onEscape}><Icon name="close" size={16} /></button>
        </header>
        {props.children}
      </div>
    </div>
  );
}

export function Confirm(props: { title: string; text: ReactNode; yes: string; danger?: boolean; onYes: () => void; onNo: () => void; /** A second, quieter choice before the main button. */ other?: { label: string; onPick: () => void } }) {
  return (
    <Dialog title={props.title} role="alertdialog" onEscape={props.onNo}>
      <p>{props.text}</p>
      <div className="modal-acts">
        {props.other && <button type="button" className="danger-text" onClick={props.other.onPick}>{props.other.label}</button>}
        <button type="button" className={props.danger ? 'danger' : 'primary'} onClick={props.onYes}>{props.yes}</button>
      </div>
    </Dialog>
  );
}

/** Deleting live entries (ADR 0013): to the trash, or for good. The first one in the trash makes the file unreadable for old clients: say so. */
export function DeleteConfirm(props: { title: string; trashEmpty: boolean; onDelete: (forever: boolean) => void; onNo: () => void }) {
  return (
    <Confirm title={props.title} text={<>{strings.deleteText}{props.trashEmpty && <> {strings.deleteUpdate}</>}</>}
      yes={strings.toTrash} onYes={() => props.onDelete(false)} other={{ label: strings.deleteForever, onPick: () => props.onDelete(true) }} onNo={props.onNo} />
  );
}

/** Password or passphrase, its settings, entropy, «Новый» / «Копировать». Shared by the editor and the standalone generator; lives on the dark password card. */
export function GeneratorBlock(props: { options: GeneratorOptions; onOptions: (o: GeneratorOptions) => void; onRegenerate: () => void; onCopy?: () => void;
  /** The password shown above: the bars and the label describe it, not the generator settings. */
  password: string;
  /** The password shown is what the generator gave for these very options (not typed or stored). */
  generated: boolean }) {
  const o = props.options.password;
  const phrase = props.options.kind === 'passphrase';
  const kindName = useId();
  const [warn, setWarn] = useState(false);
  const toggle = (key: 'lowercase' | 'uppercase' | 'digits' | 'symbols') => {
    const next = { ...o, [key]: !o[key] };
    // The last set cannot be unticked: the generator would have nothing to draw from.
    if (!(next.lowercase || next.uppercase || next.digits || next.symbols)) return setWarn(true);
    setWarn(false);
    props.onOptions({ ...props.options, password: next });
  };
  const setLen = (n: number) => props.onOptions({ ...props.options, password: { ...o, length: Math.min(PASSWORD_LIMITS.maxLength, Math.max(PASSWORD_LIMITS.minLength, n)) } });
  const setKind = (kind: GeneratorOptions['kind']) => { setWarn(false); props.onOptions({ ...props.options, kind }); };
  const bits = generatorEntropyBits(props.options);
  // The shown password itself, same meter as the master password. Letters say nothing about a passphrase, so for a generated one the exact bits are used.
  const score = phrase && props.generated ? scoreOfBits(bits) : strengthScore(props.password);
  const level = phrase && props.generated ? levelOfScore(score) : strengthLevel(props.password);
  const set = (key: 'lowercase' | 'uppercase' | 'digits' | 'symbols', label: string) => (
    <label className="inline chipset"><input type="checkbox" checked={o[key]} onChange={() => toggle(key)} /> <span>{label}</span></label>
  );
  return (
    <div className="gen">
      <div className="gen-strength" data-level={level}>
        <span className="bars" aria-hidden="true" data-level={level}>{[1, 2, 3, 4].map((n) => <span key={n} data-on={n <= score} />)}</span>
        <p className="muted" data-testid="strength">{props.password === '' ? strings.strength.none : strings.strength[level]}{props.password !== '' && ` · ${[...props.password].length} симв.`}</p>
      </div>
      <div className="gen-sets" role="radiogroup" aria-label={strings.genKind}>
        {([['password', strings.genKindPassword], ['passphrase', strings.genKindPassphrase]] as const).map(([kind, label]) => (
          <label key={kind} className="inline chipset"><input type="radio" name={kindName} checked={props.options.kind === kind} onChange={() => setKind(kind)} /> <span>{label}</span></label>
        ))}
      </div>
      {phrase ? <PassphraseSettings options={props.options.passphrase} bits={bits} onOptions={(passphrase) => props.onOptions({ ...props.options, passphrase })} /> : <>
      <div className="gen-len">
        <span>{strings.genLength}<small className="gen-bits" data-testid="entropy">{strings.genEntropy(bits)}</small></span>
        <button type="button" className="step" aria-label={strings.genShorter} onClick={() => setLen(o.length - 1)}>−</button>
        <output>{o.length}</output>
        <button type="button" className="step" aria-label={strings.genLonger} onClick={() => setLen(o.length + 1)}>+</button>
      </div>
      <input type="range" className="gen-range" aria-label={strings.genLength} min={PASSWORD_LIMITS.minLength} max={PASSWORD_LIMITS.maxLength} value={o.length}
        onChange={(e) => setLen(Number(e.target.value))} />
      <div className="gen-sets">
        {set('uppercase', strings.genUpper)}{set('lowercase', strings.genLower)}{set('digits', strings.genDigits)}{set('symbols', strings.genSymbols)}
      </div>
      <label className="inline gen-similar">
        <input type="checkbox" checked={o.excludeSimilar} onChange={() => props.onOptions({ ...props.options, password: { ...o, excludeSimilar: !o.excludeSimilar } })} /> {strings.genExcludeSimilar}
      </label>
      {warn && <p role="alert" className="field-error">{strings.genOneSet}</p>}
      </>}
      <div className="gen-btns">
        <button type="button" className="gen-new" onClick={props.onRegenerate} title={`${strings.regenerate} (Ctrl+G)`}><Icon name="sync" size={16} />{strings.genNew}</button>
        {props.onCopy && <button type="button" className="gen-copy" onClick={props.onCopy}><Icon name="copy" size={16} />{strings.genCopy}</button>}
      </div>
    </div>
  );
}

/** Number of words, separator, capital letters and a digit. */
function PassphraseSettings({ options: o, bits, onOptions }: { options: PassphraseOptions; bits: number; onOptions: (o: PassphraseOptions) => void }) {
  const sepName = useId();
  const setWords = (n: number) => onOptions({ ...o, words: Math.min(PASSPHRASE_LIMITS.maxWords, Math.max(PASSPHRASE_LIMITS.minWords, n)) });
  return (
    <>
      <div className="gen-len">
        <span>{strings.genWords}<small className="gen-bits" data-testid="entropy">{strings.genPhraseEntropy(bits)}</small></span>
        <button type="button" className="step" aria-label={strings.genFewerWords} onClick={() => setWords(o.words - 1)}>−</button>
        <output>{o.words}</output>
        <button type="button" className="step" aria-label={strings.genMoreWords} onClick={() => setWords(o.words + 1)}>+</button>
      </div>
      <input type="range" className="gen-range" aria-label={strings.genWords} min={PASSPHRASE_LIMITS.minWords} max={PASSPHRASE_LIMITS.maxWords} value={o.words}
        onChange={(e) => setWords(Number(e.target.value))} />
      <div className="gen-seps">
        <span>{strings.genSeparator}</span>
        <div className="gen-sets" role="radiogroup" aria-label={strings.genSeparator}>
          {PASSPHRASE_SEPARATORS.map((sep) => (
            <label key={sep} className="inline chipset"><input type="radio" name={sepName} aria-label={strings.genSeparatorNames[sep]} checked={o.separator === sep} onChange={() => onOptions({ ...o, separator: sep })} /> <span>{strings.genSeparators[sep]}</span></label>
          ))}
        </div>
      </div>
      <div className="gen-sets">
        <label className="inline chipset"><input type="checkbox" checked={o.capitalize} onChange={() => onOptions({ ...o, capitalize: !o.capitalize })} /> <span>{strings.genCapitalize}</span></label>
        <label className="inline chipset"><input type="checkbox" checked={o.digit} onChange={() => onOptions({ ...o, digit: !o.digit })} /> <span>{strings.genDigit}</span></label>
      </div>
    </>
  );
}

/** Ctrl+G outside the editor: a generator with «Копировать». */
export function GeneratorDialog(props: { generate: Generate; onCopy: (password: string) => void; onClose: () => void }) {
  const [options, setOptions] = useState<GeneratorOptions>(DEFAULT_GENERATOR_OPTIONS);
  const [password, setPassword] = useState(() => props.generate(DEFAULT_GENERATOR_OPTIONS));
  return (
    <Dialog title={strings.generatorTitle} subtitle="Ctrl G" size="mid" onEscape={props.onClose}
      onKey={(ev) => { if (ev.ctrlKey && ev.code === 'KeyG') { ev.preventDefault(); setPassword(props.generate(options)); } }}>
      <div className="pw-card">
        <span className="pw-cap">{options.kind === 'passphrase' ? strings.genNewPassphrase : strings.genNewPassword}</span>
        <output className="gen-out secret" translate="no" data-testid="generated">{password}</output>
        <GeneratorBlock password={password} generated options={options} onRegenerate={() => setPassword(props.generate(options))} onCopy={() => props.onCopy(password)}
          onOptions={(o) => { setOptions(o); setPassword(props.generate(o)); }} />
      </div>
    </Dialog>
  );
}

type Tab = 'main' | 'more' | 'props';
const TABS: [Tab, string][] = [['main', strings.tabMain], ['more', strings.tabMore], ['props', strings.tabProps]];
const fmtDate = (t: number, short = false): string => {
  if (!t) return strings.propNone;
  const d = new Date(t);
  const date = d.toLocaleDateString('ru-RU');
  return short ? date : `${date} ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
};
/** «Работа › Разработка» for the selected group (folders come as a depth-first list). */
function pathOf(folders: FolderOption[], id: string): string {
  const i = folders.findIndex((x) => x.id === id);
  if (i < 0) return '';
  const names = [folders[i]!.name];
  for (let j = i - 1, d = folders[i]!.depth; j >= 0 && d > 0; j--) if (folders[j]!.depth < d) { names.unshift(folders[j]!.name); d = folders[j]!.depth; }
  return names.join(' › ');
}


export function EntryEditor(props: {
  entry: VaultEntry | null;
  defaultFolderId: string;
  folders: FolderOption[];
  generate: Generate;
  onSave: (draft: EntryDraft) => void;
  onDelete?: (forever: boolean) => void;
  /** Nothing in the trash yet: the delete dialog warns about old clients. */
  trashEmpty?: boolean;
  /** Puts the shown password on the clipboard (the screen's wiping clipboard); without it there is no «Копировать». */
  onCopyPassword?: (password: string) => void;
  onClose: () => void;
  /** Reports whether the form has unsaved changes (the lock needs it to tell the user the draft is gone). */
  onDirty?: (dirty: boolean) => void;
}) {
  const { entry } = props;
  const [initial] = useState(() => ({
    title: entry?.title ?? '', username: entry?.username ?? '',
    // A new entry gets a generated password at once (UI.md §5.6).
    password: entry?.password ?? props.generate(DEFAULT_GENERATOR_OPTIONS),
    url: entry?.url ?? '', folderId: entry?.folderId ?? props.defaultFolderId,
    notes: entry?.notes ?? '', totp: entry?.totp ?? '', codes: backupCodesText(entry?.backupCodes ?? []),
  }));
  const [f, setF] = useState(initial);
  const [options, setOptions] = useState<GeneratorOptions>(DEFAULT_GENERATOR_OPTIONS);
  const [generated, setGenerated] = useState(''); // the generator's last result: the meter trusts its bits only while it is in the field
  const [shown, setShown] = useState(false);
  const [totpShown, setTotpShown] = useState(false);
  const [codesShown, setCodesShown] = useState(false);
  const [tab, setTab] = useState<Tab>('main');
  const [errors, setErrors] = useState<{ title?: string; totp?: string; form?: string }>({});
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
  const backupCodes = editBackupCodes(f.codes, entry?.backupCodes);
  const regenerate = (o: GeneratorOptions = options) => {
    const password = props.generate(o);
    setGenerated(password);
    setF({ ...f, password });
  };

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const next: typeof errors = {};
    if (f.title.trim() === '') next.title = strings.titleRequired;
    // An untouched stored value is kept as is (even if unrecognised): only what the user typed is validated and normalised.
    let totp = f.totp;
    if (totp !== initial.totp) {
      try { totp = normalizeTotpInput(totp); }
      catch (err) { next.totp = err instanceof TotpError ? err.message : strings.totpInvalid; }
    }
    setErrors(next);
    if (next.title || next.totp) { setTab('main'); return; }
    try {
      props.onSave({ title: f.title.trim(), username: f.username, password: f.password, url: f.url.trim(), folderId: f.folderId, notes: f.notes, totp, backupCodes });
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : String(err) });
    }
  }

  const onTabKey = (ev: ReactKeyboardEvent) => {
    const at = TABS.findIndex(([id]) => id === tab);
    const to = ev.key === 'ArrowRight' ? at + 1 : ev.key === 'ArrowLeft' ? at - 1 : null;
    if (to === null) return;
    ev.preventDefault();
    const next = TABS[(to + TABS.length) % TABS.length]![0];
    setTab(next);
    queueMicrotask(() => document.getElementById(`tab-${next}`)?.focus());
  };
  const escape = () => (dirty ? setConfirm('discard') : props.onClose());
  const title = entry ? strings.editEntry : strings.newEntry;
  return (
    <>
      <Dialog title={title} onEscape={escape} lead={<Avatar className="av-lg" id={entry?.id ?? 'new'} title={f.title} icon={f.url === initial.url ? entry?.icon : ''} />} subtitle={pathOf(props.folders, f.folderId)} size="wide"
        onKey={(ev) => {
          const mod = ev.ctrlKey || ev.metaKey;
          if (mod && ev.code === 'KeyS') return void (ev.preventDefault(), submit());
          if (mod && ev.code === 'KeyG') return void (ev.preventDefault(), regenerate());
        }}>
        <form ref={formRef} onSubmit={submit} className="editor" noValidate>
          <div className="dlg-acts">
            <button type="submit" className="primary" title="Ctrl+S">{strings.save}</button>
          </div>
          <div className="editor-cols">
            <div className="editor-card">
              <div className="tabs" role="tablist" onKeyDown={onTabKey}>
                {TABS.map(([id, label]) => (
                  <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>{label}</button>
                ))}
              </div>
              <div role="tabpanel" id="panel-main" aria-labelledby="tab-main" className="editor-panel" hidden={tab !== 'main'}>
                <label>{strings.fieldTitle}
                  <input value={f.title} onChange={set('title')} aria-invalid={errors.title ? true : undefined} autoComplete="off" />
                </label>
                {errors.title && <p role="alert" className="field-error">{errors.title}</p>}
                <label>{strings.fieldLogin}
                  <input value={f.username} onChange={set('username')} autoComplete="off" spellCheck={false} translate="no" />
                </label>
                <label>{strings.fieldSite}
                  <input value={f.url} onChange={set('url')} autoComplete="off" spellCheck={false} translate="no" inputMode="url" />
                </label>
                <label>{strings.fieldTotp}
                  <span className="pw-row">
                    <input type={totpShown ? 'text' : 'password'} value={f.totp} onChange={set('totp')} aria-invalid={errors.totp ? true : undefined} aria-describedby="totp-hint" {...secretProps} />
                    <button type="button" className="sq" aria-pressed={totpShown} aria-label={totpShown ? strings.hide : strings.showTotp} onClick={() => setTotpShown(!totpShown)}><Icon name={totpShown ? 'eyeOff' : 'eye'} size={16} /></button>
                  </span>
                </label>
                <p id="totp-hint" className="hint">{strings.totpHint}</p>
                {errors.totp && <p role="alert" className="field-error">{errors.totp}</p>}
                <label>{strings.fieldBackupCodes}
                  <span className="pw-row">
                    <textarea rows={2} value={f.codes} onChange={set('codes')} onBlur={() => setF({ ...f, codes: backupCodesText(backupCodes) })} aria-describedby="codes-hint" {...secretProps} className={codesShown ? 'secret' : 'secret masked'} />
                    <button type="button" className="sq" aria-pressed={codesShown} aria-label={codesShown ? strings.hideBackupCodes : strings.showBackupCodes} onClick={() => setCodesShown(!codesShown)}><Icon name={codesShown ? 'eyeOff' : 'eye'} size={16} /></button>
                  </span>
                </label>
                <p id="codes-hint" className="hint">{strings.backupCodesHint(backupCodes.length)}{initial.codes === '' && backupCodes.length > 0 && <> {strings.backupCodesUpdate}</>}</p>
                <label>{strings.fieldFolder}
                  <Select value={f.folderId} onChange={(v) => setF({ ...f, folderId: v })} options={[{ value: '', label: strings.noFolder }, ...props.folders.map((o) => ({ value: o.id, label: o.name, depth: o.depth }))]} />
                </label>
              </div>
              <div role="tabpanel" id="panel-more" aria-labelledby="tab-more" className="editor-panel" hidden={tab !== 'more'}>
                <label>{strings.fieldNotes}
                  <textarea rows={4} value={f.notes} onChange={set('notes')} />
                </label>
              </div>
              <dl role="tabpanel" id="panel-props" aria-labelledby="tab-props" className="editor-panel props" hidden={tab !== 'props'}>
                <dt>{strings.propCreated}</dt><dd>{entry ? fmtDate(entry.createdAt) : strings.propNone}</dd>
                <dt>{strings.propModified}</dt><dd>{entry ? fmtDate(entry.updatedAt) : strings.propNone}</dd>
                <dt>{strings.propId}</dt><dd className="secret">{entry?.id ?? strings.propNone}</dd>
              </dl>
              {errors.form && <p role="alert" className="field-error">{errors.form}</p>}
              <div className="editor-foot">
                {entry && props.onDelete && <button type="button" className="danger-text" onClick={() => setConfirm('delete')}>{strings.delete}</button>}
                {entry && <span className="meta-note">{strings.createdModified(fmtDate(entry.createdAt, true), fmtDate(entry.updatedAt, true))}</span>}
              </div>
            </div>
            <div className="pw-card">
              <label className="pw-cap">{strings.fieldPassword}
                <span className="pw-row">
                  <input type={shown ? 'text' : 'password'} value={f.password} onChange={set('password')} {...secretProps} />
                  <button type="button" className="sq" aria-pressed={shown} aria-label={shown ? strings.hidePassword : strings.showPassword} onClick={() => setShown(!shown)}><Icon name={shown ? 'eyeOff' : 'eye'} size={16} /></button>
                </span>
              </label>
              <GeneratorBlock password={f.password} generated={f.password !== '' && f.password === generated} options={options} onRegenerate={() => regenerate()} onCopy={props.onCopyPassword ? () => props.onCopyPassword?.(f.password) : undefined}
                onOptions={(o) => { setOptions(o); regenerate(o); }} />
            </div>
          </div>
        </form>
      </Dialog>
      {confirm === 'discard' && (
        <Confirm title={strings.discardTitle} text={strings.discardText} yes={strings.discard}
          onYes={props.onClose} onNo={() => setConfirm(null)} />
      )}
      {confirm === 'delete' && entry && (
        <DeleteConfirm title={strings.deleteTitle(entry.title || strings.untitled)} trashEmpty={props.trashEmpty === true}
          onDelete={(forever) => props.onDelete?.(forever)} onNo={() => setConfirm(null)} />
      )}
    </>
  );
}
