// A guide's body, drawn from its blocks (web 0.1.0; choice-doc plans/0.1.0/SUPPORT-SERVICE-CONTRACT.md sections 2, 10, 11):
// the one renderer for the reader (/blogs/:slug) and the editor's live preview. Safe by construction: every block and inline
// mark becomes a React element with its text as text, never dangerouslySetInnerHTML; a link goes only to a path inside the app
// (the router's Link) or an https address (a new tab, rel="noopener noreferrer", its address printed after it on paper); any
// other target shows as plain words (lib/articleInline.ts). A block type this app does not know never reaches here
// (api/blogs.ts BodySchema drops it). One guide is never virtualised: Ctrl+F, heading links, printing and screen readers need
// the whole text in the page (its size is capped by the service).
//
// Look: the theme's type (Plus Jakarta Sans headings, Inter body, JetBrains Mono code), about 70 characters a line, callouts
// in the status colours, tables in TableScroll (sideways on a phone), headings with a "copy link" button, code with "Copy",
// screenshots that load when near the screen (with their space kept) and open large in the app's Dialog. With `toc`, "On this
// page" beside the text from 1024 px when the guide has two headings or more, and a menu above it on smaller screens.
//
// Renders: the body is memoized on its blocks; each block on its own object and anchor, so in the editor a keystroke in one
// block redraws only that block's preview (the editor keeps the other blocks' objects as they were).
import { Check, Copy, ExternalLink, ImageOff, Info, Link2, ListTree, OctagonAlert, TriangleAlert } from 'lucide-react';
import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { getImageBlob, type ArticleBlock, type CalloutTone } from '../api/blogs';
import { headingAnchors, tableOfContents } from '../domain/guides';
import { inlineText, parseInline, type Inline } from '../lib/articleInline';
import { localImageUrl } from '../lib/guideImages';
import { Dialog } from './Dialog';
import { Disclosure } from './Disclosure';
import { Table, TBody, TD, TH, THead, TR } from './Table';
import { TableScroll } from './TableScroll';
import { cx } from './ui';

/** A block as the editor holds it (with its own id, the list key); the reader's blocks have none. */
export type RenderBlock = ArticleBlock & { id?: string };

export interface ArticleBodyProps {
  blocks: readonly RenderBlock[];
  /** "On this page" (beside the text from 1024 px, a menu above it on smaller screens): the reader; not the editor's preview. */
  toc?: boolean;
  /** Put before every anchor id, so a preview and a page never share one. */
  anchorPrefix?: string;
  /** Pictures from the public route (a reader without a session). */
  publicImages?: boolean;
  /** Each block's anchor when the service gave them (a section's sub-headings, contract section 14); else worked out here. */
  anchors?: readonly (string | null)[];
  className?: string;
}

export const ArticleBody = memo(function ArticleBody({ blocks, toc = false, anchorPrefix = '', publicImages = false, anchors: given, className }: ArticleBodyProps) {
  const worked = useMemo(() => (given ? null : headingAnchors(blocks, anchorPrefix)), [given, blocks, anchorPrefix]);
  const anchors = given ?? worked!;
  const contents = useMemo(() => (toc ? tableOfContents(blocks, anchors) : []), [toc, blocks, anchors]);
  const withToc = contents.length >= 2;
  return (
    <div className={cx(withToc && 'lg:grid lg:grid-cols-[minmax(0,70ch)_14rem] lg:items-start lg:gap-10 xl:gap-12', className)}>
      {withToc && (
        <div className="no-print mb-6 lg:hidden">
          <Disclosure
            summary={
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800">
                <ListTree className="h-4 w-4" aria-hidden="true" /> On this page
              </span>
            }
            className="rounded-2xl bg-white ring-1 ring-slate-200"
            panelClassName="px-4 pb-3"
          >
            <HeadingsList items={contents} />
          </Disclosure>
        </div>
      )}
      <div className="min-w-0 max-w-[70ch] font-sans text-slate-700" data-article-body>
        {blocks.map((b, i) => (
          <Block key={b.id ?? i} block={b} anchor={anchors[i]} publicImages={publicImages} />
        ))}
      </div>
      {withToc && (
        <nav aria-label="On this page" className="no-print hidden lg:sticky lg:top-[calc(var(--app-top,56px)+1.5rem)] lg:block">
          <p className="text-label-md font-semibold uppercase text-slate-500">On this page</p>
          <HeadingsList items={contents} />
        </nav>
      )}
    </div>
  );
});

