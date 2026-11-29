import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { run } from '../src/cli/run.js';
import { COMMANDS } from '../src/cli/commands/registry.js';
import { ExitCode } from '../src/cli/exit-codes.js';
import { exitCodeFor } from '../src/cli/commands/experiment.js';
import { pathsFromRoot } from '../src/cli/context.js';
import { csvCell } from '../src/cli/output.js';
import { VERSION } from '../src/version.js';
import { runExperiment } from '../src/application/use-cases/run-experiment.js';
import { FileResultRepository } from '../src/infrastructure/storage/file-result-repository.js';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import { engineSetup } from './support/engine-fixture.js';
import { REPO_ROOT } from './support/paths.js';

let work: string;
before(async () => {
  work = await mkdtemp(join(tmpdir(), 'agentmeter-cli-'));
});
after(async () => {
  await rm(work, { recursive: true, force: true });
});

async function invoke(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  let stdout = '';
  let stderr = '';
  const code = await run(
    argv,
    { stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) },
    { paths: pathsFromRoot(REPO_ROOT), cwd: work, now: () => '2026-11-26T12:00:00.000Z', readSecret: null },
  );
  return { code, stdout, stderr };
}

describe('cli basics', () => {
  it('prints the version with --version', async () => {
    assert.deepEqual(await invoke(['--version']), { code: ExitCode.Success, stdout: `${VERSION}\n`, stderr: '' });
  });

  for (const argv of [['--help'], ['-h'], ['help'], []]) {
    it(`prints help for ${JSON.stringify(argv)}`, async () => {
      const result = await invoke(argv);
      assert.equal(result.code, ExitCode.Success);
      assert.match(result.stdout, /Usage: agentmeter <command>/);
      for (const command of COMMANDS) assert.ok(result.stdout.includes(command.name));
    });
  }

  it('rejects unknown commands and options with exit 2', async () => {
    assert.equal((await invoke(['frobnicate'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['--bogus'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['results', '--bogus'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['results', 'extra'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['results', '--format', 'xml'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['results', '--config', 'x.json'])).code, ExitCode.InvalidConfiguration);
  });

  it('fails explicitly for the unimplemented P1 command init', async () => {
    const result = await invoke(['init']);
    assert.equal(result.code, ExitCode.InvalidConfiguration);
    assert.match(result.stderr, /not implemented/);
  });
});

describe('offline commands', () => {
  it('lists benchmarks', async () => {
    const text = await invoke(['benchmarks']);
    assert.equal(text.code, 0);
    assert.match(text.stdout, /B01\s+bug-fix/);
    const json = JSON.parse((await invoke(['benchmarks', '--format', 'json', '--category', 'bug-fix'])).stdout) as { benchmarks: { scenarioId: string; expectedTests: number }[] };
    assert.deepEqual(json.benchmarks.map((b) => [b.scenarioId, b.expectedTests]), [['B01', 12], ['B05', 12], ['B06', 12]]);
    const feature = JSON.parse((await invoke(['benchmarks', '--format', 'json', '--category', 'feature'])).stdout) as { benchmarks: { scenarioId: string; scenarioVersion: string; expectedTests: number }[] };
    assert.deepEqual(feature.benchmarks.map((x) => [x.scenarioId, x.scenarioVersion, x.expectedTests]), [['B02', '1.0.0', 28]]);
    const unit = JSON.parse((await invoke(['benchmarks', '--format', 'json', '--category', 'unit-test'])).stdout) as { benchmarks: { scenarioId: string; mutants: number | null }[] };
    assert.deepEqual(unit.benchmarks.map((x) => [x.scenarioId, x.mutants]), [['B04', 10]]);
    assert.match(text.stdout, /B04\s+unit-test.*10 mutants/);
  });

  it('lists, analyzes and reports stored experiments', async () => {
    const results = join(work, 'agentmeter-results');
    const repository = new FileResultRepository(results, new SchemaValidator(await loadSchemaSet(resolve(REPO_ROOT, 'schemas'))));
    const setup = await engineSetup({ experimentId: 'exp-cli-001', behaviorFor: (m) => (m === 'mock-model-a' ? 'correct' : 'incorrect') });
    await runExperiment({ ...setup.deps, repository }, setup.input, new AbortController().signal);

    const listed = JSON.parse((await invoke(['results', '--format', 'json'])).stdout) as { experiments: { experimentId: string }[] };
    assert.deepEqual(listed.experiments.map((e) => e.experimentId), ['exp-cli-001']);

    const analyzed = await invoke(['analyze', '--latest']);
    assert.equal(analyzed.code, 0, analyzed.stderr);
    assert.match(analyzed.stdout, /mock-model-a/);
    assert.match(analyzed.stdout, /No ranking is implied/);
    const json = JSON.parse((await invoke(['analyze', '--experiment', 'exp-cli-001', '--format', 'json'])).stdout) as { kind: string };
    assert.equal(json.kind, 'agentmeter.summary');

    const csvRun = await invoke(['report', '--latest', '--report-format', 'csv']);
    assert.equal(csvRun.code, 0, csvRun.stderr);
    const csvText = await readFile(join(results, 'exp-cli-001', 'reports', 'summary.csv'), 'utf8');
    assert.match(csvText, /^trialId,sequence,round/);
    assert.equal(csvText.split('\r\n').filter(Boolean).length, 5);
    const htmlRun = await invoke(['report', '--latest', '--shareable']);
    assert.equal(htmlRun.code, 0, htmlRun.stderr);
    const html = await readFile(join(results, 'exp-cli-001', 'reports', 'report.html'), 'utf8');
    assert.match(html, /default-src 'none'/);
    assert.match(html, /"shareable":true/);
    assert.equal((await invoke(['report', '--latest', '--report-format', 'pdf'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['report', '--latest', '--report-format', 'csv', '--open'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['analyze'])).code, ExitCode.InvalidConfiguration, 'needs --latest or --experiment');
    assert.equal((await invoke(['analyze', '--experiment', '../x'])).code, ExitCode.Infrastructure);
  });

  it('neutralizes CSV formula injection (AT 16)', () => {
    assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
    for (const v of ['+1', '-1', '@x', '\tx']) assert.ok(csvCell(v).includes(`'${v[0] ?? ''}`), v);
    assert.equal(csvCell('plain'), 'plain');
    assert.equal(csvCell(null), '');
  });
});

describe('experiment commands (no Docker needed)', () => {
  it('validates arguments and requires --accept-risk for live runs', async () => {
    assert.equal((await invoke(['run', '--model', 'm'])).code, ExitCode.InvalidConfiguration, 'missing --benchmark');
    assert.equal((await invoke(['run', '--benchmark', 'B01', '--model', 'm', '--model', 'n'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['compare', '--benchmark', 'B01', '--model', 'm'])).code, ExitCode.InvalidConfiguration);
    const risk = await invoke(['run', '--benchmark', 'B01', '--model', 'gpt-6.2-sol']);
    assert.equal(risk.code, ExitCode.InvalidConfiguration);
    assert.match(risk.stderr, /--accept-risk/);
    assert.equal((await invoke(['run', '--benchmark', 'B99', '--model', 'm', '--adapter', 'mock'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['run', '--benchmark', 'B01', '--model', 'm', '--adapter', 'mock', '--budget', 'usd:5'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['run', '--benchmark', 'B01', '--model', 'mock-model-a', '--adapter', 'mock', '--trials', '21'])).code, ExitCode.InvalidConfiguration);
  });

  it('plans several benchmarks in one experiment and enforces the trial limit', async () => {
    const all = await invoke(['compare', '--benchmark', 'all', '--model', 'mock-model-a', '--model', 'mock-model-b', '--adapter', 'mock', '--plan-only', '--trials', '1', '--seed', '3', '--format', 'json']);
    assert.equal(all.code, 0, all.stderr);
    const plan = JSON.parse(all.stdout) as { scenarioIds: string[]; trials: { scenarioId: string }[]; settings: { timeoutSeconds: number } };
    assert.deepEqual(plan.scenarioIds, ['B01', 'B02', 'B03', 'B04', 'B05', 'B06']);
    assert.equal(plan.trials.length, 12);
    assert.equal(plan.settings.timeoutSeconds, 180, 'largest scenario timeout');
    const pair = await invoke(['run', '--benchmark', 'B01,B04', '--model', 'mock-model-a', '--adapter', 'mock', '--plan-only', '--format', 'json']);
    assert.deepEqual((JSON.parse(pair.stdout) as { scenarioIds: string[] }).scenarioIds, ['B01', 'B04']);
    const tooMany = await invoke(['compare', '--benchmark', 'all', '--model', 'mock-model-a', '--model', 'mock-model-b', '--adapter', 'mock', '--plan-only', '--trials', '3']);
    assert.equal(tooMany.code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['run', '--benchmark', 'B01,B01', '--model', 'mock-model-a', '--adapter', 'mock', '--plan-only'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['run', '--benchmark', 'B01,B99', '--model', 'mock-model-a', '--adapter', 'mock', '--plan-only'])).code, ExitCode.InvalidConfiguration);
  });

  it('plans without inference (--plan-only) and rejects unknown models', async () => {
    const result = await invoke(['compare', '--benchmark', 'B01', '--model', 'mock-model-a', '--model', 'mock-model-b', '--adapter', 'mock', '--plan-only', '--seed', '7', '--format', 'json']);
    assert.equal(result.code, 0, result.stderr);
    const plan = JSON.parse(result.stdout) as { kind: string; trials: unknown[]; seed: number; executionStrategy: string };
    assert.deepEqual([plan.kind, plan.trials.length, plan.seed, plan.executionStrategy], ['agentmeter.plan', 6, 7, 'balanced']);
    const unknown = await invoke(['run', '--benchmark', 'B01', '--model', 'nope', '--adapter', 'mock', '--plan-only']);
    assert.equal(unknown.code, ExitCode.InvalidConfiguration);
    assert.match(unknown.stderr, /unknown_model/);
  });

  it('lists mock models and runs a mock smoke', async () => {
    const models = JSON.parse((await invoke(['models', '--adapter', 'mock', '--format', 'json'])).stdout) as { models: { modelId: string; fixedModel: boolean }[] };
    assert.deepEqual(models.models.map((m) => m.modelId), ['mock-model-a', 'mock-model-b']);
    const pricing = await invoke(['models', '--adapter', 'mock', '--pricing']);
    assert.equal(pricing.code, 0);
    assert.match(pricing.stdout, /mock-model-a\s+MockVendor\s+nano_aiu\s+1000\s+490000\s+50000\s+625000\s+5000000\s+1/);
    assert.match(pricing.stdout, /mock-model-b\s+OtherMockVendor\s+-\s+-/);
    assert.match(pricing.stdout, /Not converted to money/);
    assert.equal((await invoke(['smoke', '--adapter', 'mock', '--model', 'mock-model-a'])).code, 0);
    assert.equal((await invoke(['smoke', '--adapter', 'mock', '--model', 'auto'])).code, ExitCode.InvalidConfiguration);
    assert.equal((await invoke(['smoke', '--model', 'gpt-6.2-sol'])).code, ExitCode.InvalidConfiguration, 'copilot smoke needs --accept-risk');
  });

  it('maps run outcomes to the documented exit codes', async () => {
    const outcome = async (options: Parameters<typeof engineSetup>[0], requireUsage = false) => {
      const setup = await engineSetup(options);
      return exitCodeFor(await runExperiment(setup.deps, setup.input, new AbortController().signal), requireUsage);
    };
    assert.equal(await outcome({ models: ['mock-model-a'], trials: 1 }), ExitCode.Success);
    assert.equal(await outcome({ models: ['mock-model-a'], trials: 1, behaviorFor: () => 'incorrect' }), ExitCode.BenchmarkFailure);
    assert.equal(await outcome({ models: ['mock-model-a'], trials: 1, behaviorFor: () => 'model-mismatch' }), ExitCode.Unverified);
    assert.equal(await outcome({ models: ['mock-model-a'], trials: 1, behaviorFor: () => 'dispose-failure' }), ExitCode.Infrastructure);
    assert.equal(await outcome({ settings: { budget: { unit: 'nano_aiu', limit: '1' } } }), ExitCode.BudgetStop);
    assert.equal(await outcome({ models: ['mock-model-a'], trials: 1, behaviorFor: () => 'missing-usage', settings: { requireUsage: true } }, true), ExitCode.Unverified);
  });
});

describe('cli entry point (compiled, child process)', () => {
  const entry = resolve(REPO_ROOT, '.test-dist', 'src', 'cli', 'index.js');
  const exec = (args: string[]) => spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } });

  it('exits 0 with version, 2 for unknown and unimplemented commands', () => {
    const version = exec(['--version']);
    assert.equal(version.status, 0);
    assert.equal(version.stdout, `${VERSION}\n`);
    assert.equal(exec(['nope']).status, 2);
    assert.equal(exec(['init']).status, 2);
  });
});
