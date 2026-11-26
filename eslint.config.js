// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * Layer boundaries (docs/architecture/system-design.md):
 * - domain must not depend on SDK / Docker / FS / process, nor on other layers.
 * - application uses ports only; it must not import infrastructure or cli.
 * - ports declare contracts only; they must not import infrastructure or cli.
 * The same rules are also asserted by tests/architecture.test.ts.
 */
const forbiddenRuntimeModules = [
  'node:*',
  'fs',
  'fs/*',
  'path',
  'os',
  'child_process',
  'net',
  'http',
  'https',
  'process',
  '@github/*',
  '@microsoft/*',
  'dockerode',
  'ajv',
  'ajv/*',
  'ajv-formats',
];

export default tseslint.config(
  {
    // benchmarks/ contains scenario fixtures with intentional bugs; they are data, not product code.
    ignores: ['dist/**', '.test-dist/**', 'node_modules/**', 'coverage/**', 'agentmeter-results/**', 'benchmarks/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          allowForKnownSafeCalls: [{ from: 'package', name: ['describe', 'it', 'test', 'suite'], package: 'node:test' }],
        },
      ],
    },
  },
  {
    // node:assert narrows types; optional chains after an assertion keep tests readable.
    files: ['tests/**/*.ts'],
    rules: { '@typescript-eslint/no-unnecessary-condition': 'off' },
  },
  {
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: forbiddenRuntimeModules, message: 'domain must not depend on runtime / SDK / Docker / FS / schema library.' },
            {
              group: ['**/application/**', '**/ports/**', '**/infrastructure/**', '**/cli/**'],
              message: 'domain must not depend on other layers.',
            },
          ],
        },
      ],
      'no-restricted-globals': ['error', 'process', 'Buffer', 'require'],
    },
  },
  {
    files: ['src/application/**/*.ts', 'src/ports/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/infrastructure/**', '**/cli/**'],
              message: 'application/ports must not depend on infrastructure or cli.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', URL: 'readonly', AbortController: 'readonly', performance: 'readonly' },
    },
  },
  {
    // Credential variables are overwritten deliberately to drop references as early as possible.
    files: ['scripts/**/*.mjs', 'sandbox/**/*.mjs'],
    rules: { 'no-useless-assignment': 'off' },
  },
  {
    // Browser script embedded in the offline report.
    files: ['templates/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { document: 'readonly' } },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { process: 'readonly', console: 'readonly', require: 'readonly', module: 'writable', Buffer: 'readonly' },
    },
  },
);
