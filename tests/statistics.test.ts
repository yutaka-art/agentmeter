import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { missing, observed } from '../src/domain/common.js';
import { DISPLAY_STATUSES, displayStatus, distribution, summarizeExperiment } from '../src/domain/stats/statistics.js';
import { analyzeCost } from '../src/domain/cost/cost-analyzer.js';
import type { TrialResult } from '../src/domain/benchmark/trial.js';
import { runExperiment } from '../src/application/use-cases/run-experiment.js';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import { engineSetup } from './support/engine-fixture.js';
import * as fx from './fixtures/experiment.js';
import { REPO_ROOT } from './support/paths.js';

let validator: SchemaValidator;
before(async () => {
  validator = new SchemaValidator(await loadSchemaSet(resolve(REPO_ROOT, 'schemas')));
});

describe('distribution', () => {
  it('computes mean, median, min, max and sample SD over observed values and counts missing', () => {
    assert.deepEqual(distribution([observed(1), observed(3), missing('not_collected'), observed(2), observed(10)]), {
      n: 4, missing: 1, mean: 4, median: 2.5, min: 1, max: 10, sd: Math.sqrt(((1 - 4) ** 2 + (2 - 4) ** 2 + (3 - 4) ** 2 + (10 - 4) ** 2) / 3),
    });
  });
  it('returns null SD for n < 2 and all nulls for no data', () => {
    assert.equal(distribution([observed(5)]).sd, null);
    assert.deepEqual(distribution([missing('unsupported')]), { n: 0, missing: 1, mean: null, median: null, min: null, max: null, sd: null });
  });
});

describe('display status', () => {
  const r = (patch: Partial<TrialResult>): TrialResult => ({ ...fx.trial1, ...patch });
  it('derives one status from the three axes with model verification first', () => {
    assert.equal(displayStatus(fx.trial1), 'PASSED');
    assert.equal(displayStatus(fx.trial2), 'MODEL_MISMATCH');
    assert.equal(displayStatus(r({ evaluation: { status: 'failed', reason: null } })), 'FAILED');
    assert.equal(displayStatus(r({ evaluation: { status: 'error', reason: null } })), 'EVALUATION_ERROR');
    assert.equal(displayStatus(r({ execution: { status: 'timeout', reason: null }, model: { requested: 'mock-model-a', observed: [], match: 'unverified' } })), 'TIMEOUT');
    assert.equal(displayStatus(r({ model: { requested: 'mock-model-a', observed: [], match: 'unverified' } })), 'MODEL_UNVERIFIED');
    for (const [execution, expected] of [['policy_violation', 'POLICY_VIOLATION'], ['cancelled', 'CANCELLED'], ['budget_exceeded', 'BUDGET_EXCEEDED'], ['error', 'ERROR']] as const) {
      assert.equal(displayStatus(r({ execution: { status: execution, reason: null } })), expected);
    }
    assert.equal(DISPLAY_STATUSES.length, 10);
  });
});

describe('experiment summary', () => {
  it('counts, rates and coverage are separate and include failures', async () => {
    const setup = await engineSetup({ trials: 3, behaviorFor: (m, t) => (m === 'mock-model-a' ? (t === 'trial-001' ? 'timeout' : 'correct') : 'incorrect') });
    const run = await runExperiment(setup.deps, setup.input, new AbortController().signal);
    const summary = summarizeExperiment(run.records, '2026-11-26T10:00:00.000Z', analyzeCost(run.records, '2026-11-26T10:00:00.000Z'));
    const result = validator.validate('agentmeter.summary', summary);
    assert.ok(result.ok, JSON.stringify(result));
    const a = summary.configurations.find((c) => c.modelId === 'mock-model-a');
    const b = summary.configurations.find((c) => c.modelId === 'mock-model-b');
    assert.ok(a && b);
    const timeouts = a.byDisplayStatus.TIMEOUT;
    assert.equal(a.counts.attempted, 3);
    assert.equal(a.counts.passed + a.counts.failed, a.counts.eligible);
    assert.equal(a.counts.unverified, timeouts, 'timeouts without an observed model are unverified');
    assert.equal(a.rates.success, a.counts.eligible === 0 ? null : a.counts.passed / a.counts.eligible);
    assert.equal(b.rates.success, 0);
    assert.equal(b.counts.failed, 3);
    assert.equal(a.distributions.agentMs.n + a.distributions.agentMs.missing, 3, 'distributions cover every attempted trial');
    assert.equal(summary.runs.length, 6);
    assert.deepEqual(summary.runs.map((x) => x.sequence), [1, 2, 3, 4, 5, 6]);
    assert.equal(b.cost?.costPerSuccess, null);
  });

  it('reports not-started trials and attempted coverage after an abort', async () => {
    const setup = await engineSetup({ behaviorFor: () => 'dispose-failure' });
    const run = await runExperiment(setup.deps, setup.input, new AbortController().signal);
    const summary = summarizeExperiment(run.records, '2026-11-26T10:00:00.000Z');
    const totals = summary.configurations.reduce((acc, c) => ({ planned: acc.planned + c.counts.planned, attempted: acc.attempted + c.counts.attempted, notStarted: acc.notStarted + c.counts.notStarted }), { planned: 0, attempted: 0, notStarted: 0 });
    assert.deepEqual(totals, { planned: 4, attempted: 1, notStarted: 3 });
    assert.ok(summary.configurations.some((c) => c.coverage.attempted === 0));
    assert.equal(summary.configurations.every((c) => c.cost === null), true, 'no cost section without a cost analysis');
  });
});
