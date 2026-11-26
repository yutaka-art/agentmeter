import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runExperiment } from '../src/application/use-cases/run-experiment.js';
import { FileResultRepository, StorageError } from '../src/infrastructure/storage/file-result-repository.js';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import { documentSha256, hasReservedSegment, serializeDocument } from '../src/infrastructure/storage/document-io.js';
import type { ResultRepository } from '../src/ports/result-repository/result-repository.js';
import { engineSetup } from './support/engine-fixture.js';
import { REPO_ROOT } from './support/paths.js';

let validator: SchemaValidator;
let root: string;
let counter = 0;

before(async () => {
  validator = new SchemaValidator(await loadSchemaSet(resolve(REPO_ROOT, 'schemas')));
  root = await mkdtemp(join(tmpdir(), 'agentmeter-results-'));
});
after(async () => {
  await rm(root, { recursive: true, force: true });
});

const freshId = () => `exp-storage-${String(++counter).padStart(3, '0')}`;

async function persistedRun(options: Parameters<typeof engineSetup>[0] = {}) {
  const experimentId = freshId();
  const setup = await engineSetup({ ...options, experimentId });
  const repository = new FileResultRepository(root, validator);
  const run = await runExperiment({ ...setup.deps, repository }, setup.input, new AbortController().signal);
  return { run, repository, experimentId, dir: join(root, experimentId) };
}

