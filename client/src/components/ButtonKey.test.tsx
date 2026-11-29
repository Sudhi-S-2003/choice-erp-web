// The key inside a filled button: the same white <kbd> every screen wrote out by hand (27 Nov 2026).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ButtonKey } from './ButtonKey';
import { Button } from './ui';

describe('ButtonKey', () => {
  it('is the white key, with its text', () => {
    expect(renderToStaticMarkup(<ButtonKey>Ctrl+A</ButtonKey>)).toBe('<kbd class="kbd ml-1 bg-white/15 text-white ring-white/30">Ctrl+A</kbd>');
  });

  it('sits after the label inside the button, and a busy button with its own words drops it with the label', () => {
    const html = renderToStaticMarkup(
      <Button>
        Save <ButtonKey>Ctrl+A</ButtonKey>
      </Button>,
    );
    expect(html).toContain('Save <kbd class="kbd ml-1 bg-white/15 text-white ring-white/30">Ctrl+A</kbd></button>');
    const busy = renderToStaticMarkup(
      <Button busy busyLabel="Saving…">
        Save <ButtonKey>Ctrl+A</ButtonKey>
      </Button>,
    );
    expect(busy).toContain('Saving…');
    expect(busy).not.toContain('<kbd');
  });
});
