// The app's start: fonts and styles, then the real app (real/boot.tsx): the settings, the query cache, the session, and
// the first render. Every screen reads and writes the live API through the session's cookies.
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/plus-jakarta-sans';
import './index.css';
import { installNumberWheelGuard } from './lib/numberWheel';
import { bootReal } from './real/boot';

// A wheel over a focused number field scrolls the page instead of changing the figure (lib/numberWheel.ts)
installNumberWheelGuard();
void bootReal();
