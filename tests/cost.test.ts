import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { observed, missing } from '../src/domain/common.js';
import { EMPIRICAL_RULE_V1, analyzeCost, cacheReadRatio, recalculate, reconcile } from '../src/domain/cost/cost-analyzer.js';
import type { CallUsage, UsageRecord } from '../src/domain/profiling/usage.js';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import { runExperiment } from '../src/application/use-cases/run-experiment.js';
import { engineSetup } from './support/engine-fixture.js';
import { REPO_ROOT } from './support/paths.js';

type Call = [input: number, cacheRead: number, cacheWrite: number, output: number, reasoning: number];
const call = ([input, cacheRead, cacheWrite, output, reasoning]: Call, model = 'gpt-6.2-sol'): CallUsage => ({
  model,
  tokens: { input: observed(input), cacheRead: observed(cacheRead), cacheWrite: observed(cacheWrite), output: observed(output), reasoning: observed(reasoning) },
  reportedCost: { unit: 'nano_aiu', amount: missing('not_collected') },
});
function usage(calls: Call[], reported: string | null, overrides: Partial<UsageRecord> = {}): UsageRecord {
  const sum = (i: number) => calls.reduce((a, c) => a + (c[i] ?? 0), 0);
  return {
    kind: 'agentmeter.usage', schemaVersion: 1, experimentId: 'exp-cost', trialId: 'trial-001', origin: 'live',
    completeness: 'complete', inputIncludesCache: true, outputIncludesReasoning: 'unknown',
    totals: { input: observed(sum(0)), cacheRead: observed(sum(1)), cacheWrite: observed(sum(2)), output: observed(sum(3)), reasoning: observed(sum(4)) },
    counts: { usageEvents: observed(calls.length), modelRequestsStarted: missing('unsupported'), modelRequestsCompleted: missing('unsupported'), toolStarts: observed(0) },
    reportedCost: { unit: 'nano_aiu', amount: reported === null ? missing('not_collected') : observed(reported) },
    calls: calls.map((c) => call(c)),
    ...overrides,
  };
}

/** Per-call token data and reported totals from docs/evidence (live runs 2026-11-26). */
const LIVE: [string, Call[], string][] = [
  ['live-check smoke', [[3050, 0, 3047, 5, 0]], '767350000'],
  ['live B01 run 2', [[3748, 0, 3745, 54, 0], [3858, 3745, 110, 21, 0], [3908, 3855, 50, 85, 42]], '1214050000'],
  ['live B01 run 3', [[3749, 1806, 1940, 54, 0], [3829, 3746, 80, 80, 0], [4238, 3826, 409, 129, 14]], '965830000'],
  ['live B01 run 6', [[4129, 0, 4126, 59, 0], [4443, 4126, 314, 94, 12], [4562, 4440, 119, 24, 0], [4725, 4559, 163, 57, 0]], '1548150000'],
];

