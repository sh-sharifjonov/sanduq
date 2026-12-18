import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { autostartFile, desktopEntry } from '../src/autostart';

describe('Linux start at login (XDG autostart entry)', () => {
  it('lives in $XDG_CONFIG_HOME/autostart, ~/.config by default', () => {
    expect(autostartFile({}, '/home/u')).toBe(join('/home/u', '.config', 'autostart', 'sanduq.desktop'));
    expect(autostartFile({ XDG_CONFIG_HOME: '/cfg' }, '/home/u')).toBe(join('/cfg', 'autostart', 'sanduq.desktop'));
  });
  it('quotes the executable so spaces and shell characters stay one argument', () => {
    const e = desktopEntry('/opt/My Apps/$x/sanduq');
    expect(e).toContain('[Desktop Entry]\nType=Application\nName=Sanduq\n');
    expect(e).toContain('Exec="/opt/My Apps/\\$x/sanduq"\n');
  });
});
