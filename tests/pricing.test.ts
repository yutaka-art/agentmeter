import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { estimateCost } from '../src/domain/cost/cost-analyzer.js';
import type { ModelPricing } from '../src/domain/models/model-snapshot.js';
import type { UsageRecord } from '../src/domain/profiling/usage.js';
import { mapModelDetails, mapPricing } from '../src/infrastructure/copilot/model-mapping.js';
import { resolve } from 'node:path';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import { REPO_ROOT } from './support/paths.js';

let validator: SchemaValidator;
before(async () => {
  validator = new SchemaValidator(await loadSchemaSet(resolve(REPO_ROOT, 'schemas')));
});
const valid = (doc: unknown) => validator.validate('agentmeter.model-snapshot', doc).ok;

const o = (value: number) => ({ value, reason: null });
const tokens = (input: number, cacheRead: number, cacheWrite: number, output: number) => ({ input: o(input), cacheRead: o(cacheRead), cacheWrite: o(cacheWrite), output: o(output), reasoning: o(0) });

/** Prices equal to the empirical rule (200 / 10 / 250 / 1000 × 1000 Nano AIU per token), per 1 token. */
const EMPIRICAL_AS_PRICES: ModelPricing = {
  source: 'copilot-models-list',
  unit: 'nano_aiu',
  multiplier: '1',
  batchSize: 1,
  standard: { input: '200000', output: '1000000', cacheRead: '10000', cacheWrite: '250000', cacheWrite1h: null, maxPromptTokens: 100000 },
  longContext: { input: '400000', output: '1500000', cacheRead: '20000', cacheWrite: '500000', cacheWrite1h: null, maxPromptTokens: 1000000 },
  discountPercent: null,
  promo: null,
};

const usage = (calls: { model: string | null; t: ReturnType<typeof tokens> }[], over: Partial<UsageRecord> = {}): UsageRecord =>
  ({
    kind: 'agentmeter.usage',
    schemaVersion: 1,
    completeness: 'complete',
    inputIncludesCache: true,
    calls: calls.map((c) => ({ model: c.model, tokens: c.t, reportedCost: { unit: 'nano_aiu', amount: { value: null, reason: 'not_collected' } } })),
    totals: calls[0]?.t ?? tokens(0, 0, 0, 0),
    ...over,
  }) as unknown as UsageRecord;

describe('model catalog pricing (host mapping)', () => {
  it('keeps valid published values and nulls everything malformed', () => {
    const models = mapModelDetails(['gpt-6.2-sol', 'other', 'bad id!'], [
      { id: 'gpt-6.2-sol', name: 'GPT 6.2 Sol', vendor: 'Azure OpenAI', efforts: ['low', 'high', 'low'], billing: { unit: 'nano_aiu', multiplier: '1', batchSize: 1000, standard: { input: '200', output: '1000', cacheRead: '10', cacheWrite: '250', cacheWrite1h: null, maxPromptTokens: 128000 }, longContext: null, discountPercent: null, promo: null } },
      { id: 'other', name: '<script>', vendor: 42, billing: { unit: 'usd', multiplier: '1e3', batchSize: -1, standard: { input: '-1', output: 'NaN' }, promo: { discountPercent: 150, endsAt: 'tomorrow' } } },
    ]);
    assert.equal(models.length, 2, 'invalid ids are dropped');
    const [a, b] = models;
    assert.ok(a && b);
    assert.deepEqual([a.displayName, a.vendor, a.supportedEfforts, a.pricing?.unit, a.pricing?.standard?.input], ['GPT 6.2 Sol', 'Azure OpenAI', ['low', 'high'], 'nano_aiu', '200']);
    assert.deepEqual([b.displayName, b.vendor, b.pricing?.unit, b.pricing?.multiplier, b.pricing?.batchSize, b.pricing?.standard, b.pricing?.promo], [null, null, null, null, null, null, { discountPercent: null, endsAt: null }]);
    assert.equal(mapPricing(undefined), null);
  });

  it('model snapshots with pricing are schema-valid, and older snapshots without it stay valid', () => {
    const snapshot = (models: unknown[]) => ({ kind: 'agentmeter.model-snapshot', schemaVersion: 1, experimentId: 'exp-1', capturedAt: '2026-11-28T00:00:00.000Z', origin: 'live', models });
    const base = { modelId: 'gpt-6.2-sol', displayName: null, vendor: null, provider: null, capabilities: {}, supportedEfforts: null };
    assert.equal(valid(snapshot([{ ...base, pricing: EMPIRICAL_AS_PRICES }])), true);
    assert.equal(valid(snapshot([base])), true);
    assert.equal(valid(snapshot([{ ...base, pricing: { ...EMPIRICAL_AS_PRICES, multiplier: '1e3' } }])), false);
  });
});

