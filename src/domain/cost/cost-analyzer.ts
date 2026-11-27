import { isObserved } from '../common.js';
import type { Observed, TriState } from '../common.js';
import type { ExperimentRecords, TrialRecords } from '../benchmark/consistency.js';
import type { Versioned } from '../schema-kinds.js';
import type { CallUsage, TokenUsage, UsageRecord } from '../profiling/usage.js';
import type { ModelPricing } from '../models/model-snapshot.js';
import type { NanoAiu } from './nano-aiu.js';
import { nanoAiuFromBigInt, nanoAiuToBigInt } from './nano-aiu.js';

/**
 * Cost Analyzer (cost-analyzer.md, ADR 068–078 range). Pure, BigInt-exact.
 * - Reported cost (from the SDK) is never overwritten.
 * - Recalculated cost uses only a verified or empirical rule and states its applicability.
 * - Reconciliation compares the two with tolerance 0 and a signed difference.
 * - Totals and cost per success use all attempted trials (failed and excluded included).
 */

export interface CostRule {
  readonly ruleId: string;
  readonly ruleVersion: number;
  readonly applicability: 'verified' | 'empirical' | 'unknown';
  /** Nano AIU per token, before the ×1000 scale. */
  readonly rates: { readonly uncachedInput: bigint; readonly cacheRead: bigint; readonly cacheWrite: bigint; readonly output: bigint };
  readonly scale: bigint;
  /** Models for which the rule has been observed to match reported cost exactly. */
  readonly validatedModels: readonly string[];
  readonly evidence: string;
}

/**
 * Empirical normal-pricing rule matched exactly in the PoC (10 coding trials) and in the
 * 2026-11-26 live runs (smoke + 4 B01 runs, per call). Not asserted as the official formula.
 * Reasoning tokens are not added separately (output appears to include them; no double count).
 */
export const EMPIRICAL_RULE_V1: CostRule = {
  ruleId: 'empirical-normal-v1',
  ruleVersion: 1,
  applicability: 'empirical',
  rates: { uncachedInput: 200n, cacheRead: 10n, cacheWrite: 250n, output: 1000n },
  scale: 1000n,
  validatedModels: ['gpt-6.2-sol'],
  evidence: 'docs/evidence/technical-poc-results.md, live-check-2026-11-26.md, live-b01-2026-11-26.md',
};

export const CALCULATION_STATUSES = ['calculated', 'incomplete', 'unsupported', 'invalid'] as const;
export type CalculationStatus = (typeof CALCULATION_STATUSES)[number];
export const RECONCILIATION_STATUSES = ['matched', 'mismatch', 'incomplete', 'unsupported', 'unavailable', 'invalid'] as const;
export type ReconciliationStatus = (typeof RECONCILIATION_STATUSES)[number];

export interface CostBreakdown {
  readonly uncachedInput: NanoAiu;
  readonly cacheRead: NanoAiu;
  readonly cacheWrite: NanoAiu;
  readonly output: NanoAiu;
}

export interface Recalculation {
  readonly status: CalculationStatus;
  readonly applicability: CostRule['applicability'];
  readonly ruleId: string;
  readonly ruleVersion: number;
  readonly basis: 'per_call' | 'totals' | 'none';
  readonly total: NanoAiu | null;
  readonly breakdown: CostBreakdown | null;
  readonly warnings: readonly string[];
}

export interface Reconciliation {
  readonly status: ReconciliationStatus;
  /** recalculated − reported, as a signed integer string; null when not comparable. */
  readonly difference: string | null;
}

export interface TrialCost {
  readonly trialId: string;
  readonly configurationId: string;
  readonly reported: { readonly status: 'complete' | 'incomplete' | 'missing'; readonly amount: NanoAiu | null };
  readonly recalculated: Recalculation;
  readonly reconciliation: Reconciliation;
  /** Estimate from published token prices; separate from reported and recalculated cost. */
  readonly estimated: Estimate;
  /** cacheRead / input when input includes cache; null when undefined or input is 0. */
  readonly cacheReadRatio: number | null;
}

