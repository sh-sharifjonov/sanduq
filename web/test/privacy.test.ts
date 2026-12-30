import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The privacy policy is the page Google's OAuth brand verification links to (docs/GOOGLE_SETUP.md §2a).
const html = readFileSync(new URL('../public/privacy.html', import.meta.url), 'utf8');

describe('public/privacy.html', () => {
  it('names the only scope, the Limited Use statement and both languages', () => {
    expect(html).toContain('https://www.googleapis.com/auth/drive.file');
    expect(html).toContain('including the Limited Use requirements');
    expect(html).toContain('Политика конфиденциальности Sanduq');
    expect(html).toContain('Sanduq Privacy Policy');
  });
  it('says in both languages what site icons send to Google (ADR 0010)', () => {
    expect(html.match(/<code>t0\.gstatic\.com<\/code>/g)).toHaveLength(4);
  });
  it('passes the site CSP: no inline script or style, no third-party resources', () => {
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<style/i);
    expect(html).not.toMatch(/\sstyle=/i);
    expect(html).not.toMatch(/<(link|img)[^>]+(href|src)="https?:/i);
  });
});
