import type { EvaluationStatus } from '../../domain/evaluation/evaluation.js';

export const EVALUATOR_PROTOCOL = 'agentmeter.evaluator/1';
export const EVALUATOR_PROTOCOL_VERSION = 1;
const MAX_RESPONSE_BYTES = 64 * 1024;
const TEST_STATUSES = ['passed', 'failed', 'skipped'] as const;
type TestStatus = (typeof TEST_STATUSES)[number];

export interface EvaluatorTestResult {
  readonly name: string;
  readonly status: TestStatus;
}

export interface EvaluatorResponse {
  readonly childExitCode: number | null;
  readonly tests: readonly EvaluatorTestResult[];
  readonly harnessError: string | null;
}

export type ParseResult = { readonly ok: true; readonly response: EvaluatorResponse } | { readonly ok: false; readonly reason: string };

const RESPONSE_KEYS = ['protocol', 'nonce', 'childExitCode', 'tests', 'harnessError', 'resultBytes'].sort();

/**
 * Strict parse of the harness stdout: exactly one newline-terminated JSON line, known keys only,
 * protocol and nonce must match. Anything else is rejected (never treated as a pass).
 */
export function parseEvaluatorResponse(stdout: string, nonce: string): ParseResult {
  if (Buffer.byteLength(stdout, 'utf8') > MAX_RESPONSE_BYTES) return { ok: false, reason: 'response too large' };
  if (!stdout.endsWith('\n') || stdout.indexOf('\n') !== stdout.length - 1) return { ok: false, reason: 'response must be exactly one line' };
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return { ok: false, reason: 'response is not JSON' };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, reason: 'response is not an object' };
  const record = value as Record<string, unknown>;
  if (JSON.stringify(Object.keys(record).sort()) !== JSON.stringify(RESPONSE_KEYS)) return { ok: false, reason: 'unexpected response fields' };
  if (record.protocol !== EVALUATOR_PROTOCOL) return { ok: false, reason: 'protocol mismatch' };
  if (record.nonce !== nonce) return { ok: false, reason: 'nonce mismatch' };
  const { childExitCode, tests, harnessError } = record;
  if (childExitCode !== null && !Number.isInteger(childExitCode)) return { ok: false, reason: 'invalid childExitCode' };
  if (harnessError !== null && typeof harnessError !== 'string') return { ok: false, reason: 'invalid harnessError' };
  if (!Array.isArray(tests)) return { ok: false, reason: 'invalid tests' };
  const parsed: EvaluatorTestResult[] = [];
  for (const test of tests as unknown[]) {
    if (typeof test !== 'object' || test === null) return { ok: false, reason: 'invalid test entry' };
    const entry = test as Record<string, unknown>;
    if (Object.keys(entry).length !== 2 || typeof entry.name !== 'string' || !TEST_STATUSES.includes(entry.status as TestStatus)) {
      return { ok: false, reason: 'invalid test entry' };
    }
    parsed.push({ name: entry.name, status: entry.status as TestStatus });
  }
  return {
    ok: true,
    response: { childExitCode: childExitCode as number | null, tests: parsed, harnessError: harnessError },
  };
}

export interface Verdict {
  readonly status: EvaluationStatus;
  readonly reason: string | null;
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
}

/**
 * Host-side judgment (trusted). The expected test names come from the trusted scenario, not
 * from the evaluator. Every expected test must be reported exactly once and pass; missing,
 * extra, duplicated or skipped tests are evaluation errors, never passes.
 */
export function judge(response: EvaluatorResponse, expectedTests: readonly string[]): Verdict {
  const total = expectedTests.length;
  const counts = (status: TestStatus) => response.tests.filter((t) => t.status === status).length;
  const base = { passed: counts('passed'), failed: counts('failed'), total };
  if (response.harnessError !== null) return { ...base, status: 'error', reason: `harness error: ${response.harnessError}` };
  if (expectedTests.length === 0) return { ...base, status: 'error', reason: 'no expected tests defined' };

  const reported = new Map<string, TestStatus[]>();
  for (const test of response.tests) reported.set(test.name, [...(reported.get(test.name) ?? []), test.status]);
  const expected = new Set(expectedTests);
  const unexpected = [...reported.keys()].filter((name) => !expected.has(name));
  const missing = expectedTests.filter((name) => !reported.has(name));
  const duplicated = [...reported.entries()].filter(([, statuses]) => statuses.length > 1).map(([name]) => name);
  if (missing.length > 0) return { ...base, status: 'error', reason: `missing test results (early exit or crash): ${missing.length}` };
  if (unexpected.length > 0) return { ...base, status: 'error', reason: `unexpected test results: ${unexpected.length}` };
  if (duplicated.length > 0) return { ...base, status: 'error', reason: 'duplicated test results' };
  if (counts('skipped') > 0) return { ...base, status: 'error', reason: 'skipped tests are not allowed' };
  if (counts('failed') > 0) return { ...base, status: 'failed', reason: `${counts('failed')} of ${total} tests failed` };
  if (response.childExitCode !== 0) return { ...base, status: 'error', reason: `test runner exited with ${String(response.childExitCode)} although all tests passed` };
  return { ...base, status: 'passed', reason: null };
}
