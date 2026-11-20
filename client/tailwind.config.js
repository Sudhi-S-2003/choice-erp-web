import forms from '@tailwindcss/forms';
import defaultTheme from 'tailwindcss/defaultTheme';

// Theme: Material 3 tonal palettes from the client's seed colour #B5E0EF (HCT hue 220, chroma 24,
// tone 86), generated with @material/material-color-utilities. Each palette below replaces a
// Tailwind palette shade for shade at the same tone (lightness), so text/background contrast is
// unchanged: brand = primary P (chroma 36), slate = neutral variant NV (chroma 8),
// violet / teal = tertiary T (hue + 60°, chroma 24; teal is the driver app), sky / blue = P.
// Status colours (emerald, amber, rose) stay standard.
const primary = { 50: '#e2f7ff', 100: '#c3efff', 200: '#94dff7', 300: '#78c3db', 400: '#53a0b7', 500: '#2f8196', 600: '#076a7f', 700: '#005a6d', 800: '#004958', 900: '#003f4d', 950: '#00262f' };
const neutralVariant = { 50: '#f2fbff', 100: '#ecf5f9', 200: '#e1eaed', 300: '#cdd6d9', 400: '#99a2a5', 500: '#6b7377', 600: '#4e5659', 700: '#394144', 800: '#21292c', 900: '#11191c', 950: '#03080b' };
const tertiary = { 50: '#f4f2ff', 100: '#e9e9ff', 200: '#d4d7ff', 300: '#b8bce2', 400: '#989bc0', 500: '#767a9d', 600: '#5f6385', 700: '#515576', 800: '#434767', 900: '#373b5b', 950: '#1f2342' };
const tertiaryDriver = { 50: '#fbf8ff', 100: '#f0efff', 200: '#e2e3ff', 300: '#cfd2f9', 400: '#b8bce2', 500: '#9da1c6', 600: '#7e81a5', 700: '#626688', 800: '#4f5374', 900: '#404565', 950: '#242846' };
const primarySky = { 50: '#eaf9ff', 100: '#dbf5ff', 200: '#a9e9ff', 300: '#89d4ec', 400: '#6fbbd2', 500: '#59a5bc', 600: '#39889e', 700: '#0e6c82', 800: '#005d70', 900: '#004e5e', 950: '#00313c' };
const primaryBlue = { 50: '#eaf9ff', 100: '#c3efff', 200: '#97e2fa', 300: '#80cce3', 400: '#61adc4', 500: '#4290a6', 600: '#21768c', 700: '#006579', 800: '#005364', 900: '#004655', 950: '#002c37' };

