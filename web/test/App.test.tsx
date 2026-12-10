import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App';

describe('App shell', () => {
  it('renders the brand and the empty "open vault" state', () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain('Sanduq');
    expect(html).toContain('Открыть хранилище');
    expect(html).toContain('aria-checked="true"');
    expect(html).not.toMatch(/\sstyle=/); // style-src 'self' — no inline style attributes
  });
});
