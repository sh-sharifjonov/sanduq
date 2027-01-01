import type { MouseEvent } from 'react';
import { Icon } from './Icon';

export const CLEAR_SEARCH = 'Очистить поле поиска';

/** Крестик в поле поиска (соседний `input`): свой вместо браузерного — тот есть не везде и виден только при наведении. */
export function ClearSearch({ value, onClear }: { value: string; onClear: () => void }) {
  if (value === '') return null;
  const clear = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.parentElement?.querySelector('input')?.focus();   // до очистки: кнопка сейчас исчезнет
    onClear();
  };
  return <button type="button" className="search-clear" aria-label={CLEAR_SEARCH} onClick={clear}><Icon name="close" size={15} /></button>;
}
