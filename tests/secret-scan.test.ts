import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findSecrets } from '../src/infrastructure/telemetry/redact.js';
import { scanTreeForSecrets } from '../src/infrastructure/telemetry/secret-scan.js';

// Built at runtime so this file itself never contains a token-shaped literal.
const fakeClassic = ['gh', 'p_', 'A'.repeat(36)].join('');
const fakeFineGrained = ['github', '_pat_', 'B'.repeat(40)].join('');

describe('secret scan (security acceptance 17)', () => {
  it('reports kind and line, never the value', () => {
    const found = findSecrets(`line one\ntoken in ${fakeClassic}\nand ${fakeFineGrained}`);
    assert.deepEqual(found.map((f) => [f.kind, f.line]).sort(), [['github-fine-grained-pat', 3], ['github-token', 2]]);
    assert.equal(JSON.stringify(found).includes(fakeClassic), false);
    assert.deepEqual(findSecrets('nanoAiu 1214050000, model gpt-6.2-sol, ghp_short'), []);
  });

  it('scans a tree, finds planted tokens and reports clean files as clean', async () => {
    const root = await mkdtemp(join(tmpdir(), 'agentmeter-scan-'));
    await mkdir(join(root, 'exp', 'trials', 'trial-001'), { recursive: true });
    await writeFile(join(root, 'exp', 'manifest.json'), JSON.stringify({ kind: 'agentmeter.manifest', note: 'clean' }));
    await writeFile(join(root, 'exp', 'trials', 'trial-001', 'events.json'), `{\n"leak": "${fakeFineGrained}"\n}`);
    const result = await scanTreeForSecrets(root);
    assert.equal(result.filesScanned, 2);
    assert.deepEqual(result.findings, [{ path: 'exp/trials/trial-001/events.json', kind: 'github-fine-grained-pat', line: 2 }]);
  });
});