/** The headings as links to their anchors (sub-sections indented). */
export function HeadingsList({ items }: { items: readonly { id: string; text: string; level: 2 | 3 }[] }) {
  return (
    <ul className="mt-2 space-y-1 border-l border-slate-200 text-sm">
      {items.map((h) => (
        <li key={h.id}>
          <a
            href={`#${h.id}`}
            className={cx(
              '-ml-px block border-l border-transparent py-1 text-slate-600 hover:border-brand-400 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:py-2.5',
              h.level === 3 ? 'pl-6' : 'pl-3',
            )}
          >
            {h.text}
          </a>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- inline marks

const LINK = 'rounded-sm font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 hover:decoration-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';

function Inlines({ tokens }: { tokens: readonly Inline[] }) {
  return (
    <>
      {tokens.map((t, i) => (
        <Fragment key={i}>{inlineNode(t)}</Fragment>
      ))}
    </>
  );
}

function inlineNode(t: Inline): ReactNode {
  switch (t.kind) {
    case 'text':
      return t.text;
    case 'bold':
      return (
        <strong className="font-semibold text-slate-900">
          <Inlines tokens={t.children} />
        </strong>
      );
    case 'code':
      return <code className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[0.875em] text-slate-800 [overflow-wrap:anywhere]">{t.text}</code>;
    case 'link':
      return t.external ? (
        <a href={t.href} target="_blank" rel="noopener noreferrer" className={LINK} data-external>
          {t.text}
          <ExternalLink className="no-print ml-0.5 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        <Link to={t.href} className={LINK}>
          {t.text}
        </Link>
      );
  }
}

/** One line of text with its marks. */
export function InlineText({ text }: { text: string }) {
  const tokens = useMemo(() => parseInline(text), [text]);
  return <Inlines tokens={tokens} />;
}

// ---------------------------------------------------------------- copying (links and code), said to screen readers

/** Copies `text`; `done` is true for a moment after, for the button's words and its live announcement. */
function useCopy(): [boolean, (text: string) => void] {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(false), 1500);
    return () => window.clearTimeout(t);
  }, [done]);
  const copy = (text: string) => void navigator.clipboard?.writeText(text).then(() => setDone(true), () => undefined);
  return [done, copy];
}

function CopyLink({ anchor, words }: { anchor: string; words: string }) {
  const [done, copy] = useCopy();
  return (
    <button
      type="button"
      onClick={() => copy(`${window.location.origin}${window.location.pathname}#${anchor}`)}
      className="no-print ml-2 inline-flex h-7 w-7 items-center justify-center rounded-lg align-middle text-slate-400 opacity-0 hover:bg-slate-100 hover:text-brand-700 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 group-hover:opacity-100 [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10 [@media(pointer:coarse)]:opacity-100"
      aria-label={`Copy the link to this section: ${words}`}
    >
      {done ? <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
      <span className="sr-only" aria-live="polite">
        {done ? 'Link copied' : ''}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- blocks

const CALLOUT: Record<CalloutTone, { label: string; Icon: typeof Info; box: string; icon: string }> = {
  info: { label: 'Note', Icon: Info, box: 'bg-blue-50 text-blue-950 ring-blue-200', icon: 'text-blue-600' },
  warning: { label: 'Warning', Icon: TriangleAlert, box: 'bg-amber-50 text-amber-950 ring-amber-200', icon: 'text-amber-600' },
  danger: { label: 'Danger', Icon: OctagonAlert, box: 'bg-rose-50 text-rose-950 ring-rose-200', icon: 'text-rose-600' },
};

const PROSE = 'text-body-lg leading-7';
const blank = (s: string | null | undefined) => !s || !s.trim();

const Block = memo(function Block({ block: b, anchor, publicImages }: { block: RenderBlock; anchor: string | null; publicImages: boolean }) {
  switch (b.type) {
    case 'heading': {
      if (blank(b.text)) return null;
      const H = b.level === 2 ? 'h2' : 'h3';
      return (
        <H id={anchor ?? undefined} className={cx('group scroll-mt-24 font-display font-semibold text-slate-900 first:mt-0', b.level === 2 ? 'mt-10 text-title-lg' : 'mt-8 text-title-md')}>
          <InlineText text={b.text} />
          {anchor && <CopyLink anchor={anchor} words={inlineText(b.text)} />}
        </H>
      );
    }
    case 'paragraph':
      return blank(b.text) ? null : (
        <p className={cx('mt-4 break-words first:mt-0', PROSE)}>
          <InlineText text={b.text} />
        </p>
      );
    case 'list': {
      const items = b.items.filter((x) => !blank(x));
      if (!items.length) return null;
      const L = b.ordered ? 'ol' : 'ul';
      return (
        <L className={cx('mt-4 space-y-1.5 break-words pl-6 first:mt-0 marker:text-slate-500', b.ordered ? 'list-decimal' : 'list-disc', PROSE)}>
          {items.map((x, i) => (
            <li key={i} className="pl-1">
              <InlineText text={x} />
            </li>
          ))}
        </L>
      );
    }
    case 'callout': {
      const look = CALLOUT[b.tone] ?? CALLOUT.info;
      return (
        <aside role="note" aria-label={b.title ? `${look.label}: ${inlineText(b.title)}` : look.label} className={cx('mt-6 flex gap-3 rounded-2xl p-4 ring-1 ring-inset first:mt-0 [break-inside:avoid]', look.box)}>
          <look.Icon className={cx('mt-0.5 h-5 w-5 shrink-0', look.icon)} aria-hidden="true" />
          <div className="min-w-0 break-words">
            {!blank(b.title) && (
              <p className="font-display font-semibold">
                <InlineText text={b.title!} />
              </p>
            )}
            <p className={cx(!blank(b.title) && 'mt-1', 'text-body-md leading-6')}>
              <InlineText text={b.text} />
            </p>
          </div>
        </aside>
      );
    }
    case 'code':
      return <CodeBlock language={b.language ?? ''} text={b.text} />;
    case 'table':
      return <TableBlock header={b.header} rows={b.rows} />;
    case 'image':
      return <GuideImage imageId={b.imageId} alt={b.alt} caption={b.caption ?? ''} width={b.width ?? null} height={b.height ?? null} publicImage={publicImages} />;
    case 'divider':
      return <hr className="my-8 border-slate-200" />;
    default:
      return null;
  }
});

function CodeBlock({ language, text }: { language: string; text: string }) {
  const [copied, copy] = useCopy();
  return (
    <figure className="mt-5 overflow-hidden rounded-2xl bg-slate-900 ring-1 ring-slate-800 first:mt-0 [break-inside:avoid]">
      <figcaption className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-1.5 text-xs text-slate-300">
        <span className="font-mono">{language.trim() || 'Text'}</span>
        <button
          type="button"
          onClick={() => copy(text)}
          className="no-print inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 font-semibold text-slate-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 [@media(pointer:coarse)]:min-h-[44px]"
          aria-label={copied ? 'Copied' : `Copy the ${language.trim() || 'code'}`}
        >
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          <span aria-hidden="true">{copied ? 'Copied' : 'Copy'}</span>
        </button>
        <span className="sr-only" aria-live="polite">
          {copied ? 'Copied' : ''}
        </span>
      </figcaption>
      <pre className="scroll-thin overflow-x-auto px-4 py-3 font-mono text-sm leading-6 text-slate-100 print:whitespace-pre-wrap" tabIndex={0} aria-label={language.trim() ? `${language.trim()} code` : 'Code'}>
        <code>{text}</code>
      </pre>
    </figure>
  );
}

function TableBlock({ header, rows }: { header: readonly string[]; rows: readonly (readonly string[])[] }) {
  const label = header.map((h) => inlineText(h)).filter(Boolean).join(', ') || 'Table';
  return (
    <div className="mt-5 first:mt-0">
      <TableScroll label={`Table: ${label}`} className="rounded-2xl ring-1 ring-slate-200">
        <Table className="text-sm" style={{ minWidth: `${Math.max(1, header.length) * 9}rem` }}>
          <THead>
            {header.map((h, i) => (
              <TH key={i} className="break-words">
                <InlineText text={h} />
              </TH>
            ))}
          </THead>
          <TBody>
            {rows.map((r, i) => (
              <TR key={i} hover={false}>
                {header.map((_, c) => (
                  <TD key={c} className="break-words align-top">
                    <InlineText text={r[c] ?? ''} />
                  </TD>
                ))}
              </TR>
            ))}
          </TBody>
        </Table>
      </TableScroll>
    </div>
  );
}

// ---------------------------------------------------------------- screenshots

/** The space a picture keeps before it loads: its own shape, at most its own width; a picture of no known size is 16 by 9. */
export function imageBox(width: number | null, height: number | null): { aspectRatio: string; maxWidth: string } {
  const ok = !!width && !!height && width > 0 && height > 0;
  return { aspectRatio: ok ? `${width} / ${height}` : '16 / 9', maxWidth: ok ? `${width}px` : '100%' };
}

/**
 * A screenshot. An <img> cannot send the session, so the picture is fetched with it and shown from a blob address (as
 * ScanReview's original is), only once it comes near the screen; leaving frees the address and cancels a fetch on its way.
 */
function GuideImage({ imageId, alt, caption, width, height, publicImage }: { imageId: string; alt: string; caption: string; width: number | null; height: number | null; publicImage: boolean }) {
  const box = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  const [state, setState] = useState<{ id: string; url: string | null; failed: boolean }>({ id: imageId, url: null, failed: false });
  const [large, setLarge] = useState(false);

  // Near the screen: an observer (the browser's job, no scroll listener); without one, at once
  useEffect(() => {
    const el = box.current;
    if (near || !el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '400px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near || !imageId || localImageUrl(imageId)) return;
    const ctl = new AbortController();
    let made: string | null = null;
    getImageBlob(imageId, !publicImage, ctl.signal)
      .then((blob) => {
        made = URL.createObjectURL(blob);
        setState({ id: imageId, url: made, failed: false });
      })
      .catch(() => {
        if (!ctl.signal.aborted) setState({ id: imageId, url: null, failed: true });
      });
    return () => {
      ctl.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [near, imageId, publicImage]);

  // A picture uploaded in this tab shows from its file (the editor's preview, before the guide is saved)
  const own = localImageUrl(imageId);
  const current = own ? { url: own, failed: false } : state.id === imageId ? state : { url: null, failed: false };
  const shape = imageBox(width, height);
  return (
    <figure className="mt-6 first:mt-0 [break-inside:avoid]">
      <button
        ref={box}
        type="button"
        onClick={() => current.url && setLarge(true)}
        disabled={!current.url}
        aria-label={current.url ? `${alt}. Open the picture large` : alt}
        className="block w-full overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 enabled:cursor-zoom-in"
        style={{ aspectRatio: shape.aspectRatio, maxWidth: shape.maxWidth }}
      >
        {current.url ? (
          <img src={current.url} alt={alt} width={width ?? undefined} height={height ?? undefined} className="h-full w-full object-contain" />
        ) : current.failed ? (
          <span className="flex h-full flex-col items-center justify-center gap-1 p-4 text-center text-sm text-slate-600">
            <ImageOff className="h-5 w-5" aria-hidden="true" />
            The picture could not load: {alt}
          </span>
        ) : (
          <span className="block h-full w-full motion-safe:animate-pulse" aria-hidden="true" />
        )}
      </button>
      {!blank(caption) && <figcaption className="mt-2 break-words text-sm text-slate-600">{caption}</figcaption>}
      {large && current.url && (
        <Dialog open size="xl" title={caption.trim() || 'Picture'} subtitle={alt} onClose={() => setLarge(false)}>
          <img src={current.url} alt={alt} className="mx-auto h-auto max-h-[75vh] w-auto max-w-full" />
        </Dialog>
      )}
    </figure>
  );
}
