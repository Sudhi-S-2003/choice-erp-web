// The one safe renderer: every block type, links only where they may go, text never as HTML, the headings list, the picture's
// kept space.
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { ArticleBlock } from '../api/blogs';
import { ArticleBody, imageBox } from './ArticleBody';

const draw = (blocks: ArticleBlock[], toc = false) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ArticleBody blocks={blocks} toc={toc} />
    </MemoryRouter>,
  );

describe('ArticleBody', () => {
  it('draws every block type', () => {
    const html = draw([
      { type: 'heading', level: 2, text: 'Install' },
      { type: 'paragraph', text: 'Run **this**.' },
      { type: 'list', ordered: true, items: ['one', 'two'] },
      { type: 'callout', tone: 'warning', title: 'Careful', text: 'Never delete `dataDir`.' },
      { type: 'code', language: 'PowerShell', text: 'connector --code -' },
      { type: 'table', header: ['Value', 'Secret'], rows: [['Id', 'No']] },
      { type: 'image', imageId: 'img1', alt: 'The External apps screen', width: 800, height: 400 },
      { type: 'divider' },
    ]);
    expect(html).toContain('<h2 id="install"');
    expect(html).toContain('<strong');
    expect(html).toContain('<ol');
    expect(html).toContain('role="note"');
    expect(html).toContain('aria-label="Warning: Careful"');
    expect(html).toContain('connector --code -');
    expect(html).toContain('<table');
    expect(html).toContain('aspect-ratio:800 / 400');
    expect(html).toContain('<hr');
  });

  it('sends in-app links through the router, opens https in a new tab, and shows anything else as text', () => {
    const html = draw([{ type: 'paragraph', text: '[apps](/admin/settings/external-apps) [docs](https://example.org) [bad](javascript:alert(1))' }]);
    expect(html).toContain('href="/admin/settings/external-apps"');
    expect(html).toMatch(/href="https:\/\/example.org" target="_blank" rel="noopener noreferrer"/);
    expect(html).not.toContain('javascript:');
    expect(html).toContain('bad');
  });

  it('never writes HTML from the text', () => {
    const html = draw([{ type: 'paragraph', text: '<img src=x onerror=alert(1)>' }]);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
  });

  it('lists the headings "On this page" from two headings', () => {
    expect(draw([{ type: 'heading', level: 2, text: 'A' }], true)).not.toContain('On this page');
    const html = draw([{ type: 'heading', level: 2, text: 'A' }, { type: 'heading', level: 3, text: 'B' }], true);
    expect(html).toContain('aria-label="On this page"');
    expect(html).toContain('href="#b"');
  });

  it('keeps a picture its own shape, at most its width', () => {
    expect(imageBox(1600, 900)).toEqual({ aspectRatio: '1600 / 900', maxWidth: '1600px' });
    expect(imageBox(null, null)).toEqual({ aspectRatio: '16 / 9', maxWidth: '100%' });
  });
});