// Motion (calm and short: small fades and a few pixels of travel, no bounce, no overshoot). Durations: fast for small
// things (a menu, a press), base for most (a toast, the screen's fade), slow for the largest (a dialog). Easings: standard
// for anything that changes in place, emphasized (decelerate) for things that come in. JavaScript motion (the screen fade,
// src/lib/motion.ts) uses the same values; change both together. Reduced motion cuts all of it (src/index.css).
const motion = {
  fast: '120ms',
  base: '180ms',
  slow: '240ms',
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  emphasized: 'cubic-bezier(0.05, 0.7, 0.1, 1)',
};

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // hover: styles only on a device that can hover (a mouse), so a tapped button on a phone or tablet does not stay
  // "hovered" after the finger lifts. Nothing in the app shows essential content on hover alone.
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      // Typefaces (Material 3 roles, bundled with the app so they work offline): plain = Inter for
      // body text, tables and amounts; brand = Plus Jakarta Sans for headings, titles and headline
      // figures; mono = JetBrains Mono for document numbers, trips, vehicles and product codes.
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', ...defaultTheme.fontFamily.sans],
        display: ['"Plus Jakarta Sans Variable"', '"Inter Variable"', ...defaultTheme.fontFamily.sans],
        mono: ['"JetBrains Mono Variable"', ...defaultTheme.fontFamily.mono],
      },
      // Material 3 type scale (size / line height / tracking). Tailwind's text-xs, text-sm and
      // text-base already equal body-sm, body-md and body-lg; 11px (label-sm) is the smallest size.
      fontSize: {
        'display-sm': ['36px', { lineHeight: '44px', letterSpacing: '-0.01em' }],
        'headline-md': ['28px', { lineHeight: '36px', letterSpacing: '-0.01em' }],
        'headline-sm': ['24px', { lineHeight: '32px', letterSpacing: '-0.01em' }],
        'title-lg': ['22px', { lineHeight: '28px' }],
        'title-md': ['16px', { lineHeight: '24px', letterSpacing: '0.009em' }],
        'title-sm': ['14px', { lineHeight: '20px', letterSpacing: '0.007em' }],
        'body-lg': ['16px', { lineHeight: '24px' }],
        'body-md': ['14px', { lineHeight: '20px' }],
        'body-sm': ['12px', { lineHeight: '16px' }],
        'label-lg': ['14px', { lineHeight: '20px', letterSpacing: '0.007em' }],
        'label-md': ['12px', { lineHeight: '16px', letterSpacing: '0.04em' }],
        'label-sm': ['11px', { lineHeight: '16px', letterSpacing: '0.045em' }],
      },
      colors: {
        brand: primary,
        indigo: primary,
        slate: neutralVariant,
        ink: neutralVariant,
        violet: tertiary,
        teal: tertiaryDriver,
        sky: primarySky,
        blue: primaryBlue,
        // Subtle tints that tell list rows apart by type (50 = fill, 100 = table header, 200 = border):
        // orders = primary P (tones 97 / 94 / 90), trips & deliveries = tertiary T (97 / 94 / 90),
        // problems = error red (98 / 95 / 90), cash & collections = secondary S (95 / 90 / 80).
        order: { 50: '#eaf9ff', 100: '#d3f3ff', 200: '#b2ebff' },
        trip: { 50: '#f7f5ff', 100: '#edecff', 200: '#dfe0ff' },
        alert: { 50: '#fff8f7', 100: '#fceeed', 200: '#f4dad9' },
        cash: { 50: '#dcf5fe', 100: '#cee7f0', 200: '#b2cad3' },
      },
      boxShadow: {
        card: '0 1px 2px rgba(17, 25, 28, 0.04), 0 1px 3px rgba(17, 25, 28, 0.06)',
        lift: '0 10px 30px -12px rgba(0, 54, 66, 0.25)',
      },
      backgroundImage: {
        // Primary tone 40 → 30; the driver app uses tertiary tone 40 → 30.
        'brand-gradient': 'linear-gradient(135deg, #00677c 0%, #004e5e 100%)',
        'driver-gradient': 'linear-gradient(135deg, #585c7e 0%, #404565 100%)',
      },
      // `duration-fast|base|slow`, `ease-standard|emphasized` (see `motion` above)
      transitionDuration: { fast: motion.fast, base: motion.base, slow: motion.slow },
      transitionTimingFunction: { standard: motion.standard, emphasized: motion.emphasized },
      // Entrances only: each keyframe starts from a slightly faded, slightly moved state and ends at the element's own
      // style (no fill mode), so nothing is held after it ends. Exits are instant on purpose (a closing menu or dialog
      // must never take a second click, or keep focus waiting).
      keyframes: {
        'fade-in': { from: { opacity: '0' } },
        // A dialog on a wide screen
        'scale-in': { from: { opacity: '0', transform: 'scale(0.97)' } },
        // The phone's bottom sheet: up from just below where it rests
        'slide-up': { from: { opacity: '0', transform: 'translateY(1.5rem)' } },
        'toast-in': { from: { opacity: '0', transform: 'translateY(0.5rem)' } },
        // A pop-up list: 4 px from its control's side (--pop-from: -4px under the control, 4px above it)
        'pop-in': { from: { opacity: '0', transform: 'translateY(var(--pop-from, -4px))' } },
      },
      animation: {
        'fade-in': `fade-in ${motion.base} ${motion.emphasized}`,
        'scale-in': `scale-in ${motion.base} ${motion.emphasized}`,
        'slide-up': `slide-up ${motion.slow} ${motion.emphasized}`,
        'toast-in': `toast-in ${motion.base} ${motion.emphasized}`,
        'pop-in': `pop-in ${motion.fast} ${motion.standard}`,
      },
    },
  },
  plugins: [forms],
};
