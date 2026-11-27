import type { ExperimentRecords } from '../../domain/benchmark/consistency.js';
import type { CostAnalysis } from '../../domain/cost/cost-analyzer.js';
import type { ExperimentSummary } from '../../domain/stats/statistics.js';
import { displayStatus } from '../../domain/stats/statistics.js';
import { sanitizeText } from '../telemetry/redact.js';

/**
 * View model for the offline HTML report (dashboard-design.md, ADR 090–099 range).
 * Built only from canonical and analysis documents; the browser never recalculates cost.
 * `shareable` uses an allow-list: no local paths, prompts, source, diffs, raw error text,
 * session / correlation identifiers or event payloads.
 */
/** A Nano AIU amount with exact and display forms in AIU (1 AIU = 10^9 Nano AIU, unit prefix only). */
export interface AiuAmount {
  readonly nanoAiu: string;
  readonly aiu: string;
  readonly display: string;
}

/** Plain-language summary for non-specialist readers (first view of the report). */
export interface ReportOverview {
  /** True unless the data comes from live Copilot runs. */
  readonly sampleData: boolean;
  readonly origin: string;
  readonly scenarios: readonly { readonly scenarioId: string; readonly category: string }[];
  readonly trialsPerModel: number;
  readonly smallSample: boolean;
  readonly models: readonly {
    readonly modelId: string;
    readonly planned: number;
    readonly attempted: number;
    readonly eligible: number;
    readonly passed: number;
    readonly excluded: number;
    readonly unverified: number;
    readonly notStarted: number;
    readonly successRate: number | null;
    readonly totalCost: AiuAmount | null;
    readonly costComplete: boolean;
    readonly costPerSuccess: AiuAmount | null;
    /** Estimate from published token prices (all attempted trials); null when not available. */
    readonly estimatedTotal: AiuAmount | null;
    readonly medianAgentSeconds: number | null;
  }[];
  /** Per-metric facts; ties list every model. Empty when the metric is not comparable. */
  readonly highlights: {
    readonly highestSuccess: readonly string[];
    readonly lowestCostPerSuccess: readonly string[];
    readonly fastestMedian: readonly string[];
  };
}

export interface ReportViewModel {
  readonly generatedAt: string;
  readonly shareable: boolean;
  readonly overview: ReportOverview;
  readonly experiment: {
    readonly experimentId: string;
    readonly origin: string;
    readonly status: string;
    readonly createdAt: string;
    readonly agentmeterVersion: string;
    readonly environment: { readonly platform: string; readonly nodeVersion: string; readonly adapter: string; readonly sdkVersion: string | null } | null;
    readonly strategy: string;
    readonly seed: number | null;
    readonly timeoutSeconds: number;
    readonly evaluationTimeoutSeconds: number;
    readonly requireUsage: boolean;
    readonly budget: string | null;
    readonly scenarios: readonly { readonly scenarioId: string; readonly category: string; readonly version: string; readonly hashesRecorded: number }[];
  };
  readonly findings: readonly string[];
  readonly configurations: ExperimentSummary['configurations'];
  readonly cost: {
    readonly rule: CostAnalysis['rule'];
    readonly trials: readonly {
      readonly trialId: string;
      readonly configurationId: string;
      readonly reported: string | null;
      readonly reportedStatus: string;
      readonly recalculated: string | null;
      readonly recalculatedStatus: string;
      readonly basis: string;
      readonly reconciliation: string;
      readonly difference: string | null;
      readonly estimated: string | null;
      readonly estimatedStatus: string;
      readonly breakdown: { readonly uncachedInput: string; readonly cacheRead: string; readonly cacheWrite: string; readonly output: string } | null;
      readonly warnings: readonly string[];
    }[];
  };
  readonly cache: readonly {
    readonly trialId: string;
    readonly configurationId: string;
    readonly input: number | null;
    readonly cacheRead: number | null;
    readonly cacheWrite: number | null;
    readonly uncachedInput: number | null;
    readonly inputIncludesCache: string;
    readonly cacheReadRatio: number | null;
  }[];
  readonly profiler: readonly {
    readonly trialId: string;
    readonly configurationId: string;
    readonly usageEvents: number | null;
    readonly modelRequests: string;
    readonly toolStarts: number | null;
    readonly toolNames: readonly string[];
    readonly permissions: { readonly approved: number; readonly denied: number };
    readonly durationsMs: Readonly<Record<string, number | null>>;
  }[];
  readonly models: readonly { readonly modelId: string; readonly displayName: string | null; readonly vendor: string | null; readonly provider: string | null; readonly configured: boolean }[];
  readonly trials: readonly {
    readonly trialId: string;
    readonly sequence: number;
    readonly round: number;
    readonly configurationId: string;
    readonly modelRequested: string;
    readonly modelsObserved: readonly string[];
    readonly match: string;
    readonly displayStatus: string;
    readonly execution: string;
    readonly evaluation: string;
    readonly eligibility: string;
    readonly reasons: readonly string[];
    readonly tests: string | null;
    readonly eventTypes: Readonly<Record<string, number>>;
  }[];
}

