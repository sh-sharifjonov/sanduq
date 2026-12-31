// Sync triggers and status for the open vault (UI.md §5.7, SYNC.md). All merging is SyncEngine's job:
// every save goes engine.saveLocal (browser copy, dirty) -> debounced engine.sync, never a direct upload.
// Idea ported from mobile/app/src/sync/SyncController.ts; no secrets are held here.
import { VaultFormatError, WrongPasswordError, type Vault } from 'sanduq-core/src/sanduq';
import type { VaultOpener } from 'sanduq-sync/src/SyncEngine';
import { isAbortError, isSuccess, type OldRevisions, type RemoteVersion, type SyncResult, type SyncState, type SyncStatus, type VersionList, type VersionOpen } from 'sanduq-sync/src/syncTypes';
import { GoogleAuthError } from '../google/GoogleAuth';
import { VaultOpenError, type VaultService } from '../vault/vaultService';

export const SAVE_DEBOUNCE_MS = 2_000;
export const PERIODIC_SYNC_MS = 5 * 60_000;
/** Focus / visibility triggers do not hammer Drive. */
export const FOCUS_MIN_INTERVAL_MS = 30_000;
const MERGED_SHOWN_MS = 5_000;

/** The part of SyncEngine the controller uses (tests pass a fake). */
export interface EnginePort {
  saveLocal(vault: Vault): Promise<void>;
  sync(vault: Vault, signal?: AbortSignal): Promise<SyncResult>;
  getState(): Promise<SyncState>;
  mergeWithPassword(vault: Vault, remoteJson: string, masterPassword: string, signal?: AbortSignal, open?: VaultOpener): Promise<SyncResult>;
  recreateRemote(vault: Vault, signal?: AbortSignal): Promise<SyncResult>;
  /** Writes the browser copy over the Drive file without merging (differentVault, confirmed). */
  overwriteRemote(vault: Vault, signal?: AbortSignal): Promise<SyncResult>;
  /** Drive-only web: the Drive file without a browser copy; null: no file in Drive. */
  downloadRemote(signal?: AbortSignal): Promise<string | null>;
  /** Drive-only web: deletes the encrypted browser copy when everything is uploaded (under the engine lock). */
  discardLocalIfClean(): Promise<boolean>;
  /** Rotation (ADR 0008): the rotated vault goes to the browser copy as dirty, with the «old revisions» marker (`purge`: delete them after the upload). */
  saveRotated(vault: Vault, purge: boolean, replaced?: Vault): Promise<void>;
  /** Drive revisions older than the rotation; null: none (or nothing known). Rejects when Drive is unreachable. */
  oldRevisions(signal?: AbortSignal): Promise<OldRevisions | null>;
  /** «Удалить сейчас». Rejects on a Drive error. */
  deleteOldRevisions(signal?: AbortSignal): Promise<void>;
  /** remoteCorrupted, confirmed: merges the newest readable Drive revision and this copy, then replaces the broken file. */
  repairRemote(vault: Vault, signal?: AbortSignal): Promise<SyncResult>;
  listVersions(signal?: AbortSignal): Promise<VersionList>;
  /** A separate read-only Vault; the caller locks it. Without a password: the open vault's own keys. */
  openVersion(vault: Vault | null, version: RemoteVersion, password?: string, signal?: AbortSignal, open?: VaultOpener): Promise<VersionOpen>;
  /** The Drive file does not open and there is no local copy: a past version becomes the local copy (dirty; Drive untouched). */
  adoptVersion(vault: Vault, version: RemoteVersion): Promise<void>;
  /** Opens the Drive file with its password and makes it the browser copy; null: no file in Drive. */
  openRemote(masterPassword: string, signal?: AbortSignal, open?: VaultOpener): Promise<Vault | null>;
}

export interface SignInPort { signIn(): Promise<void> }

