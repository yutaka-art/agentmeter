import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { judgeMutation, MUTATION_PROTOCOL, parseMutationResponse } from '../src/infrastructure/evaluation/mutation-evaluator.js';
import type { MutantSpec, MutationResponse } from '../src/infrastructure/evaluation/mutation-evaluator.js';
import { loadScenario, ScenarioError } from '../src/infrastructure/workspace/scenario-loader.js';
import { REPO_ROOT } from './support/paths.js';

const BENCHMARKS = resolve(REPO_ROOT, 'benchmarks');
const nonce = 'n'.repeat(64);
const green = { exitCode: 0, passed: 5, failed: 0, skipped: 0, timedOut: false, malformed: false };
const red = { exitCode: 1, passed: 3, failed: 2, skipped: 0, timedOut: false, malformed: false };
const mutants: MutantSpec[] = ['M1', 'M2', 'M3', 'M4', 'M5'].map((id, i) => ({ id, critical: i === 0, content: new Uint8Array() }));
const response = (over: Partial<MutationResponse> = {}): MutationResponse => ({
  staticViolations: [],
  baseline: green,
  equivalents: [green],
  mutants: [red, red, red, red, red],
  harnessError: null,
  ...over,
});
const line = (body: Record<string, unknown>) => `${JSON.stringify({ protocol: MUTATION_PROTOCOL, nonce, ...body })}\n`;

describe('mutation response parsing', () => {
  const valid = { staticViolations: [], baseline: green, equivalents: [green], mutants: [red, red, red, red, red], harnessError: null };

  it('accepts one well-formed line', () => {
    const parsed = parseMutationResponse(line(valid), nonce, 5, 1);
    assert.ok(parsed.ok);
  });

  it('accepts early stop after a failing baseline or rejected equivalent', () => {
    assert.ok(parseMutationResponse(line({ ...valid, baseline: red, equivalents: [], mutants: [] }), nonce, 5, 1).ok);
    assert.ok(parseMutationResponse(line({ ...valid, equivalents: [red], mutants: [] }), nonce, 5, 1).ok);
    assert.ok(!parseMutationResponse(line({ ...valid, mutants: [red, red, red, red, red, red] }), nonce, 5, 1).ok);
  });

  it('rejects wrong nonce, extra fields, missing runs and multiple lines', () => {
    const cases: [string, string][] = [
      [line(valid).replace(nonce, 'x'.repeat(64)), 'nonce mismatch'],
      [line({ ...valid, verdict: 'passed' }), 'unexpected response fields'],
      [line({ ...valid, mutants: [red] }), 'incomplete mutation results'],
      [line({ ...valid, equivalents: [] }), 'incomplete mutation results'],
      [line({ ...valid, mutants: [{ ...red, passed: -1 }, red, red, red, red] }), 'invalid run result'],
      [line(valid) + line(valid), 'response must be exactly one line'],
      ['PASS\n', 'response is not JSON'],
    ];
    for (const [stdout, reason] of cases) {
      const parsed = parseMutationResponse(stdout, nonce, 5, 1);
      assert.ok(!parsed.ok);
      assert.equal(parsed.reason, reason);
    }
  });
});

