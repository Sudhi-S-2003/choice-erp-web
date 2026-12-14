// Whose read is it: the page's, or the frame's around it (the menu's and tabs' counts, the bell, "waiting for you")? The same
// hook serves both (a page's "12 waiting" tile and the menu's badge can be one query), so the place decides, not the name: the
// frame is wrapped in FrameReads and each page inside it in PageReads. Refresh (./useScreenRefresh.ts) reads only the page's.
// A page drawn outside any frame is a page. A hook the frame uses passes `meta: useReadMeta()` to its query; no other needs it.
import type { Query } from '@tanstack/react-query';
import { createContext, useContext, type ReactNode } from 'react';

const InFrame = createContext(false);
const FRAME = { frame: true } as const;

export const FrameReads = ({ children }: { children: ReactNode }) => <InFrame.Provider value={true}>{children}</InFrame.Provider>;
export const PageReads = ({ children }: { children: ReactNode }) => <InFrame.Provider value={false}>{children}</InFrame.Provider>;

/** The `meta` of a read whose hook the frame uses too. */
export const useReadMeta = () => (useContext(InFrame) ? FRAME : undefined);

/** Whether a page on screen shows this query, whoever else does. `meta` is each component's own, so it is read per component. */
export const shownByPage = (q: Query) => q.observers.some((o) => o.options.enabled !== false && !o.options.meta?.frame);
