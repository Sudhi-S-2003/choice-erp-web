import forms from '@tailwindcss/forms';
import colors from 'tailwindcss/colors';
import defaultTheme from 'tailwindcss/defaultTheme';

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', ...defaultTheme.fontFamily.sans],
      },
      colors: {
        // Primary / Brand per frontend-ui-spec.md §1.2 (Indigo / Blue)
        brand: colors.indigo,
        ink: colors.slate,
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(15, 23, 42, 0.06)',
        lift: '0 10px 30px -12px rgba(30, 27, 75, 0.25)',
      },
      backgroundImage: {
        'brand-gradient': 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
        'driver-gradient': 'linear-gradient(135deg, #0f766e 0%, #0e7490 100%)',
      },
    },
  },
  plugins: [forms],
};
