// Возврат записей из прежней версии хранилища (ревизия Drive; docs/SYNC.md, «Прошлые версии»). Слить старый файл целиком
// бесполезно: побеждают новые updatedAt и tombstones. Поэтому выбранные записи возвращаются обычными новыми правками.
import type { Vault, VaultEntry } from './sanduq';

/** Чем запись прежней версии отличается от нынешней. */
export type VersionField = 'title' | 'username' | 'password' | 'url' | 'notes' | 'totp' | 'backupCodes' | 'folder';

export interface VersionItem {
  /** Запись, какой она была в той версии. */
  entry: VaultEntry;
  /** missing — сейчас удалена; changed — сейчас другая; same — отличий нет. */
  state: 'missing' | 'changed' | 'same';
  /** Для changed — отличающиеся поля. */
  fields: VersionField[];
  /** Имена папок от корня в той версии. */
  folder: string[];
}

const TEXT_FIELDS = ['title', 'username', 'password', 'url', 'notes', 'totp'] as const;
const codesKey = (e: VaultEntry) => JSON.stringify(e.backupCodes.map((c) => [c.code, c.used]));

/** Живые записи прежней версии (entriesList: удалённое в ней живым не станет). Записей, созданных позже неё, здесь нет: возврат их не трогает. */
export function compareVersion(current: Vault, version: Vault): VersionItem[] {
  const live = current.resolve();
  const folders = folderFinder(current, version);
  return version.entriesList.map((entry) => {
    const folder = version.pathOf(entry.folderId).map((f) => f.name);
    if (current.entryState(entry.id) !== 'live') return { entry, state: 'missing', fields: [], folder };
    const now = current.find(entry.id)!;
    const fields: VersionField[] = TEXT_FIELDS.filter((k) => now[k] !== entry[k]);
    if (codesKey(now) !== codesKey(entry)) fields.push('backupCodes');
    if (folders(entry.folderId) !== live.folderOf(now.folderId)) fields.push('folder');
    return { entry, state: fields.length > 0 ? 'changed' : 'same', fields, folder };
  });
}

/**
 * Вернуть записи `ids` в том виде, в каком они в `version`; удалённая папка создаётся заново по имени. Записи без отличий
 * не трогаются, повторный вызов ничего не меняет. Возвращает число возвращённых. Дальше — обычные сохранение и синк.
 */
export function restoreFromVersion(current: Vault, version: Vault, ids: readonly string[]): number {
  const wanted = new Set(ids);
  const items = compareVersion(current, version).filter((i) => i.state !== 'same' && wanted.has(i.entry.id));
  for (const { entry, state } of items) {
    const folderId = ensureFolder(current, version, entry.folderId);
    if (state === 'missing') current.restoreEntry(entry, folderId);
    else current.update({ ...entry, folderId });
  }
  return items.length;
}

/** Нынешняя папка вместо папки прежней версии: та же по id, иначе с тем же именем на том же месте; null — её нет. */
function folderFinder(current: Vault, version: Vault): (folderId: string) => string | null {
  const seen = new Map<string, string | null>();
  return (folderId) => {
    if (!seen.has(folderId)) {
      const { found, missing } = locate(current, version, folderId);
      seen.set(folderId, missing.length === 0 ? found : null);
    }
    return seen.get(folderId)!;
  };
}

function locate(current: Vault, version: Vault, folderId: string): { found: string; missing: string[] } {
  const path = version.pathOf(folderId);
  let at = path.length - 1;
  while (at >= 0 && !current.findFolder(path[at]!.id)) at--;
  let found = at < 0 ? '' : path[at]!.id;
  const { parents } = current.resolve();
  for (let i = at + 1; i < path.length; i++) {
    const child = current.foldersList.find((f) => f.name === path[i]!.name && parents.get(f.id) === found);
    if (!child) return { found, missing: path.slice(i).map((f) => f.name) };
    found = child.id;
  }
  return { found, missing: [] };
}

function ensureFolder(current: Vault, version: Vault, folderId: string): string {
  const { found, missing } = locate(current, version, folderId);
  let parent = found;
  for (const name of missing) {
    // Не создать (глубже 8 уровней, имя из чужого клиента) — запись важнее папки: кладём в ближайшую существующую.
    try { parent = current.addFolder(name, parent).id; }
    catch (e) { if (e instanceof RangeError) break; throw e; }
  }
  return parent;
}
