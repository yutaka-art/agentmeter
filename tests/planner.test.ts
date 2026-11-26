import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PlanError, createPlan, isAutoRoutedModel, orderTrials } from '../src/domain/benchmark/planner.js';
import type { PlanRequest } from '../src/domain/benchmark/planner.js';
import { checkPlan } from '../src/domain/benchmark/consistency.js';
import type { ModelInfo } from '../src/domain/models/model-snapshot.js';

const model = (modelId: string): ModelInfo => ({ modelId, displayName: null, vendor: null, provider: null, capabilities: {}, supportedEfforts: null });
const HASH = 'a'.repeat(64);
const request = (overrides: Partial<PlanRequest> = {}): PlanRequest => ({
  experimentId: 'exp-plan',
  createdAt: '2026-11-26T00:00:00.000Z',
  models: [model('m-a'), model('m-b'), model('m-c'), model('auto')],
  configurations: [{ modelId: 'm-a', effort: null }, { modelId: 'm-b', effort: null }],
  scenarioIds: ['B01'],
  trials: 3,
  strategy: 'balanced',
  seed: 42,
  settings: { timeoutSeconds: 120, evaluationTimeoutSeconds: 60, cacheStrategy: 'natural', requireUsage: false, budget: null },
  snapshots: { models: { path: 'snapshots/models.json', sha256: HASH }, scenarios: { path: 'snapshots/scenarios.json', sha256: HASH } },
  ...overrides,
});
const codeOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    if (error instanceof PlanError) return error.code;
    throw error;
  }
  return 'no error';
};

describe('plan creation', () => {
  it('creates a consistent, frozen plan with sequential trial ids', () => {
    const plan = createPlan(request());
    assert.equal(plan.trials.length, 6);
    assert.deepEqual(plan.trials.map((t) => t.sequence), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(plan.trials.map((t) => t.trialId).slice(0, 2), ['trial-001', 'trial-002']);
    assert.deepEqual(checkPlan(plan), []);
    assert.ok(Object.isFrozen(plan));
  });

  it('is deterministic for a seed and balanced across rounds', () => {
    assert.deepEqual(createPlan(request()).trials, createPlan(request()).trials);
    const plan = createPlan(request());
    const firstByRound = [1, 2, 3].map((r) => plan.trials.find((t) => t.round === r)?.configurationId);
    assert.notEqual(firstByRound[0], firstByRound[1], 'balanced rotates the starting configuration each round');
    for (const r of [1, 2, 3]) assert.deepEqual(plan.trials.filter((t) => t.round === r).map((t) => t.configurationId).sort(), ['c01', 'c02']);
  });

  it('orders sequential, round-robin and random strategies', () => {
    const slots = [{ configurationId: 'c01', scenarioId: 'B01' }, { configurationId: 'c02', scenarioId: 'B01' }];
    assert.deepEqual(orderTrials(slots, 2, 'sequential', null).map((t) => t.slot.configurationId), ['c01', 'c01', 'c02', 'c02']);
    assert.deepEqual(orderTrials(slots, 2, 'round-robin', null).map((t) => t.slot.configurationId), ['c01', 'c02', 'c01', 'c02']);
    const random = orderTrials(slots, 5, 'random', 7).map((t) => `${t.slot.configurationId}/${t.round}`);
    assert.deepEqual(random, orderTrials(slots, 5, 'random', 7).map((t) => `${t.slot.configurationId}/${t.round}`));
    assert.equal(new Set(random).size, 10);
  });

  it('rejects auto routing, unknown and duplicate models, mixed effort, too many trials and missing seed', () => {
    assert.equal(codeOf(() => createPlan(request({ configurations: [{ modelId: 'auto', effort: null }] }))), 'auto_model');
    assert.equal(codeOf(() => createPlan(request({ configurations: [{ modelId: 'nope', effort: null }] }))), 'unknown_model');
    assert.equal(codeOf(() => createPlan(request({ configurations: [{ modelId: 'm-a', effort: null }, { modelId: 'm-a', effort: null }] }))), 'duplicate_model');
    assert.equal(codeOf(() => createPlan(request({ configurations: [{ modelId: 'm-a', effort: 'high' }, { modelId: 'm-b', effort: null }] }))), 'mixed_effort');
    assert.equal(codeOf(() => createPlan(request({ trials: 11 }))), 'too_many_trials');
    assert.equal(codeOf(() => createPlan(request({ seed: null }))), 'seed_required');
    assert.equal(codeOf(() => createPlan(request({ trials: 0 }))), 'invalid_trials');
    for (const id of ['auto', 'AUTO', 'auto-claude', 'gpt-fusion-1']) assert.equal(isAutoRoutedModel(id), true, id);
    assert.equal(isAutoRoutedModel('claude-sonnet-5.5'), false);
  });
});
