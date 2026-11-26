import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DockerCliRunner } from '../src/infrastructure/sandbox/command-runner.js';
import { DockerExecutionGuard } from '../src/infrastructure/sandbox/docker-execution-guard.js';
import { loadHarnessSources, runEvaluation } from '../src/infrastructure/evaluation/evaluator-runner.js';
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
