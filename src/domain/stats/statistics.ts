import { isObserved } from '../common.js';
import type { Observed } from '../common.js';
import type { ExperimentRecords } from '../benchmark/consistency.js';
import type { TrialResult } from '../benchmark/trial.js';
import type { CostAnalysis } from '../cost/cost-analyzer.js';
import type { NanoAiu } from '../cost/nano-aiu.js';
import type { Versioned } from '../schema-kinds.js';

/**
 * Statistics (benchmark-engine.md, STEP 05-09). Pure and deterministic.
 * - Counts: planned / attempted / eligible / passed / failed / excluded / unverified / notStarted.
 * - Rates are reported separately from coverage; a rate is null when its denominator is 0.
 * - Distributions use every attempted trial with an observed value (never only successes),
 *   and report how many values were missing. Sample SD only for n >= 2.
 * - No ranking and no composite score.
 */

export const DISPLAY_STATUSES = [
  'PASSED',
  'FAILED',
  'TIMEOUT',
  'ERROR',
  'MODEL_MISMATCH',
  'MODEL_UNVERIFIED',
  'EVALUATION_ERROR',
  'POLICY_VIOLATION',
  'CANCELLED',
  'BUDGET_EXCEEDED',
] as const;
export type DisplayStatus = (typeof DISPLAY_STATUSES)[number];

/** Derives the single display status from the three status axes (never stored as a fact). */
export function displayStatus(result: TrialResult): DisplayStatus {
  if (result.model.match === 'mismatch') return 'MODEL_MISMATCH';
  switch (result.execution.status) {
    case 'cancelled':
      return 'CANCELLED';
    case 'budget_exceeded':
      return 'BUDGET_EXCEEDED';
    case 'policy_violation':
      return 'POLICY_VIOLATION';
    case 'timeout':
      return 'TIMEOUT';
    case 'error':
      return 'ERROR';
    case 'completed':
      break;
  }
  if (result.model.match === 'unverified') return 'MODEL_UNVERIFIED';
  switch (result.evaluation.status) {
    case 'passed':
      return 'PASSED';
    case 'failed':
      return 'FAILED';
    case 'error':
      return 'EVALUATION_ERROR';
    case 'not_evaluated':
      return 'ERROR';
  }
}

export interface Distribution {
  readonly n: number;
  readonly missing: number;
  readonly mean: number | null;
  readonly median: number | null;
  readonly min: number | null;
  readonly max: number | null;
  /** Sample standard deviation; null for n < 2. */
  readonly sd: number | null;
}

export function distribution(values: readonly Observed<number>[]): Distribution {
  const xs = values.filter(isObserved).map((v) => v.value).sort((a, b) => a - b);
  const n = xs.length;
  const missing = values.length - n;
  if (n === 0) return { n, missing, mean: null, median: null, min: null, max: null, sd: null };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const mid = Math.floor(n / 2);
  const median = n % 2 === 1 ? (xs[mid] ?? 0) : ((xs[mid - 1] ?? 0) + (xs[mid] ?? 0)) / 2;
  const sd = n >= 2 ? Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : null;
  return { n, missing, mean, median, min: xs[0] ?? null, max: xs[n - 1] ?? null, sd };
}

const rate = (num: number, den: number): number | null => (den === 0 ? null : num / den);

export interface ConfigurationSummary {
  readonly configurationId: string;
  readonly modelId: string;
  readonly effort: string | null;
  readonly counts: {
    readonly planned: number;
    readonly attempted: number;
    readonly notStarted: number;
    readonly eligible: number;
    readonly passed: number;
    readonly failed: number;
    readonly excluded: number;
    readonly unverified: number;
  };
  readonly byDisplayStatus: Readonly<Record<DisplayStatus, number>>;
  readonly rates: {
    /** passed ÷ eligible */
    readonly success: number | null;
  };
  readonly coverage: {
    /** attempted ÷ planned */
    readonly attempted: number | null;
    /** eligible ÷ attempted */
    readonly eligible: number | null;
    /** trials with complete usage ÷ attempted */
    readonly usageComplete: number | null;
  };
  readonly distributions: {
    readonly agentMs: Distribution;
    readonly totalMs: Distribution;
    readonly inputTokens: Distribution;
    readonly outputTokens: Distribution;
    readonly usageEvents: Distribution;
    readonly toolStarts: Distribution;
  };
  readonly cost: {
    readonly reportedTotal: NanoAiu | null;
    readonly reportedCoverage: number | null;
    readonly costPerSuccess: { readonly quotient: NanoAiu; readonly remainder: NanoAiu } | null;
  } | null;
}

