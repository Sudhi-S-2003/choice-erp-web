// Lint for the whole web client (src/) and the permission scripts. Every file talks to the real API.
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// P9 (choice-doc plans/DATES-AND-TIME.md section 7): days and times go through src/lib/time.ts. "Today" is the company's
// business date (businessToday), an instant is shown in the person's display zone (formatInstant), and a business date stays
// a YYYY-MM-DD string. These catch the browser's clock, the browser's zone and a date-only string read as midnight UTC.
const NO_BARE_NOW = {
  selector: "NewExpression[callee.name='Date'][arguments.length=0]",
  message: 'No new Date() outside src/lib/time.ts: today is businessToday(), the moment is now() or nowIso() (P9).',
};
const DATE_RULES = [
  {
    selector: "CallExpression[callee.property.name=/^toLocale(Date|Time)String$/]:not(:has(Property[key.name='timeZone']))",
    message: 'A date or time from toLocaleDateString/toLocaleTimeString needs a timeZone; use formatInstant or formatBusinessDate (src/lib/time.ts).',
  },
  {
    selector: "CallExpression[callee.property.name='toLocaleString'][arguments.length=0]",
    message: 'toLocaleString() with no locale or options follows the PC: give the locale, and a timeZone for a date (src/lib/time.ts).',
  },
  {
    selector:
      "CallExpression[callee.property.name='toLocaleString']:has(ObjectExpression > Property[key.name=/^(year|month|day|weekday|hour|minute|second|dateStyle|timeStyle)$/]):not(:has(Property[key.name='timeZone']))",
    message: 'A date or time from toLocaleString needs a timeZone; use formatInstant (src/lib/time.ts).',
  },
  {
    selector: "NewExpression[callee.name='Date'] > Literal[value=/^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]$/]",
    message: "new Date('YYYY-MM-DD') is midnight UTC, the previous day west of UTC: keep a business date as its string (src/lib/time.ts).",
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='parse'] > Literal[value=/^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]$/]",
    message: "Date.parse('YYYY-MM-DD') is midnight UTC: keep a business date as its string and use daysBetween (src/lib/time.ts).",
  },
];

export default tseslint.config(
  { ignores: ['dist/**', 'dist-real/**', 'node_modules/**'] },
  {
    // Every source file: the whole app is the real app now (Stage 9 removed the demo and its practice book)
    files: ['src/**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // A token or a password must never reach the console
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-restricted-syntax': ['error', NO_BARE_NOW, ...DATE_RULES],
    },
  },
  {
    // The one place the clock is read (now())
    files: ['src/lib/time.ts'],
    rules: { 'no-restricted-syntax': ['error', ...DATE_RULES] },
  },
  {
    files: ['scripts/sync-permissions.mjs', 'scripts/permissions-parse.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.node },
  },
);