export type SyncIndicator =
  | 'idle' | 'syncing' | 'pending' | 'synced' | 'merged'
  | 'offline' | 'authRequired' | 'accessRevoked' | 'needsPassword'
  /** differentVault, remoteMissing, remoteCorrupted, updateRequired, ...: see `problem`. */
  | 'problem';

export interface SyncUiState {
  indicator: SyncIndicator;
  /** Unix ms of the last successful sync. */
  lastSyncedAt: number | null;
  /** The Google window was blocked by the browser (UI.md §5.7). */
  popupBlocked: boolean;
  problem: SyncStatus | null;
  /** `needsPassword`: the Drive file is this vault (the password was changed on another device), not someone else's. */
  sameVault?: boolean;
}

const INITIAL: SyncUiState = { indicator: 'idle', lastSyncedAt: null, popupBlocked: false, problem: null, sameVault: false };
/** Indicators that a new local save must not hide: the user still has to act on them. */
const STICKY: readonly SyncIndicator[] = ['offline', 'authRequired', 'accessRevoked', 'needsPassword', 'problem'];

/** Opens in the worker; its errors come back as the core errors the engine knows. */
export const workerOpener = (vaults: VaultService): VaultOpener => async (json, password) => {
  try { return await vaults.open(json, password); } catch (e) {
    if (e instanceof VaultOpenError) {
      if (e.reason === 'wrong-password') throw new WrongPasswordError();
      if (e.reason === 'format') throw new VaultFormatError('Vault file is not valid.');
    }
    throw e;
  }
};

export class SyncController {
  private ui: SyncUiState = INITIAL;
  private readonly listeners = new Set<() => void>();
  private vault: Vault | null = null;
  private onChanged: (() => void) | null = null;
  private gen = 0;
  private abort: AbortController | null = null;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private periodic: ReturnType<typeof setInterval> | null = null;
  private mergedTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRunAt = 0;
  private cleanup: (() => void) | null = null;
  /** Drive ciphertext from `needsPassword`; only for mergeWithPassword (never the password). */
  private remoteJson: string | null = null;
  private readonly saving = new Set<Promise<void>>();

  constructor(
    private readonly engine: EnginePort,
    private readonly auth: SignInPort | null,
    private readonly now: () => number = Date.now,
    vaults: VaultService | null = null,
    /** Browser: the encrypted copy lives only while edits are unsent. */
    private readonly driveOnly = false,
  ) {
    // Argon2 runs in the vault worker, not on the page thread; worker errors map back to the core errors the engine knows.
    this.opener = vaults ? [workerOpener(vaults)] : [];
  }
  private readonly opener: [] | [VaultOpener];

