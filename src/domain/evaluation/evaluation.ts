import type { IsoDateTime, Observed, Origin } from '../common.js';
import type { Versioned } from '../schema-kinds.js';

export const EVALUATION_STATUSES = ['passed', 'failed', 'error', 'not_evaluated'] as const;
export type EvaluationStatus = (typeof EVALUATION_STATUSES)[number];

/**
 * Independent evaluation record (trials/<trialId>/evaluation.json).
 * The verdict is decided by the trusted host from structured evaluator output,
 * never from a PASS string on stdout.
 */
export interface EvaluationRecord extends Versioned<'agentmeter.evaluation'> {
  readonly experimentId: string;
  readonly trialId: string;
  readonly origin: Origin;
  readonly status: EvaluationStatus;
  readonly reason: string | null;
  readonly judgedBy: 'host';
  readonly evaluatorProtocolVersion: number;
  readonly evaluatedAt: IsoDateTime | null;
  readonly tests: {
    readonly total: Observed<number>;
    readonly passed: Observed<number>;
    readonly failed: Observed<number>;
  };
  readonly durationMs: Observed<number>;
}
