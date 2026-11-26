import type { IsoDateTime, Observed, Origin, SafeRelativePath, Sha256 } from '../common.js';
import type { EvaluationStatus } from '../evaluation/evaluation.js';
import type { ModelMatchStatus } from '../models/model-snapshot.js';
import type { Versioned } from '../schema-kinds.js';

/** Three independent status axes (benchmark-engine.md). */
export const EXECUTION_STATUSES = [
  'completed',
  'timeout',
  'error',
  'cancelled',
  'budget_exceeded',
  'policy_violation',
] as const;
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

export const ELIGIBILITY_STATUSES = ['eligible', 'excluded', 'unverified'] as const;
export type EligibilityStatus = (typeof ELIGIBILITY_STATUSES)[number];

/** Effort verification (agent-adapter.md). */
export const EFFORT_STATUSES = ['provider-default', 'applied', 'unsupported', 'unverified'] as const;
export type EffortStatus = (typeof EFFORT_STATUSES)[number];

export interface StatusWithReason<S extends string> {
  readonly status: S;
  /** Machine-readable or short human reason; `null` when none applies. */
  readonly reason: string | null;
}

export interface TrialModel {
  readonly requested: string;
  /** All observed model IDs, in first-observed order. Multiple observations are kept. */
  readonly observed: readonly string[];
  readonly match: ModelMatchStatus;
}

export interface TrialEffort {
  readonly requested: string | null;
  readonly applied: string | null;
  readonly observed: string | null;
  readonly status: EffortStatus;
}

/**
 * Durations in milliseconds. `agent` is the primary metric; `api` is internal time
 * and is never added to the others.
 */
export interface TrialDurations {
  readonly workspace: Observed<number>;
  readonly initialization: Observed<number>;
  readonly agent: Observed<number>;
  readonly api: Observed<number>;
  readonly usage: Observed<number>;
  readonly evaluation: Observed<number>;
  readonly cleanup: Observed<number>;
  readonly total: Observed<number>;
}

export interface ArtifactRef {
  readonly path: SafeRelativePath;
  readonly sha256: Sha256;
  readonly sizeBytes: number;
}

/** Final trial result (trials/<trialId>/result.json). Immutable once written. */
export interface TrialResult extends Versioned<'agentmeter.trial-result'> {
  readonly experimentId: string;
  readonly trialId: string;
  readonly configurationId: string;
  readonly scenarioId: string;
  readonly origin: Origin;
  readonly execution: StatusWithReason<ExecutionStatus>;
  readonly evaluation: StatusWithReason<EvaluationStatus>;
  readonly eligibility: StatusWithReason<EligibilityStatus>;
  readonly model: TrialModel;
  readonly effort: TrialEffort;
  readonly timing: {
    /** `null` only when the source never recorded it (imported PoC data). */
    readonly startedAt: IsoDateTime | null;
    readonly completedAt: IsoDateTime | null;
    readonly durationsMs: TrialDurations;
  };
  readonly artifacts: readonly ArtifactRef[];
}
