// Lock in one tab locks the others of this origin (UI.md §5.4). The message carries nothing: no vault data, no reason.
export const LOCK_CHANNEL = 'sanduq-lock';

export interface CrossTabLock {
  /** Tell the other tabs that this one locked. */
  post(): void;
  close(): void;
}

/** `onRemoteLock` runs when another tab locks. Without BroadcastChannel (old browsers) the tabs lock independently. */
export function openCrossTabLock(onRemoteLock: () => void): CrossTabLock {
  if (typeof BroadcastChannel === 'undefined') return { post: () => undefined, close: () => undefined };
  const ch = new BroadcastChannel(LOCK_CHANNEL);
  ch.onmessage = () => onRemoteLock();
  return {
    post: () => { try { ch.postMessage('lock'); } catch { /* channel already closed */ } },
    close: () => ch.close(),
  };
}
