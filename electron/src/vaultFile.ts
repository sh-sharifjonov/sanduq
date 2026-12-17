import { createHash } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';

// Local vault copy as a visible `.sanduq` file (UI.md 5.12). Main owns the path; the page never sends one.
// Sync state (no secrets) stays outside the vault file, in userData, keyed by the file path.
export const MAX_VAULT_BYTES = 64 * 1024 * 1024;
export const MAX_STATE_BYTES = 64 * 1024;

export const stateKey = (absPath: string): string => createHash('sha256').update(resolve(absPath)).digest('hex');

/** The page's string argument: a string under the cap, else an error (never echoed). */
export function checkText(v: unknown, max: number): string {
  if (typeof v !== 'string' || Buffer.byteLength(v, 'utf8') > max) throw new Error('rejected');
  return v;
}

/** Temp file in the same directory -> fsync -> rename. On any failure the old file stays intact. */
export async function atomicWrite(file: string, data: string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    const fh = await open(tmp, 'w', 0o600);
    try {
      await fh.writeFile(data, 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw e;
  }
}

const readOrNull = async (file: string): Promise<string | null> =>
  readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });

export function isSanduqPath(p: unknown): p is string {
  return typeof p === 'string' && isAbsolute(p) && extname(p).toLowerCase() === '.sanduq';
}

export class VaultFileStore {
  private current: string | null = null;
  // After "Open file" the old vault must not land in the new file: writes wait until the new file is read.
  private switching = false;
  constructor(private readonly userData: string, private readonly documents: string) {}

  private get configFile(): string { return join(this.userData, 'vault-file.json'); }
  private stateFile(p: string): string { return join(this.userData, 'sync-state', `${stateKey(p)}.json`); }

  async path(): Promise<string> {
    if (this.current) return this.current;
    try {
      const o = JSON.parse((await readOrNull(this.configFile)) ?? 'null') as { path?: unknown } | null;
      if (isSanduqPath(o?.path)) return (this.current = o.path);
    } catch { /* corrupt config: fall back to the default */ }
    return (this.current = join(this.documents, 'Sanduq', 'vault.sanduq'));
  }

  /** True when a file already sits at `p` (a new vault must not replace it). */
  async exists(p: string): Promise<boolean> {
    return (await readOrNull(p)) !== null;
  }

  /** Remembers the chosen file (only the path, no secrets). */
  async setPath(p: string): Promise<void> {
    if (!isSanduqPath(p)) throw new Error('rejected');
    await mkdir(this.userData, { recursive: true });
    await atomicWrite(this.configFile, JSON.stringify({ path: p }));
    this.current = p;
  }

  /** "Open file": switch to `p`; writes are refused until the page reads it (unlock of the new file). */
  async switchTo(p: string): Promise<void> {
    await this.setPath(p);
    this.switching = true;
  }

  async read(): Promise<string | null> {
    const json = await readOrNull(await this.path());
    this.switching = false;
    return json;
  }

  private assertWritable(): void { if (this.switching) throw new Error('another file was opened'); }

  async write(json: unknown): Promise<void> {
    this.assertWritable();
    const text = checkText(json, MAX_VAULT_BYTES);
    const file = await this.path();
    await mkdir(dirname(file), { recursive: true });
    await atomicWrite(file, text);
  }

  async readState(): Promise<string | null> { return readOrNull(this.stateFile(await this.path())); }

  async writeState(state: unknown): Promise<void> {
    this.assertWritable();
    const text = checkText(state, MAX_STATE_BYTES);
    const file = this.stateFile(await this.path());
    await mkdir(dirname(file), { recursive: true });
    await atomicWrite(file, text);
  }

  /** KeePass-style "Save as": current content (and its sync state) go to `target`, which becomes the current file. */
  async saveAs(target: string): Promise<void> {
    if (!isSanduqPath(target)) throw new Error('rejected');
    const json = await this.read();
    if (json === null) throw new Error('no vault file');
    const state = await this.readState();
    await mkdir(dirname(target), { recursive: true });
    await atomicWrite(target, json);
    if (state !== null) {
      const f = this.stateFile(target);
      await mkdir(dirname(f), { recursive: true });
      await writeFile(f, state, 'utf8');
    }
    await this.setPath(target);
  }
}