export interface ConfigurationCost {
  readonly configurationId: string;
  readonly attempted: number;
  readonly withReportedCost: number;
  /** withReportedCost / attempted; null when nothing was attempted. */
  readonly reportedCoverage: number | null;
  /** Sum of reported cost over all attempted trials; null unless every attempted trial has it (no partial "total"). */
  readonly reportedTotal: NanoAiu | null;
  /** Sum of the known subtotal, explicitly not a total when coverage < 1. */
  readonly reportedKnownSubtotal: NanoAiu;
  readonly eligiblePassed: number;
  /** reportedTotal ÷ eligible passed (integer division, remainder kept); null for 0 successes or incomplete cost. */
  readonly costPerSuccess: { readonly quotient: NanoAiu; readonly remainder: NanoAiu } | null;
  /** Sum of estimates over all attempted trials; null unless every attempted trial has one. */
  readonly estimatedTotal: NanoAiu | null;
}

export interface CostAnalysis extends Versioned<'agentmeter.cost-analysis'> {
  readonly experimentId: string;
  readonly generatedAt: string;
  readonly unit: 'nano_aiu';
  readonly rule: { readonly ruleId: string; readonly ruleVersion: number; readonly applicability: CostRule['applicability']; readonly validatedModels: readonly string[] };
  readonly trials: readonly TrialCost[];
  readonly configurations: readonly ConfigurationCost[];
}

type TokenCounts = { input: bigint; cacheRead: bigint; cacheWrite: bigint; output: bigint };

function counts(tokens: TokenUsage): TokenCounts | null {
  const values: Observed<number>[] = [tokens.input, tokens.cacheRead, tokens.cacheWrite, tokens.output];
  if (!values.every(isObserved)) return null;
  const [input, cacheRead, cacheWrite, output] = values.map((v) => BigInt(v.value)) as [bigint, bigint, bigint, bigint];
  return { input, cacheRead, cacheWrite, output };
}

function uncached(c: TokenCounts, inputIncludesCache: TriState): bigint | null {
  if (inputIncludesCache === true) return c.input - c.cacheRead - c.cacheWrite;
  if (inputIncludesCache === false) return c.input;
  return null;
}

function applyRule(rule: CostRule, c: TokenCounts, uncachedInput: bigint): { total: bigint; parts: [bigint, bigint, bigint, bigint] } {
  const parts: [bigint, bigint, bigint, bigint] = [
    uncachedInput * rule.rates.uncachedInput * rule.scale,
    c.cacheRead * rule.rates.cacheRead * rule.scale,
    c.cacheWrite * rule.rates.cacheWrite * rule.scale,
    c.output * rule.rates.output * rule.scale,
  ];
  return { total: parts.reduce((a, b) => a + b, 0n), parts };
}

