// Keeps the page still when a screen's content gets shorter. Typing in a list's search box near the top of the window
// made the list shorter, the page with it, and the browser then pulled the scroll position up to the new end of the
// page: the search box jumped hundreds of pixels down the screen mid-word. ScreenBoundary (components/ErrorScreen.tsx)
// runs this on each screen's area:
// - when the area shrinks (a ResizeObserver, after layout and before paint), and the page would now end above the
//   bottom of the window at the scroll position the person had, the area gets just enough min-height to keep that
//   position, and the position is put back, in the same frame, so nothing moves on screen;
// - as the person scrolls up, that held room shrinks with them and goes (they never scroll down into blank space), and
//   it goes at once when the content grows back;
// - a new screen starts clean: after a path change the old position is forgotten, and the new one is taken from the next
//   scroll (the screen's own scroll-to-top, or the person's) or, failing that, two frames later, once the screen has
//   drawn and the browser has settled its scroll.
// Lists that wrap their results in ResultsRegion are steady without it; this keeps every other screen steady too.

/**
 * The min-height (px) the area needs so the page still reaches the bottom of the window at `scrollY`; 0 when none (at
 * the top of the page nothing can be pulled up, so nothing is held there).
 */
export function floorFor({ scrollY, viewport, docHeight, areaHeight }: { scrollY: number; viewport: number; docHeight: number; areaHeight: number }): number {
  const short = scrollY + viewport - docHeight;
  return scrollY > 0.5 && short > 0.5 ? Math.ceil(areaHeight + short) : 0;
}

/** The held min-height after a scroll: lowered by the room left below the window, gone when nothing needs holding. */
export function relaxedFloor({ floor, scrollY, viewport, docHeight }: { floor: number; scrollY: number; viewport: number; docHeight: number }): number {
  const room = docHeight - (scrollY + viewport);
  if (room <= 0.5) return floor;
  const next = Math.floor(floor - room);
  return next > 0 ? next : 0;
}

export interface ScrollKeeper {
  /** A new screen: forget the position and anything held, until the next scroll. */
  reset(): void;
  stop(): void;
}

/** Starts keeping `area` (a screen's wrapper) steady. Nothing happens where there is no ResizeObserver. */
export function keepScrollPosition(area: HTMLElement): ScrollKeeper {
  if (typeof ResizeObserver === 'undefined' || typeof window === 'undefined') return { reset: () => undefined, stop: () => undefined };
  const root = document.documentElement;
  let lastY: number | null = window.scrollY;
  let floor = 0;

  const setFloor = (px: number) => {
    floor = px;
    area.style.minHeight = px ? `${px}px` : '';
  };

  const onResize = () => {
    if (lastY === null) return;
    // What the content needs on its own: without the held room (a forced layout, only when the area changed size)
    if (floor) setFloor(0);
    const next = floorFor({ scrollY: lastY, viewport: window.innerHeight, docHeight: root.scrollHeight, areaHeight: area.offsetHeight });
    if (!next) return;
    setFloor(next);
    if (Math.abs(window.scrollY - lastY) > 0.5) window.scrollTo(window.scrollX, lastY);
  };

  const onScroll = () => {
    lastY = window.scrollY;
    if (floor) setFloor(relaxedFloor({ floor, scrollY: lastY, viewport: window.innerHeight, docHeight: root.scrollHeight }));
  };

  const observer = new ResizeObserver(onResize);
  observer.observe(area);
  window.addEventListener('scroll', onScroll, { passive: true });
  let settle = 0;
  return {
    reset() {
      lastY = null;
      setFloor(0);
      cancelAnimationFrame(settle);
      settle = requestAnimationFrame(() => {
        settle = requestAnimationFrame(() => {
          if (lastY === null) lastY = window.scrollY;
        });
      });
    },
    stop() {
      cancelAnimationFrame(settle);
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      setFloor(0);
    },
  };
}