const NANO_PER_AIU = 1_000_000_000n;

export function toAiu(nano: string | null | undefined): AiuAmount | null {
  if (nano === null || nano === undefined || !/^[0-9]+$/.test(nano)) return null;
  const n = BigInt(nano);
  const whole = n / NANO_PER_AIU;
  const frac = n % NANO_PER_AIU;
  const aiu = frac === 0n ? whole.toString() : `${whole.toString()}.${frac.toString().padStart(9, '0').replace(/0+$/, '')}`;
  // Two decimals (half up) from 0.01 AIU upward; smaller amounts are shown exactly.
  const centi = (n + 5_000_000n) / 10_000_000n;
  const display = n < 10_000_000n ? aiu : `${(centi / 100n).toString()}.${(centi % 100n).toString().padStart(2, '0')}`;
  return { nanoAiu: nano, aiu, display };
}

const argExtreme = <T>(items: readonly T[], value: (t: T) => number | bigint | null, pick: 'max' | 'min', name: (t: T) => string): string[] => {
  const values = items.map(value);
  if (items.length < 2 || values.some((v) => v === null)) return [];
  const defined = values as (number | bigint)[];
  const target = defined.reduce((a, b) => (pick === 'max' ? (b > a ? b : a) : b < a ? b : a));
  if (defined.every((v) => v === target)) return [];
  return items.filter((_, i) => defined[i] === target).map(name);
};

function overview(records: ExperimentRecords, summary: ExperimentSummary, cost: CostAnalysis): ReportOverview {
  const configs = summary.configurations;
  const trialsPerModel = configs.length === 0 ? 0 : Math.max(...configs.map((c) => c.counts.planned));
  const models = configs.map((c) => ({
    modelId: c.modelId,
    planned: c.counts.planned,
    attempted: c.counts.attempted,
    eligible: c.counts.eligible,
    passed: c.counts.passed,
    excluded: c.counts.excluded,
    unverified: c.counts.unverified,
    notStarted: c.counts.notStarted,
    successRate: c.rates.success,
    totalCost: toAiu(c.cost?.reportedTotal),
    costComplete: c.cost !== null && c.cost.reportedTotal !== null,
    costPerSuccess: toAiu(c.cost?.costPerSuccess?.quotient),
    estimatedTotal: toAiu(cost.configurations.find((x) => x.configurationId === c.configurationId)?.estimatedTotal),
    medianAgentSeconds: c.distributions.agentMs.median === null ? null : Math.round(c.distributions.agentMs.median / 100) / 10,
  }));
  return {
    sampleData: records.manifest.origin !== 'live',
    origin: records.manifest.origin,
    scenarios: records.scenarios.scenarios.map((s) => ({ scenarioId: s.scenarioId, category: s.category })),
    trialsPerModel,
    smallSample: trialsPerModel < 5,
    models,
    highlights: {
      highestSuccess: argExtreme(models, (m) => (m.eligible === 0 ? null : m.successRate), 'max', (m) => m.modelId),
      lowestCostPerSuccess: argExtreme(models, (m) => (m.costPerSuccess === null ? null : BigInt(m.costPerSuccess.nanoAiu)), 'min', (m) => m.modelId),
      fastestMedian: argExtreme(models, (m) => m.medianAgentSeconds, 'min', (m) => m.modelId),
    },
  };
}

