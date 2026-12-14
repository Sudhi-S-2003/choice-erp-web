// A link from a screen to the guide that explains it (contract section 11 F). One component, so every such link looks and reads
// the same, and a test (GuideLink.test.ts) checks every guide address written in the code is one the service's seed creates,
// so a screen never links to a guide a fresh install does not have. A guide taken down shows "This guide is not available".
//
// 29 Nov 2026 (owner's review): the post opened with no way back to the screen it was opened from. The link now carries
// where it came from (the full address, and the page's name from the tab title), and the reader offers "Back to <page>" at
// its top and foot. Same tab on purpose: a new tab scatters windows on a phone and is easily missed; Back works as well.
import { BookOpen } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { APP_NAME } from '../lib/pageTitle';
import { cx } from './ui';

/** The guides the support service's seed publishes (contract section 4). Add a slug here only with its seed. */
export const SEEDED_GUIDE_SLUGS = ['tally-external-apps', 'tally-connector-setup'] as const;
export type SeededGuideSlug = (typeof SEEDED_GUIDE_SLUGS)[number];

/** Where a guide was opened from, in the navigation's state. */
export interface GuideFrom {
  to: string;
  label: string;
}

/** The page's own name from the tab title ("Rules & settings · Choice ERP"), or a plain fallback. */
export const pageNameOf = (title: string) => {
  const name = title.split(' · ')[0]?.trim();
  return name && name !== APP_NAME ? name : 'the previous screen';
};

/** A navigation state's "came from", when it is one. */
export function guideFromOf(state: unknown): GuideFrom | null {
  const from = (state as { from?: Partial<GuideFrom> } | null)?.from;
  return from && typeof from.to === 'string' && from.to.startsWith('/') && typeof from.label === 'string' ? { to: from.to, label: from.label } : null;
}

export function GuideLink({ slug, children, className }: { slug: SeededGuideSlug; children: ReactNode; className?: string }) {
  const { pathname, search, hash } = useLocation();
  // Read when the link is pressed, so the page's title is the one on screen then
  const from = (): GuideFrom => ({ to: `${pathname}${search}${hash}`, label: pageNameOf(typeof document === 'undefined' ? '' : document.title) });
  return (
    <Link
      to={`/blogs/${slug}`}
      state={{ from: from() }}
      className={cx(
        'inline-flex min-h-[32px] items-center gap-1.5 rounded text-sm font-medium text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[44px]',
        className,
      )}
    >
      <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" /> {children}
    </Link>
  );
}
