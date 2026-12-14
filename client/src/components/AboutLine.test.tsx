// The about line (13 Dec 2026): the copyright with this year and the version, the same on every page, plain text.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../lib/appVersion';
import { AboutLine, aboutText } from './AboutLine';

describe('AboutLine', () => {
  it('names the year it is given and the version of the app that runs', () => {
    expect(aboutText('2027')).toBe(`© 2027 Choice ERP · Version ${APP_VERSION}`);
  });

  it('is a plain small paragraph with this year, not a heading and not a Tab stop', () => {
    const html = renderToStaticMarkup(<AboutLine className="mt-2" />);
    expect(html).toMatch(/^<p class="text-xs text-slate-500 mt-2">© 20\d\d Choice ERP · Version /);
    expect(html).not.toMatch(/<h\d|tabindex|role=/);
  });
});
