import { createContext } from 'react';
import type { Look } from './settings';

/** Theme and colours switch for the native menu of the desktop shell (the page header with the switcher is hidden there). */
export const ThemeContext = createContext<(Look & { setLook: (l: Partial<Look>) => void }) | null>(null);