  // useSyncExternalStore contract
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => void this.listeners.delete(fn); };
  getSnapshot = (): SyncUiState => this.ui;

  /** After unlock: first sync now, then on tab focus, when back online and every 5 min. `onChanged`: a merge changed the vault. */
  start(vault: Vault, onChanged: () => void): void {
    this.stop();
    const gen = ++this.gen;
    this.vault = vault;
    this.onChanged = onChanged;
    this.abort = new AbortController();
    const maybe = () => { if (this.now() - this.lastRunAt >= FOCUS_MIN_INTERVAL_MS) void this.run(); };
    const onVisible = () => { if (document.visibilityState === 'visible') maybe(); };
    const onOnline = () => void this.run();
    window.addEventListener('focus', maybe);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    this.cleanup = () => {
      window.removeEventListener('focus', maybe);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
    this.periodic = setInterval(() => void this.run(), PERIODIC_SYNC_MS);
    void (async () => {
      try {
        const at = (await this.engine.getState()).lastSyncedAt;
        if (gen === this.gen && at) this.set({ lastSyncedAt: Date.parse(at) || null });
      } catch { /* no time in the status bar, nothing else */ }
      if (gen === this.gen) await this.run();
    })();
  }

  /** Lock: stop timers, cancel the run, forget the vault. */
  stop(): void {
    this.gen++;
    this.abort?.abort();
    this.abort = null;
    for (const t of [this.debounce, this.retry, this.mergedTimer]) if (t) clearTimeout(t);
    this.debounce = this.retry = this.mergedTimer = null;
    if (this.periodic) clearInterval(this.periodic);
    this.periodic = null;
    this.cleanup?.();
    this.cleanup = null;
    this.vault = this.onChanged = this.remoteJson = null;
    this.lastRunAt = 0;
    this.ui = INITIAL;
    this.emit();
  }

  /** Every edit: the browser copy first (also without Google), the upload 2 s after the last edit. Throws if the copy fails. */
  async saveLocal(): Promise<void> {
    const vault = this.vault;
    if (!vault) return;
    const write = this.engine.saveLocal(vault);
    const tracked = write.then(() => undefined, () => undefined);
    this.saving.add(tracked);
    void tracked.then(() => this.saving.delete(tracked));
    await write;
    if (!this.vault) return;
    if (!STICKY.includes(this.ui.indicator)) this.set({ indicator: 'pending' });
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => { this.debounce = null; void this.run(); }, SAVE_DEBOUNCE_MS);
  }

  /** Before lock: waits until every edit is written to the browser copy (no upload needed: `dirty` stays set for the next unlock). */
  async flush(): Promise<void> {
    await Promise.all([...this.saving]);
  }

  /** «Повторить». */
  refresh(): Promise<SyncResult | null> { return this.run(); }

  /**
   * «Переподключить Google»: call it directly from the click handler — the popup must open
   * before the first await or the browser blocks it.
   */
  reconnect(): Promise<void> {
    if (!this.auth) return Promise.resolve();
    this.set({ popupBlocked: false });
    return this.auth.signIn().then(
      () => void this.run(),
      (e: unknown) => { if (e instanceof GoogleAuthError && e.reason === 'popup-blocked') this.set({ popupBlocked: true }); },
    );
  }

  /** Settings → «Выйти из Google»: the token is gone, show the reconnect state at once. */
  signedOut(): void {
    this.set({ indicator: 'authRequired', popupBlocked: false });
  }

  /** Dialog «новый пароль»: merges the Drive file with the typed password. The password is not kept. */
  async submitPassword(password: string): Promise<'ok' | 'wrongPassword' | 'differentVault' | 'failed'> {
    const vault = this.vault;
    const json = this.remoteJson;
    if (!vault || json === null) return 'failed';
    const gen = this.gen;
    // The state stays needsPassword while the password is checked: the dialog lives in that state's banner and would lose its error text.
    let r: SyncResult;
    try {
      r = await this.engine.mergeWithPassword(vault, json, password, this.abort?.signal, ...this.opener);
    } catch {
      if (gen === this.gen) this.set({ indicator: 'needsPassword' });
      return 'failed';
    }
    if (gen !== this.gen) return 'failed';
    if (r.status === 'wrongPassword') { this.set({ indicator: 'needsPassword' }); return 'wrongPassword'; }
    this.apply(r);
    if (isSuccess(r)) { this.onChanged?.(); return 'ok'; }
    return r.status === 'differentVault' ? 'differentVault' : 'failed';
  }

  /** `remoteMissing` confirmed: upload this browser's copy as a new Drive file. */
  async recreateRemote(): Promise<void> {
    const vault = this.vault;
    if (!vault) return;
    const gen = this.gen;
    this.set({ indicator: 'syncing' });
    try {
      const r = await this.engine.recreateRemote(vault, this.abort?.signal);
      if (gen === this.gen) this.apply(r);
    } catch (e) {
      if (gen === this.gen && !isAbortError(e)) this.set({ indicator: 'problem', problem: 'remoteMissing' });
    }
  }

  /** `differentVault` confirmed: replace the Drive file with this browser's copy. A changed file re-runs a normal sync. */
  async overwriteRemote(): Promise<void> {
    const vault = this.vault;
    if (!vault) return;
    const gen = this.gen;
    this.set({ indicator: 'syncing' });
    try {
      const r = await this.engine.overwriteRemote(vault, this.abort?.signal);
      if (gen !== this.gen) return;
      if (r.status === 'remoteChanged') void this.run(); else this.apply(r);
    } catch (e) {
      if (gen === this.gen && !isAbortError(e)) this.set({ indicator: 'problem', problem: 'differentVault' });
    }
  }

  /** `remoteCorrupted` confirmed: replace the broken Drive file. Null: failed for an unknown reason (nothing is known to be written). */
  async repairRemote(): Promise<SyncStatus | null> {
    const vault = this.vault;
    if (!vault) return null;
    const gen = this.gen;
    this.set({ indicator: 'syncing' });
    try {
      const r = await this.engine.repairRemote(vault, this.abort?.signal);
      if (gen !== this.gen) return null;
      if (r.status === 'remoteChanged') void this.run(); else this.apply(r);
      if (this.driveOnly && isSuccess(r)) void this.engine.discardLocalIfClean().catch(() => undefined);
      return r.status;
    } catch (e) {
      if (gen === this.gen && !isAbortError(e)) this.set({ indicator: 'problem', problem: 'remoteCorrupted' });
      return null;
    }
  }

  /** `differentVault` → «Открыть из Drive»: opens the Drive file; the caller confirms and swaps the vault. */
  async openFromDrive(password: string): Promise<{ vault: Vault } | 'wrongPassword' | 'failed'> {
    try {
      const vault = await this.engine.openRemote(password, this.abort?.signal, ...this.opener);
      return vault ? { vault } : 'failed';
    } catch (e) {
      return e instanceof WrongPasswordError ? 'wrongPassword' : 'failed';
    }
  }

  private async run(): Promise<SyncResult | null> {
    const vault = this.vault;
    if (!vault) return null;
    const gen = this.gen;
    this.lastRunAt = this.now();
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.set({ indicator: 'syncing' });
    let result: SyncResult;
    try {
      result = await this.engine.sync(vault, this.abort?.signal);
    } catch (e) {
      if (gen === this.gen && !isAbortError(e)) this.set({ indicator: 'problem', problem: null });
      return null;
    }
    if (gen !== this.gen) return null;
    this.apply(result);
    // A failed delete is safe: the copy stays and is retried after the next sync.
    if (this.driveOnly && isSuccess(result)) void this.engine.discardLocalIfClean().catch(() => undefined);
    return result;
  }

  private apply(r: SyncResult): void {
    switch (r.status) {
      case 'upToDate':
      case 'uploaded':
        return this.set({ indicator: 'synced', lastSyncedAt: this.now(), problem: null });
      case 'merged':
        this.set({ indicator: 'merged', lastSyncedAt: this.now(), problem: null });
        this.onChanged?.();
        this.mergedTimer = setTimeout(() => { if (this.ui.indicator === 'merged') this.set({ indicator: 'synced' }); }, MERGED_SHOWN_MS);
        return;
      case 'offline':
        this.set({ indicator: 'offline' });
        this.retry = setTimeout(() => void this.run(), r.retryAfterMs ?? PERIODIC_SYNC_MS);
        return;
      case 'authRequired': return this.set({ indicator: 'authRequired' });
      case 'accessRevoked': return this.set({ indicator: 'accessRevoked' });
      case 'needsPassword':
        this.remoteJson = r.remoteJson ?? null;
        return this.set({ indicator: 'needsPassword', sameVault: r.sameVault === true });
      default: return this.set({ indicator: 'problem', problem: r.status });
    }
  }

  private set(patch: Partial<SyncUiState>): void {
    this.ui = { ...this.ui, ...patch };
    this.emit();
  }
  private emit(): void { for (const l of [...this.listeners]) l(); }
}
