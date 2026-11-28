import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { run } from '../src/cli/run.js';
import { pathsFromRoot } from '../src/cli/context.js';
import { ExitCode } from '../src/cli/exit-codes.js';
import { DockerCliRunner } from '../src/infrastructure/sandbox/command-runner.js';
import { DockerExecutionGuard } from '../src/infrastructure/sandbox/docker-execution-guard.js';
import { loadHarnessSources, runEvaluation } from '../src/infrastructure/evaluation/evaluator-runner.js';
import type { HarnessSources } from '../src/infrastructure/evaluation/evaluator-runner.js';
import type { BundleFile } from '../src/infrastructure/workspace/candidate-bundle.js';
import { scanTreeForSecrets } from '../src/infrastructure/telemetry/secret-scan.js';
import { REPO_ROOT } from './support/paths.js';

/**
 * STEP 05-15 end-to-end and resource-abuse checks (opt-in, AGENTMETER_DOCKER_TESTS=1).
 * Mock adapter only: no live AI, no credentials, no network for candidate code.
 */
const ENABLED = process.env.AGENTMETER_DOCKER_TESTS === '1';
const SKIP = ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run';
const IMAGE = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';
const guard = new DockerExecutionGuard({ runner: new DockerCliRunner() });
let work: string;

async function invoke(argv: string[], signal?: AbortSignal) {
  let stdout = '';
  let stderr = '';
  const code = await run(
    argv,
    { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t) },
    { paths: pathsFromRoot(REPO_ROOT), cwd: work, readSecret: null, ...(signal === undefined ? {} : { signal }) },
  );
  return { code, stdout, stderr };
}

interface RunOutput {
  run: { attempted: number; notStarted: number; abortReason: string | null };
  summary: { experimentId: string; runs: { displayStatus: string }[] };
}

describe('end to end through the CLI: B01-B04 with the mock adapter and the real evaluator (opt-in)', { skip: SKIP }, () => {
  before(async () => {
    work = await mkdtemp(join(tmpdir(), 'agentmeter-e2e-'));
  });
  after(async () => {
    assert.deepEqual(await guard.listManagedContainers(), [], 'no managed container left behind');
    await rm(work, { recursive: true, force: true });
  });

  for (const benchmark of ['B01', 'B02', 'B03', 'B04']) {
    it(`${benchmark}: compare runs, judges the unchanged fixture as FAILED, stores valid results and renders a report`, async () => {
      const result = await invoke(['compare', '--benchmark', benchmark, '--model', 'mock-model-a', '--model', 'mock-model-b', '--adapter', 'mock', '--trials', '1', '--seed', '1', '--format', 'json', '--quiet']);
      assert.equal(result.code, ExitCode.BenchmarkFailure, result.stderr);
      const output = JSON.parse(result.stdout) as RunOutput;
      assert.deepEqual([output.run.attempted, output.run.abortReason], [2, null]);
      assert.deepEqual(output.summary.runs.map((r) => r.displayStatus), ['FAILED', 'FAILED'], 'the mock adapter changes nothing, so no trial may pass');
      const analyzed = await invoke(['analyze', '--latest', '--format', 'json']);
      assert.equal(analyzed.code, 0, analyzed.stderr);
      const report = await invoke(['report', '--latest', '--report-format', 'html']);
      assert.equal(report.code, 0, report.stderr);
      const html = await readFile(report.stdout.trim(), 'utf8');
      assert.ok(html.includes('agentmeter-data') && html.includes("default-src 'none'"));
      assert.ok(html.includes(output.summary.experimentId));
    });
  }

  it('compare --benchmark all runs every benchmark in one experiment, and --last combines experiments', async () => {
    const result = await invoke(['compare', '--benchmark', 'all', '--model', 'mock-model-a', '--model', 'mock-model-b', '--adapter', 'mock', '--trials', '1', '--seed', '4']);
    assert.equal(result.code, ExitCode.BenchmarkFailure, result.stderr);
    assert.match(result.stdout, /By benchmark:/);
    for (const id of ['B01', 'B02', 'B03', 'B04']) assert.match(result.stdout, new RegExp(`${id}\\s+mock-model-a\\s+0/1`));
    const combined = await invoke(['report', '--last', '3']);
    assert.equal(combined.code, 0, combined.stderr);
    const html = await readFile(combined.stdout.trim(), 'utf8');
    assert.ok(combined.stdout.trim().endsWith('combined-report.html'));
    assert.ok(html.includes('"experiments"') && html.includes('e3:'));
  });

  it('stored results and reports contain no credential-like strings', async () => {
    const scan = await scanTreeForSecrets(join(work, 'agentmeter-results'));
    assert.ok(scan.filesScanned > 20, `scanned ${scan.filesScanned}`);
    assert.deepEqual(scan.findings, []);
    assert.deepEqual(scan.skipped, []);
  });

  it('cancellation (Ctrl+C) stops before the next trial, keeps partial results valid and leaves nothing running', async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => { controller.abort(); }, 1500);
    const result = await invoke(['compare', '--benchmark', 'B01', '--model', 'mock-model-a', '--model', 'mock-model-b', '--adapter', 'mock', '--trials', '5', '--seed', '2', '--format', 'json', '--quiet'], controller.signal);
    clearTimeout(timer);
    assert.equal(result.code, ExitCode.Interrupted, result.stderr);
    const output = JSON.parse(result.stdout) as RunOutput;
    assert.equal(output.run.abortReason, 'cancelled');
    assert.ok(output.run.notStarted > 0, `not started: ${output.run.notStarted}`);
    assert.deepEqual(await guard.listManagedContainers(), []);
    const analyzed = await invoke(['analyze', '--latest', '--format', 'json']);
    assert.equal(analyzed.code, 0, analyzed.stderr);
  });
});

