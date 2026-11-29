// The frame of the guides without a session (/blogs and /blogs/:slug signed out; contract section 8): the mark, a link to
// the guides and "Sign in", which brings the person back to the page they were on (auth/returnTo.ts). Like the sign-in pages
// it sits outside the signed-in shell (real/RealApp.tsx), so nothing here reads the session's data.
import { LogIn } from 'lucide-react';
import { Suspense } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { withReturnTo } from '../../auth/returnTo';
import { BrandMark } from '../../components/BrandMark';
import { SkeletonForm } from '../../components/ui';
import { SkipLink } from '../../components/SkipLink';
import { useAppBar } from '../../lib/appTop';

export default function PublicGuidesLayout() {
  const { pathname, search } = useLocation();
  const appBar = useAppBar();
  return (
    <div className="min-h-screen bg-slate-50">
      <SkipLink />
      {/* Registered as the page's top bar (lib/appTop.ts): anchors stop below it, and the guide's progress line sits on it */}
      <header ref={appBar} className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-3 px-4 sm:px-6">
          <Link to="/blogs" className="flex items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            <BrandMark />
            <span className="leading-tight">
              <span className="block font-display text-sm font-bold text-slate-900">Choice ERP</span>
              <span className="block text-xs text-slate-500">Blog</span>
            </span>
          </Link>
          <Link
            to={withReturnTo('/sign-in', `${pathname}${search}`)}
            className="ml-auto inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-200 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:min-h-[48px]"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" /> Sign in
          </Link>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-[1440px] px-4 py-6 focus:outline-none sm:px-6">
        <Suspense fallback={<SkeletonForm fields={6} />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