const fmtPct = (v: number | null) => (v === null ? 'n/a' : `${(v * 100).toFixed(1)}%`);

/** Deterministic, cautious statements. No ranking, no causal claims. */
function findings(records: ExperimentRecords, summary: ExperimentSummary, cost: CostAnalysis): string[] {
  const out: string[] = [];
  const planned = records.plan.trials.length;
  out.push(`${records.trials.length} of ${planned} planned trials were attempted (experiment status: ${records.manifest.status}).`);
  if (records.manifest.origin !== 'live') out.push(`Data origin is "${records.manifest.origin}"; it is not a live measurement of the current product.`);
  for (const c of summary.configurations) {
    out.push(`${c.modelId}: ${c.counts.passed} passed of ${c.counts.eligible} eligible trials (success ${fmtPct(c.rates.success)}); ${c.counts.excluded} excluded, ${c.counts.unverified} unverified, ${c.counts.notStarted} not started.`);
    if (c.cost !== null && c.cost.reportedTotal === null) out.push(`${c.modelId}: reported cost is incomplete (coverage ${fmtPct(c.cost.reportedCoverage)}); no total is shown.`);
  }
  const reconciled = cost.trials.filter((t) => t.reconciliation.status === 'matched').length;
  const mismatched = cost.trials.filter((t) => t.reconciliation.status === 'mismatch').length;
  out.push(`Cost recalculation (${cost.rule.ruleId}, ${cost.rule.applicability}) matched reported cost in ${reconciled} trial(s), mismatched in ${mismatched}; the rule is not asserted as the official price formula.`);
  out.push('Rates use eligible trials only; durations and costs include every attempted trial. Differences are not ranked or explained causally.');
  return out;
}

