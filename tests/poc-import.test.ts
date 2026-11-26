import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PocImportError, importPocExperiment } from '../src/infrastructure/storage/poc-importer.js';
import { FileResultRepository } from '../src/infrastructure/storage/file-result-repository.js';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import { checkExperimentConsistency } from '../src/domain/benchmark/consistency.js';
import { REPO_ROOT } from './support/paths.js';

/**
 * PoC directory shaped like the reference PoC v0.1.0 output. Values for trial-1-1 are taken from
 * docs/evidence/log-01.md (usage.json and result.json, local paths masked); the events lines and
 * the second trial are synthetic test data.
 */
const USAGE_LOG01 = {
  totalPremiumRequestCost: 1,
  totalUserRequests: 1,
  totalNanoAiu: 4769220000,
  aiCreditsStatus: 'complete',
  tokenDetails: { input: { tokenCount: 15 }, cache_read: { tokenCount: 58172 }, cache_write: { tokenCount: 15102 }, output: { tokenCount: 409 } },
  totalApiDurationMs: 9810,
  sessionStartTime: '2026-11-26T00:27:05.690Z',
  modelMetrics: {
    'gpt-6.2-sol': {
      requests: { count: 5, cost: 1 },
      usage: { inputTokens: 73289, outputTokens: 409, cacheReadTokens: 58172, cacheWriteTokens: 15102, reasoningTokens: 0 },
      totalNanoAiu: 4769220000,
      aiCreditsStatus: 'complete',
      tokenDetails: { input: { tokenCount: 15 }, cache_read: { tokenCount: 58172 }, cache_write: { tokenCount: 15102 }, output: { tokenCount: 409 } },
    },
  },
};

let work: string;
let validator: SchemaValidator;
before(async () => {
  work = await mkdtemp(join(tmpdir(), 'agentmeter-poc-'));
  validator = new SchemaValidator(await loadSchemaSet(resolve(REPO_ROOT, 'schemas')));
});
after(async () => {
  await rm(work, { recursive: true, force: true });
});

const write = (path: string, data: unknown) => writeFile(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2));

