import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { runExperiment } from '../src/application/use-cases/run-experiment.js';
import type { ExperimentRun } from '../src/application/use-cases/run-experiment.js';
import { checkExperimentConsistency } from '../src/domain/benchmark/consistency.js';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import type { SchemaKind } from '../src/domain/schema-kinds.js';
import { engineSetup, referenceEvaluator } from './support/engine-fixture.js';
import type { MockBehavior } from '../src/infrastructure/mock/mock-adapter.js';
import { REPO_ROOT } from './support/paths.js';

let validator: SchemaValidator;
before(async () => {
  validator = new SchemaValidator(await loadSchemaSet(resolve(REPO_ROOT, 'schemas')));
});

/** Every emitted document must be schema-valid and the experiment cross-consistent. */
function assertValid(run: ExperimentRun): void {
  const docs: [SchemaKind, unknown][] = [
    ['agentmeter.manifest', run.records.manifest],
    ['agentmeter.plan', run.records.plan],
    ['agentmeter.model-snapshot', run.records.models],
    ['agentmeter.scenario-snapshot', run.records.scenarios],
  ];
  for (const t of run.records.trials) {
    docs.push(['agentmeter.trial-result', t.result]);
    if (t.usage) docs.push(['agentmeter.usage', t.usage]);
    if (t.evaluation) docs.push(['agentmeter.evaluation', t.evaluation]);
    for (const e of t.events ?? []) docs.push(['agentmeter.agent-event', e]);
  }
  for (const [kind, doc] of docs) {
    const result = validator.validate(kind, doc);
    assert.ok(result.ok, `${kind}: ${JSON.stringify(result)}`);
  }
  assert.deepEqual(checkExperimentConsistency(run.records), []);
}

const run = async (options: Parameters<typeof engineSetup>[0] = {}) => {
  const setup = await engineSetup(options);
  const result = await runExperiment(setup.deps, setup.input, new AbortController().signal);
  return { ...result, setup };
};
const byModel = (map: Record<string, MockBehavior>) => (modelId: string) => map[modelId] ?? 'correct';

