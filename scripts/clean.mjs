// Removes build output directories inside the repository only.
// Usage: node scripts/clean.mjs [dir ...]   (default: dist .test-dist)
import { rm } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep } from 'node:path';

const ALLOWED = new Set(['dist', '.test-dist', 'coverage']);
const root = resolve(import.meta.dirname, '..');
const targets = process.argv.slice(2);

for (const name of targets.length > 0 ? targets : ['dist', '.test-dist']) {
  if (!ALLOWED.has(name)) {
    console.error(`clean: refusing to remove '${name}' (allowed: ${[...ALLOWED].join(', ')})`);
    process.exit(2);
  }
  const target = resolve(root, name);
  const rel = relative(root, target);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.includes(sep)) {
    console.error(`clean: refusing path outside repository root: ${target}`);
    process.exit(2);
  }
  await rm(target, { recursive: true, force: true });
}