describe('file result repository', () => {
  it('writes the approved layout and loads it back identically and consistently', async () => {
    const { run, repository, experimentId, dir } = await persistedRun({ behaviorFor: (m) => (m === 'mock-model-a' ? 'correct' : 'incorrect') });
    assert.equal(run.summary.abortReason, null);
    assert.deepEqual((await readdir(dir)).sort(), ['manifest.json', 'plan.json', 'progress.json', 'snapshots', 'trials']);
    const trialDir = join(dir, 'trials', 'trial-001');
    assert.deepEqual((await readdir(trialDir)).sort(), ['artifacts', 'evaluation.json', 'events.jsonl', 'permissions.jsonl', 'result.json', 'usage.json']);
    assert.ok((await readFile(join(trialDir, 'artifacts', 'src', 'tasks.mjs'))).length > 0);

    const loaded = await repository.load(experimentId);
    assert.deepEqual(loaded.issues, []);
    assert.equal(JSON.stringify(loaded.records), JSON.stringify(run.records));
    assert.equal(loaded.progress?.status, 'completed');
    assert.deepEqual(loaded.progress?.completedTrialIds, ['trial-001', 'trial-002', 'trial-003', 'trial-004']);
    const listed = await repository.list();
    assert.ok(listed.experiments.some((e) => e.experimentId === experimentId && e.status === 'completed' && e.trialCount === 4));
  });

  it('keeps partial results valid when the experiment aborts', async () => {
    const { run, repository, experimentId } = await persistedRun({ behaviorFor: () => 'dispose-failure' });
    assert.equal(run.summary.abortReason, 'session_stop_unverified');
    const loaded = await repository.load(experimentId);
    assert.deepEqual(loaded.issues, []);
    assert.equal(loaded.records.manifest.status, 'incomplete');
    assert.equal(loaded.records.trials.length, 1);
    assert.equal(loaded.progress?.abortReason, 'session_stop_unverified');
  });

  it('never overwrites immutable documents or reuses an experiment directory', async () => {
    const { run, repository, experimentId } = await persistedRun({ models: ['mock-model-a'], trials: 1 });
    const trial = run.records.trials[0];
    assert.ok(trial);
    await assert.rejects(repository.saveTrial(experimentId, trial, []), (e: unknown) => e instanceof StorageError);
    await assert.rejects(
      repository.createExperiment({ manifest: run.records.manifest, plan: run.records.plan, models: run.records.models, scenarios: run.records.scenarios }, (await repository.load(experimentId)).progress ?? (undefined as never)),
      (e: unknown) => e instanceof StorageError && e.code === 'experiment_exists',
    );
  });

  it('rejects plans whose snapshot references do not match', async () => {
    const setup = await engineSetup({ experimentId: freshId() });
    const repository = new FileResultRepository(root, validator);
    const plan = { ...setup.input.plan, snapshots: { ...setup.input.plan.snapshots, models: { path: 'snapshots/models.json', sha256: '0'.repeat(64) } } };
    const run = await runExperiment({ ...setup.deps, repository }, { ...setup.input, plan }, new AbortController().signal);
    assert.equal(run.summary.abortReason, 'persistence_error');
    assert.equal(run.summary.attempted, 0, 'no trial runs when the experiment cannot be persisted');
  });

  it('detects tampered artifacts and snapshots on load', async () => {
    const { repository, experimentId, dir } = await persistedRun({ models: ['mock-model-a'], trials: 1 });
    await writeFile(join(dir, 'trials', 'trial-001', 'artifacts', 'src', 'tasks.mjs'), 'tampered');
    const snapshotPath = join(dir, 'snapshots', 'models.json');
    const snapshot = JSON.parse(await readFile(snapshotPath, 'utf8')) as { models: { displayName: string | null }[] };
    if (snapshot.models[0]) snapshot.models[0].displayName = 'renamed';
    await writeFile(snapshotPath, serializeDocument(snapshot));
    const codes = (await repository.load(experimentId)).issues.map((i) => i.code).sort();
    assert.deepEqual(codes, ['artifact_hash_mismatch', 'snapshot_hash_mismatch']);
  });

  it('reports interrupted trial directories and schema-invalid documents', async () => {
    const { repository, experimentId, dir } = await persistedRun({ models: ['mock-model-a'], trials: 1 });
    await mkdir(join(dir, 'trials', 'trial-009'));
    const issues = (await repository.load(experimentId)).issues.map((i) => i.code);
    assert.ok(issues.includes('trial_unreadable'));
    await writeFile(join(dir, 'manifest.json'), '{"kind":"agentmeter.manifest","schemaVersion":2}');
    await assert.rejects(repository.load(experimentId), (e: unknown) => e instanceof StorageError && e.code === 'schema_invalid');
    assert.ok((await repository.list()).invalid.includes(experimentId));
  });

  it('refuses links inside the results tree', async () => {
    const { repository, experimentId, dir } = await persistedRun({ models: ['mock-model-a'], trials: 1 });
    const outside = await mkdtemp(join(tmpdir(), 'agentmeter-outside-'));
    await rm(join(dir, 'snapshots'), { recursive: true });
    await symlink(outside, join(dir, 'snapshots'), 'junction');
    await assert.rejects(repository.load(experimentId), (e: unknown) => e instanceof StorageError && e.code === 'unsafe_path');
    await rm(outside, { recursive: true, force: true });
  });

  it('rejects unsafe and reserved experiment ids', async () => {
    const repository = new FileResultRepository(root, validator);
    for (const id of ['../x', 'CON', 'nul.txt', 'a/b', '.hidden']) {
      await assert.rejects(repository.load(id), (e: unknown) => e instanceof StorageError && e.code === 'invalid_experiment_id', id);
    }
    assert.equal(hasReservedSegment('artifacts/src/aux.mjs'), true);
    assert.equal(hasReservedSegment('artifacts/src/tasks.mjs'), false);
  });

  it('aborts the experiment when a trial cannot be persisted', async () => {
    const setup = await engineSetup({ experimentId: freshId() });
    const failing: ResultRepository = {
      createExperiment: () => Promise.resolve(),
      saveTrial: () => Promise.reject(new Error('disk full')),
      updateProgress: () => Promise.resolve(),
      updateManifest: () => Promise.resolve(),
    };
    const run = await runExperiment({ ...setup.deps, repository: failing }, setup.input, new AbortController().signal);
    assert.deepEqual([run.summary.attempted, run.summary.abortReason], [1, 'persistence_error']);
  });

  it('stores regenerable cost analysis under analysis/', async () => {
    const { analyzeCost } = await import('../src/domain/cost/cost-analyzer.js');
    const { run, repository, experimentId, dir } = await persistedRun({ models: ['mock-model-a'], trials: 1 });
    assert.equal(await repository.readCostAnalysis(experimentId), null);
    const analysis = analyzeCost(run.records, '2026-11-26T10:00:00.000Z');
    await repository.writeCostAnalysis(analysis);
    await repository.writeCostAnalysis({ ...analysis, generatedAt: '2026-11-26T11:00:00.000Z' });
    assert.equal((await repository.readCostAnalysis(experimentId))?.generatedAt, '2026-11-26T11:00:00.000Z');
    assert.deepEqual(await readdir(join(dir, 'analysis')), ['cost-analysis.json']);
    assert.deepEqual((await repository.load(experimentId)).issues, []);
  });

  it('hashes documents exactly as they are serialized', () => {
    const doc = { b: 1, a: [1, 2] };
    assert.equal(serializeDocument(doc), '{\n  "b": 1,\n  "a": [\n    1,\n    2\n  ]\n}\n');
    assert.match(documentSha256(doc), /^[0-9a-f]{64}$/);
  });
});
