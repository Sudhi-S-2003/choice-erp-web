/**
 * After a step that replaces the whole page (signing in, choosing a book), focus moves to the new screen's content
 * (`<main id="main">`) once it is on the page, so a keyboard user starts there instead of on <body>: the button they
 * pressed is gone, and the frames move focus only when the address changes. Nothing happens if something else has taken
 * focus by then (a screen that focuses its first field), or if no such screen appears within `timeoutMs`.
 */
export function focusMainWhenReady(timeoutMs = 8000): void {
  const before = document.querySelector('main#main');
  let timer = 0;
  const check = () => {
    const main = document.querySelector<HTMLElement>('main#main');
    if (!main || main === before) return;
    stop();
    const active = document.activeElement;
    if (!active || active === document.body) main.focus({ preventScroll: true });
  };
  const observer = new MutationObserver(check);
  const stop = () => {
    observer.disconnect();
    window.clearTimeout(timer);
  };
  observer.observe(document.body, { childList: true, subtree: true });
  timer = window.setTimeout(stop, timeoutMs);
}
