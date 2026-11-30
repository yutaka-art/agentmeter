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
  /** `condition` names extra agent context (custom instructions / skills) when the scenario adds it. */
  readonly scenarios: readonly { readonly scenarioId: string; readonly category: string; readonly condition: string | null }[];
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
  /** Benchmark × model results (one cell per planned pair). */
  readonly matrix: readonly ScenarioCell[];
  /** Experiments this overview covers (more than one for a combined report). */
  readonly experiments: readonly string[];
  /** False when models did not all run the same benchmarks: per-model totals are then not compared. */
  readonly comparable: boolean;
  /** Per-metric facts; ties list every model. Empty when the metric is not comparable. */
  readonly highlights: {
    readonly highestSuccess: readonly string[];
    readonly lowestCostPerSuccess: readonly string[];
    readonly fastestMedian: readonly string[];
  };
}

export interface ScenarioCell {
  readonly scenarioId: string;
  readonly modelId: string;
  readonly planned: number;
  readonly attempted: number;
  readonly eligible: number;
  readonly passed: number;
  readonly medianAgentSeconds: number | null;
  /** Reported cost of all attempted trials of the cell; null unless every one has a complete value. */
  readonly totalCost: AiuAmount | null;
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

function overview(records: ExperimentRecords, summary: ExperimentSummary, cost: CostAnalysis, conditions: Readonly<Record<string, string>>): ReportOverview {
  const configs = summary.configurations;
  const matrix = scenarioMatrix(records, cost);
  // Trials per model and benchmark (a multi-benchmark plan repeats each benchmark this many times).
  const trialsPerModel = matrix.length === 0 ? 0 : Math.max(...matrix.map((c) => c.planned));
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
    scenarios: records.scenarios.scenarios.map((s) => ({ scenarioId: s.scenarioId, category: s.category, condition: conditions[s.scenarioId] ?? null })),
    trialsPerModel,
    smallSample: trialsPerModel < 5,
    models,
    matrix,
    experiments: [records.manifest.experimentId],
    comparable: true,
    highlights: {
      highestSuccess: argExtreme(models, (m) => (m.eligible === 0 ? null : m.successRate), 'max', (m) => m.modelId),
      lowestCostPerSuccess: argExtreme(models, (m) => (m.costPerSuccess === null ? null : BigInt(m.costPerSuccess.nanoAiu)), 'min', (m) => m.modelId),
      fastestMedian: argExtreme(models, (m) => m.medianAgentSeconds, 'min', (m) => m.modelId),
    },
  };
}

/** Per benchmark × model results; one cell per (scenario, configuration) in the plan. */
export function scenarioMatrix(records: ExperimentRecords, cost: CostAnalysis): ScenarioCell[] {
  const cells: ScenarioCell[] = [];
  for (const scenarioId of records.plan.scenarioIds) {
    for (const configuration of records.plan.configurations) {
      const planned = records.plan.trials.filter((t) => t.scenarioId === scenarioId && t.configurationId === configuration.configurationId);
      const ids = new Set(planned.map((t) => t.trialId));
      const trials = records.trials.filter((t) => ids.has(t.result.trialId));
      const eligible = trials.filter((t) => t.result.eligibility.status === 'eligible');
      const agent = trials.map((t) => t.result.timing.durationsMs.agent.value).filter((v): v is number => v !== null).sort((a, b) => a - b);
      const costs = cost.trials.filter((c) => ids.has(c.trialId));
      const complete = costs.length === trials.length && trials.length > 0 && costs.every((c) => c.reported.status === 'complete' && c.reported.amount !== null);
      cells.push({
        scenarioId,
        modelId: configuration.modelId,
        planned: planned.length,
        attempted: trials.length,
        eligible: eligible.length,
        passed: eligible.filter((t) => t.result.evaluation.status === 'passed').length,
        medianAgentSeconds: median(agent),
        totalCost: complete ? toAiu(costs.reduce((a, c) => a + BigInt(c.reported.amount as string), 0n).toString()) : null,
      });
    }
  }
  return cells;
}

function median(sorted: readonly number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  const ms = sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  return Math.round(ms / 100) / 10;
}

const sumAiu = (amounts: readonly (AiuAmount | null)[]): AiuAmount | null =>
  amounts.length === 0 || amounts.some((a) => a === null) ? null : toAiu(amounts.reduce((acc, a) => acc + BigInt((a as AiuAmount).nanoAiu), 0n).toString());

/**
 * Combines the reports of several experiments (for example one `compare` per benchmark) into one
 * view. Counts and costs are summed exactly; medians are recomputed from every trial; identifiers
 * are prefixed with the experiment's position (e1:, e2:, …) so details stay distinguishable.
 * Rates still use eligible trials only, and a total is shown only when every part has one.
 */