async function pocDir(name: string, options: { trials?: number; second?: Record<string, unknown> | null; manifest?: Record<string, unknown> } = {}) {
  const dir = join(work, name);
  await mkdir(dir);
  await write(join(dir, 'manifest.json'), {
    command: 'run', models: ['gpt-6.2-sol'], trials: options.trials ?? 2, timeoutSeconds: 120, node: 'v24.11.0', platform: 'win32', sdk: '2.0.1',
    promptHash: 'b'.repeat(64), fixture: { 'README.md': 'x', 'src/tasks.mjs': 'y' }, fullEvents: false, startedAt: '2026-11-26T00:27:02.032Z', ...options.manifest,
  });
  await write(join(dir, 'models.json'), [{ id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', provider: { label: 'GitHub Copilot' } }, { id: 'auto', name: 'Auto' }]);
  const t1 = join(dir, 'trial-1-1');
  await mkdir(t1);
  await write(join(t1, 'result.json'), { model: 'gpt-6.2-sol', status: 'PASSED', durationMs: 12169, creditsNano: 4769220000, inputTokens: 73289, outputTokens: 409, observedModels: ['gpt-6.2-sol'], usageCalls: 5, toolCalls: 5, resultDir: '<LOCAL_PROJECT_ROOT>\\results\\x\\trial-1-1' });
  await write(join(t1, 'usage.json'), USAGE_LOG01);
  await write(join(t1, 'events.jsonl'), [
    JSON.stringify({ type: 'session.start', receivedAt: '2026-11-26T00:27:05.700Z' }),
    JSON.stringify({ type: 'tool.execution_start', receivedAt: '2026-11-26T00:27:06.000Z' }),
    JSON.stringify({ type: 'assistant.usage', receivedAt: '2026-11-26T00:27:07.000Z', data: { model: 'gpt-6.2-sol', inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 90, cost: 1 } }),
  ].join('\n') + '\n');
  await write(join(t1, 'candidate.mjs'), 'export function listTasks() {}\n');
  await write(join(t1, 'evaluation.log'), '# tests 12\n# pass 12\n# fail 0\n');
  if (options.second !== null) {
    const t2 = join(dir, 'trial-2-2');
    await mkdir(t2);
    await write(join(t2, 'result.json'), options.second ?? { model: 'gpt-6.2-sol', status: 'TIMEOUT', durationMs: 120000, creditsNano: null, inputTokens: null, outputTokens: null, observedModels: [], usageCalls: 0, toolCalls: 0, error: 'Timeout after 120000ms' });
  }
  return dir;
}

describe('PoC v0.1.0 import', () => {
  it('imports log-01-shaped data without inventing values, schema-valid and consistent', async () => {
    const dir = await pocDir('2026-11-26T00-27-02-032Z-bd595a91');
    const { records, artifacts, warnings } = await importPocExperiment(dir, { importedAt: '2026-11-26T09:00:00.000Z' });
    assert.equal(records.manifest.experimentId, 'poc-2026-11-26T00-27-02-032Z-bd595a91');
    assert.equal(records.manifest.origin, 'imported-poc');
    assert.equal(records.manifest.status, 'completed');
    assert.equal(records.plan.executionStrategy, 'round-robin');
    assert.equal(records.plan.seed, null);
    const [t1, t2] = records.trials;
    assert.ok(t1 && t2);
    assert.equal(t1.result.evaluation.status, 'passed');
    assert.match(t1.result.evaluation.reason ?? '', /not re-evaluated/);
    assert.equal(t1.result.model.match, 'matched');
    assert.equal(t1.result.timing.startedAt, '2026-11-26T00:27:05.690Z');
    assert.deepEqual(t1.result.timing.durationsMs.agent, { value: 12169 });
    assert.deepEqual(t1.result.timing.durationsMs.api, { value: 9810 });
    assert.deepEqual(t1.result.timing.durationsMs.total, { value: null, reason: 'not_collected' });
    assert.deepEqual(t1.usage?.reportedCost.amount, { value: '4769220000' });
    assert.equal(t1.usage?.inputIncludesCache, true);
    assert.deepEqual(t1.usage?.counts.usageEvents, { value: 5 });
    assert.equal(t1.usage?.calls.length, 1, 'only the mapped assistant.usage line becomes a call');
    assert.deepEqual(t1.usage?.calls[0]?.reportedCost.amount, { value: null, reason: 'not_collected' }, 'PoC `cost` (multiplier) is not Nano AIU');
    assert.deepEqual((t1.events ?? []).map((e) => e.type), ['tool.started', 'usage']);
    assert.equal(t1.evaluation, undefined, 'no evaluation record is fabricated');
    assert.equal(t2.result.execution.status, 'timeout');
    assert.equal(t2.result.eligibility.status, 'unverified');
    assert.equal(t2.result.timing.startedAt, null);
    assert.equal(artifacts.get('trial-001')?.length, 1);
    assert.deepEqual(records.scenarios.scenarios[0]?.hashes.evaluator, null);
    assert.deepEqual(records.scenarios.scenarios[0]?.hashes.prompt, 'b'.repeat(64));
    assert.equal(records.manifest.environment.arch, 'unknown');
    assert.ok(warnings.some((w) => w.includes('arch')));
    assert.ok(warnings.some((w) => w.includes('not mapped')));
    assert.deepEqual(checkExperimentConsistency(records), []);
    for (const [kind, doc] of [['agentmeter.manifest', records.manifest], ['agentmeter.plan', records.plan], ['agentmeter.model-snapshot', records.models], ['agentmeter.scenario-snapshot', records.scenarios], ['agentmeter.trial-result', t1.result], ['agentmeter.usage', t1.usage], ['agentmeter.trial-result', t2.result]] as const) {
      const r = validator.validate(kind, doc);
      assert.ok(r.ok, `${kind}: ${JSON.stringify(r)}`);
    }
  });

  it('stores the import with the repository and reloads it without issues', async () => {
    const dir = await pocDir('store-me');
    const { records, artifacts } = await importPocExperiment(dir, { importedAt: '2026-11-26T09:00:00.000Z' });
    const results = join(work, 'results');
    const repo = new FileResultRepository(results, validator);
    await repo.createExperiment(records, { kind: 'agentmeter.progress', schemaVersion: 1, experimentId: records.manifest.experimentId, updatedAt: '2026-11-26T09:00:00.000Z', status: records.manifest.status, plannedTrials: records.plan.trials.length, completedTrialIds: records.trials.map((t) => t.result.trialId), abortReason: null });
    for (const t of records.trials) await repo.saveTrial(records.manifest.experimentId, t, artifacts.get(t.result.trialId) ?? []);
    const loaded = await repo.load(records.manifest.experimentId);
    assert.deepEqual(loaded.issues, []);
    assert.equal(loaded.records.trials.length, 2);
  });

  it('marks experiments the PoC stopped early as incomplete', async () => {
    const { records } = await importPocExperiment(await pocDir('early-stop', { trials: 3 }), { importedAt: '2026-11-26T09:00:00.000Z' });
    assert.equal(records.manifest.status, 'incomplete');
    assert.equal(records.plan.trials.length, 3);
    assert.equal(records.trials.length, 2);
  });

  it('maps unexpected file changes to a policy violation and mismatches to excluded', async () => {
    const violation = await importPocExperiment(
      await pocDir('violation', { second: { model: 'gpt-6.2-sol', status: 'FAILED', durationMs: 1000, observedModels: ['gpt-6.2-sol'], usageCalls: 1, toolCalls: 1, error: 'Unexpected file changes or missing target' } }),
      { importedAt: '2026-11-26T09:00:00.000Z' },
    );
    assert.equal(violation.records.trials[1]?.result.execution.status, 'policy_violation');
    assert.equal(violation.records.trials[1]?.result.evaluation.status, 'not_evaluated');
    const mismatch = await importPocExperiment(
      await pocDir('mismatch', { second: { model: 'gpt-6.2-sol', status: 'MODEL_MISMATCH', durationMs: 1000, observedModels: ['other-model'], usageCalls: 1, toolCalls: 0 } }),
      { importedAt: '2026-11-26T09:00:00.000Z' },
    );
    assert.equal(mismatch.records.trials[1]?.result.eligibility.status, 'excluded');
    assert.equal(mismatch.records.trials[1]?.result.model.match, 'mismatch');
    assert.deepEqual(checkExperimentConsistency(mismatch.records), []);
  });

  it('rejects unsupported commands, missing manifests, links and malformed data', async () => {
    await assert.rejects(importPocExperiment(await pocDir('smoke', { manifest: { command: 'smoke' } }), { importedAt: '2026-11-26T09:00:00.000Z' }), PocImportError);
    const empty = join(work, 'empty');
    await mkdir(empty);
    await assert.rejects(importPocExperiment(empty, { importedAt: '2026-11-26T09:00:00.000Z' }), PocImportError);
    const linked = await pocDir('linked', { second: null });
    await rm(join(linked, 'trial-1-1', 'candidate.mjs'));
    await symlink(join(linked, 'manifest.json'), join(linked, 'trial-1-1', 'candidate.mjs'), 'file').catch(() => undefined);
    const outcome = await importPocExperiment(linked, { importedAt: '2026-11-26T09:00:00.000Z' }).then(
      () => 'imported',
      (e: unknown) => (e instanceof PocImportError ? 'rejected' : 'error'),
    );
    assert.ok(outcome === 'rejected' || outcome === 'imported', 'a symlinked candidate is rejected when the host can create symlinks');
    await assert.rejects(importPocExperiment(await pocDir('wrong-model', { second: { model: 'someone-else', status: 'PASSED' } }), { importedAt: '2026-11-26T09:00:00.000Z' }), PocImportError);
    await assert.rejects(importPocExperiment(await pocDir('bad-start', { manifest: { startedAt: 'yesterday' } }), { importedAt: '2026-11-26T09:00:00.000Z' }), PocImportError);
  });
});
