// «Добавить код 2FA» (ADR 0016): a picture or a link -> where each code goes -> the vault. No camera here (Permissions-Policy).
// The keys live only in this component's state; locking unmounts it.
import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import type { VaultEntry } from 'sanduq-core/src/sanduq';
import {
  OtpImportError, addExportPart, applyOtpImport, isGoogleAccount, missingParts, planOtpImport, readOtpQr,
  type OtpAccount, type OtpChoice, type OtpExportPart, type OtpImportResult, type SkippedAccount,
} from 'sanduq-core/src/otpImport';
import { Select } from '../Select';
import { strings } from '../strings';
import { Dialog } from './Editor';
import { Icon } from './Icon';
import type { VaultView } from './MainScreen';
import { QrImageError, readQrImage } from './qrImage';

interface Found { accounts: OtpAccount[]; skipped: SkippedAccount[] }
const join = (a: string, b: string) => [a, b].filter(Boolean).join(' · ') || strings.untitled;
const who = (a: { issuer: string; name: string }) => join(a.issuer, a.name);
const entryLabel = (e: VaultEntry) => join(e.title, e.username);

function Source({ onFound }: { onFound: (f: Found) => void }) {
  const [parts, setParts] = useState<OtpExportPart[]>([]);
  const [link, setLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const missing = missingParts(parts);
  const finish = (list: OtpExportPart[]) => onFound({ accounts: list.flatMap((p) => p.accounts), skipped: list.flatMap((p) => p.skipped) });

  /** Site codes are taken together; the parts of an export are collected until all are here. */
  function read(texts: string[]) {
    let next = parts;
    const accounts: OtpAccount[] = [];
    try {
      for (const t of texts) {
        const qr = readOtpQr(t);
        if (qr.kind === 'account') accounts.push(qr.account); else next = addExportPart(next, qr.part);
      }
      setError(null);
      setLink('');
    } catch (e) {
      return setError(e instanceof OtpImportError ? e.message : strings.otpFailed);
    }
    setParts(next);
    if (accounts.length > 0 && next.length === 0) onFound({ accounts, skipped: [] });
    else if (next.length > 0 && missingParts(next).length === 0) onFound({ accounts: [...accounts, ...next.flatMap((p) => p.accounts)], skipped: next.flatMap((p) => p.skipped) });
    else if (accounts.length > 0) setError(strings.otpMixed);
  }
  async function pick(files: File[]) {
    if (files.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const texts: string[] = [];
      for (const f of files) texts.push(await readQrImage(f));
      if (live.current) read(texts);
    } catch (e) {
      if (live.current) setError(e instanceof QrImageError ? e.message : strings.otpFailed);
    } finally {
      if (live.current) setBusy(false);
    }
  }
  function paste(ev: ClipboardEvent) {
    const images = [...ev.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (images.length === 0) return; // text goes to the field
    ev.preventDefault();
    void pick(images);
  }
  return (
    <div className="xfer-cols" onPaste={paste}>
      <section className="xcard">
        <label className="xfile"><Icon name="file" size={18} />{strings.otpPick}
          {/* The value is cleared, so the same file can be picked again after an error. */}
          <input type="file" accept="image/*" multiple disabled={busy} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void pick(files); }} />
        </label>
        <p>{strings.otpPickHint}</p>
        <div role="status">{busy ? <p>{strings.otpReading}</p> : parts.length > 0 && missing.length > 0 && <p>{strings.otpParts(parts.length, parts[0]!.count, missing)}</p>}</div>
        {error && <p role="alert" className="field-error">{error}</p>}
        {parts.length > 0 && missing.length > 0 && (
          <div className="otp-acts">
            <button type="button" onClick={() => finish(parts)}>{strings.otpWithoutRest}</button>
            <button type="button" onClick={() => { setParts([]); setError(null); }}>{strings.otpRestart}</button>
          </div>
        )}
        <form className="otp-link" onSubmit={(e) => { e.preventDefault(); if (link.trim() !== '') read([link]); }}>
          <label>{strings.otpLink}
            <input type="password" value={link} onChange={(e) => setLink(e.target.value)} autoComplete="off" spellCheck={false} translate="no" data-1p-ignore data-lpignore="true" />
          </label>
          <div className="modal-acts"><button type="submit" className="primary" disabled={link.trim() === ''}>{strings.otpRead}</button></div>
        </form>
      </section>
      <aside className="xcard">
        <p><b>{strings.otpSiteTitle}.</b> {strings.otpSiteHint}</p>
        <p><b>{strings.otpGoogleTitle}.</b> {strings.otpGoogleHint}</p>
        <p className="xnote warn"><Icon name="warn" size={18} /><span>{strings.otpImageWarn}</span></p>
      </aside>
    </div>
  );
}

