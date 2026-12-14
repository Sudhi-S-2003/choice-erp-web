// The menu and a page can use the same hook: where it is drawn says whose read it is.
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { FrameReads, PageReads, useReadMeta } from './readScope';

const Who = () => <>{useReadMeta()?.frame ? 'frame ' : 'page '}</>;

it('a read is the frame’s in the frame, and the page’s in a page inside it or with no frame', () => {
  expect(renderToStaticMarkup(<><Who /><FrameReads><Who /><PageReads><Who /></PageReads></FrameReads></>)).toBe('page frame page ');
});