describe('engine end-to-end with mock adapter (B01)', () => {
  it('runs all planned trials sequentially and records pass / fail with valid documents', async () => {
    const r = await run({ behaviorFor: byModel({ 'mock-model-a': 'correct', 'mock-model-b': 'incorrect' }) });
    assertValid(r);
    assert.deepEqual(r.summary, { planned: 4, attempted: 4, notStarted: 0, abortReason: null });
    assert.equal(r.records.manifest.status, 'completed');
    for (const t of r.records.trials) {
      const expected = t.result.model.requested === 'mock-model-a' ? 'passed' : 'failed';
      assert.equal(t.result.evaluation.status, expected);
      assert.equal(t.result.execution.status, 'completed');
      assert.equal(t.result.eligibility.status, 'eligible');
      assert.ok((t.events ?? []).length > 0);
      assert.deepEqual(t.usage?.reportedCost.amount, { value: '1000000' });
    }
    assert.equal(r.setup.workspaces.liveWorkspaces, 0, 'every workspace is destroyed');
  });

  it('flags unauthorized changes as policy violations without evaluating them', async () => {
    const evaluator = referenceEvaluator(Buffer.alloc(0));
    const r = await run({ models: ['mock-model-a'], trials: 1, behaviorFor: () => 'policy-violation', evaluator: () => evaluator });
    assertValid(r);
    const t = r.records.trials[0];
    assert.equal(t?.result.execution.status, 'policy_violation');
    assert.equal(t?.result.evaluation.status, 'not_evaluated');
    assert.equal(evaluator.calls, 0);
  });

  it('aborts on model mismatch after recording the excluded trial (default policy)', async () => {
    const r = await run({ behaviorFor: byModel({ 'mock-model-a': 'model-mismatch', 'mock-model-b': 'model-mismatch' }) });
    assertValid(r);
    assert.equal(r.summary.abortReason, 'model_mismatch');
    assert.equal(r.summary.attempted, 1);
    assert.equal(r.records.trials[0]?.result.eligibility.status, 'excluded');
    assert.equal(r.records.manifest.status, 'incomplete');
  });

  it('aborts when the session stop cannot be verified', async () => {
    const r = await run({ behaviorFor: () => 'dispose-failure' });
    assertValid(r);
    assert.equal(r.summary.abortReason, 'session_stop_unverified');
    assert.equal(r.summary.attempted, 1);
  });

  it('aborts when workspace cleanup fails', async () => {
    const r = await run({ failWorkspaceDestroy: true });
    assert.equal(r.summary.abortReason, 'workspace_cleanup_failed');
    assert.equal(r.summary.attempted, 1);
  });

  it('aborts when the evaluator container is not verified removed', async () => {
    const r = await run({ evaluator: (ref) => referenceEvaluator(ref, { stopped: false }) });
    assert.equal(r.summary.abortReason, 'evaluator_stop_unverified');
  });

  it('continues after a timeout once the stop is verified, without evaluating the timed-out trial', async () => {
    const r = await run({ behaviorFor: byModel({ 'mock-model-a': 'timeout' }) });
    assertValid(r);
    assert.equal(r.summary.abortReason, null);
    const timeouts = r.records.trials.filter((t) => t.result.execution.status === 'timeout');
    assert.equal(timeouts.length, 2);
    for (const t of timeouts) {
      assert.equal(t.result.evaluation.status, 'not_evaluated');
      assert.equal(t.result.eligibility.status, 'unverified', 'no model was observed before the timeout');
    }
  });

  it('keeps missing usage as missing and marks it unverified when usage is required', async () => {
    const r = await run({ models: ['mock-model-a'], trials: 1, behaviorFor: () => 'missing-usage', settings: { requireUsage: true } });
    assertValid(r);
    const t = r.records.trials[0];
    assert.equal(t?.usage?.completeness, 'missing');
    assert.deepEqual(t?.usage?.totals.input, { value: null, reason: 'not_collected' });
    assert.equal(t?.result.eligibility.status, 'unverified');
  });

  it('stops new trials when the budget is reached and when cost cannot be tracked', async () => {
    const reached = await run({ settings: { budget: { unit: 'nano_aiu', limit: '2000000' } } });
    assertValid(reached);
    assert.deepEqual([reached.summary.attempted, reached.summary.abortReason], [2, 'budget_exceeded']);
    const untracked = await run({ behaviorFor: () => 'missing-usage', settings: { budget: { unit: 'nano_aiu', limit: '2000000' } } });
    assert.deepEqual([untracked.summary.attempted, untracked.summary.abortReason], [1, 'budget_untrackable']);
  });

  it('aborts when a completed run reports no observed model', async () => {
    const setup = await engineSetup({ models: ['mock-model-a'], trials: 1 });
    const adapter = setup.deps.adapter;
    const original = adapter.createSession.bind(adapter);
    adapter.createSession = async (config, signal) => {
      const session = await original(config, signal);
      const execute = session.execute.bind(session);
      session.execute = async (request, s) => ({ ...(await execute(request, s)), observedModels: [] });
      return session;
    };
    const r = await runExperiment(setup.deps, setup.input, new AbortController().signal);
    assert.equal(r.summary.abortReason, 'model_unverified');
    assert.equal(r.records.trials[0]?.result.eligibility.status, 'unverified');
  });

  it('stops before the next trial when cancelled', async () => {
    const setup = await engineSetup({});
    const controller = new AbortController();
    controller.abort();
    const r = await runExperiment(setup.deps, setup.input, controller.signal);
    assert.deepEqual(r.summary, { planned: 4, attempted: 0, notStarted: 4, abortReason: 'cancelled' });
    assert.equal(r.records.manifest.status, 'aborted');
    assertValid(r);
  });

  it('measures durations without adding API time to the total', async () => {
    const r = await run({ models: ['mock-model-a'], trials: 1 });
    const d = r.records.trials[0]?.result.timing.durationsMs;
    assert.deepEqual(d?.api, { value: null, reason: 'unsupported' });
    for (const key of ['workspace', 'initialization', 'agent', 'usage', 'evaluation', 'cleanup', 'total'] as const) {
      assert.equal(typeof d?.[key].value, 'number', key);
    }
  });
});
