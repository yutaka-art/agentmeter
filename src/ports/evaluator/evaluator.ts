import type { EvaluationStatus } from '../../domain/evaluation/evaluation.js';
import type { WorkspaceFile } from '../workspace/workspace.js';

export interface EvaluationInput {
  readonly scenarioId: string;
  /** Allowed-path candidate files only. Trusted tests come from the scenario, never the candidate. */
  readonly candidate: readonly WorkspaceFile[];
  readonly trustedTests: readonly WorkspaceFile[];
  readonly expectedTests: readonly string[];
  readonly deadlineMs: number;
  /** Mutation-testing scenarios (B04): candidate tests are run against these mutants. */
  readonly mutation?: MutationConfig | undefined;
}

export interface MutationConfig {
  readonly targetPath: string;
  /** Trusted original implementation from the scenario fixture. */
  readonly original: Uint8Array;
  readonly candidateTests: readonly string[];
  readonly mutants: readonly { readonly id: string; readonly critical: boolean; readonly content: Uint8Array }[];
  /** Behaviour-preserving rewrites of the original; candidate tests must still pass. */
  readonly equivalents: readonly Uint8Array[];
  readonly minKillRate: number;
  readonly perRunTimeoutMs: number;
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
