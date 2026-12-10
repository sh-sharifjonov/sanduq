import _sodium from 'libsodium-wrappers-sumo';
import type { Sodium } from '../../../packages/core/src/sanduq';
import type { VaultFs } from '../src/sync/LocalVaultStore';

export async function testSodium(): Promise<Sodium> {
  await _sodium.ready;
  return _sodium as unknown as Sodium;
}

/** Файловая система в памяти. `failMoveOnce` — имитация сбоя переноса. */
export class MemFs implements VaultFs {
  readonly documentDirectory = 'file:///docs/';
  files = new Map<string, string>();
  moveCalls: Array<[string, string]> = [];
  /** Платформа, где move не заменяет существующий файл. */
  moveFailsIfTargetExists = false;
  failWrite = false;

  async exists(uri: string) { return this.files.has(uri); }
  async read(uri: string) {
    const v = this.files.get(uri);
    if (v === undefined) throw new Error('ENOENT');
    return v;
  }
  async write(uri: string, content: string) {
    if (this.failWrite) throw new Error('disk full');
    this.files.set(uri, content);
  }
  async move(from: string, to: string) {
    this.moveCalls.push([from, to]);
    if (this.moveFailsIfTargetExists && this.files.has(to)) throw new Error('exists');
    const v = this.files.get(from);
    if (v === undefined) throw new Error('ENOENT');
    this.files.delete(from);
    this.files.set(to, v);
  }
  async remove(uri: string) { this.files.delete(uri); }
}
