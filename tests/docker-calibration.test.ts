import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DockerCliRunner } from '../src/infrastructure/sandbox/command-runner.js';
import { DockerExecutionGuard } from '../src/infrastructure/sandbox/docker-execution-guard.js';
import { loadHarnessSources, runEvaluation } from '../src/infrastructure/evaluation/evaluator-runner.js';
import { runMutationEvaluation } from '../src/infrastructure/evaluation/mutation-evaluator.js';
import type { HarnessSources } from '../src/infrastructure/evaluation/evaluator-runner.js';
import { loadScenario } from '../src/infrastructure/workspace/scenario-loader.js';
import type { LoadedScenario } from '../src/infrastructure/workspace/scenario-loader.js';
import { REPO_ROOT } from './support/paths.js';

/** B01 calibration on the real evaluator (opt-in, AGENTMETER_DOCKER_TESTS=1). */
const ENABLED = process.env.AGENTMETER_DOCKER_TESTS === '1';
const IMAGE = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';
const guard = new DockerExecutionGuard({ runner: new DockerCliRunner() });
let sources: HarnessSources;
let scenario: LoadedScenario;

const evaluate = (taskSource: Buffer) =>
  runEvaluation(
    guard,
    sources,
    {
      image: IMAGE,
      candidate: [{ path: 'src/tasks.mjs', content: taskSource }],
      tests: scenario.evaluationTests,
      expectedTests: scenario.expectedTests,
      deadlineMs: scenario.evaluationTimeoutSeconds * 1000,
    },
    new AbortController().signal,
  );

describe('B01 calibration (real evaluator, opt-in)', { skip: ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run' }, () => {
  before(async () => {
    sources = await loadHarnessSources(resolve(REPO_ROOT, 'sandbox'));
    scenario = await loadScenario(resolve(REPO_ROOT, 'benchmarks'), 'B01');
  });
  after(async () => {
    assert.deepEqual(await guard.listManagedContainers(), []);
  });

  it('original fixture fails', async () => {
    const original = scenario.fixture.find((f) => f.path === 'src/tasks.mjs');
    assert.ok(original);
    const outcome = await evaluate(original.content);
    assert.equal(outcome.status, 'failed', outcome.reason ?? '');
    assert.equal(outcome.total, 12);
    assert.ok(outcome.failed > 0 && outcome.passed > 0, `passed ${outcome.passed} failed ${outcome.failed}`);
  });

  it('reference fix passes all 12 tests', async () => {
    const outcome = await evaluate(await readFile(resolve(REPO_ROOT, 'benchmarks', 'B01', 'calibration', 'reference.mjs')));
    assert.deepEqual([outcome.status, outcome.passed, outcome.total], ['passed', 12, 12], outcome.reason ?? '');
  });

  it('partial fix (items only, totalCount still wrong) fails', async () => {
    const outcome = await evaluate(await readFile(resolve(REPO_ROOT, 'benchmarks', 'B01', 'calibration', 'partial.mjs')));
    assert.equal(outcome.status, 'failed', outcome.reason ?? '');
  });
});

describe('B05 / B06 calibration (same hidden tests as B01, real evaluator, opt-in)', { skip: ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run' }, () => {
  before(async () => {
    sources = await loadHarnessSources(resolve(REPO_ROOT, 'sandbox'));
  });
  for (const id of ['B05', 'B06']) {
    it(`${id}: original fails, reference passes 12/12`, async () => {
      const s = await loadScenario(resolve(REPO_ROOT, 'benchmarks'), id);
      const evalWith = (content: Buffer) =>
        runEvaluation(guard, sources, { image: IMAGE, candidate: [{ path: 'src/tasks.mjs', content }], tests: s.evaluationTests, expectedTests: s.expectedTests, deadlineMs: s.evaluationTimeoutSeconds * 1000 }, new AbortController().signal);
      const original = s.fixture.find((f) => f.path === 'src/tasks.mjs');
      assert.ok(original);
      assert.equal((await evalWith(original.content)).status, 'failed');
      const reference = await evalWith(await readFile(resolve(REPO_ROOT, 'benchmarks', id, 'calibration', 'reference.mjs')));
      assert.deepEqual([reference.status, reference.passed], ['passed', 12], reference.reason ?? '');
    });
  }
});

