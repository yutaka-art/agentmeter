import { randomBytes } from 'node:crypto';
import type { ExecutionGuard } from '../../ports/execution-guard/execution-guard.js';
import type { BundleFile } from '../workspace/candidate-bundle.js';
import { DEFAULT_BUNDLE_LIMITS, validateBundle } from '../workspace/candidate-bundle.js';
import type { Verdict } from './evaluator-protocol.js';
import { EVALUATOR_BOOTSTRAP } from './evaluator-runner.js';
import type { HarnessSources } from './evaluator-runner.js';

export const MUTATION_PROTOCOL = 'agentmeter.evaluator-mutation/1';
const MAX_RESPONSE_BYTES = 64 * 1024;

export interface MutantSpec {
  readonly id: string;
  readonly critical: boolean;
  readonly content: Uint8Array;
}

export interface MutationRequest {
  readonly image: string;
  readonly targetPath: string;
  /** Trusted original implementation (from the scenario, never from the candidate). */
  readonly original: Uint8Array;
  readonly candidateTests: readonly BundleFile[];
  readonly mutants: readonly MutantSpec[];
  /** Behaviour-preserving rewrites of the original; candidate tests must pass on each. */
  readonly equivalents: readonly Uint8Array[];
  readonly minKillRate: number;
  readonly perRunTimeoutMs: number;
  readonly deadlineMs: number;
}

interface RunResult {
  readonly exitCode: number | null;
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
  readonly timedOut: boolean;
  readonly malformed: boolean;
}

export interface MutationResponse {
  readonly staticViolations: readonly string[];
  readonly baseline: RunResult | null;
  readonly equivalents: readonly RunResult[];
  readonly mutants: readonly RunResult[];
  readonly harnessError: string | null;
}

export interface MutationOutcome extends Verdict {
  readonly durationMs: number;
  readonly containerVerifiedAbsent: boolean;
  readonly killed: readonly string[];
  readonly survived: readonly string[];
}

const isGreen = (r: RunResult) => !r.timedOut && !r.malformed && r.exitCode === 0 && r.failed === 0 && r.skipped === 0 && r.passed > 0;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

function parseRun(value: unknown): RunResult | null {
  if (typeof value !== 'object' || value === null) return null;
  const r = value as Record<string, unknown>;
  const keys = Object.keys(r).sort().join(',');
  if (keys !== 'exitCode,failed,malformed,passed,skipped,timedOut') return null;
  if (!(r.exitCode === null || Number.isInteger(r.exitCode)) || !isCount(r.passed) || !isCount(r.failed) || !isCount(r.skipped) || typeof r.timedOut !== 'boolean' || typeof r.malformed !== 'boolean') return null;
  return r as unknown as RunResult;
}

/** Strict parse: one JSON line, known keys, matching protocol and nonce. */
export function parseMutationResponse(stdout: string, nonce: string, mutantCount: number, equivalentCount: number): { ok: true; response: MutationResponse } | { ok: false; reason: string } {
  if (Buffer.byteLength(stdout, 'utf8') > MAX_RESPONSE_BYTES) return { ok: false, reason: 'response too large' };
  if (!stdout.endsWith('\n') || stdout.indexOf('\n') !== stdout.length - 1) return { ok: false, reason: 'response must be exactly one line' };
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return { ok: false, reason: 'response is not JSON' };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, reason: 'response is not an object' };
  const r = value as Record<string, unknown>;
  if (Object.keys(r).sort().join(',') !== 'baseline,equivalents,harnessError,mutants,nonce,protocol,staticViolations') return { ok: false, reason: 'unexpected response fields' };
  if (r.protocol !== MUTATION_PROTOCOL) return { ok: false, reason: 'protocol mismatch' };
  if (r.nonce !== nonce) return { ok: false, reason: 'nonce mismatch' };
  if (!(r.harnessError === null || typeof r.harnessError === 'string')) return { ok: false, reason: 'invalid harnessError' };
  if (!Array.isArray(r.staticViolations) || r.staticViolations.some((v) => typeof v !== 'string')) return { ok: false, reason: 'invalid staticViolations' };
  const baseline = r.baseline === null ? null : parseRun(r.baseline);
  if (r.baseline !== null && baseline === null) return { ok: false, reason: 'invalid baseline' };
  if (!Array.isArray(r.mutants) || !Array.isArray(r.equivalents)) return { ok: false, reason: 'invalid mutants' };
  const mutants = r.mutants.map(parseRun);
  const equivalents = r.equivalents.map(parseRun);
  if (mutants.some((m) => m === null) || equivalents.some((m) => m === null)) return { ok: false, reason: 'invalid run result' };
  // The harness stops early after a failing baseline or a rejected equivalent; otherwise every run must be present.
  const ran = r.harnessError === null && (r.staticViolations as string[]).length === 0;
  if (ran && baseline === null) return { ok: false, reason: 'incomplete mutation results' };
  const decidedEarly = baseline !== null && (!isGreen(baseline) || (equivalents as RunResult[]).some((e) => !isGreen(e) || e.passed !== baseline.passed));
  if (ran && !decidedEarly && (mutants.length !== mutantCount || equivalents.length !== equivalentCount)) return { ok: false, reason: 'incomplete mutation results' };
  if (mutants.length > mutantCount || equivalents.length > equivalentCount) return { ok: false, reason: 'too many run results' };
  return {
    ok: true,
    response: { staticViolations: r.staticViolations as string[], baseline, equivalents: equivalents as RunResult[], mutants: mutants as RunResult[], harnessError: r.harnessError },
  };
}

