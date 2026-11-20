// Motion from code (the screen's fade when the route changes, components/ErrorScreen.tsx ScreenBoundary). Everything else
// moves in CSS: the tokens below are the same as `motion` in tailwind.config.js (`duration-fast|base|slow`,
// `ease-standard|emphasized`, `animate-*`); change both together. Rules for all motion in the app:
// - calm and short: 120 to 240 ms, a fade and at most a few pixels of travel, no bounce, no overshoot, nothing flashing;
// - entrances only: a dialog, menu, list, toast or screen comes in softly and leaves at once;
// - never in the way: content is drawn at once (motion never delays it), and reduced motion turns it off.
import { prefersReducedMotion } from './scroll';

export const MOTION = {
  /** A menu, a list, a press. */
  fast: 120,
  /** A toast, the screen's fade. */
  base: 180,
  /** A dialog. */
  slow: 240,
  /** Things that change in place. */
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  /** Things that come in (decelerate). */
  emphasized: 'cubic-bezier(0.05, 0.7, 0.1, 1)',
} as const;

/**
 * Fades an element in (opacity only: a transform would make it the frame of any `position: fixed` bar inside it, such as a
 * phone desk's action bar). Restarting cancels the fade before. Nothing under reduced motion or where the browser has no
 * Web Animations. Returns the animation, or null when none ran.
 */
export function fadeIn(el: Element | null | undefined, previous?: Animation | null, duration: number = MOTION.base): Animation | null {
  previous?.cancel();
  if (!el || typeof (el as Element & { animate?: unknown }).animate !== 'function' || prefersReducedMotion()) return null;
  return el.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: MOTION.emphasized });
}