export interface RunRow {
  readonly trialId: string;
  readonly sequence: number;
  readonly round: number;
  readonly configurationId: string;
  readonly modelRequested: string;
  readonly modelsObserved: readonly string[];
  readonly displayStatus: DisplayStatus;
  readonly eligibility: TrialResult['eligibility']['status'];
  readonly agentMs: number | null;
  readonly reportedCost: NanoAiu | null;
}

export interface ExperimentSummary extends Versioned<'agentmeter.summary'> {
  readonly experimentId: string;
  readonly generatedAt: string;
  readonly origin: ExperimentRecords['manifest']['origin'];
  readonly status: ExperimentRecords['manifest']['status'];
  readonly configurations: readonly ConfigurationSummary[];
  readonly runs: readonly RunRow[];
}

export function summarizeExperiment(records: ExperimentRecords, generatedAt: string, cost: CostAnalysis | null = null): ExperimentSummary {
  const configurations: ConfigurationSummary[] = records.plan.configurations.map((configuration) => {
    const planned = records.plan.trials.filter((t) => t.configurationId === configuration.configurationId).length;
    const trials = records.trials.filter((t) => t.result.configurationId === configuration.configurationId);
    const results = trials.map((t) => t.result);
    const eligible = results.filter((r) => r.eligibility.status === 'eligible');
    const passed = eligible.filter((r) => r.evaluation.status === 'passed').length;
    const byDisplayStatus = Object.fromEntries(DISPLAY_STATUSES.map((s) => [s, 0])) as Record<DisplayStatus, number>;
    for (const r of results) byDisplayStatus[displayStatus(r)] += 1;
    const usage = trials.map((t) => t.usage);
    const fromUsage = (pick: (u: NonNullable<(typeof usage)[number]>) => Observed<number>): Observed<number>[] =>
      usage.map((u) => (u === undefined ? { value: null, reason: 'not_collected' as const } : pick(u)));
    const c = cost?.configurations.find((x) => x.configurationId === configuration.configurationId);
    return {
      configurationId: configuration.configurationId,
      modelId: configuration.modelId,
      effort: configuration.effort,
      counts: {
        planned,
        attempted: results.length,
        notStarted: planned - results.length,
        eligible: eligible.length,
        passed,
        failed: eligible.length - passed,
        excluded: results.filter((r) => r.eligibility.status === 'excluded').length,
        unverified: results.filter((r) => r.eligibility.status === 'unverified').length,
      },
      byDisplayStatus,
      rates: { success: rate(passed, eligible.length) },
      coverage: {
        attempted: rate(results.length, planned),
        eligible: rate(eligible.length, results.length),
        usageComplete: rate(usage.filter((u) => u?.completeness === 'complete').length, results.length),
      },
      distributions: {
        agentMs: distribution(results.map((r) => r.timing.durationsMs.agent)),
        totalMs: distribution(results.map((r) => r.timing.durationsMs.total)),
        inputTokens: distribution(fromUsage((u) => u.totals.input)),
        outputTokens: distribution(fromUsage((u) => u.totals.output)),
        usageEvents: distribution(fromUsage((u) => u.counts.usageEvents)),
        toolStarts: distribution(fromUsage((u) => u.counts.toolStarts)),
      },
      cost: c === undefined ? null : { reportedTotal: c.reportedTotal, reportedCoverage: c.reportedCoverage, costPerSuccess: c.costPerSuccess },
    };
  });
  const runs: RunRow[] = records.trials.map((t) => {
    const planned = records.plan.trials.find((p) => p.trialId === t.result.trialId);
    const amount = t.usage?.reportedCost.amount;
    return {
      trialId: t.result.trialId,
      sequence: planned?.sequence ?? 0,
      round: planned?.round ?? 0,
      configurationId: t.result.configurationId,
      modelRequested: t.result.model.requested,
      modelsObserved: t.result.model.observed,
      displayStatus: displayStatus(t.result),
      eligibility: t.result.eligibility.status,
      agentMs: t.result.timing.durationsMs.agent.value,
      reportedCost: amount !== undefined && isObserved(amount) ? amount.value : null,
    };
  });
  return {
    kind: 'agentmeter.summary',
    schemaVersion: 1,
    experimentId: records.manifest.experimentId,
    generatedAt,
    origin: records.manifest.origin,
    status: records.manifest.status,
    configurations,
    runs,
  };
}
