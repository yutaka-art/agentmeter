import type { EvaluationInput, EvaluationVerdict, IndependentEvaluator } from '../../ports/evaluator/evaluator.js';
import type { ExecutionGuard } from '../../ports/execution-guard/execution-guard.js';
import type { HarnessSources } from './evaluator-runner.js';
import { runEvaluation } from './evaluator-runner.js';
import { runMutationEvaluation } from './mutation-evaluator.js';

/** IndependentEvaluator backed by the evaluator container (network none, no credentials). */
export class ContainerEvaluator implements IndependentEvaluator {
  readonly #guard: ExecutionGuard;
  readonly #sources: HarnessSources;
  readonly #image: string;

  constructor(guard: ExecutionGuard, sources: HarnessSources, image: string) {
    this.#guard = guard;
    this.#sources = sources;
    this.#image = image;
  }

  async evaluate(input: EvaluationInput, signal: AbortSignal): Promise<EvaluationVerdict> {
    const toBundle = (files: EvaluationInput['candidate']) => files.map((f) => ({ path: f.path, content: Buffer.from(f.content) }));
    if (input.mutation !== undefined) {
      const m = input.mutation;
      const tests = input.candidate.filter((f) => m.candidateTests.includes(f.path));
      const outcome = await runMutationEvaluation(
        this.#guard,
        this.#sources,
        { image: this.#image, targetPath: m.targetPath, original: m.original, candidateTests: toBundle(tests), mutants: m.mutants, equivalents: m.equivalents, minKillRate: m.minKillRate, perRunTimeoutMs: m.perRunTimeoutMs, deadlineMs: input.deadlineMs },
        signal,
      );
      return { status: outcome.status, reason: outcome.reason, passed: outcome.passed, failed: outcome.failed, total: outcome.total, durationMs: outcome.durationMs, stopped: outcome.containerVerifiedAbsent };
    }
    const outcome = await runEvaluation(
      this.#guard,
      this.#sources,
      { image: this.#image, candidate: toBundle(input.candidate), tests: toBundle(input.trustedTests), expectedTests: input.expectedTests, deadlineMs: input.deadlineMs },
      signal,
    );
    return {
      status: outcome.status,
      reason: outcome.reason,
      passed: outcome.passed,
      failed: outcome.failed,
      total: outcome.total,
      durationMs: outcome.durationMs,
      stopped: outcome.containerVerifiedAbsent,
    };
  }
}