export function recalculate(usage: UsageRecord, rule: CostRule = EMPIRICAL_RULE_V1): Recalculation {
  const base = { applicability: rule.applicability, ruleId: rule.ruleId, ruleVersion: rule.ruleVersion };
  const warnings: string[] = ['tier_not_verified: long-context / 1h-cache pricing is not detected (P1)'];
  if (usage.inputIncludesCache === 'unknown') {
    return { ...base, status: 'incomplete', basis: 'none', total: null, breakdown: null, warnings: [...warnings, 'input_cache_semantics_unknown'] };
  }
  const calls: readonly CallUsage[] = usage.calls;
  const models = new Set(calls.map((c) => c.model));
  if (calls.length > 0 && [...models].some((m) => m === null || !rule.validatedModels.includes(m))) {
    return { ...base, status: 'unsupported', basis: 'none', total: null, breakdown: null, warnings: [...warnings, 'model_not_validated_for_rule'] };
  }
  const sources = calls.length > 0 && calls.every((c) => counts(c.tokens) !== null) ? calls.map((c) => c.tokens) : null;
  let basis: Recalculation['basis'] = 'per_call';
  let tokenSets: TokenUsage[];
  if (sources !== null) tokenSets = [...sources];
  else {
    // Linear rule: totals give the same result as per-call when all calls share the tier.
    if (calls.length === 0 && usage.completeness !== 'complete') {
      return { ...base, status: 'incomplete', basis: 'none', total: null, breakdown: null, warnings: [...warnings, 'usage_incomplete'] };
    }
    basis = 'totals';
    tokenSets = [usage.totals];
    warnings.push('aggregate_only: per-call tokens unavailable, totals used');
  }
  if (calls.length === 0) warnings.push('models_not_observed_per_call');
  const sum: [bigint, bigint, bigint, bigint] = [0n, 0n, 0n, 0n];
  for (const tokens of tokenSets) {
    const c = counts(tokens);
    if (c === null) return { ...base, status: 'incomplete', basis, total: null, breakdown: null, warnings: [...warnings, 'token_counts_missing'] };
    const u = uncached(c, usage.inputIncludesCache);
    if (u === null || u < 0n) return { ...base, status: 'invalid', basis, total: null, breakdown: null, warnings: [...warnings, 'negative_uncached_input'] };
    const { parts } = applyRule(rule, c, u);
    parts.forEach((p, i) => (sum[i] = (sum[i] ?? 0n) + p));
  }
  const total = sum.reduce((a, b) => a + b, 0n);
  return {
    ...base,
    status: 'calculated',
    basis,
    total: nanoAiuFromBigInt(total),
    breakdown: { uncachedInput: nanoAiuFromBigInt(sum[0]), cacheRead: nanoAiuFromBigInt(sum[1]), cacheWrite: nanoAiuFromBigInt(sum[2]), output: nanoAiuFromBigInt(sum[3]) },
    warnings,
  };
}

// ---- Estimated cost from the model snapshot's published token prices (STEP 05-17 A-2) ----------

/**
 * Estimated cost = Σ tokens × (price per batch ÷ batch size), from the token prices the model
 * catalog published at discovery time. It is an estimate: kept apart from reported and recalculated
 * cost, never used for budgets, never converted to money. Exact rational arithmetic, rounded half up
 * to whole Nano AIU once per trial.
 */
export interface Estimate {
  readonly status: CalculationStatus;
  readonly source: 'model-snapshot-token-prices';
  readonly basis: 'per_call' | 'totals' | 'none';
  readonly total: NanoAiu | null;
  readonly warnings: readonly string[];
}

/** Price decimals are scaled to 10^12 (DECIMAL_STRING allows at most 12 fraction digits). */
const PRICE_SCALE = 10n ** 12n;
const NANO_PER_AI_CREDIT = 1_000_000_000n;

function scaledDecimal(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * PRICE_SCALE + BigInt(fraction.padEnd(12, '0').slice(0, 12) || '0');
}