const NEW = 'new', SKIP = 'skip'; // entry ids are UUIDs

function Review({ vault, found, onDone }: { vault: VaultView; found: Found; onDone: (r: OtpImportResult) => void }) {
  // Planned once: a background sync must not change the choice under the hand; applyOtpImport checks each entry again.
  const [plan] = useState(() => planOtpImport(vault.entriesList, found.accounts));
  const [free] = useState(() => vault.entriesList.filter((e) => e.totp === ''));
  const [targets, setTargets] = useState(() => plan.map((i) => (i.duplicateOf !== null ? SKIP : i.suggestedEntryId ?? NEW)));
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const choices: OtpChoice[] = plan.flatMap((item, i) => (targets[i] === SKIP ? [] : [{ account: item.account, entryId: targets[i] === NEW ? null : targets[i]! }]));
  return (
    <section className="xcard" ref={ref} tabIndex={-1} aria-label={strings.otpReview}>
      <p>{strings.otpReview}</p>
      <ul className="otp-list">
        {plan.map((item, i) => {
          const dup = item.duplicateOf ? vault.find(item.duplicateOf) : undefined;
          return (
            <li key={i}>
              <b translate="no">{who(item.account)}</b>
              {item.duplicateOf !== null ? <span>{dup ? strings.otpExists(entryLabel(dup)) : strings.otpRepeat}</span> : (
                <Select ariaLabel={strings.otpTargetOf(who(item.account))} value={targets[i]!} onChange={(v) => setTargets((all) => all.map((t, n) => (n === i ? v : t)))}
                  options={[{ value: NEW, label: strings.otpNew }, { value: SKIP, label: strings.otpSkip },
                    ...free.filter((e) => e.id === targets[i] || !targets.includes(e.id)).map((e) => ({ value: e.id, label: entryLabel(e) }))]} />
              )}
            </li>
          );
        })}
        {found.skipped.map((a, i) => <li key={`s${i}`}><b translate="no">{who(a)}</b><span>{strings.otpSkipped[a.reason]}</span></li>)}
      </ul>
      {choices.some((c) => isGoogleAccount(c.account)) && <p role="alert" className="xnote danger"><Icon name="warn" size={18} /><span>{strings.otpGoogleAccount}</span></p>}
      <p>{strings.otpTogether}</p>
      <div className="modal-acts">
        <button type="button" className="primary" disabled={choices.length === 0} onClick={() => onDone(applyOtpImport(vault, choices))}>{strings.otpSave(choices.length)}</button>
      </div>
    </section>
  );
}

export function OtpAddDialog({ vault, onSaved, onClose }: { vault: VaultView; onSaved: () => void; onClose: () => void }) {
  const [found, setFound] = useState<Found | null>(null);
  const [result, setResult] = useState<OtpImportResult | null>(null);
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (result) done.current?.focus(); }, [result]);
  return (
    <Dialog title={strings.otpAdd} size={found ? 'mid' : 'wide'} onEscape={onClose}>
      {result ? (
        <section className="xcard">
          <div role="status"><p>{strings.otpDone(result.attached + result.created)}</p></div>
          {result.notApplied.length > 0 && <p role="alert" className="field-error">{strings.otpNotApplied(result.notApplied.map(who).join(', '))}</p>}
          <p className="xnote warn"><Icon name="warn" size={18} /><span>{strings.otpKeepOld}</span></p>
          <div className="modal-acts"><button ref={done} type="button" className="primary" onClick={onClose}>{strings.otpFinish}</button></div>
        </section>
      ) : found ? (
        <Review vault={vault} found={found} onDone={(r) => { setResult(r); if (r.attached + r.created > 0) onSaved(); }} />
      ) : <Source onFound={setFound} />}
    </Dialog>
  );
}
