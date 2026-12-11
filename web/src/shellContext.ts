import { createContext } from 'react';
import type { Theme } from './settings';

/** Theme switch for the native menu of the desktop shell (the page header with the switcher is hidden there). */
export const ThemeContext = createContext<{ theme: Theme; setTheme: (t: Theme) => void } | null>(null);
