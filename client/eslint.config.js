// Lint for the code that talks to the real API (Stage 1 onwards). The demo's own modules are not linted yet: they predate
// this config, and are linted as each moves onto the real API in Phase 2.
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'dist-real/**', 'node_modules/**', 'pwa/**'] },
  {
    files: ['src/api/**/*.{ts,tsx}', 'src/auth/**/*.{ts,tsx}', 'src/real/**/*.{ts,tsx}', 'src/modules/auth/**/*.{ts,tsx}', 'src/config.ts', 'src/main.tsx'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // A token or a password must never reach the console
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['scripts/sync-permissions.mjs', 'scripts/permissions-parse.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.node },
  },
);