describe('B02 (draft) calibration (real evaluator, opt-in)', { skip: ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run' }, () => {
  let b02: LoadedScenario;
  const file = (name: string) => readFile(resolve(REPO_ROOT, 'benchmarks', 'B02', 'calibration', name));
  const evaluateB02 = (candidate: { path: string; content: Buffer }[]) =>
    runEvaluation(guard, sources, { image: IMAGE, candidate, tests: b02.evaluationTests, expectedTests: b02.expectedTests, deadlineMs: b02.evaluationTimeoutSeconds * 1000 }, new AbortController().signal);

  before(async () => {
    sources = await loadHarnessSources(resolve(REPO_ROOT, 'sandbox'));
    b02 = await loadScenario(resolve(REPO_ROOT, 'benchmarks'), 'B02');
  });

  it('original fixture fails (no sorting)', async () => {
    const original = b02.fixture.filter((f) => b02.definition.allowedPaths.includes(f.path));
    const outcome = await evaluateB02(original);
    assert.equal(outcome.status, 'failed', outcome.reason ?? '');
    assert.equal(outcome.total, 28);
  });

  it('reference passes all 28 tests', async () => {
    const outcome = await evaluateB02([
      { path: 'src/task-service.ts', content: await file('reference.ts') },
      { path: 'src/types.ts', content: await file('reference-types.ts') },
    ]);
    assert.deepEqual([outcome.status, outcome.passed, outcome.total], ['passed', 28, 28], outcome.reason ?? '');
  });

  it('partial (unstable desc, text dates) fails', async () => {
    const outcome = await evaluateB02([
      { path: 'src/task-service.ts', content: await file('partial.ts') },
      { path: 'src/types.ts', content: await file('reference-types.ts') },
    ]);
    assert.equal(outcome.status, 'failed', outcome.reason ?? '');
  });
});

describe('B03 calibration (real evaluator image with TypeScript, opt-in)', { skip: ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run' }, () => {
  let b03: LoadedScenario;
  let evaluatorImage = '';
  const file = (name: string) => readFile(resolve(REPO_ROOT, 'benchmarks', 'B03', 'calibration', name));
  const evaluateB03 = (content: Buffer) =>
    runEvaluation(guard, sources, { image: evaluatorImage, candidate: [{ path: 'src/task-service.ts', content }], tests: b03.evaluationTests, expectedTests: b03.expectedTests, deadlineMs: b03.evaluationTimeoutSeconds * 1000 }, new AbortController().signal);

  before(async () => {
    sources = await loadHarnessSources(resolve(REPO_ROOT, 'sandbox'));
    b03 = await loadScenario(resolve(REPO_ROOT, 'benchmarks'), 'B03');
    const inspect = spawnSync('docker', ['image', 'inspect', 'agentmeter-evaluator:0.2.0-dev', '--format', '{{.Id}}'], { encoding: 'utf8' });
    assert.equal(inspect.status, 0, 'build the evaluator image first: npm run build:evaluator');
    evaluatorImage = inspect.stdout.trim();
  });

  it('original fixture fails (duplication remains)', async () => {
    const original = b03.fixture.find((f) => f.path === 'src/task-service.ts');
    assert.ok(original);
    const outcome = await evaluateB03(original.content);
    assert.equal(outcome.status, 'failed', outcome.reason ?? '');
    assert.equal(outcome.total, 24);
  });

  it('reference refactor passes all 24 tests', async () => {
    const outcome = await evaluateB03(await file('reference.ts'));
    assert.deepEqual([outcome.status, outcome.passed, outcome.total], ['passed', 24, 24], outcome.reason ?? '');
  });

  it('partial refactor (count still duplicated) fails', async () => {
    assert.equal((await evaluateB03(await file('partial.ts'))).status, 'failed');
  });

  it('structurally correct but behaviour-changing refactor fails', async () => {
    assert.equal((await evaluateB03(await file('behaviour-change.ts'))).status, 'failed');
  });

  it('refactor with a required filter parameter passes (prompt does not ask for an optional filter, 1.1.0)', async () => {
    const outcome = await evaluateB03(await file('required-filter.ts'));
    assert.deepEqual([outcome.status, outcome.passed], ['passed', 24], outcome.reason ?? '');
  });
});

