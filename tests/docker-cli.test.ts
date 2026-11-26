import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/cli/run.js';
import { pathsFromRoot } from '../src/cli/context.js';
import { REPO_ROOT } from './support/paths.js';

/** CLI with the mock adapter and the real evaluator / Docker checks (opt-in, AGENTMETER_DOCKER_TESTS=1). */
const ENABLED = process.env.AGENTMETER_DOCKER_TESTS === '1';
let work: string;

async function invoke(argv: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await run(argv, { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t) }, { paths: pathsFromRoot(REPO_ROOT), cwd: work, readSecret: null });
  return { code, stdout, stderr };
}

describe('cli with Docker (opt-in)', { skip: ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run' }, () => {
  before(async () => {
    work = await mkdtemp(join(tmpdir(), 'agentmeter-cli-docker-'));
  });
  after(async () => {
    await rm(work, { recursive: true, force: true });
  });

  it('doctor passes for the mock adapter on a prepared host', async () => {
    const result = await invoke(['doctor', '--adapter', 'mock', '--format', 'json']);
    const report = JSON.parse(result.stdout) as { ok: boolean; checks: { name: string; status: string }[] };
    assert.equal(result.code, 0, JSON.stringify(report.checks));
    assert.equal(report.ok, true);
  });

  it('run --adapter mock executes B01 end to end, stores results and exits 1 for the unchanged fixture', async () => {
    const result = await invoke(['run', '--benchmark', 'B01', '--model', 'mock-model-a', '--adapter', 'mock', '--format', 'json', '--quiet']);
    assert.equal(result.code, 1, result.stderr);
    const output = JSON.parse(result.stdout) as { run: { attempted: number; abortReason: string | null }; summary: { experimentId: string; runs: { displayStatus: string }[] } };
    assert.deepEqual([output.run.attempted, output.run.abortReason], [1, null]);
    assert.deepEqual(output.summary.runs.map((r) => r.displayStatus), ['FAILED'], 'the mock adapter does not edit files, so the original bug remains');
    const dir = join(work, 'agentmeter-results', output.summary.experimentId);
    assert.deepEqual((await readdir(join(dir, 'analysis'))).sort(), ['cost-analysis.json', 'summary.json']);
    const reloaded = await invoke(['analyze', '--latest', '--format', 'json']);
    assert.equal(reloaded.code, 0, reloaded.stderr);
  });
});
