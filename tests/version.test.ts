import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { VERSION } from '../src/version.js';
import { REPO_ROOT } from './support/paths.js';

interface PackageJson {
  version: string;
  private?: boolean;
  type?: string;
  bin?: Record<string, string>;
  files?: string[];
}

it('VERSION matches package.json and package stays private', async () => {
  const pkg = JSON.parse(await readFile(resolve(REPO_ROOT, 'package.json'), 'utf8')) as PackageJson;
  assert.equal(pkg.version, VERSION);
  assert.equal(pkg.private, true, 'public release is not approved; package must remain private');
  assert.equal(pkg.type, 'module');
  assert.deepEqual(pkg.bin, { agentmeter: 'dist/cli/index.js' });
  assert.deepEqual(pkg.files, ['dist', 'benchmarks', 'schemas', 'sandbox', 'templates', 'THIRD_PARTY_NOTICES.md'], 'only the design pack allowlist (README / licenses are added by npm or listed) may be packed');
});