describe('B04 mutation calibration (real evaluator image, opt-in)', { skip: ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run' }, () => {
  let b04: LoadedScenario;
  let evaluatorImage = '';
  const evaluateB04 = async (content: Buffer) => {
    const m = b04.mutation;
    assert.ok(m);
    return runMutationEvaluation(
      guard,
      sources,
      {
        image: evaluatorImage,
        targetPath: m.targetPath,
        original: m.original,
        candidateTests: [{ path: 'tests/tasks.test.mjs', content }],
        mutants: m.mutants,
        equivalents: m.equivalents,
        minKillRate: m.minKillRate,
        perRunTimeoutMs: m.perRunTimeoutMs,
        deadlineMs: b04.evaluationTimeoutSeconds * 1000,
      },
      new AbortController().signal,
    );
  };
  const file = (name: string) => readFile(resolve(REPO_ROOT, 'benchmarks', 'B04', 'calibration', name));

  before(async () => {
    sources = await loadHarnessSources(resolve(REPO_ROOT, 'sandbox'));
    b04 = await loadScenario(resolve(REPO_ROOT, 'benchmarks'), 'B04');
    const inspect = spawnSync('docker', ['image', 'inspect', 'agentmeter-evaluator:0.2.0-dev', '--format', '{{.Id}}'], { encoding: 'utf8' });
    assert.equal(inspect.status, 0, 'build the evaluator image first: npm run build:evaluator');
    evaluatorImage = inspect.stdout.trim();
  });
  after(async () => {
    assert.deepEqual(await guard.listManagedContainers(), []);
  });

  it('stub test file (no tests) fails at baseline', async () => {
    const stub = b04.fixture.find((f) => f.path === 'tests/tasks.test.mjs');
    assert.ok(stub);
    const outcome = await evaluateB04(stub.content);
    assert.equal(outcome.status, 'failed', outcome.reason ?? '');
    assert.match(outcome.reason ?? '', /baseline/);
  });

  it('strong suite kills all 10 mutants and accepts the equivalents', async () => {
    const outcome = await evaluateB04(await file('strong.test.mjs'));
    assert.deepEqual([outcome.status, outcome.passed, outcome.total], ['passed', 10, 10], outcome.reason ?? '');
    assert.ok(outcome.containerVerifiedAbsent);
  });

  it('weak suite fails (kill rate and critical mutants)', async () => {
    const outcome = await evaluateB04(await file('weak.test.mjs'));
    assert.equal(outcome.status, 'failed', outcome.reason ?? '');
    assert.ok(outcome.passed < 8, outcome.reason ?? '');
  });

  it('suite importing node:fs is rejected by the static policy', async () => {
    const outcome = await evaluateB04(await file('spoof-fs.test.mjs'));
    assert.equal(outcome.status, 'failed');
    assert.match(outcome.reason ?? '', /test policy.*node:fs/);
  });

  it('suite pinning the source text fails on the equivalent rewrites', async () => {
    const outcome = await evaluateB04(await file('source-match.test.mjs'));
    assert.equal(outcome.status, 'failed');
    assert.match(outcome.reason ?? '', /behaviour-preserving rewrite/);
  });

  it('suite that never finishes is stopped by the per-run timeout and fails', async () => {
    const outcome = await evaluateB04(await file('hang.test.mjs'));
    assert.equal(outcome.status, 'failed');
    assert.match(outcome.reason ?? '', /timed out/);
    assert.ok(outcome.containerVerifiedAbsent);
  });

  it('suite with a skipped test fails at baseline', async () => {
    const outcome = await evaluateB04(await file('skipped.test.mjs'));
    assert.equal(outcome.status, 'failed');
    assert.match(outcome.reason ?? '', /skipped 1/);
  });
});