export function estimateCost(usage: UsageRecord, requestedModel: string, pricingFor: (modelId: string) => ModelPricing | null | undefined): Estimate {
  const base = { source: 'model-snapshot-token-prices' as const };
  const warnings: string[] = ['catalog_prices_experimental'];
  const fail = (status: CalculationStatus, basis: Estimate['basis'], warning: string): Estimate => ({ ...base, status, basis, total: null, warnings: [...warnings, warning] });
  if (usage.inputIncludesCache === 'unknown') return fail('incomplete', 'none', 'input_cache_semantics_unknown');
  const perCall = usage.calls.length > 0 && usage.calls.every((c) => counts(c.tokens) !== null);
  if (!perCall && usage.completeness !== 'complete') return fail('incomplete', 'none', 'usage_incomplete');
  const basis: Estimate['basis'] = perCall ? 'per_call' : 'totals';
  if (!perCall) warnings.push('aggregate_only: per-call tokens unavailable, totals used');
  const sets: { model: string; tokens: TokenUsage }[] = perCall
    ? usage.calls.map((c) => ({ model: c.model ?? requestedModel, tokens: c.tokens }))
    : [{ model: requestedModel, tokens: usage.totals }];
  if (perCall && usage.calls.some((c) => c.model === null)) warnings.push('call_model_not_observed: requested model prices used');
  // Numerator in Nano AIU × PRICE_SCALE × (product of batch sizes is avoided by dividing per set).
  let numerator = 0n;
  let denominator = 1n;
  for (const set of sets) {
    const c = counts(set.tokens);
    if (c === null) return fail('incomplete', basis, 'token_counts_missing');
    const u = uncached(c, usage.inputIncludesCache);
    if (u === null || u < 0n) return fail('invalid', basis, 'negative_uncached_input');
    const pricing = pricingFor(set.model);
    if (pricing === null || pricing === undefined || pricing.standard === null) return fail('unsupported', basis, `price_unavailable: ${set.model}`);
    if (pricing.unit === null) return fail('unsupported', basis, `price_unit_unknown: ${set.model}`);
    if (pricing.batchSize === null) return fail('unsupported', basis, `batch_size_unknown: ${set.model}`);
    const prompt = u + c.cacheRead + c.cacheWrite;
    let tier = pricing.standard;
    const limit = pricing.standard.maxPromptTokens;
    if (limit !== null && prompt > BigInt(limit)) {
      if (!perCall) return fail('incomplete', basis, 'tier_unknown: totals exceed the standard prompt budget');
      if (pricing.longContext === null) return fail('unsupported', basis, `long_context_price_unavailable: ${set.model}`);
      tier = pricing.longContext;
      if (!warnings.includes('long_context_tier_applied')) warnings.push('long_context_tier_applied');
    }
    const parts: [bigint, string | null][] = [
      [u, tier.input],
      [c.cacheRead, tier.cacheRead],
      [c.cacheWrite, tier.cacheWrite],
      [c.output, tier.output],
    ];
    let setSum = 0n;
    for (const [tokens, price] of parts) {
      if (tokens === 0n) continue;
      if (price === null) return fail('unsupported', basis, `price_component_missing: ${set.model}`);
      setSum += tokens * scaledDecimal(price);
    }
    if (pricing.unit === 'ai_credits') setSum *= NANO_PER_AI_CREDIT;
    // Add setSum / batchSize to numerator / denominator exactly.
    const batch = BigInt(pricing.batchSize);
    numerator = numerator * batch + setSum * denominator;
    denominator *= batch;
    if (c.cacheWrite > 0n && !warnings.includes('cache_write_1h_not_distinguished')) warnings.push('cache_write_1h_not_distinguished');
    if (pricing.promo !== null && !warnings.includes('promotion_not_applied')) warnings.push('promotion_not_applied');
  }
  const scale = denominator * PRICE_SCALE;
  const total = (numerator * 2n + scale) / (scale * 2n);
  return { ...base, status: 'calculated', basis, total: nanoAiuFromBigInt(total), warnings };
}

export function reconcile(reported: Observed<NanoAiu>, usageComplete: boolean, recalculated: Recalculation): Reconciliation {
  if (recalculated.status === 'unsupported') return { status: 'unsupported', difference: null };
  if (recalculated.status === 'invalid') return { status: 'invalid', difference: null };
  if (!isObserved(reported)) return { status: 'unavailable', difference: null };
  if (recalculated.status !== 'calculated' || recalculated.total === null || !usageComplete) return { status: 'incomplete', difference: null };
  const diff = nanoAiuToBigInt(recalculated.total) - nanoAiuToBigInt(reported.value);
  return { status: diff === 0n ? 'matched' : 'mismatch', difference: diff.toString(10) };
}

