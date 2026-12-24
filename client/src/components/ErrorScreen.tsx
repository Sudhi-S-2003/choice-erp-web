// What a person sees when a screen breaks, instead of React Router's developer page. Two layers:
// - `ScreenBoundary` wraps a screen's area (inside the top bar and menu), so the rest of the app stays usable, and clears
//   itself when the person moves to another screen;
// - `RouteErrorScreen` is the router's last resort (`errorElement` in real/boot.tsx) for anything outside a screen.
// Plain words, a way out (try again, go back, Home), and the technical detail folded away for support.
import { AlertTriangle, ArrowLeft, Home, RotateCcw } from 'lucide-react';
import { Component, Suspense, useEffect, useLayoutEffect, useRef, type ErrorInfo, type ReactNode } from 'react';
import { useLocation, useRouteError } from 'react-router-dom';
import { fadeIn } from '../lib/motion';
import { isScreenLoadFailure } from '../lib/screenLoad';
import { keepScrollPosition, type ScrollKeeper } from '../lib/scrollKeeper';
import { SkeletonTable } from './LoadingStates';
import { ErrorRef } from './messages';

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error');

function ErrorPanel({ error, onRetry, full }: { error: unknown; onRetry?: () => void; full?: boolean }) {
  const stack = error instanceof Error ? error.stack : undefined;
  const notLoaded = isScreenLoadFailure(error);
  return (
    <div className={full ? 'flex min-h-screen items-center justify-center bg-slate-50 px-4' : 'px-4 py-10'} role="alert">
      <div className="card mx-auto w-full max-w-lg p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600" aria-hidden="true">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-title-md font-semibold text-slate-900">{notLoaded ? 'This screen could not be loaded' : 'This screen ran into a problem'}</h1>
            <p className="mt-1 text-sm text-slate-600">
              {notLoaded
                ? 'The connection was lost, or a new version was released while this page was open. Nothing you saved is lost. Load the page again.'
                : 'Nothing you saved is lost. Try again; if it happens again, go back or open another screen, and tell support what you were doing.'}
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={notLoaded || !onRetry ? () => window.location.reload() : onRetry}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 [@media(pointer:coarse)]:min-h-[48px]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> {notLoaded ? 'Load again' : 'Try again'}
          </button>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[48px]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Go back
          </button>
          <a
            href="/"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[48px]"
          >
            <Home className="h-4 w-4" aria-hidden="true" /> Home
          </a>
        </div>
        <details className="mt-5 text-xs text-slate-500">
          <summary className="cursor-pointer select-none font-medium text-slate-600">Details for support</summary>
          <p className="mt-2 break-words font-mono text-slate-700">{messageOf(error)}</p>
          <ErrorRef error={error} />
          {stack && <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 font-mono text-[11px] text-slate-600">{stack}</pre>}
        </details>
      </div>
    </div>
  );
}

/** The router's last resort: anything that broke outside a screen boundary. */
export function RouteErrorScreen() {
  return <ErrorPanel error={useRouteError()} full />;
}

interface BoundaryState {
  error: unknown;
  at: string | null;
}

class Boundary extends Component<{ children: ReactNode; at: string }, BoundaryState> {
  state: BoundaryState = { error: null, at: null };

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { error };
  }

  static getDerivedStateFromProps(props: { at: string }, state: BoundaryState): Partial<BoundaryState> | null {
    // Moving to another screen clears the error: the next screen gets its own chance
    if (state.error !== null && state.at !== null && props.at !== state.at) return { error: null, at: null };
    if (state.error !== null && state.at === null) return { at: props.at };
    return null;
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    // The console only (never a person's data): the browser's own log, for a developer reproducing it
    console.error('Screen error', error, info.componentStack);
  }

  render() {
    if (this.state.error !== null) return <ErrorPanel error={this.state.error} onRetry={() => this.setState({ error: null, at: null })} />;
    return this.props.children;
  }
}

/**
 * Wrap a screen's area: a crash there shows the error panel in place, and the top bar and menu keep working. Desk screens
 * load the first time they open (desks/deskRoutes.tsx): meanwhile the area shows a skeleton, never the whole desk blanking,
 * and a screen that cannot be downloaded falls into the same error panel, whose button loads the page again.
 *
 * Around a screen (`area="screen"`, the default) it also:
 * - fades the screen in over 180 ms when the path changes (opacity only, lib/motion.ts), so moving between screens reads
 *   as one calm change. It never remounts or delays the screen (the content is drawn at once, a query string or a hash
 *   does not count, and reduced motion turns it off);
 * - keeps the page still when the screen gets shorter (lib/scrollKeeper.ts): a search or a filter that shortens a list
 *   no longer pulls the page up and moves the search box under the person's eyes.
 * `area="layout"` on a boundary that wraps the frame rather than a screen (real/Workspace.tsx): neither, so the
 * menus around the screens never fade; each layout's own boundary does it for its screens.
 */
export function ScreenBoundary({ children, area = 'screen' }: { children: ReactNode; area?: 'screen' | 'layout' }) {
  const { pathname } = useLocation();
  const box = useRef<HTMLDivElement>(null);
  const running = useRef<Animation | null>(null);
  const keeper = useRef<ScrollKeeper | null>(null);
  const screen = area === 'screen';
  useEffect(() => {
    if (!screen || !box.current) return;
    const k = keepScrollPosition(box.current);
    keeper.current = k;
    return () => {
      k.stop();
      keeper.current = null;
    };
  }, [screen]);
  // Before the new screen is painted, so it starts faded rather than flashing in at full strength first
  useLayoutEffect(() => {
    if (!screen) return;
    keeper.current?.reset();
    running.current = fadeIn(box.current, running.current);
  }, [pathname, screen]);
  const content = (
    <Boundary at={pathname}>
      <Suspense fallback={<SkeletonTable columns={4} rows={6} label="Opening the screen…" />}>{children}</Suspense>
    </Boundary>
  );
  return screen ? (
    <div ref={box} data-screen-area>
      {content}
    </div>
  ) : (
    content
  );
}