describe('cost recalculation (empirical rule v1)', () => {
  for (const [name, calls, reported] of LIVE) {
    it(`matches reported cost exactly per call: ${name}`, () => {
      const u = usage(calls, reported);
      const r = recalculate(u);
      assert.equal(r.status, 'calculated');
      assert.equal(r.basis, 'per_call');
      assert.equal(r.total, reported);
      assert.deepEqual(reconcile(u.reportedCost.amount, true, r), { status: 'matched', difference: '0' });
    });
  }

  it('matches the PoC log-01 trial from totals (aggregate only)', () => {
    const u = usage([], '4769220000', {
      totals: { input: observed(73289), cacheRead: observed(58172), cacheWrite: observed(15102), output: observed(409), reasoning: observed(0) },
      calls: [],
    });
    const r = recalculate(u);
    assert.equal(r.basis, 'totals');
    assert.equal(r.total, '4769220000');
    assert.ok(r.warnings.some((w) => w.startsWith('aggregate_only')));
  });

  it('reports a signed difference on mismatch and never overwrites reported cost', () => {
    const u = usage([[3050, 0, 3047, 5, 0]], '767350001');
    const rec = reconcile(u.reportedCost.amount, true, recalculate(u));
    assert.deepEqual(rec, { status: 'mismatch', difference: '-1' });
    assert.deepEqual(u.reportedCost.amount, { value: '767350001' });
  });

  it('is exact beyond Number precision', () => {
    const big = 2 ** 52;
    const r = recalculate(usage([[big, 0, 0, big, 0]], null));
    assert.equal(r.total, ((BigInt(big) * 200n + BigInt(big) * 1000n) * 1000n).toString());
  });

  it('does not compute for unknown cache semantics, unvalidated models or missing tokens', () => {
    assert.equal(recalculate(usage([[1, 0, 0, 1, 0]], '1', { inputIncludesCache: 'unknown' })).status, 'incomplete');
    const other = usage([[1, 0, 0, 1, 0]], '1');
    assert.equal(recalculate({ ...other, calls: [call([1, 0, 0, 1, 0], 'claude-sonnet-5.5')] }).status, 'unsupported');
    const partial = usage([], null, { completeness: 'missing', calls: [], totals: { ...usage([], null).totals, input: missing('not_collected') } });
    assert.equal(recalculate(partial).status, 'incomplete');
    assert.equal(recalculate(usage([[1, 5, 0, 1, 0]], '1')).status, 'invalid', 'negative uncached input');
  });

  it('distinguishes unavailable, incomplete and unsupported reconciliation', () => {
    const u = usage([[3050, 0, 3047, 5, 0]], null);
    assert.equal(reconcile(u.reportedCost.amount, true, recalculate(u)).status, 'unavailable');
    assert.equal(reconcile(observed('1'), false, recalculate(usage([[3050, 0, 3047, 5, 0]], '1'))).status, 'incomplete');
  });

  it('defines the cache read ratio only when meaningful', () => {
    assert.equal(cacheReadRatio(usage([[100, 25, 0, 1, 0]], null)), 0.25);
    assert.equal(cacheReadRatio(usage([[0, 0, 0, 1, 0]], null)), null);
    assert.equal(cacheReadRatio(usage([[100, 25, 0, 1, 0]], null, { inputIncludesCache: false })), null);
  });

  it('documents the rule as empirical and validated for observed models only', () => {
    assert.equal(EMPIRICAL_RULE_V1.applicability, 'empirical');
    assert.deepEqual(EMPIRICAL_RULE_V1.validatedModels, ['gpt-6.2-sol']);
  });
});

describe('experiment cost analysis', () => {
  let validator: SchemaValidator;
  before(async () => {
    validator = new SchemaValidator(await loadSchemaSet(resolve(REPO_ROOT, 'schemas')));
  });

  it('totals over all attempted trials and divides by eligible passes only', async () => {
    const setup = await engineSetup({ behaviorFor: (m) => (m === 'mock-model-a' ? 'correct' : 'incorrect') });
    const run = await runExperiment(setup.deps, setup.input, new AbortController().signal);
    const analysis = analyzeCost(run.records, '2026-11-26T10:00:00.000Z');
    const result = validator.validate('agentmeter.cost-analysis', analysis);
    assert.ok(result.ok, JSON.stringify(result));
    const [a, b] = analysis.configurations;
    assert.deepEqual([a?.attempted, a?.reportedTotal, a?.eligiblePassed, a?.costPerSuccess], [2, '2000000', 2, { quotient: '1000000', remainder: '0' }]);
    assert.deepEqual([b?.attempted, b?.reportedTotal, b?.eligiblePassed, b?.costPerSuccess], [2, '2000000', 0, null], 'no successes: no cost per success');
    for (const t of analysis.trials) assert.equal(t.recalculated.status, 'unsupported', 'mock models are not validated for the empirical rule');
  });

  it('never reports a total when coverage is incomplete', async () => {
    const setup = await engineSetup({ models: ['mock-model-a'], behaviorFor: (_m, trialId) => (trialId === 'trial-001' ? 'missing-usage' : 'correct') });
    const run = await runExperiment(setup.deps, setup.input, new AbortController().signal);
    const [c] = analyzeCost(run.records, '2026-11-26T10:00:00.000Z').configurations;
    assert.deepEqual([c?.attempted, c?.withReportedCost, c?.reportedCoverage, c?.reportedTotal, c?.reportedKnownSubtotal, c?.costPerSuccess], [2, 1, 0.5, null, '1000000', null]);
  });
});
