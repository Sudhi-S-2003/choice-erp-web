// Real mode's start: the settings, the query cache, the session's wiring, then the first render and the session check.
// None of the demo's in-browser books, mail dispatcher or service worker start here.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { isApiError } from '../api/errors';
import { useSession, wireSession } from '../auth/session';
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
        // Retry only when the server could not be reached; a refusal is an answer
        retry: (failures, error) => isApiError(error) && error.isUnreachable && failures < 2,
        refetchOnWindowFocus: false,
        staleTime: 30_000,
      },
      mutations: { retry: false },
    },
  });

  // Every cached answer belongs to one person and one book
  wireSession(() => queryClient.clear());

  // A data router, so a screen with unsaved typing can ask before the person leaves it (useBlocker). RealApp keeps its own
  // <Routes> inside, chosen by the session's state.
  const router = createBrowserRouter([{ path: '*', element: <RealApp /> }]);

  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
  void useSession.getState().start();
}