export function buildViewModel(records: ExperimentRecords, summary: ExperimentSummary, cost: CostAnalysis, options: { readonly shareable: boolean; readonly generatedAt: string }): ReportViewModel {
  const { shareable } = options;
  const reasonText = (r: string | null) => (r === null ? null : shareable ? null : sanitizeText(r, 200));
  const plannedOf = (id: string) => records.plan.trials.find((t) => t.trialId === id);
  const manifest = records.manifest;
  return {
    generatedAt: options.generatedAt,
    shareable,
    overview: overview(records, summary, cost),
    experiment: {
      experimentId: manifest.experimentId,
      origin: manifest.origin,
      status: manifest.status,
      createdAt: manifest.createdAt,
      agentmeterVersion: manifest.agentmeterVersion,
      environment: shareable ? null : { platform: manifest.environment.platform, nodeVersion: manifest.environment.nodeVersion, adapter: manifest.environment.adapter, sdkVersion: manifest.environment.sdkVersion },
      strategy: records.plan.executionStrategy,
      seed: records.plan.seed,
      timeoutSeconds: records.plan.settings.timeoutSeconds,
      evaluationTimeoutSeconds: records.plan.settings.evaluationTimeoutSeconds,
      requireUsage: records.plan.settings.requireUsage,
      budget: records.plan.settings.budget === null ? null : `${records.plan.settings.budget.limit} ${records.plan.settings.budget.unit}`,
      scenarios: records.scenarios.scenarios.map((s) => ({ scenarioId: s.scenarioId, category: s.category, version: s.scenarioVersion, hashesRecorded: Object.values(s.hashes).filter((h) => h !== null).length })),
    },
    findings: findings(records, summary, cost),
    configurations: summary.configurations,
    cost: {
      rule: cost.rule,
      trials: cost.trials.map((t) => ({
        trialId: t.trialId,
        configurationId: t.configurationId,
        reported: t.reported.amount,
        reportedStatus: t.reported.status,
        recalculated: t.recalculated.total,
        recalculatedStatus: t.recalculated.status,
        basis: t.recalculated.basis,
        reconciliation: t.reconciliation.status,
        difference: t.reconciliation.difference,
        estimated: t.estimated.total,
        estimatedStatus: t.estimated.status,
        breakdown: t.recalculated.breakdown,
        warnings: t.recalculated.warnings,
      })),
    },
    cache: records.trials.map((t) => {
      const u = t.usage;
      const v = (o: { value: number | null } | undefined) => o?.value ?? null;
      const input = v(u?.totals.input);
      const cacheRead = v(u?.totals.cacheRead);
      const cacheWrite = v(u?.totals.cacheWrite);
      const includes = u?.inputIncludesCache ?? 'unknown';
      const uncachedInput = input === null || cacheRead === null || cacheWrite === null ? null : includes === true ? input - cacheRead - cacheWrite : includes === false ? input : null;
      return {
        trialId: t.result.trialId,
        configurationId: t.result.configurationId,
        input,
        cacheRead,
        cacheWrite,
        uncachedInput,
        inputIncludesCache: String(includes),
        cacheReadRatio: cost.trials.find((c) => c.trialId === t.result.trialId)?.cacheReadRatio ?? null,
      };
    }),
    profiler: records.trials.map((t) => {
      const events = t.events ?? [];
      const toolNames = [...new Set(events.filter((e) => e.type === 'tool.started').map((e) => e.payload.toolName).filter((n): n is string => typeof n === 'string'))];
      const resolved = events.filter((e) => e.type === 'permission.resolved');
      const d = t.result.timing.durationsMs;
      return {
        trialId: t.result.trialId,
        configurationId: t.result.configurationId,
        usageEvents: t.usage?.counts.usageEvents.value ?? null,
        modelRequests: t.usage?.counts.modelRequestsCompleted.value === undefined || t.usage.counts.modelRequestsCompleted.value === null ? 'not reported (distinct from usage events)' : String(t.usage.counts.modelRequestsCompleted.value),
        toolStarts: t.usage?.counts.toolStarts.value ?? null,
        toolNames,
        permissions: { approved: resolved.filter((e) => e.payload.decision === 'approved').length, denied: resolved.filter((e) => e.payload.decision === 'denied').length },
        durationsMs: Object.fromEntries((Object.entries(d) as [string, { value: number | null }][]).map(([k, o]) => [k, o.value])),
      };
    }),
    models: records.models.models.map((m) => ({ modelId: m.modelId, displayName: m.displayName, vendor: m.vendor, provider: m.provider, configured: records.plan.configurations.some((c) => c.modelId === m.modelId) })),
    trials: records.trials.map((t) => {
      const p = plannedOf(t.result.trialId);
      const eventTypes: Record<string, number> = {};
      for (const e of t.events ?? []) eventTypes[e.type] = (eventTypes[e.type] ?? 0) + 1;
      const tests = t.evaluation === undefined ? null : `${String(t.evaluation.tests.passed.value ?? '?')} / ${String(t.evaluation.tests.total.value ?? '?')}`;
      return {
        trialId: t.result.trialId,
        sequence: p?.sequence ?? 0,
        round: p?.round ?? 0,
        configurationId: t.result.configurationId,
        modelRequested: t.result.model.requested,
        modelsObserved: t.result.model.observed,
        match: t.result.model.match,
        displayStatus: displayStatus(t.result),
        execution: t.result.execution.status,
        evaluation: t.result.evaluation.status,
        eligibility: t.result.eligibility.status,
        reasons: [reasonText(t.result.execution.reason), reasonText(t.result.evaluation.reason), reasonText(t.result.eligibility.reason)].filter((r): r is string => r !== null),
        tests,
        eventTypes,
      };
    }),
  };
}
