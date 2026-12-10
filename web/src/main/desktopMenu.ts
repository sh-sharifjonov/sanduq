// Bridge to the native Electron menu (UI.md 5.12). The same MenuDef list feeds the page MenuBar and the native menu;
// only ids, labels and booleans cross to the shell, never entry data.
import { useEffect, useRef } from 'react';
import type { MenuDef } from './MenuBar';

export interface DesktopMenuBridge {
  setState(state: NativeMenuState): void;
  onCommand(cb: (id: string) => void): () => void;
}
declare global {
  interface Window { sanduqDesktop?: { menu?: DesktopMenuBridge } }
}
export type NativeMenuState = {
  label: string;
  items: { id: string; label: string; enabled: boolean; checked?: boolean; accel?: string; accelLabel?: string; sep?: boolean }[];
}[];

export const desktopMenu = (): DesktopMenuBridge | undefined => window.sanduqDesktop?.menu;

/** Menu list -> IPC state. `locked`: everything disabled except Exit and Help (UI.md 5.12). */
export function toNativeState(menus: MenuDef[], helpLabel: string, locked = false): NativeMenuState {
  return menus.map((m) => ({
    label: m.label,
    items: m.items.filter((i) => i.id).map((i) => ({
      id: i.id!,
      label: i.label,
      enabled: !i.disabled && (!locked || i.id === 'exit' || m.label === helpLabel),
      ...(i.checked !== undefined && { checked: i.checked }),
      ...(i.accel && { accel: i.accel }),
      ...(i.accelLabel && { accelLabel: i.accelLabel }),
      ...(i.sep && { sep: true }),
    })),
  }));
}

/** True when the native menu owns the menu bar. Sends state on change; runs commands by id; locks the menu on unmount. */
export function useDesktopMenu(menus: MenuDef[], helpLabel: string): boolean {
  const bridge = desktopMenu();
  const latest = useRef(menus);
  latest.current = menus;
  const json = bridge ? JSON.stringify(toNativeState(menus, helpLabel)) : '';
  useEffect(() => { if (bridge) bridge.setState(JSON.parse(json) as NativeMenuState); }, [bridge, json]);
  useEffect(() => {
    if (!bridge) return;
    const off = bridge.onCommand((id) => {
      const item = latest.current.flatMap((m) => m.items).find((i) => i.id === id);
      if (item && !item.disabled) item.onSelect();
    });
    return () => {
      off();
      bridge.setState(toNativeState(latest.current, helpLabel, true));
    };
  }, [bridge, helpLabel]);
  return bridge !== undefined;
}
