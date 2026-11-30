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
  repository?: { type: string; url: string };
  publishConfig?: { access?: string; provenance?: boolean };
}

it('VERSION matches package.json and the package is publishable only as approved', async () => {
  const pkg = JSON.parse(await readFile(resolve(REPO_ROOT, 'package.json'), 'utf8')) as PackageJson;
  assert.equal(pkg.version, VERSION);
  // Public release approved by the Owner on 2026-11-30 (docs/development/release-readiness.md).
  assert.equal(pkg.private, undefined, 'the package is published; do not mark it private');
  assert.deepEqual(pkg.publishConfig, { access: 'public', provenance: true }, 'publish only with provenance');
  assert.equal(pkg.repository?.url, 'git+https://github.com/yutaka-art/agentmeter.git', 'provenance needs the source repository');
  assert.equal(pkg.type, 'module');
  assert.deepEqual(pkg.bin, { agentmeter: 'dist/cli/index.js' });
  assert.deepEqual(pkg.files, ['dist', 'benchmarks', 'schemas', 'sandbox', 'templates', 'THIRD_PARTY_NOTICES.md'], 'only the design pack allowlist (README / licenses are added by npm or listed) may be packed');
});
