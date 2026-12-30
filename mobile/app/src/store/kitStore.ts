// Только что выпущенный код восстановления на пути к экрану «Аварийный набор». Только в памяти: не в URL маршрута
// (параметры попадают в состояние навигации), не в persist; экран затирает его при выходе (ADR 0008 §2).
import { create } from 'zustand';

interface KitState {
  code: string | null;
  /** Куда уйти после подтверждения: назад (Настройки) или в хранилище (создание, восстановление). */
  then: 'back' | 'vault';
  show(code: string, then: 'back' | 'vault'): void;
  clear(): void;
}

export const useKit = create<KitState>((set) => ({
  code: null,
  then: 'back',
  show: (code, then) => set({ code, then }),
  clear: () => set({ code: null }),
}));