export function cacheReadRatio(usage: UsageRecord): number | null {
  if (usage.inputIncludesCache !== true) return null;
  const { input, cacheRead } = usage.totals;
  if (!isObserved(input) || !isObserved(cacheRead) || input.value === 0) return null;
  return cacheRead.value / input.value;
}

function trialCost(trial: TrialRecords, rule: CostRule, pricingFor: (modelId: string) => ModelPricing | null | undefined): TrialCost {
  const usage = trial.usage;
  const base = { trialId: trial.result.trialId, configurationId: trial.result.configurationId };
  if (usage === undefined) {
    return {
      ...base,
      reported: { status: 'missing', amount: null },
      recalculated: { status: 'incomplete', applicability: rule.applicability, ruleId: rule.ruleId, ruleVersion: rule.ruleVersion, basis: 'none', total: null, breakdown: null, warnings: ['usage_missing'] },
      reconciliation: { status: 'unavailable', difference: null },
      estimated: { status: 'incomplete', source: 'model-snapshot-token-prices', basis: 'none', total: null, warnings: ['usage_missing'] },
      cacheReadRatio: null,
    };
  }
  const amount = usage.reportedCost.amount;
  const recalculated = recalculate(usage, rule);
  return {
    ...base,
    reported: { status: !isObserved(amount) ? 'missing' : usage.completeness === 'complete' ? 'complete' : 'incomplete', amount: isObserved(amount) ? amount.value : null },
    recalculated,
    reconciliation: reconcile(amount, usage.completeness === 'complete', recalculated),
    estimated: estimateCost(usage, trial.result.model.requested, pricingFor),
    cacheReadRatio: cacheReadRatio(usage),
  };
}

export function analyzeCost(records: ExperimentRecords, generatedAt: string, rule: CostRule = EMPIRICAL_RULE_V1): CostAnalysis {
  const pricing = new Map(records.models.models.map((m) => [m.modelId, m.pricing ?? null]));
  const trials = records.trials.map((t) => trialCost(t, rule, (id) => pricing.get(id)));
  const configurations: ConfigurationCost[] = records.plan.configurations.map((configuration) => {
    const mine = records.trials.filter((t) => t.result.configurationId === configuration.configurationId);
    const costs = trials.filter((t) => t.configurationId === configuration.configurationId);
    const complete = costs.filter((c) => c.reported.status === 'complete' && c.reported.amount !== null);
    const known = costs.filter((c) => c.reported.amount !== null);
    const subtotal = known.reduce((a, c) => a + nanoAiuToBigInt(c.reported.amount as string), 0n);
    const total = mine.length > 0 && complete.length === mine.length ? subtotal : null;
    const passed = mine.filter((t) => t.result.eligibility.status === 'eligible' && t.result.evaluation.status === 'passed').length;
    return {
      configurationId: configuration.configurationId,
      attempted: mine.length,
      withReportedCost: known.length,
      reportedCoverage: mine.length === 0 ? null : known.length / mine.length,
      reportedTotal: total === null ? null : nanoAiuFromBigInt(total),
      reportedKnownSubtotal: nanoAiuFromBigInt(subtotal),
      eligiblePassed: passed,
      costPerSuccess: total === null || passed === 0 ? null : { quotient: nanoAiuFromBigInt(total / BigInt(passed)), remainder: nanoAiuFromBigInt(total % BigInt(passed)) },
      estimatedTotal:
        costs.length > 0 && costs.length === mine.length && costs.every((c) => c.estimated.total !== null)
          ? nanoAiuFromBigInt(costs.reduce((a, c) => a + nanoAiuToBigInt(c.estimated.total as string), 0n))
          : null,
    };
  });
  return {
    kind: 'agentmeter.cost-analysis',
    schemaVersion: 1,
    experimentId: records.manifest.experimentId,
    generatedAt,
    unit: 'nano_aiu',
    rule: { ruleId: rule.ruleId, ruleVersion: rule.ruleVersion, applicability: rule.applicability, validatedModels: rule.validatedModels },
    trials,
    configurations,
  };
}