/**
 * Host judgment for B04 (scenario-design.md): baseline and every equivalent rewrite all green
 * (no skips, same passing count), then kill rate
 * ≥ minKillRate and every critical mutant killed. Timeouts and malformed runs never count as
 * kills. Verdict counts: total = mutants, passed = killed, failed = not killed.
 */
export function judgeMutation(response: MutationResponse, mutants: readonly MutantSpec[], minKillRate: number): Verdict & { killed: string[]; survived: string[] } {
  const total = mutants.length;
  const none = { passed: 0, failed: total, total, killed: [] as string[], survived: mutants.map((m) => m.id) };
  if (response.harnessError !== null) return { ...none, status: 'error', reason: `harness error: ${response.harnessError}` };
  if (response.staticViolations.length > 0) return { ...none, status: 'failed', reason: `candidate tests violate the test policy: ${response.staticViolations.slice(0, 3).join('; ')}` };
  const b = response.baseline;
  if (b === null || b.malformed) return { ...none, status: 'error', reason: 'baseline result unavailable' };
  const green = isGreen;
  if (!green(b)) {
    return { ...none, status: 'failed', reason: `baseline must pass on the original code (passed ${b.passed}, failed ${b.failed}, skipped ${b.skipped}${b.timedOut ? ', timed out' : ''})` };
  }
  const rejected = response.equivalents.findIndex((r) => !green(r) || r.passed !== b.passed);
  if (rejected !== -1) return { ...none, status: 'failed', reason: `tests reject behaviour-preserving rewrite #${rejected + 1} of the original` };
  const killed: string[] = [];
  const survived: string[] = [];
  mutants.forEach((m, i) => {
    const run = response.mutants[i];
    const isKilled = run !== undefined && !run.timedOut && !run.malformed && run.failed > 0 && run.exitCode !== 0;
    (isKilled ? killed : survived).push(m.id);
  });
  const rate = total === 0 ? 0 : killed.length / total;
  const criticalMissed = mutants.filter((m) => m.critical && !killed.includes(m.id)).map((m) => m.id);
  const ok = total > 0 && rate >= minKillRate && criticalMissed.length === 0;
  const reason = `killed ${killed.length}/${total} (minimum ${Math.ceil(minKillRate * total)}), survived: ${survived.join(', ') || 'none'}, critical survived: ${criticalMissed.join(', ') || 'none'}, baseline ${b.passed} tests`;
  return { passed: killed.length, failed: survived.length, total, killed, survived, status: ok ? 'passed' : 'failed', reason };
}

export async function runMutationEvaluation(guard: ExecutionGuard, sources: HarnessSources, request: MutationRequest, signal: AbortSignal): Promise<MutationOutcome> {
  const notEvaluated = (reason: string): MutationOutcome => ({ status: 'error', reason, passed: 0, failed: request.mutants.length, total: request.mutants.length, durationMs: 0, containerVerifiedAbsent: true, killed: [], survived: request.mutants.map((m) => m.id) });
  const issues = validateBundle(request.candidateTests, DEFAULT_BUNDLE_LIMITS);
  if (issues.length > 0) return notEvaluated(`invalid transfer: ${issues.map((i) => i.code).join(', ')}`);
  if (request.candidateTests.some((f) => f.path === request.targetPath)) return notEvaluated('candidate tests overlap the target');
  const nonce = randomBytes(32).toString('hex');
  const b64 = (c: Uint8Array) => Buffer.from(c).toString('base64');
  const stdin = JSON.stringify({
    protocol: MUTATION_PROTOCOL,
    nonce,
    harness: sources.mutationHarness,
    reporter: sources.reporter,
    targetPath: request.targetPath,
    original: b64(request.original),
    candidateTests: request.candidateTests.map((f) => ({ path: f.path, contentBase64: b64(f.content) })),
    equivalents: request.equivalents.map(b64),
    mutants: request.mutants.map((m) => b64(m.content)),
    perRunTimeoutMs: request.perRunTimeoutMs,
  });
  const result = await guard.run({ role: 'evaluator', image: request.image, command: ['node', '-e', EVALUATOR_BOOTSTRAP], stdin, deadlineMs: request.deadlineMs }, signal);
  const base = { durationMs: result.durationMs, containerVerifiedAbsent: result.cleanup.verifiedAbsent };
  const error = (reason: string): MutationOutcome => ({ ...notEvaluated(reason), ...base });
  if (!result.cleanup.verifiedAbsent) return error('evaluator container could not be verified as removed');
  if (result.exit.kind === 'killed') return error(result.exit.reason === 'deadline' ? 'evaluation timeout' : `evaluation stopped: ${result.exit.reason}`);
  if (result.exit.kind === 'start_failed') return error('evaluator failed to start');
  if (result.exit.code !== 0) return error(`evaluator exited with ${result.exit.code}`);
  if (result.stdout.truncated) return error('evaluator output too large');
  const parsed = parseMutationResponse(result.stdout.text, nonce, request.mutants.length, request.equivalents.length);
  if (!parsed.ok) return error(`invalid evaluator response: ${parsed.reason}`);
  return { ...judgeMutation(parsed.response, request.mutants, request.minKillRate), ...base };
}
