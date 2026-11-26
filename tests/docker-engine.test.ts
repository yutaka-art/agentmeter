import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { runExperiment } from '../src/application/use-cases/run-experiment.js';
import { checkExperimentConsistency } from '../src/domain/benchmark/consistency.js';
import { DockerCliRunner } from '../src/infrastructure/sandbox/command-runner.js';
import { DockerExecutionGuard } from '../src/infrastructure/sandbox/docker-execution-guard.js';
import { ContainerEvaluator } from '../src/infrastructure/evaluation/container-evaluator.js';
import { loadHarnessSources } from '../src/infrastructure/evaluation/evaluator-runner.js';
import { engineSetup } from './support/engine-fixture.js';
import { REPO_ROOT } from './support/paths.js';

/** Engine + mock adapter + real evaluator container on B01 (opt-in, AGENTMETER_DOCKER_TESTS=1). */
const ENABLED = process.env.AGENTMETER_DOCKER_TESTS === '1';
const IMAGE = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';

describe('engine with the real evaluator (opt-in)', { skip: ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run' }, () => {
  it('B01: correct mock edits pass 12/12, partial edits fail, all records consistent, nothing left running', async () => {
    const guard = new DockerExecutionGuard({ runner: new DockerCliRunner() });
    const sources = await loadHarnessSources(resolve(REPO_ROOT, 'sandbox'));
    const setup = await engineSetup({
      trials: 1,
      behaviorFor: (modelId) => (modelId === 'mock-model-a' ? 'correct' : 'incorrect'),
      evaluator: () => new ContainerEvaluator(guard, sources, IMAGE),
    });
    const run = await runExperiment(setup.deps, setup.input, new AbortController().signal);
    assert.deepEqual(run.summary, { planned: 2, attempted: 2, notStarted: 0, abortReason: null });
    assert.deepEqual(checkExperimentConsistency(run.records), []);
    for (const t of run.records.trials) {
      const passed = t.result.model.requested === 'mock-model-a';
      assert.equal(t.result.evaluation.status, passed ? 'passed' : 'failed', t.result.evaluation.reason ?? '');
      assert.deepEqual(t.evaluation?.tests.total, { value: 12 });
      if (passed) assert.deepEqual(t.evaluation?.tests.passed, { value: 12 });
    }
    assert.deepEqual(await guard.listManagedContainers(), []);
  });
});
