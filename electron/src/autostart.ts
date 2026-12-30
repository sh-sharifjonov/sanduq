// Start at login on Linux: Electron's login items cover only Windows and macOS, so an XDG autostart entry.
import { join } from 'node:path';

export function autostartFile(env: Record<string, string | undefined>, home: string): string {
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'autostart', 'sanduq.desktop');
}

/** Exec= is quoted per the Desktop Entry spec: `"`, `` ` ``, `$` and `\` escaped inside double quotes. */
export function desktopEntry(exec: string): string {
  const quoted = `"${exec.replace(/["`$\\]/g, (c) => `\\${c}`)}"`;
  return `[Desktop Entry]\nType=Application\nName=Sanduq\nExec=${quoted}\nX-GNOME-Autostart-enabled=true\n`;
}
