import type { EvaluationStatus } from '../../domain/evaluation/evaluation.js';
import type { WorkspaceFile } from '../workspace/workspace.js';

export interface EvaluationInput {
  readonly scenarioId: string;
  /** Allowed-path candidate files only. Trusted tests come from the scenario, never the candidate. */
  readonly candidate: readonly WorkspaceFile[];
  readonly trustedTests: readonly WorkspaceFile[];
  readonly expectedTests: readonly string[];
  readonly deadlineMs: number;
}

export interface EvaluationVerdict {
  readonly status: EvaluationStatus;
  readonly reason: string | null;
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly durationMs: number;
  /** False when the evaluator container could not be verified as removed: abort the experiment. */
  readonly stopped: boolean;
}

/** Independent evaluation in an isolated worker; the verdict is decided on the trusted host. */
export interface IndependentEvaluator {
  evaluate(input: EvaluationInput, signal: AbortSignal): Promise<EvaluationVerdict>;
}
