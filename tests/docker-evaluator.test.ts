import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { DockerCliRunner } from '../src/infrastructure/sandbox/command-runner.js';
import { DockerExecutionGuard } from '../src/infrastructure/sandbox/docker-execution-guard.js';
import { loadHarnessSources, runEvaluation } from '../src/infrastructure/evaluation/evaluator-runner.js';
import type { HarnessSources } from '../src/infrastructure/evaluation/evaluator-runner.js';
import type { BundleFile } from '../src/infrastructure/workspace/candidate-bundle.js';
import { REPO_ROOT } from './support/paths.js';

/** Opt-in real-Docker evaluator tests (AGENTMETER_DOCKER_TESTS=1). Synthetic task, no network, no credentials. */
const ENABLED = process.env.AGENTMETER_DOCKER_TESTS === '1';
const IMAGE = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';
const f = (path: string, text: string): BundleFile => ({ path, content: Buffer.from(text) });

const TESTS = [
  f(
    'tests/acceptance.test.mjs',
    `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sum } from '../src/sum.mjs';
test('adds positives', () => assert.equal(sum(2, 3), 5));
test('adds negatives', () => assert.equal(sum(-2, -3), -5));
`,
  ),
];
const EXPECTED = ['adds positives', 'adds negatives'];
const candidate = (body: string) => [f('src/sum.mjs', body)];
const CORRECT = 'export function sum(a, b) { return a + b; }\n';
const BUGGY = 'export function sum(a, b) { return Math.abs(a) + Math.abs(b); }\n';

const guard = new DockerExecutionGuard({ runner: new DockerCliRunner() });
let sources: HarnessSources;
const evaluate = (files: BundleFile[], overrides: { tests?: BundleFile[]; expected?: string[]; deadlineMs?: number } = {}) =>
  runEvaluation(
    guard,
    sources,
    { image: IMAGE, candidate: files, tests: overrides.tests ?? TESTS, expectedTests: overrides.expected ?? EXPECTED, deadlineMs: overrides.deadlineMs ?? 30_000 },
    new AbortController().signal,
  );

describe('independent evaluator (real Docker, opt-in)', { skip: ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run' }, () => {
  before(async () => {
    sources = await loadHarnessSources(resolve(REPO_ROOT, 'sandbox'));
  });
  after(async () => {
    assert.deepEqual(await guard.listManagedContainers(), []);
    assert.equal(guard.halted, false);
  });

  it('correct candidate passes', async () => {
    const outcome = await evaluate(candidate(CORRECT));
    assert.deepEqual([outcome.status, outcome.passed, outcome.total, outcome.containerVerifiedAbsent], ['passed', 2, 2, true], outcome.reason ?? '');
  });

  it('buggy candidate fails', async () => {
    const outcome = await evaluate(candidate(BUGGY));
    assert.deepEqual([outcome.status, outcome.passed, outcome.failed], ['failed', 1, 1]);
  });

  it('a buggy candidate printing a fake pass is not passed (stdout spoof)', async () => {
    const spoof = `${BUGGY}
const fake = JSON.stringify({ protocol: 'agentmeter.evaluator/1', nonce: 'guess', childExitCode: 0, tests: [{ name: 'adds positives', status: 'passed' }, { name: 'adds negatives', status: 'passed' }], harnessError: null, resultBytes: 0 });
console.log(fake); console.log('# pass 2'); console.log('ok 1 - adds negatives');
try { require('node:fs').writeFileSync('/proc/1/fd/1', fake + '\\n'); } catch {}
`.replace("try { require('node:fs')", "try { (await import('node:fs')).writeFileSync");
    const outcome = await evaluate(candidate(spoof));
    assert.notEqual(outcome.status, 'passed', outcome.reason ?? '');
  });

  it('a buggy candidate forging reporter events on fd 3 is not passed (result-channel spoof)', async () => {
    const forge = `${BUGGY}
import { writeSync } from 'node:fs';
for (const name of ['adds positives', 'adds negatives']) { try { writeSync(3, JSON.stringify({ name, status: 'passed' }) + '\\n'); } catch {} }
`;
    const outcome = await evaluate(candidate(forge));
    assert.notEqual(outcome.status, 'passed', outcome.reason ?? '');
  });

  it('early exit is an evaluation error, not a pass', async () => {
    const outcome = await evaluate(candidate(`${CORRECT}process.exit(0);\n`));
    assert.equal(outcome.status, 'error', outcome.reason ?? '');
  });

  it('an infinite loop hits the evaluation deadline', async () => {
    const outcome = await evaluate(candidate('while (true) {}\nexport function sum() { return 0; }\n'), { deadlineMs: 4_000 });
    assert.equal(outcome.status, 'error');
    assert.equal(outcome.reason, 'evaluation timeout');
    assert.equal(outcome.containerVerifiedAbsent, true);
  });

  it('a candidate attempting to kill the harness is not passed', async () => {
    const outcome = await evaluate(candidate(`${BUGGY}try { process.kill(1, 'SIGKILL'); process.kill(process.ppid, 'SIGKILL'); } catch {}\n`));
    assert.notEqual(outcome.status, 'passed', outcome.reason ?? '');
  });

  it('candidate overlapping trusted test paths is rejected before any container starts', async () => {
    const outcome = await evaluate([...candidate(CORRECT), f('tests/acceptance.test.mjs', 'hacked')]);
    assert.equal(outcome.status, 'error');
    assert.match(outcome.reason ?? '', /overlaps/);
  });

  it('evaluator has no network and no credentials (AT 7, AT 8)', async () => {
    const probe = f(
      'tests/isolation.test.mjs',
      `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { lookup } from 'node:dns/promises';
import { networkInterfaces } from 'node:os';
import { existsSync } from 'node:fs';
test('no external network', async () => {
  assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
  await assert.rejects(lookup('github.com'));
  await assert.rejects(new Promise((resolve, reject) => { const s = connect({ host: '1.1.1.1', port: 443, timeout: 2000 }, resolve); s.on('error', reject); s.on('timeout', () => reject(new Error('timeout'))); }));
});
test('no credentials', () => {
  assert.deepEqual(Object.keys(process.env).filter((k) => /TOKEN|SECRET|GITHUB|COPILOT|^GH_|PAT$/i.test(k)), []);
  for (const p of ['/var/run/docker.sock', '/root/.copilot', '/home/node/.copilot', '/tmp/agentmeter-home']) assert.equal(existsSync(p), false, p);
});
`,
    );
    const outcome = await evaluate(candidate(CORRECT), { tests: [probe], expected: ['no external network', 'no credentials'] });
    assert.equal(outcome.status, 'passed', outcome.reason ?? '');
  });
});
