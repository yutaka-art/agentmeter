import type { Observed, Origin, TriState } from '../common.js';
import type { CostUnit, NanoAiu } from '../cost/nano-aiu.js';
import type { Versioned } from '../schema-kinds.js';

/** Usage completeness is tracked separately from cost completeness (05-08). */
export const USAGE_COMPLETENESS = ['complete', 'partial', 'missing'] as const;
export type UsageCompleteness = (typeof USAGE_COMPLETENESS)[number];

export interface TokenUsage {
  readonly input: Observed<number>;
  readonly cacheRead: Observed<number>;
  readonly cacheWrite: Observed<number>;
  readonly output: Observed<number>;
  readonly reasoning: Observed<number>;
}

/** Cost exactly as reported by the source. Never overwritten by recalculation. */
export interface ReportedCost {
  readonly unit: CostUnit;
  readonly amount: Observed<NanoAiu>;
}

/** Usage for one model call; cost rules apply per call, not to cumulative tokens. */
export interface CallUsage {
  readonly model: string | null;
  readonly tokens: TokenUsage;
  readonly reportedCost: ReportedCost;
}

/** trials/<trialId>/usage.json */
export interface UsageRecord extends Versioned<'agentmeter.usage'> {
  readonly experimentId: string;
  readonly trialId: string;
  readonly origin: Origin;
  readonly completeness: UsageCompleteness;
  readonly inputIncludesCache: TriState;
  readonly outputIncludesReasoning: TriState;
  readonly totals: TokenUsage;
  /** Usage event count and model request counts are distinct metrics. */
  readonly counts: {
    readonly usageEvents: Observed<number>;
    readonly modelRequestsStarted: Observed<number>;
    readonly modelRequestsCompleted: Observed<number>;
    readonly toolStarts: Observed<number>;
  };
  readonly reportedCost: ReportedCost;
  readonly calls: readonly CallUsage[];
}
