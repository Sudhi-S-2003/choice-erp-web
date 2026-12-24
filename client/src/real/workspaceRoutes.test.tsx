// The menu stays in place while the page changes only because every desktop page is a child of the same DesktopFrame route
// (23 Dec 2026, owner: the sidebar was built again on each click from one desk into another).
import { createRoutesFromElements, matchRoutes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DESKS } from '../auth/desks';
import { DesktopFrame } from '../layouts/DesktopFrame';
import { everyMenuGroup, PHONE_NAV } from '../layouts/deskNav';
import { SCREENS } from './screens';
import { workspaceRoutes } from './workspaceRoutes';

const routes = createRoutesFromElements(workspaceRoutes());
const isFrame = (element: unknown) => (element as { type?: unknown } | null)?.type === DesktopFrame;
/** The frame routes around an address, and whether a page of its own answers it. */
const around = (path: string) => {
  const matches = matchRoutes(routes, path) ?? [];
  return { frames: matches.filter((m) => isFrame(m.route.element)).map((m) => m.route), page: matches.length > 0 && matches[matches.length - 1].route.path !== '*' };
};

describe('one frame around every desktop page', () => {
  it('is the same route for the four desks, the main screens and every page of the menu', () => {
    const frame = routes.filter((r) => isFrame(r.element));
    expect(frame).toHaveLength(1);
    const pages = new Set([...everyMenuGroup().flatMap((g) => g.items.map((i) => i.to)), ...SCREENS.map((s) => s.route), ...DESKS.filter((d) => !d.phone).map((d) => d.entry)]);
    for (const path of pages) {
      const { frames, page } = around(path);
      expect([path, page, frames.length]).toEqual([path, true, 1]);
      expect(frames[0]).toBe(frame[0]);
    }
  });

  it('leaves the phone desks their own full-screen layout', () => {
    for (const pages of Object.values(PHONE_NAV)) for (const p of pages) expect([p.to, around(p.to)]).toEqual([p.to, { frames: [], page: true }]);
  });
});
