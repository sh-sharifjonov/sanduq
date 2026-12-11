// Initial-avatar colours of the design (white letter on each); stable per entry id.
const AVATARS = ['#334155', '#C2410C', '#7C3AED', '#6D28D9', '#BE185D', '#2563EB', '#1D4ED8', '#0369A1', '#0F766E', '#A16207', '#B45309', '#475569'];
export const avatarColor = (id: string): string => AVATARS[[...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % AVATARS.length]!;