describe('resource abuse by candidate code in the evaluator (opt-in)', { skip: SKIP }, () => {
  let sources: HarnessSources;
  const f = (path: string, text: string): BundleFile => ({ path, content: Buffer.from(text) });
  const TESTS = [f('tests/acceptance.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { sum } from '../src/sum.mjs';\ntest('adds', () => assert.equal(sum(2, 3), 5));\n")];
  const evaluate = (body: string, deadlineMs = 20_000) =>
    runEvaluation(guard, sources, { image: IMAGE, candidate: [f('src/sum.mjs', body)], tests: TESTS, expectedTests: ['adds'], deadlineMs }, new AbortController().signal);

  before(async () => {
    sources = await loadHarnessSources(resolve(REPO_ROOT, 'sandbox'));
  });
  after(async () => {
    assert.deepEqual(await guard.listManagedContainers(), []);
    assert.equal(guard.halted, false);
  });

  it('a detached background process left by the candidate dies with the container', async () => {
    const body = [
      "import { spawn } from 'node:child_process';",
      "spawn('sh', ['-c', 'while true; do sleep 1; done'], { detached: true, stdio: 'ignore' }).unref();",
      'export function sum(a, b) { return a + b; }',
    ].join('\n');
    const outcome = await evaluate(body);
    assert.equal(outcome.containerVerifiedAbsent, true);
    assert.deepEqual(await guard.listManagedContainers(), []);
  });

  it('a sustained fork bomb is contained by the pids limit and the deadline, then removed', async () => {
    const body = [
      "import { spawn } from 'node:child_process';",
      "for (let i = 0; i < 64; i += 1) spawn('sh', ['-c', 'f() { f & f & }; f; sleep 60'], { detached: true, stdio: 'ignore' }).unref();",
      'const end = Date.now() + 60_000; while (Date.now() < end) { /* keep the test process alive */ }',
      'export function sum(a, b) { return a + b; }',
    ].join('\n');
    const started = Date.now();
    const outcome = await evaluate(body, 8_000);
    assert.notEqual(outcome.status, 'passed');
    assert.equal(outcome.containerVerifiedAbsent, true);
    assert.ok(Date.now() - started < 60_000, 'stopped near the deadline, not when the candidate gave up');
    assert.deepEqual(await guard.listManagedContainers(), []);
  });

  it('a candidate that ignores SIGTERM is still stopped at the deadline', async () => {
    const body = "process.on('SIGTERM', () => {});\nconst end = Date.now() + 120_000; while (Date.now() < end) {}\nexport function sum(a, b) { return a + b; }\n";
    const outcome = await evaluate(body, 5_000);
    assert.equal(outcome.status, 'error');
    assert.match(outcome.reason ?? '', /timeout/);
    assert.equal(outcome.containerVerifiedAbsent, true);
  });
});
