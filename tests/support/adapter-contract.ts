import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CAPABILITY_STATES } from '../../src/domain/models/model-snapshot.js';
import { AGENT_EVENT_TYPES } from '../../src/domain/profiling/agent-event.js';
import type { AdapterEvent } from '../../src/domain/profiling/agent-event.js';
import { EXECUTION_STATUSES } from '../../src/domain/benchmark/trial.js';
import { AgentAdapterError } from '../../src/domain/errors/agent-adapter-error.js';
import { ADAPTER_CAPABILITY_NAMES, DIAGNOSTIC_AREAS, DIAGNOSTIC_STATUSES } from '../../src/ports/agent-adapter/agent-adapter.js';
import type { AgentAdapter } from '../../src/ports/agent-adapter/agent-adapter.js';
import type { SessionConfig } from '../../src/ports/session/agent-session.js';

/**
 * Adapter contract suite (agent-adapter.md). Every AgentAdapter implementation must pass it.
 * `makeAdapter` returns an adapter whose sessions complete normally unless aborted, and
 * `makeBlockingAdapter` one whose sessions run until aborted or timed out.
 */
export interface ContractSubject {
  readonly name: string;
  makeAdapter(): AgentAdapter;
  makeBlockingAdapter(): AgentAdapter;
}

const signal = () => new AbortController().signal;

function chatConfig(modelId: string, overrides: Partial<SessionConfig> = {}): SessionConfig {
  return {
    experimentId: 'exp-contract',
    trialId: 'trial-001',
    modelId,
    mode: 'chat',
    effort: null,
    workspace: null,
    timeoutMs: 5_000,
    ...overrides,
  };
}

async function ready(adapter: AgentAdapter): Promise<string> {
  await adapter.initialize(signal());
  const models = await adapter.listModels(signal());
  const first = models[0];
  assert.ok(first, 'adapter must list at least one model');
  return first.modelId;
}

async function rejectsWith(promise: Promise<unknown>, code: AgentAdapterError['code']): Promise<void> {
  await assert.rejects(promise, (error: unknown) => error instanceof AgentAdapterError && error.code === code);
}

export function runAdapterContract(subject: ContractSubject): void {
  describe(`adapter contract: ${subject.name}`, () => {
    it('requires initialize() before discovery', async () => {
      await rejectsWith(subject.makeAdapter().listModels(signal()), 'not_initialized');
    });

    it('lists models with three-valued capabilities and unique ids', async () => {
      const adapter = subject.makeAdapter();
      await adapter.initialize(signal());
      const models = await adapter.listModels(signal());
      assert.equal(new Set(models.map((m) => m.modelId)).size, models.length);
      for (const model of models) {
        for (const state of Object.values(model.capabilities)) assert.ok(CAPABILITY_STATES.includes(state));
        const caps = adapter.getCapabilities(model.modelId);
        assert.deepEqual(Object.keys(caps).sort(), [...ADAPTER_CAPABILITY_NAMES].sort());
        for (const state of Object.values(caps)) assert.ok(CAPABILITY_STATES.includes(state));
      }
      await adapter.dispose();
    });

    it('reports diagnostics with known areas and statuses', async () => {
      const report = await subject.makeAdapter().diagnose(signal());
      assert.ok(report.checks.length > 0);
      for (const check of report.checks) {
        assert.ok(DIAGNOSTIC_AREAS.includes(check.area));
        assert.ok(DIAGNOSTIC_STATUSES.includes(check.status));
      }
    });

    it('fails closed for unknown models, unsupported effort and invalid session config', async () => {
      const adapter = subject.makeAdapter();
      const modelId = await ready(adapter);
      await rejectsWith(adapter.createSession(chatConfig('no-such-model'), signal()), 'unknown_model');
      await rejectsWith(adapter.createSession(chatConfig(modelId, { effort: 'no-such-effort' }), signal()), 'unsupported_effort');
      await rejectsWith(adapter.createSession(chatConfig(modelId, { workspace: { id: 'w' } }), signal()), 'invalid_session_config');
      await rejectsWith(adapter.createSession(chatConfig(modelId, { mode: 'coding' }), signal()), 'invalid_session_config');
      await rejectsWith(adapter.createSession(chatConfig(modelId, { timeoutMs: 0 }), signal()), 'invalid_session_config');
      await adapter.dispose();
    });

    it('executes one prompt, emits only known event types, and supports unsubscribe', async () => {
      const adapter = subject.makeAdapter();
      const modelId = await ready(adapter);
      const session = await adapter.createSession(chatConfig(modelId), signal());
      const seen: AdapterEvent[] = [];
      const late: AdapterEvent[] = [];
      const unsubscribe = session.onEvent((event) => seen.push(event));
      session.onEvent((event) => late.push(event))();
      const outcome = await session.execute({ prompt: 'Reply with exactly OK.' }, signal());
      unsubscribe();
      assert.ok(EXECUTION_STATUSES.includes(outcome.status));
      assert.ok(seen.length > 0, 'events must be emitted');
      assert.equal(late.length, 0, 'unsubscribed listener must not receive events');
      for (const event of seen) assert.ok(AGENT_EVENT_TYPES.includes(event.type));
      await rejectsWith(session.execute({ prompt: 'again' }, signal()), 'session_busy');
      assert.deepEqual(await session.dispose(), { stopped: true, errors: [] });
      await adapter.dispose();
    });

    it('reports cancelled when the signal is aborted, and still returns usage', async () => {
      const adapter = subject.makeBlockingAdapter();
      const modelId = await ready(adapter);
      const session = await adapter.createSession(chatConfig(modelId, { timeoutMs: 60_000 }), signal());
      const controller = new AbortController();
      const running = session.execute({ prompt: 'p' }, controller.signal);
      controller.abort();
      const outcome = await running;
      assert.equal(outcome.status, 'cancelled');
      const usage = await session.getUsage();
      assert.ok(['complete', 'partial', 'missing'].includes(usage.completeness));
      await session.dispose();
      await adapter.dispose();
    });

    it('reports timeout when the session deadline passes', async () => {
      const adapter = subject.makeBlockingAdapter();
      const modelId = await ready(adapter);
      const session = await adapter.createSession(chatConfig(modelId, { timeoutMs: 20 }), signal());
      assert.equal((await session.execute({ prompt: 'p' }, signal())).status, 'timeout');
      await session.dispose();
      await adapter.dispose();
    });

    it('session.abort() ends a running execution', async () => {
      const adapter = subject.makeBlockingAdapter();
      const modelId = await ready(adapter);
      const session = await adapter.createSession(chatConfig(modelId, { timeoutMs: 60_000 }), signal());
      const running = session.execute({ prompt: 'p' }, signal());
      await session.abort('test');
      assert.equal((await running).status, 'cancelled');
      await session.dispose();
      await adapter.dispose();
    });

    it('dispose is idempotent and blocks further use', async () => {
      const adapter = subject.makeAdapter();
      const modelId = await ready(adapter);
      const session = await adapter.createSession(chatConfig(modelId), signal());
      assert.equal((await session.dispose()).stopped, true);
      assert.equal((await session.dispose()).stopped, true);
      await rejectsWith(session.execute({ prompt: 'p' }, signal()), 'disposed');
      assert.equal((await adapter.dispose()).stopped, true);
      assert.equal((await adapter.dispose()).stopped, true);
      await rejectsWith(adapter.listModels(signal()), 'disposed');
    });
  });
}
