import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { startEmailDispatcher } from './services/email';
import { LIVE } from './services/live/config';
import { onLiveWrite } from './services/live/http';
import { registerServiceWorker } from './store/appUpdate';
import { useBook } from './store/book';
// D (offline mode): connection state and the phone apps' outbox start with the app.
import './store/network';
import './store/outbox';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/plus-jakarta-sans';
import './index.css';

const queryClient = new QueryClient({
  // networkMode 'always': the API is in this browser, so queries run with or without a connection.
  // Live mode: other people change the server's data too, so a screen refetches when the tab comes back into focus.
  defaultOptions: {
    queries: { staleTime: LIVE ? 30_000 : Infinity, retry: false, refetchOnWindowFocus: LIVE, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});

// Live mode: a write to the server refreshes what is on screen (the in-browser book does this on each commit).
onLiveWrite(() => void queryClient.invalidateQueries());

registerServiceWorker();

// F: hand queued customer e-mail to the sender (delivery not configured yet) and run the scheduled
// reminders and statements (a server cron in Phase 2).
startEmailDispatcher();

// A1: the company's book is loaded from IndexedDB before the first render (a remembered company opens
// straight away; otherwise the sign-in tiles show and a tile opens it).
async function boot() {
  const remembered = useBook.getState();
  if (remembered.company && !(await remembered.open(remembered.company, remembered.mode))) useBook.getState().signOut();
  render();
}

const render = () =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );

void boot();