describe('estimated cost from published prices', () => {
  const pricingFor = (id: string) => (id === 'gpt-6.2-sol' ? EMPIRICAL_AS_PRICES : null);

  it('equals the reported cost of the live check when prices match the empirical rule', () => {
    // live-check 2026-11-26: input 3050 (incl. cache) / cacheRead 0 / cacheWrite 3047 / output 5 → 767350000 Nano AIU
    const e = estimateCost(usage([{ model: 'gpt-6.2-sol', t: tokens(3050, 0, 3047, 5) }]), 'gpt-6.2-sol', pricingFor);
    assert.deepEqual([e.status, e.basis, e.total], ['calculated', 'per_call', '767350000']);
    assert.ok(e.warnings.includes('catalog_prices_experimental'));
    assert.ok(e.warnings.includes('cache_write_1h_not_distinguished'));
  });

  it('uses exact decimals, batch sizes, AI-credit units and rounds half up once', () => {
    const credits: ModelPricing = { ...EMPIRICAL_AS_PRICES, unit: 'ai_credits', batchSize: 3, standard: { input: '0.000000001', output: '0', cacheRead: '0', cacheWrite: '0', cacheWrite1h: null, maxPromptTokens: null } };
    // 2 tokens × 1 nano / 3 = 0.666… → 1
    assert.equal(estimateCost(usage([{ model: 'm', t: tokens(2, 0, 0, 0) }]), 'm', () => credits).total, '1');
    // 1 token × 1 nano / 3 = 0.333… → 0
    assert.equal(estimateCost(usage([{ model: 'm', t: tokens(1, 0, 0, 0) }]), 'm', () => credits).total, '0');
  });

  it('switches to the long-context tier per call and refuses to guess when it cannot', () => {
    const big = tokens(150000, 0, 0, 10);
    const e = estimateCost(usage([{ model: 'gpt-6.2-sol', t: big }]), 'gpt-6.2-sol', pricingFor);
    assert.deepEqual([e.status, e.total], ['calculated', String(150000 * 400000 + 10 * 1500000)]);
    assert.ok(e.warnings.includes('long_context_tier_applied'));
    const noLong = estimateCost(usage([{ model: 'gpt-6.2-sol', t: big }]), 'gpt-6.2-sol', () => ({ ...EMPIRICAL_AS_PRICES, longContext: null }));
    assert.equal(noLong.status, 'unsupported');
    const totalsOnly = estimateCost(usage([], { totals: big }), 'gpt-6.2-sol', pricingFor);
    assert.equal(totalsOnly.status, 'incomplete', 'tier cannot be decided from totals');
  });

  it('is unsupported without prices or unit, and incomplete without cache semantics', () => {
    const one = usage([{ model: 'x', t: tokens(10, 0, 0, 1) }]);
    assert.equal(estimateCost(one, 'x', pricingFor).status, 'unsupported');
    assert.equal(estimateCost(usage([{ model: 'gpt-6.2-sol', t: tokens(10, 0, 0, 1) }]), 'gpt-6.2-sol', () => ({ ...EMPIRICAL_AS_PRICES, unit: null })).status, 'unsupported');
    assert.equal(estimateCost(usage([{ model: 'gpt-6.2-sol', t: tokens(10, 0, 0, 1) }], { inputIncludesCache: 'unknown' }), 'gpt-6.2-sol', pricingFor).status, 'incomplete');
  });
});