export function combineViewModels(parts: readonly ReportViewModel[], generatedAt: string): ReportViewModel {
  if (parts.length === 0) throw new Error('nothing to combine');
  if (parts.length === 1) return parts[0] as ReportViewModel;
  const prefix = (i: number, id: string) => `e${i + 1}:${id}`;
  const modelOfConfig = new Map<string, string>();
  parts.forEach((p, i) => { for (const c of p.configurations) modelOfConfig.set(prefix(i, c.configurationId), c.modelId); });
  const agentByModel = new Map<string, number[]>();
  parts.forEach((p, i) => {
    for (const pr of p.profiler) {
      const model = modelOfConfig.get(prefix(i, pr.configurationId));
      const ms = pr.durationsMs.agent;
      if (model !== undefined && typeof ms === 'number') agentByModel.set(model, [...(agentByModel.get(model) ?? []), ms]);
    }
  });
  const modelIds = [...new Set(parts.flatMap((p) => p.overview.models.map((m) => m.modelId)))];
  const models = modelIds.map((modelId) => {
    const rows = parts.flatMap((p) => p.overview.models.filter((m) => m.modelId === modelId));
    const sum = (k: 'planned' | 'attempted' | 'eligible' | 'passed' | 'excluded' | 'unverified' | 'notStarted') => rows.reduce((a, r) => a + r[k], 0);
    const eligible = sum('eligible');
    const passed = sum('passed');
    const totalCost = sumAiu(rows.map((r) => r.totalCost));
    return {
      modelId,
      planned: sum('planned'),
      attempted: sum('attempted'),
      eligible,
      passed,
      excluded: sum('excluded'),
      unverified: sum('unverified'),
      notStarted: sum('notStarted'),
      successRate: eligible === 0 ? null : passed / eligible,
      totalCost,
      costComplete: rows.every((r) => r.costComplete),
      costPerSuccess: totalCost === null || passed === 0 ? null : toAiu((BigInt(totalCost.nanoAiu) / BigInt(passed)).toString()),
      estimatedTotal: sumAiu(rows.map((r) => r.estimatedTotal)),
      medianAgentSeconds: median([...(agentByModel.get(modelId) ?? [])].sort((a, b) => a - b)),
    };
  });
  const trialsPerModel = Math.max(...parts.map((p) => p.overview.trialsPerModel));
  const first = parts[0] as ReportViewModel;
  const matrix = parts.flatMap((p) => p.overview.matrix);
  const workOf = (modelId: string) => matrix.filter((c) => c.modelId === modelId).map((c) => `${c.scenarioId}:${String(c.planned)}`).sort().join(',');
  // Totals are comparable only when every model ran the same benchmarks the same number of times.
  const comparable = parts.every((p) => p.overview.comparable) && new Set(modelIds.map(workOf)).size <= 1;
  const scenarios = parts.flatMap((p) => p.overview.scenarios).filter((s, i, all) => all.findIndex((x) => x.scenarioId === s.scenarioId) === i);
  const origins = [...new Set(parts.map((p) => p.overview.origin))];
  return {
    generatedAt,
    shareable: parts.every((p) => p.shareable),
    overview: {
      sampleData: parts.some((p) => p.overview.sampleData),
      origin: origins.join(', '),
      scenarios,
      trialsPerModel,
      smallSample: trialsPerModel < 5,
      models,
      matrix,
      experiments: parts.flatMap((p) => p.overview.experiments),
      comparable,
      highlights: comparable
        ? {
            highestSuccess: argExtreme(models, (m) => (m.eligible === 0 ? null : m.successRate), 'max', (m) => m.modelId),
            lowestCostPerSuccess: argExtreme(models, (m) => (m.costPerSuccess === null ? null : BigInt(m.costPerSuccess.nanoAiu)), 'min', (m) => m.modelId),
            fastestMedian: argExtreme(models, (m) => m.medianAgentSeconds, 'min', (m) => m.modelId),
          }
        : { highestSuccess: [], lowestCostPerSuccess: [], fastestMedian: [] },
    },
    experiment: {
      ...first.experiment,
      experimentId: `combined (${String(parts.length)} experiments)`,
      scenarios: parts.flatMap((p) => p.experiment.scenarios),
    },
    findings: parts.flatMap((p, i) => p.findings.map((f) => `[e${i + 1} ${p.experiment.experimentId}] ${f}`)),
    configurations: parts.flatMap((p, i) =>
      p.configurations.map((c) => ({ ...c, configurationId: prefix(i, c.configurationId), modelId: `${c.modelId} [e${i + 1} ${p.overview.scenarios.map((s) => s.scenarioId).join('+')}]` })),
    ),
    cost: { rule: first.cost.rule, trials: parts.flatMap((p, i) => p.cost.trials.map((t) => ({ ...t, trialId: prefix(i, t.trialId), configurationId: prefix(i, t.configurationId) }))) },
    cache: parts.flatMap((p, i) => p.cache.map((t) => ({ ...t, trialId: prefix(i, t.trialId), configurationId: prefix(i, t.configurationId) }))),
    profiler: parts.flatMap((p, i) => p.profiler.map((t) => ({ ...t, trialId: prefix(i, t.trialId), configurationId: prefix(i, t.configurationId) }))),
    models: parts.flatMap((p) => p.models).filter((m, i, all) => all.findIndex((x) => x.modelId === m.modelId) === i),
    trials: parts.flatMap((p, i) => p.trials.map((t) => ({ ...t, trialId: prefix(i, t.trialId), configurationId: prefix(i, t.configurationId) }))),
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

export function buildViewModel(records: ExperimentRecords, summary: ExperimentSummary, cost: CostAnalysis, options: { readonly shareable: boolean; readonly generatedAt: string; readonly conditions?: Readonly<Record<string, string>> }): ReportViewModel {
  const { shareable } = options;
  const reasonText = (r: string | null) => (r === null ? null : shareable ? null : sanitizeText(r, 200));
  const plannedOf = (id: string) => records.plan.trials.find((t) => t.trialId === id);
  const manifest = records.manifest;
  return {
    generatedAt: options.generatedAt,
    shareable,
    overview: overview(records, summary, cost, options.conditions ?? {}),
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
