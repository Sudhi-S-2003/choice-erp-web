// The app's start: the settings, the query cache, the session's wiring, then the first render and the session check.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { forgetPages } from '../api/paging';
import { retryRead, retryReadDelay } from '../hooks/readPolicy';
import { forgetListCursors } from '../hooks/useServerList';
import { useSession, wireSession } from '../auth/session';
import { RouteErrorScreen } from '../components/ErrorScreen';
import { loadConfig } from '../config';
import { RealApp } from './RealApp';

export async function bootReal() {
  const root = createRoot(document.getElementById('root')!);
  try {
    await loadConfig();
  } catch (e) {
    root.render(
      <main className="flex min-h-screen items-center justify-center px-4">
        <div className="card max-w-sm p-6 text-sm text-slate-700" role="alert">
          <p className="font-semibold text-slate-900">The app could not start</p>
          <p className="mt-1">{e instanceof Error ? e.message : String(e)}</p>
        </div>
      </main>,
    );
    return;
  }

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // A failed read tried again, and when (hooks/readPolicy.ts)
        retry: retryRead,
        retryDelay: retryReadDelay,
        refetchOnWindowFocus: false,
        staleTime: 30_000,
      },
      // A write tried without a connection fails at once with a clear message instead of waiting silently (the phone
      // desks queue theirs in the outbox before they get here)
      mutations: { retry: false, networkMode: 'always' },
    },
  });

  // Every cached answer belongs to one person and one book
  wireSession(() => {
    queryClient.clear();
    forgetPages();
    forgetListCursors();
  });

  // A data router, so a screen with unsaved typing can ask before the person leaves it (useBlocker). RealApp keeps its own
  // <Routes> inside, chosen by the session's state.
  // errorElement: a friendly page instead of the router's developer page if anything outside a screen breaks
  // The v7 ways this app does not feel: every link is absolute, and it uses no loaders, actions or fetchers. v7_startTransition is
  // left out: it would hold the old page on screen while the next one loads.
  const router = createBrowserRouter([{ path: '*', element: <RealApp />, errorElement: <RouteErrorScreen /> }], {
    future: { v7_relativeSplatPath: true, v7_fetcherPersist: true, v7_normalizeFormMethod: true, v7_partialHydration: true, v7_skipActionErrorRevalidation: true },
  });

  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
  void useSession.getState().start();
}
