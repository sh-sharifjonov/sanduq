// Автоблокировка по AppState (SECURITY.md §4): ушли в фон дольше таймаута — блокируем.
// Экран погас ⇒ приложение в фоне, это покрыто тем же правилом. 0 = блокировать сразу при уходе в фон.
// Таймеры в фоне ОС не гарантирует, поэтому сравниваем время при возврате (и сразу при таймауте 0).

export interface AutolockAppState {
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
}

export interface AutolockDeps {
  appState: AutolockAppState;
  now: () => number;
  /** Таймаут в секундах — читается в момент ухода в фон (настройка могла измениться). */
  getTimeoutSeconds: () => number;
  isUnlocked: () => boolean;
  lock: () => void;
}

export interface Autolock {
  start(): void;
  stop(): void;
  /** Проверить срок сейчас: экран, который может показаться раньше события `active` (автозаполнение, ADR 0014). */
  check(): void;
}

export function createAutolock(deps: AutolockDeps): Autolock {
  let sub: { remove(): void } | null = null;
  let backgroundAt: number | null = null;
  let timeoutMs = 0;

  const check = () => {
    if (backgroundAt === null || !deps.isUnlocked()) return;
    const elapsed = deps.now() - backgroundAt;
    // elapsed < 0 — часы переведены назад: считаем, что время вышло.
    if (elapsed < 0 || elapsed >= timeoutMs) deps.lock();
  };

  const onChange = (state: string) => {
    if (state === 'background') {
      if (backgroundAt !== null) return;
      if (!deps.isUnlocked()) return;
      timeoutMs = Math.max(0, deps.getTimeoutSeconds()) * 1000;
      if (timeoutMs === 0) { deps.lock(); return; }
      backgroundAt = deps.now();
    } else if (state === 'active') {
      check();
      backgroundAt = null;
    }
    // 'inactive' (iOS: шторка, переключатель) — не уход в фон.
  };

  return {
    start() { if (!sub) sub = deps.appState.addEventListener('change', onChange); },
    stop() { sub?.remove(); sub = null; backgroundAt = null; },
    check,
  };
}