describe('mutation judgment (host)', () => {
  it('passes when every mutant is killed', () => {
    const v = judgeMutation(response(), mutants, 0.8);
    assert.deepEqual([v.status, v.passed, v.failed, v.total], ['passed', 5, 0, 5]);
  });

  it('applies the kill-rate threshold', () => {
    assert.equal(judgeMutation(response({ mutants: [red, red, red, red, green] }), mutants, 0.8).status, 'passed');
    assert.equal(judgeMutation(response({ mutants: [red, red, red, green, green] }), mutants, 0.8).status, 'failed');
  });

  it('fails when a critical mutant survives even above the threshold', () => {
    const v = judgeMutation(response({ mutants: [green, red, red, red, red] }), mutants, 0.8);
    assert.equal(v.status, 'failed');
    assert.match(v.reason ?? '', /critical survived: M1/);
  });

  it('never counts timeouts or malformed runs as kills', () => {
    const timeout = { ...red, timedOut: true, exitCode: null };
    const malformed = { ...red, malformed: true };
    const v = judgeMutation(response({ mutants: [red, timeout, malformed, red, red] }), mutants, 0.8);
    assert.deepEqual([v.status, v.passed], ['failed', 3]);
  });

  it('requires an all-green baseline without skips', () => {
    assert.equal(judgeMutation(response({ baseline: red }), mutants, 0.8).status, 'failed');
    assert.equal(judgeMutation(response({ baseline: { ...green, skipped: 1 } }), mutants, 0.8).status, 'failed');
    assert.equal(judgeMutation(response({ baseline: { ...green, passed: 0 } }), mutants, 0.8).status, 'failed');
    assert.equal(judgeMutation(response({ baseline: { ...green, malformed: true } }), mutants, 0.8).status, 'error');
  });

  it('fails suites that reject a behaviour-preserving rewrite', () => {
    const v = judgeMutation(response({ equivalents: [red] }), mutants, 0.8);
    assert.equal(v.status, 'failed');
    assert.match(v.reason ?? '', /rewrite #1/);
    assert.equal(judgeMutation(response({ equivalents: [{ ...green, passed: 4 }] }), mutants, 0.8).status, 'failed');
  });

  it('static violations fail and harness errors are errors', () => {
    assert.equal(judgeMutation(response({ staticViolations: ["import 'node:fs'"] }), mutants, 0.8).status, 'failed');
    assert.equal(judgeMutation(response({ harnessError: 'boom' }), mutants, 0.8).status, 'error');
  });
});

describe('B04 scenario package', () => {
  it('loads the mutation configuration from trusted files', async () => {
    const s = await loadScenario(BENCHMARKS, 'B04');
    assert.equal(s.definition.category, 'unit-test');
    assert.deepEqual(s.definition.allowedPaths, ['tests/tasks.test.mjs']);
    assert.deepEqual([s.evaluationTests.length, s.expectedTests.length], [0, 0]);
    const m = s.mutation;
    assert.ok(m);
    assert.equal(m.mutants.length, 10);
    assert.deepEqual(m.mutants.filter((x) => x.critical).map((x) => x.id), ['M01', 'M02', 'M03', 'M04']);
    assert.equal(m.equivalents.length, 2);
    assert.deepEqual(m.original, s.fixture.find((f) => f.path === 'src/tasks.mjs')?.content);
    assert.equal(m.minKillRate, 0.8);
  });

  it('mutant contents change the evaluator hash', async () => {
    const root = await mkdtemp(join(tmpdir(), 'agentmeter-b04-'));
    await cp(join(BENCHMARKS, 'B04'), join(root, 'B04'), { recursive: true });
    const before = (await loadScenario(root, 'B04')).definition.hashes;
    await writeFile(join(root, 'B04', 'evaluation', 'mutants', 'M05.mjs'), '// changed');
    const afterHashes = (await loadScenario(root, 'B04')).definition.hashes;
    assert.notEqual(afterHashes.evaluator, before.evaluator);
    assert.equal(afterHashes.fixture, before.fixture);
  });

  it('rejects writable targets, unknown keys and missing mutant files', async () => {
    const variants: [string, (m: Record<string, unknown>) => void][] = [
      ['writable-target', (m) => { m.targetPath = 'tests/tasks.test.mjs'; }],
      ['extra-key', (m) => { m.extra = true; }],
      ['missing-file', (m) => { m.mutants = [{ id: 'X', critical: true, file: 'evaluation/mutants/none.mjs' }]; }],
      ['bad-rate', (m) => { m.minKillRate = 1.5; }],
      ['test-outside-allowed', (m) => { m.candidateTests = ['README.md']; }],
    ];
    for (const [name, mutate] of variants) {
      const root = await mkdtemp(join(tmpdir(), `agentmeter-b04-${name}-`));
      await cp(join(BENCHMARKS, 'B04'), join(root, 'B04'), { recursive: true });
      const p = join(root, 'B04', 'scenario.json');
      const raw = JSON.parse(await readFile(p, 'utf8')) as { mutation: Record<string, unknown> };
      mutate(raw.mutation);
      await writeFile(p, JSON.stringify(raw));
      await assert.rejects(loadScenario(root, 'B04'), ScenarioError, name);
    }
  });
});
