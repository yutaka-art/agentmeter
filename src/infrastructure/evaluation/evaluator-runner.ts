import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ExecutionGuard } from '../../ports/execution-guard/execution-guard.js';
import type { BundleFile, BundleLimits } from '../workspace/candidate-bundle.js';
import { DEFAULT_BUNDLE_LIMITS, validateBundle } from '../workspace/candidate-bundle.js';
import { EVALUATOR_PROTOCOL, judge, parseEvaluatorResponse } from './evaluator-protocol.js';
import type { Verdict } from './evaluator-protocol.js';

/** Minimal bootstrap passed as `node -e`; the trusted harness itself arrives over stdin. */
export const EVALUATOR_BOOTSTRAP = [
  "const c=[];process.stdin.on('data',d=>c.push(d)).on('end',()=>{",
  "const r=JSON.parse(Buffer.concat(c).toString('utf8'));const fs=require('node:fs');",
  "fs.mkdirSync('/tmp/harness',{recursive:true});fs.writeFileSync('/tmp/harness/harness.cjs',r.harness);",
  "delete r.harness;require('/tmp/harness/harness.cjs')(r);});",
].join('');

export interface HarnessSources {
  readonly harness: string;
  readonly reporter: string;
  /** Mutation-testing harness (B04). */
  readonly mutationHarness: string;
}

/** Loads the trusted harness from the repository/package `sandbox/evaluator` directory. */
export async function loadHarnessSources(sandboxDir: string): Promise<HarnessSources> {
  const [harness, reporter, mutationHarness] = await Promise.all([
    readFile(join(sandboxDir, 'evaluator', 'harness.cjs'), 'utf8'),
    readFile(join(sandboxDir, 'evaluator', 'reporter.cjs'), 'utf8'),
    readFile(join(sandboxDir, 'evaluator', 'mutation-harness.cjs'), 'utf8'),
  ]);
  return { harness, reporter, mutationHarness };
}

export interface EvaluationRequest {
  readonly image: string;
  readonly candidate: readonly BundleFile[];
  /** Trusted tests; their paths must not collide with candidate paths. */
  readonly tests: readonly BundleFile[];
  /** Expected top-level test names, from the trusted scenario definition. */
  readonly expectedTests: readonly string[];
  readonly deadlineMs: number;
  readonly limits?: BundleLimits;
}

export interface EvaluationOutcome extends Verdict {
  readonly durationMs: number;
  readonly containerVerifiedAbsent: boolean;
}

/**
 * Runs the independent evaluation in an evaluator container (network none, no credentials) and
 * judges the result on the trusted host. Invalid transfers are rejected before any container starts.
 */
export async function runEvaluation(
  guard: ExecutionGuard,
  sources: HarnessSources,
  request: EvaluationRequest,
  signal: AbortSignal,
): Promise<EvaluationOutcome> {
  const notEvaluated = (reason: string): EvaluationOutcome => ({
    status: 'error',
    reason,
    passed: 0,
    failed: 0,
    total: request.expectedTests.length,
    durationMs: 0,
    containerVerifiedAbsent: true,
  });
  const limits = request.limits ?? DEFAULT_BUNDLE_LIMITS;
  const issues = [...validateBundle(request.candidate, limits), ...validateBundle(request.tests, limits)];
  if (issues.length > 0) return notEvaluated(`invalid transfer: ${issues.map((i) => i.code).join(', ')}`);
  const candidatePaths = new Set(request.candidate.map((f) => f.path.toLowerCase()));
  if (request.tests.some((f) => candidatePaths.has(f.path.toLowerCase()))) return notEvaluated('candidate overlaps trusted test paths');

  const nonce = randomBytes(32).toString('hex');
  const encode = (files: readonly BundleFile[]) => files.map((f) => ({ path: f.path, contentBase64: f.content.toString('base64') }));
  const stdin = JSON.stringify({
    protocol: EVALUATOR_PROTOCOL,
    nonce,
    harness: sources.harness,
    reporter: sources.reporter,
    candidate: encode(request.candidate),
    tests: encode(request.tests),
  });

  const result = await guard.run(
    { role: 'evaluator', image: request.image, command: ['node', '-e', EVALUATOR_BOOTSTRAP], stdin, deadlineMs: request.deadlineMs },
    signal,
  );
  const finish = (verdict: Verdict): EvaluationOutcome => ({
    ...verdict,
    durationMs: result.durationMs,
    containerVerifiedAbsent: result.cleanup.verifiedAbsent,
  });
  const error = (reason: string) => finish({ status: 'error', reason, passed: 0, failed: 0, total: request.expectedTests.length });

  if (!result.cleanup.verifiedAbsent) return error('evaluator container could not be verified as removed');
  if (result.exit.kind === 'killed') return error(result.exit.reason === 'deadline' ? 'evaluation timeout' : `evaluation stopped: ${result.exit.reason}`);
  if (result.exit.kind === 'start_failed') return error('evaluator failed to start');
  if (result.exit.code !== 0) return error(`evaluator exited with ${result.exit.code}`);
  if (result.stdout.truncated) return error('evaluator output too large');
  const parsed = parseEvaluatorResponse(result.stdout.text, nonce);
  if (!parsed.ok) return error(`invalid evaluator response: ${parsed.reason}`);
  return finish(judge(parsed.response, request.expectedTests));
}
