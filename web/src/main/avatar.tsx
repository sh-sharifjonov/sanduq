import type { CSSProperties } from 'react';

// Initial-avatar colours of the design (white letter on each); stable per entry id.
const AVATARS = ['#334155', '#C2410C', '#7C3AED', '#6D28D9', '#BE185D', '#2563EB', '#1D4ED8', '#0369A1', '#0F766E', '#A16207', '#B45309', '#475569'];
const avatarColor = (id: string): string => AVATARS[[...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % AVATARS.length]!;

/** Entry tile: the site icon saved in the vault (ADR 0010, already checked by core), otherwise the first letter. */
export const Avatar = ({ className, id, title, icon }: { className: string; id: string; title: string; icon?: string }) => (icon
  ? <span className={`${className} has-icon`} aria-hidden="true"><img src={`data:image/png;base64,${icon}`} alt="" /></span>
  : <span className={className} aria-hidden="true" style={{ '--av': avatarColor(id) } as CSSProperties}>{([...title][0] ?? '?').toUpperCase()}</span>);
