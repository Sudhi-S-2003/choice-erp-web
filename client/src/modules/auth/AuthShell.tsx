// The frame of every sign-in screen: the mark, one card, one job per screen. Esc on an empty field goes back a step.
import { useEffect, type ReactNode } from 'react';
import { AboutLine } from '../../components/AboutLine';
import { BrandMark } from '../../components/BrandMark';

export function AuthShell({ title, intro, children, footer, onEscape }: { title: string; intro?: ReactNode; children: ReactNode; footer?: ReactNode; onEscape?: () => void }) {
  useEffect(() => {
    if (!onEscape) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onEscape();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onEscape]);

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <BrandMark className="h-9 w-9 text-base" />
          <div className="leading-tight">
            <div className="font-display text-lg font-bold text-slate-900">Choice ERP</div>
            <div className="text-xs text-slate-500">Choice Trade Links · Food Solutions</div>
          </div>
        </div>
        <section className="card p-6" aria-labelledby="auth-title">
          <h1 id="auth-title" className="text-title-lg font-semibold text-slate-900">
            {title}
          </h1>
          {intro && <div className="mt-1 text-sm text-slate-600">{intro}</div>}
          <div className="mt-5">{children}</div>
        </section>
        {/* A footer link (Forgot your password?, Back to sign in) is 44 px tall to a finger (13 Dec 2026, UI audit: 17 px) */}
        {footer && <div className="mt-4 text-center text-sm text-slate-600 [@media(pointer:coarse)]:[&_a]:inline-flex [@media(pointer:coarse)]:[&_a]:min-h-[44px] [@media(pointer:coarse)]:[&_a]:items-center">{footer}</div>}
        {/* The same line as the sidebars (components/AboutLine.tsx; owner, 15 Dec 2026) */}
        <AboutLine className="mt-8 text-center" />
      </div>
    </main>
  );
}

/**
 * A temporary password typed on the sign-in screen, handed to "Set your own password" so it need not be typed twice. Kept
 * in memory only, for one read: never in the URL, the history state or storage.
 */
let handoff: { username: string; temporaryPassword: string; rememberMe: boolean } | null = null;
export const handOver = (value: NonNullable<typeof handoff>) => {
  handoff = value;
};
/** Read in a state initialiser (which React may call twice in development), then cleared by `clearHandoff` once mounted. */
export const peekHandoff = () => handoff;
export const clearHandoff = () => {
  handoff = null;
};
