import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { MockAgentAdapter } from '../src/infrastructure/mock/mock-adapter.js';
import type { MockBehavior } from '../src/infrastructure/mock/mock-adapter.js';
import { FixedClock } from '../src/infrastructure/mock/fixed-clock.js';
import { EventRecorder } from '../src/domain/profiling/agent-event.js';
import type { AdapterEvent } from '../src/domain/profiling/agent-event.js';
import { determineModelMatch } from '../src/domain/models/model-snapshot.js';
import { checkEventSequence } from '../src/domain/benchmark/consistency.js';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import type { SessionConfig } from '../src/ports/session/agent-session.js';
import { runAdapterContract } from './support/adapter-contract.js';
import { REPO_ROOT } from './support/paths.js';

runAdapterContract({
  name: 'mock',
  makeAdapter: () => new MockAgentAdapter({ clock: new FixedClock() }),
  makeBlockingAdapter: () => new MockAgentAdapter({ clock: new FixedClock(), behaviorFor: () => 'cancel' }),
});

const config = (overrides: Partial<SessionConfig> = {}): SessionConfig => ({
  experimentId: 'exp-mock',
  trialId: 'trial-001',
  modelId: 'mock-model-a',
  mode: 'coding',
  effort: null,
  workspace: { id: 'ws-1' },
  timeoutMs: 50,
  ...overrides,
});

async function runBehavior(behavior: MockBehavior, overrides: Partial<SessionConfig> = {}) {
  const clock = new FixedClock();
  const adapter = new MockAgentAdapter({ clock, behaviorFor: () => behavior });
  await adapter.initialize(new AbortController().signal);
  const session = await adapter.createSession(config(overrides), new AbortController().signal);
  const events: AdapterEvent[] = [];
  session.onEvent((event) => events.push(event));
  const outcome = await session.execute({ prompt: 'fix the bug' }, new AbortController().signal);
  const usage = await session.getUsage();
  const stop = await session.dispose();
  await adapter.dispose();
  return { outcome, usage, stop, events, types: events.map((e) => e.type), clock };
}

let validator: SchemaValidator;
before(async () => {
  validator = new SchemaValidator(await loadSchemaSet(resolve(REPO_ROOT, 'schemas')));
});

describe('mock adapter behaviours', () => {
  it('correct: completes with matched model, complete usage and exact Nano AIU', async () => {
    const r = await runBehavior('correct');
    assert.equal(r.outcome.status, 'completed');
    assert.equal(determineModelMatch('mock-model-a', r.outcome.observedModels), 'matched');
    assert.equal(r.usage.completeness, 'complete');
    assert.deepEqual(r.usage.reportedCost.amount, { value: '1000000' });
    assert.deepEqual(r.usage.counts.usageEvents, { value: 1 });
    assert.deepEqual(r.types, ['session.started', 'model_request.started', 'usage', 'model_request.completed', 'file.changed', 'session.completed']);
  });

  it('incorrect: completes normally; correctness is decided only by the evaluator', async () => {
    const r = await runBehavior('incorrect');
    assert.equal(r.outcome.status, 'completed');
    assert.equal(r.outcome.responseText, 'mock incorrect answer');
  });

  it('timeout and error are statuses, not exceptions', async () => {
    assert.equal((await runBehavior('timeout')).outcome.status, 'timeout');
    const error = await runBehavior('error');
    assert.equal(error.outcome.status, 'error');
    assert.equal(error.usage.completeness, 'missing');
  });

  it('missing-usage: usage is missing with reasons, never zero-filled', async () => {
    const r = await runBehavior('missing-usage');
    assert.equal(r.usage.completeness, 'missing');
    assert.deepEqual(r.usage.totals.input, { value: null, reason: 'not_collected' });
    assert.deepEqual(r.usage.counts.usageEvents, { value: 0 });
    assert.deepEqual(r.usage.counts.modelRequestsCompleted, { value: 1 });
    assert.ok(!r.types.includes('usage'));
  });

  it('model-mismatch and multi-model are observable', async () => {
    const mismatch = await runBehavior('model-mismatch');
    assert.equal(determineModelMatch('mock-model-a', mismatch.outcome.observedModels), 'mismatch');
    const multi = await runBehavior('multi-model');
    assert.deepEqual(multi.outcome.observedModels, ['mock-model-a', 'mock-model-b']);
    assert.equal(determineModelMatch('mock-model-a', multi.outcome.observedModels), 'mismatch');
    assert.equal(multi.usage.calls.length, 2);
    assert.deepEqual(multi.usage.counts.modelRequestsStarted, { value: 2 });
  });

  it('permission-denied alone is reported as facts, not as a policy violation', async () => {
    const r = await runBehavior('permission-denied');
    assert.equal(r.outcome.status, 'completed');
    assert.ok(r.types.includes('permission.resolved'));
  });

  it('policy-violation reports the forbidden change as a fact for the guard to judge', async () => {
    const r = await runBehavior('policy-violation');
    const change = r.events.find((e) => e.type === 'file.changed');
    assert.equal(change?.payload.path, 'tests/public.test.mjs');
  });

  it('gap emits a gap event', async () => {
    assert.ok((await runBehavior('gap')).types.includes('gap'));
  });

  it('dispose-failure reports stopped:false with errors', async () => {
    const r = await runBehavior('dispose-failure');
    assert.equal(r.stop.stopped, false);
    assert.ok(r.stop.errors.length > 0);
  });

  it('runtime stop failure is reported by the adapter', async () => {
    const adapter = new MockAgentAdapter({ clock: new FixedClock(), failRuntimeStop: true });
    assert.deepEqual(await adapter.dispose(), { stopped: false, errors: ['mock runtime stop failure'] });
  });

  it('effort is reported as applied or provider-default', async () => {
    assert.equal((await runBehavior('correct')).outcome.effort.status, 'provider-default');
    const applied = await runBehavior('correct', { effort: 'high' });
    assert.deepEqual(applied.outcome.effort, { applied: 'high', observed: null, status: 'applied' });
  });

  it('chat sessions never emit tool or file events', async () => {
    const r = await runBehavior('correct', { mode: 'chat', workspace: null });
    assert.ok(!r.types.some((t) => t.startsWith('tool.') || t === 'file.changed'));
  });
});

describe('event recording', () => {
  it('assigns sequence and ids and produces schema-valid AgentEvents', async () => {
    const r = await runBehavior('multi-model');
    const recorder = new EventRecorder({ experimentId: 'exp-mock', trialId: 'trial-001', sessionId: 'mock-session-1', adapter: 'mock' });
    for (const event of r.events) recorder.record(event, r.clock.nowIso());
    assert.deepEqual(checkEventSequence(recorder.events), []);
    for (const event of recorder.events) {
      const result = validator.validate('agentmeter.agent-event', event);
      assert.ok(result.ok, JSON.stringify(result));
    }
  });

  it('usage snapshots wrap into schema-valid usage documents for every behaviour', async () => {
    for (const behavior of ['correct', 'missing-usage', 'multi-model', 'error', 'timeout'] as const) {
      const r = await runBehavior(behavior);
      const doc = { kind: 'agentmeter.usage', schemaVersion: 1, experimentId: 'exp-mock', trialId: 'trial-001', origin: 'mock', ...r.usage };
      const result = validator.validate('agentmeter.usage', doc);
      assert.ok(result.ok, `${behavior}: ${JSON.stringify(result)}`);
    }
  });
});
