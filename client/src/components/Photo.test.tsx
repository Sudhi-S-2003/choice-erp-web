// A trip's photo is read from the API with the session, never asked of the web's own address (a broken picture, 26 Dec 2026).
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureClient } from '../api/client';
import { getPhoto, storedPhoto } from '../api/photos';
import { setConfigForTests } from '../config';
import { Photo } from './Photo';

const KEPT = '/logistics/photos/0193f6e2-0001/pod-ORD-2026-0005-ab.jpeg';

afterEach(() => vi.unstubAllGlobals());

describe('a trip photo', () => {
  it('knows a kept photo from an address the browser shows by itself', () => {
    expect(storedPhoto(KEPT)).toEqual({ tripId: '0193f6e2-0001', file: 'pod-ORD-2026-0005-ab.jpeg' });
    for (const src of ['', 'https://photos.example.com/a.jpg', 'data:image/png;base64,AAA', '/logistics/photos/one', '/logistics/photos/a/b/c']) expect(storedPhoto(src), src).toBeNull();
  });

  it('reads it from the API', async () => {
    setConfigForTests({ apiBaseUrl: '/api' });
    configureClient({ activeCompany: () => 'FS' });
    const fetched = vi.fn(async () => new Response(new Blob(['x'], { type: 'image/jpeg' })));
    vi.stubGlobal('fetch', fetched);
    expect((await getPhoto(storedPhoto(KEPT)!)).size).toBe(1);
    expect(new URL(String((fetched.mock.calls[0] as unknown[])[0]), 'http://web.test').pathname).toBe(`/api${KEPT}`);
  });

  it('never puts the kept path in an <img>; shows a phone photo at once; says so when there is none', () => {
    const draw = (src: string) => renderToStaticMarkup(<Photo src={src} alt="Proof of delivery" className="h-32 w-full" />);
    expect(draw(KEPT)).not.toContain('<img');
    expect(draw(KEPT)).toContain('Proof of delivery: loading');
    expect(draw('data:image/png;base64,AAA')).toContain('<img src="data:image/png;base64,AAA"');
    expect(draw('')).toContain('the photo could not load');
  });
});
