import { resolve } from 'node:path';

/** Repository root. Tests run from `.test-dist/tests/**`, so walk up to the folder holding package.json. */
export const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
export const SRC_ROOT = resolve(REPO_ROOT, 'src');
