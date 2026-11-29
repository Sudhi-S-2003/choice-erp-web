// The only place an e-mail's HTML is shown (choice-doc plans/EMAIL-TEMPLATE-ENGINE.md section 10.1): an iframe with
// `sandbox=""` that loads the service's frame route, GET /email/frame/:token, by the `frameUrl` each answer that shows an
// e-mail carries. The frame route serves the HTML with a policy of its own (its inline styles, nothing that runs, posts or
// leaves, framed only by the web), so the web page's own policy never has to allow an e-mail's inline styles; the web's
// policy lets frames come from the API hosts only (choice-erp-web/sws.toml frame-src). The empty sandbox runs no script,
// gives the frame an origin of its own, submits no form, opens no window and cannot move the page. The web never puts
// e-mail HTML into a page itself: no srcdoc, no dangerouslySetInnerHTML, no parsing. The text part is shown as text.
//
// Three views, as the reader would see it: wide (a computer), phone (375 px), and dark (a phone in dark mode: the frame
// route turns the layout's dark colours on, `?view=dark`). A token lasts 5 minutes: "Show again" asks for the e-mail
// again, and a view chosen after 4 minutes does so by itself, so an expired frame never stays on screen.
import { Monitor, Moon, RefreshCw, Smartphone } from 'lucide-react';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { frameSrc } from '../../api/email';
import { Button, Segmented, cx } from '../../components/ui';
import { now } from '../../lib/time';

export type FrameView = 'wide' | 'phone' | 'dark';

/** How long a frame's token is used before a new one is asked for: the service keeps it 5 minutes. */
export const FRAME_FRESH_MS = 4 * 60 * 1000;

/** The frame's width for a view: the room there is, up to 760 px, or a 375 px phone. */
const WIDTH: Record<FrameView, string> = { wide: 'min(100%, 760px)', phone: '375px', dark: '375px' };

/**
 * The sandboxed frame itself, loading the frame route. `sandbox` is empty on purpose: every permission (scripts, same
 * origin, forms, pop-ups, top navigation) stays off, and a link in the e-mail does nothing here. No referrer leaves.
 */
export function EmailFrame({ src, title, view = 'wide', height = 620 }: { src: string; title: string; view?: FrameView; height?: number }) {
  return (
    <div className={cx('flex justify-center overflow-x-auto rounded-xl border border-slate-200', view === 'wide' ? 'bg-white' : 'bg-slate-100 p-3')}>
      <iframe key={src} title={title} sandbox="" src={src} referrerPolicy="no-referrer" className="block max-w-full shrink-0 border-0 bg-white" style={{ width: WIDTH[view], height }} />
    </div>
  );
}

/** No frame to show: said plainly, with a way to ask again. Never a fall-back to drawing the HTML in the page. */
export function FrameUnavailable({ onRefresh, refreshing }: { onRefresh?: () => void; refreshing?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-sm text-slate-700" role="status">
      <span className="min-w-0 flex-1">The e-mail cannot be shown as the reader sees it right now. Its plain text is under Plain text{onRefresh ? '; or show it again in a moment.' : '.'}</span>
      {onRefresh && (
        <Button size="sm" variant="secondary" busy={refreshing} busyLabel="Asking…" onClick={onRefresh}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Show again
        </Button>
      )}
    </div>
  );
}

export interface RenderedEmail {
  subject: string;
  preheader: string;
  /** The frame route's path for this e-mail (5 minutes), or null when there is none to show. */
  frameUrl: string | null;
  text: string | null;
}

/**
 * A frozen message's frame, kept while the message is read again (a queued one is asked again every few seconds, each
 * answer with a new token): a new one is taken only for another message, when there was none, after 4 minutes, or after
 * "Show again" (`renew`).
 */
export function useStickyFrame(frameUrl: string | null, key: string) {
  const [held, setHeld] = useState(() => ({ key, url: frameUrl, at: now().getTime(), renew: false }));
  const stale = now().getTime() - held.at > FRAME_FRESH_MS;
  if (held.key !== key || (frameUrl !== held.url && (!held.url || held.renew || stale))) {
    setHeld({ key, url: frameUrl, at: now().getTime(), renew: false });
  }
  const renew = useCallback(() => setHeld((h) => ({ ...h, renew: true })), []);
  return { frameUrl: held.url, renew };
}

/**
 * An e-mail as the reader gets it: its subject and inbox preview line, then the HTML in the sandboxed frame (wide, phone
 * or dark) or its plain-text part. `note` says what this is ("Preview with the examples, not sent"); `onRefresh` asks for
 * the e-mail again, with a new frame.
 */
export function EmailPreview({
  email,
  title,
  note,
  actions,
  onRefresh,
  refreshing,
}: {
  email: RenderedEmail;
  title: string;
  note?: ReactNode;
  actions?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const [part, setPart] = useState<'html' | 'text'>('html');
  const [view, setView] = useState<FrameView>('wide');
  // When this frame's token came: a view chosen once it is nearly gone asks for a new one
  const issued = useRef({ url: email.frameUrl, at: now().getTime() });
  if (issued.current.url !== email.frameUrl) issued.current = { url: email.frameUrl, at: now().getTime() };
  const choose = (v: FrameView) => {
    setView(v);
    if (onRefresh && now().getTime() - issued.current.at > FRAME_FRESH_MS) onRefresh();
  };
  const src = frameSrc(email.frameUrl, view === 'dark');
  const showFrame = part === 'html';
  return (
    <div className="min-w-0 space-y-3">
      <div className="min-w-0">
        {note && <div className="mb-1 text-xs font-medium text-slate-600">{note}</div>}
        <div className="break-words font-semibold text-slate-900">{email.subject || <span className="text-slate-500">No subject</span>}</div>
        {email.preheader && <div className="mt-0.5 break-words text-sm text-slate-600">{email.preheader}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          ariaLabel="Part of the e-mail"
          value={part}
          onChange={setPart}
          options={[
            { value: 'html' as const, label: 'As the reader sees it' },
            { value: 'text' as const, label: 'Plain text' },
          ]}
        />
        {showFrame && src && (
          <Segmented
            ariaLabel="View"
            value={view}
            onChange={choose}
            options={[
              { value: 'wide', label: (<><Monitor className="h-3.5 w-3.5" aria-hidden="true" /> Wide</>) },
              { value: 'phone', label: (<><Smartphone className="h-3.5 w-3.5" aria-hidden="true" /> Phone</>) },
              { value: 'dark', label: (<><Moon className="h-3.5 w-3.5" aria-hidden="true" /> Dark</>) },
            ]}
          />
        )}
        {showFrame && src && onRefresh && (
          <Button size="sm" variant="ghost" busy={refreshing} busyLabel="Asking…" tooltip="A preview stays open 5 minutes; if it says it has expired, show it again" onClick={onRefresh}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Show again
          </Button>
        )}
        {actions && <div className="ml-auto flex flex-wrap gap-2">{actions}</div>}
      </div>
      {showFrame ? (
        src ? (
          <EmailFrame src={src} title={title} view={view} />
        ) : (
          <FrameUnavailable onRefresh={onRefresh} refreshing={refreshing} />
        )
      ) : (
        <pre className="max-h-[620px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-white p-4 font-sans text-sm leading-relaxed text-slate-800">
          {email.text ?? 'This e-mail keeps no text part.'}
        </pre>
      )}
    </div>
  );
}
