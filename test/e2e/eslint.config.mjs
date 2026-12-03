import { config } from '@core/eslint-config/base'

export default [
  ...config,
  {
    ignores: ['playwright-report/**', 'test-results/**', '.tsc-out/**'],
  },
  {
    rules: {
      // No React here: Playwright fixtures name their callback `use`
      'react-hooks/rules-of-hooks': 'off',
      // Playwright needs `async ({}, use)` in a fixture that takes no other fixture
      'no-empty-pattern': 'off',
    },
  },
  {
    files: ['**/*.ts'],
    // TypeScript checks names, global types such as NodeJS.Timeout included
    rules: { 'no-undef': 'off' },
  },
]
