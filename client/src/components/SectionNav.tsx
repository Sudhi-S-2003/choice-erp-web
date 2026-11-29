// The sections of one area under its page header (Rules & settings, E-mail): links, one marked as the page.
//
// 29 Nov 2026 (owner's review): Rules & settings drew its eleven sections as wrapping bordered buttons, half of a phone's
// first screen, two or three rows on desktop depending on each page's width (the same menu reflowed from page to page),
// and looking like the filter chips under it; the e-mail area hid sections past the edge in a row with no scrollbar. Now:
//  - from 640 px, one row of tabs (an underline marks the page: navigation, not a filter), never wrapping: what does not fit
//    goes under "More", the open section always stays in view (layouts/fitTabs.ts, as the desk strip);
//  - below 640 px with more than three sections, one picker (the phone's own list) naming the section shown.
// Both are drawn and CSS shows one. The section shown is the longest match of the address, segment by segment, so
// /admin/settings/tally marks Tally sync alone and a detail page (/admin/email/templates/x) marks its section.
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { memo, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { fitTabs } from '../layouts/fitTabs';
import { Menu } from './Menu';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export interface Section {
  to: string;
  label: string;
  icon?: LucideIcon;
}

/**
 * The section the page belongs to; null if none.
 * - Sections that are pages (`/admin/settings/tally`): the longest `to` that is the path or a parent of it, segment by segment.
 * - Sections that are parts of one page in its query (`/admin/settings/tally?part=jobs`): the one whose query values all
 *   match the address's; with none matching, the one with no query (the page's first part).
 */
export function activeSection(pathname: string, sections: readonly Pick<Section, 'to'>[], search = ''): string | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  const here = new URLSearchParams(search);
  const parts = sections.map((s) => {
    const [p, q = ''] = s.to.split('?');
    return { to: s.to, base: p.replace(/\/+$/, '') || '/', query: new URLSearchParams(q) };
  });
  // Parts of this page in the query
  const onPage = parts.filter((p) => p.base === path && [...p.query.keys()].length > 0);
  if (onPage.length > 0) {
    // The most specific match wins: parts that share keys (tab=CUSTOMER&customer=x, then &part=y) leave the one with fewer
    // keys as the default only when no fuller one matches
    const hits = onPage.filter((p) => [...p.query.entries()].every(([k, v]) => here.get(k) === v));
    const hit = hits.sort((a, b) => [...b.query.keys()].length - [...a.query.keys()].length)[0];
    return hit?.to ?? parts.find((p) => p.base === path && [...p.query.keys()].length === 0)?.to ?? null;
  }
  let best: (typeof parts)[number] | null = null;
  for (const p of parts) {
    if ((path === p.base || path.startsWith(`${p.base}/`)) && (!best || p.base.length > best.base.length)) best = p;
  }
  return best?.to ?? null;
}

/** Below 640 px a list longer than this becomes a picker. */
export const PICKER_ABOVE = 3;

const PRIMARY_TAB =
  '-mb-px flex min-h-[44px] shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[48px]';

/** A second row of tabs under another (Tally sync's parts under Rules & settings): smaller, with no line across, so it reads as
 * belonging to the tab above it rather than as a second menu of the same rank (29 Nov 2026). */
const SUB_TAB =
  '-mb-px flex min-h-[36px] shrink-0 items-center whitespace-nowrap border-b-2 px-2.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[48px]';

export const SectionNav = memo(function SectionNav({ label, sections, className, level = 'primary' }: { label: string; sections: readonly Section[]; className?: string; level?: 'primary' | 'secondary' }) {
  const TAB = level === 'secondary' ? SUB_TAB : PRIMARY_TAB;
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const pickerId = useId();
  const active = activeSection(pathname, sections, search);
  const activeAt = sections.findIndex((s) => s.to === active);

  // Which tabs fit the row: measured from an invisible copy of every tab and the More button, again on every resize
  const row = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<number[] | null>(null);
  const shape = sections.map((s) => `${s.to}:${s.label}`).join('|');
  useLayoutEffect(() => {
    const el = row.current;
    const r = ruler.current;
    if (!el || !r || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const kids = [...r.children] as HTMLElement[];
      const more = kids.pop();
      const next = fitTabs(kids.map((k) => k.offsetWidth), el.clientWidth, more?.offsetWidth ?? 0, activeAt, 0);
      setShown((prev) => (prev && prev.length === next.length && prev.every((v, n) => v === next[n]) ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shape, activeAt]);

  if (sections.length < 2) return null;
  const picker = sections.length > PICKER_ABOVE;
  const visible = new Set(shown ?? sections.map((_, n) => n));
  const hidden = sections.filter((_, n) => !visible.has(n));

  return (
    // `className` replaces the default space under the row (an area that sets its own spacing passes '')
    <nav aria-label={label} className={className ?? 'mb-5'}>
      {picker && (
        <div className="sm:hidden">
          <label htmlFor={pickerId} className="sr-only">
            {label}: section
          </label>
          <select
            id={pickerId}
            value={active ?? ''}
            onChange={(e) => navigate(e.target.value)}
            // `.input` is the field look; pr-9 leaves the chevron its room
            className="input min-h-[44px] pr-9 font-medium text-slate-900"
          >
            {!active && <option value="">Choose a section…</option>}
            {sections.map((s) => (
              <option key={s.to} value={s.to}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <div ref={row} className={cx('relative flex min-w-0 items-end', level === 'primary' && 'border-b border-slate-200', picker && 'max-sm:hidden')}>
        {/* The ruler: every tab and the More button, invisible, for their widths. Held in a clipped box of no height: on its own it
            reached past the window and widened the page by 809 px at 768 px (29 Nov 2026, found by the tablet sweep); the row
            itself is not clipped, so the More menu still opens below it */}
        <div aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden">
          <div ref={ruler} className="flex w-max">
            {sections.map((s) => (
              <span key={s.to} className={cx(TAB, 'border-transparent')}>
                {s.label}
              </span>
            ))}
            <span className={cx(TAB, 'gap-1 border-transparent')}>
              More <ChevronDown className="h-4 w-4" />
            </span>
          </div>
        </div>
        <ul className="flex min-w-0">
          {sections.map((s, n) => {
            if (!visible.has(n)) return null;
            const on = s.to === active;
            return (
              <li key={s.to} className="flex">
                <Link
                  to={s.to}
                  aria-current={on ? 'page' : undefined}
                  className={cx(TAB, on ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900')}
                >
                  {s.label}
                </Link>
              </li>
            );
          })}
        </ul>
        {hidden.length > 0 && (
          <Menu
            label={
              <span className="inline-flex items-center gap-1">
                More <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </span>
            }
            ariaLabel={`More ${label} sections`}
            align="end"
            buttonClassName={cx(TAB, 'gap-1 border-transparent text-slate-600 hover:text-slate-900')}
            items={hidden.map((s) => ({ key: s.to, label: s.label, text: s.label, icon: s.icon ? <s.icon className="h-4 w-4" /> : undefined, onSelect: () => navigate(s.to) }))}
          />
        )}
      </div>
    </nav>
  );
});
