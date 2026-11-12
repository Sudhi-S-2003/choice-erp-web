// Two modes, chosen when the app is built (VITE_APP_MODE, from `vite --mode real` and .env.real):
// - demo (the default): the demo, unchanged, with its books in this browser;
// - real: the real API, through the session's cookies.
// Each loads only its own code.
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/plus-jakarta-sans';
import './index.css';

if (import.meta.env.VITE_APP_MODE === 'real') void import('./real/boot').then((m) => m.bootReal());
else void import('./demoBoot');
