import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { missing, observed } from '../../domain/common.js';
import type { Observed } from '../../domain/common.js';
import type { ExperimentRecords, TrialRecords } from '../../domain/benchmark/consistency.js';
import type { ExperimentManifest, ExperimentStatus } from '../../domain/benchmark/manifest.js';
import type { ExperimentPlan, ModelConfiguration, PlannedTrial } from '../../domain/benchmark/plan.js';
import type { EligibilityStatus, ExecutionStatus, StatusWithReason, TrialResult } from '../../domain/benchmark/trial.js';
import type { ScenarioSnapshot } from '../../domain/catalog/scenario.js';
import type { EvaluationStatus } from '../../domain/evaluation/evaluation.js';
import type { ModelInfo, ModelSnapshot } from '../../domain/models/model-snapshot.js';
import { determineModelMatch } from '../../domain/models/model-snapshot.js';
import type { AgentEvent } from '../../domain/profiling/agent-event.js';
import { EventRecorder } from '../../domain/profiling/agent-event.js';
import type { CallUsage, UsageRecord } from '../../domain/profiling/usage.js';
import type { WorkspaceFile } from '../../ports/workspace/workspace.js';
import { mapSdkEvent, mapUsageMetrics } from '../copilot/sdk-mapping.js';
import { canonicalJson } from '../workspace/scenario-loader.js';
import { snapshotRefs } from './document-io.js';

/**
 * Imports a PoC v0.1.0 results directory (`results/<id>/` with manifest.json, models.json and
 * `trial-<round>-<sequence>/` folders, as written by the reference PoC `src/cli.ts`) into
 * canonical records with origin `imported-poc`.
 *
 * Rules (data-model.md): nothing the PoC did not record is invented. Unknown values are `null`
 * with a reason, or omitted where the canonical model allows it. The PoC verdict (TAP summary
 * check on the host) is carried over as recorded and labelled as such; it is not re-judged.
 */

export class PocImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PocImportError';
  }
}

export interface PocImport {
  readonly records: ExperimentRecords;
  readonly artifacts: ReadonlyMap<string, readonly WorkspaceFile[]>;
  readonly warnings: readonly string[];
}

type Json = Record<string, unknown>;
const asObject = (v: unknown): Json => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : {});
const MAX_FILE = 16 * 1024 * 1024;
const TRIAL_DIR = /^trial-([0-9]{1,4})-([0-9]{1,4})$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
const ISO_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const POC_EVALUATION_TIMEOUT_SECONDS = 15; // spawnSync timeout in the PoC evaluate()
const POC_VERDICT = 'imported from PoC v0.1.0 (host TAP-summary judgment, not re-evaluated)';

async function readRegular(path: string): Promise<Buffer | null> {
  const info = await lstat(path).catch(() => null);
  if (info === null) return null;
  if (info.isSymbolicLink() || !info.isFile() || info.nlink > 1) throw new PocImportError(`refusing non-regular file: ${basename(path)}`);
  if (info.size > MAX_FILE) throw new PocImportError(`file too large: ${basename(path)}`);
  return readFile(path);
}

async function readJson(path: string): Promise<unknown> {
  const bytes = await readRegular(path);
  if (bytes === null) return undefined;
  try {
    return JSON.parse(bytes.toString('utf8')) as unknown;
  } catch {
    throw new PocImportError(`invalid JSON: ${basename(path)}`);
  }
}

const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined);
const observedCount = (v: unknown, reason: 'not_collected' | 'collection_error' = 'not_collected'): Observed<number> => {
  const n = count(v);
  return n === undefined ? missing(v === undefined || v === null ? reason : 'collection_error') : observed(n);
};

export function pocExperimentId(dirName: string): string {
  const cleaned = dirName.replace(/[^A-Za-z0-9._-]/g, '-').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '').slice(0, 100);
  if (cleaned.length === 0) throw new PocImportError('cannot derive an experiment id');
  return `poc-${cleaned}`;
}

export async function importPocExperiment(pocDir: string, options: { readonly importedAt: string }): Promise<PocImport> {
  const warnings: string[] = [];
  const rootInfo = await lstat(pocDir);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw new PocImportError('PoC results path must be a real directory');
  const manifestRaw = asObject(await readJson(join(pocDir, 'manifest.json')));
  if (Object.keys(manifestRaw).length === 0) throw new PocImportError('manifest.json is missing');
  if (manifestRaw.command !== 'run' && manifestRaw.command !== 'compare') throw new PocImportError(`unsupported PoC command '${String(manifestRaw.command)}' (only run / compare coding experiments)`);
  const modelIds = Array.isArray(manifestRaw.models) ? manifestRaw.models.filter((m): m is string => typeof m === 'string' && MODEL_ID.test(m)) : [];
  if (modelIds.length === 0) throw new PocImportError('manifest lists no models');
  const rounds = count(manifestRaw.trials);
  const timeoutSeconds = count(manifestRaw.timeoutSeconds);
  if (rounds === undefined || rounds < 1 || timeoutSeconds === undefined || timeoutSeconds < 1) throw new PocImportError('manifest trials / timeoutSeconds invalid');
  const startedAt = typeof manifestRaw.startedAt === 'string' && ISO_Z.test(manifestRaw.startedAt) ? manifestRaw.startedAt : null;
  if (startedAt === null) throw new PocImportError('manifest startedAt missing or not UTC');
  const experimentId = pocExperimentId(basename(pocDir));

  // ---- models snapshot (raw listModels output) ----
  const rawModels = await readJson(join(pocDir, 'models.json'));
  const listed = Array.isArray(rawModels) ? rawModels.map(asObject) : [];
  if (!Array.isArray(rawModels)) warnings.push('models.json missing: model snapshot contains only the requested models without metadata');
  const modelInfos = new Map<string, ModelInfo>();
  for (const m of listed) {
    if (typeof m.id !== 'string' || !MODEL_ID.test(m.id)) continue;
    const provider = asObject(m.provider);
    modelInfos.set(m.id, {
      modelId: m.id,
      displayName: typeof m.name === 'string' && m.name.length > 0 ? m.name.slice(0, 200) : null,
      vendor: null,
      provider: typeof provider.label === 'string' && provider.label.length > 0 ? provider.label.slice(0, 200) : null,
      capabilities: {},
      supportedEfforts: null,
    });
  }
  for (const id of modelIds) {
    if (!modelInfos.has(id)) modelInfos.set(id, { modelId: id, displayName: null, vendor: null, provider: null, capabilities: {}, supportedEfforts: null });
  }
  const models: ModelSnapshot = { kind: 'agentmeter.model-snapshot', schemaVersion: 1, experimentId, capturedAt: startedAt, origin: 'imported-poc', models: [...modelInfos.values()] };

  // ---- scenario snapshot: only what the PoC recorded ----
  const fixtureMap = asObject(manifestRaw.fixture);
  const promptHash = typeof manifestRaw.promptHash === 'string' && /^[0-9a-f]{64}$/.test(manifestRaw.promptHash) ? manifestRaw.promptHash : null;
  const scenarios: ScenarioSnapshot = {
    kind: 'agentmeter.scenario-snapshot',
    schemaVersion: 1,
    experimentId,
    capturedAt: startedAt,
    origin: 'imported-poc',
    scenarios: [
      {
        scenarioId: 'B01',
        category: 'bug-fix',
        scenarioVersion: 'poc-0.1.0',
        timeoutSeconds,
        allowedPaths: ['src/tasks.mjs'],
        hashes: {
          // The PoC stored per-file hashes of the fixture; their canonical JSON is hashed here.
          fixture: Object.keys(fixtureMap).length > 0 ? createHash('sha256').update(canonicalJson(fixtureMap)).digest('hex') : null,
          prompt: promptHash,
          evaluator: null,
          policy: null,
        },
        gitCommit: null,
      },
    ],
  };

  // ---- plan: PoC loop order is round-robin (trial-major, models in order), no seed ----
  const configurations: ModelConfiguration[] = modelIds.map((modelId, i) => ({ configurationId: `c${String(i + 1).padStart(2, '0')}`, modelId, effort: null }));
  const plannedTrials: PlannedTrial[] = [];
  for (let r = 1; r <= rounds; r++) {
    configurations.forEach((c) => {
      const sequence = plannedTrials.length + 1;
      plannedTrials.push({ trialId: `trial-${String(sequence).padStart(3, '0')}`, configurationId: c.configurationId, scenarioId: 'B01', round: r, sequence });
    });
  }
  if (plannedTrials.length > 20) throw new PocImportError('more than 20 planned trials');
  const plan: ExperimentPlan = {
    kind: 'agentmeter.plan',
    schemaVersion: 1,
    experimentId,
    createdAt: startedAt,
    executionStrategy: 'round-robin',
    seed: null,
    scenarioIds: ['B01'],
    configurations,
    trials: plannedTrials,
    settings: { timeoutSeconds, evaluationTimeoutSeconds: POC_EVALUATION_TIMEOUT_SECONDS, cacheStrategy: 'natural', requireUsage: false, budget: null },
    snapshots: snapshotRefs(models, scenarios),
  };

  // ---- trials ----
  const entries = (await readdir(pocDir)).filter((n) => TRIAL_DIR.test(n));
  const bySequence = new Map<number, string>();
  for (const name of entries) {
    const match = TRIAL_DIR.exec(name);
    const seq = Number(match?.[2]);
    if (bySequence.has(seq)) throw new PocImportError(`duplicate trial sequence ${seq}`);
    bySequence.set(seq, name);
  }
  const trials: TrialRecords[] = [];
  const artifacts = new Map<string, WorkspaceFile[]>();
  for (const planned of plannedTrials) {
    const dirName = bySequence.get(planned.sequence);
    if (dirName === undefined) break; // the PoC stops early; later trials were not started
    const round = Number(TRIAL_DIR.exec(dirName)?.[1]);
    if (round !== planned.round) throw new PocImportError(`${dirName}: round does not match the PoC loop order`);
    const configuration = configurations.find((c) => c.configurationId === planned.configurationId);
    if (configuration === undefined) throw new PocImportError('internal: configuration not found');
    const imported = await importTrial(join(pocDir, dirName), experimentId, planned, configuration.modelId, warnings);
    trials.push(imported.records);
    artifacts.set(planned.trialId, imported.artifacts);
  }
  const extra = [...bySequence.keys()].filter((seq) => seq > plannedTrials.length);
  if (extra.length > 0) warnings.push(`${extra.length} trial directories beyond the planned trials were ignored`);

  const status: ExperimentStatus = trials.length === plannedTrials.length ? 'completed' : trials.length > 0 ? 'incomplete' : 'aborted';
  const manifest: ExperimentManifest = {
    kind: 'agentmeter.manifest',
    schemaVersion: 1,
    experimentId,
    origin: 'imported-poc',
    agentmeterVersion: '0.1.0',
    createdAt: startedAt,
    updatedAt: options.importedAt,
    status,
    environment: {
      platform: typeof manifestRaw.platform === 'string' ? manifestRaw.platform.slice(0, 200) : 'unknown',
      arch: 'unknown',
      nodeVersion: typeof manifestRaw.node === 'string' ? manifestRaw.node.slice(0, 200) : 'unknown',
      adapter: 'copilot',
      sdkVersion: typeof manifestRaw.sdk === 'string' ? manifestRaw.sdk.slice(0, 200) : null,
    },
  };
  if (typeof manifestRaw.platform !== 'string' || typeof manifestRaw.node !== 'string') warnings.push('platform / node version not recorded by the PoC');
  warnings.push('environment.arch was not recorded by the PoC and is stored as "unknown"');
  return { records: { manifest, plan, models, scenarios, trials }, artifacts, warnings };
}

async function importTrial(
  dir: string,
  experimentId: string,
  planned: PlannedTrial,
  requested: string,
  warnings: string[],
): Promise<{ records: TrialRecords; artifacts: WorkspaceFile[] }> {
  const row = asObject(await readJson(join(dir, 'result.json')));
  if (Object.keys(row).length === 0) throw new PocImportError(`${basename(dir)}: result.json missing`);
  if (row.model !== requested) throw new PocImportError(`${basename(dir)}: model differs from the PoC loop order`);
  const status = typeof row.status === 'string' ? row.status : 'ERROR';
  const hasEvaluationLog = (await readRegular(join(dir, 'evaluation.log'))) !== null;
  const error = typeof row.error === 'string';

  let execution: StatusWithReason<ExecutionStatus>;
  let evaluation: StatusWithReason<EvaluationStatus> = { status: 'not_evaluated', reason: null };
  let eligibility: StatusWithReason<EligibilityStatus> = { status: 'eligible', reason: null };
  switch (status) {
    case 'PASSED':
    case 'FAILED':
      if (status === 'FAILED' && error && !hasEvaluationLog) {
        // PoC: "Unexpected file changes or missing target" — a product violation, not evaluated.
        execution = { status: 'policy_violation', reason: 'imported: unexpected file changes or missing target' };
      } else {
        execution = { status: 'completed', reason: null };
        evaluation = { status: status === 'PASSED' ? 'passed' : 'failed', reason: POC_VERDICT };
      }
      break;
    case 'TIMEOUT':
      execution = { status: 'timeout', reason: 'imported: PoC timeout' };
      break;
    case 'MODEL_MISMATCH':
      execution = { status: 'completed', reason: null };
      eligibility = { status: 'excluded', reason: 'model mismatch (PoC)' };
      break;
    case 'MODEL_UNVERIFIED':
      execution = { status: 'completed', reason: null };
      eligibility = { status: 'unverified', reason: 'model not observed (PoC)' };
      break;
    default:
      if (hasEvaluationLog && !error) {
        execution = { status: 'completed', reason: null };
        evaluation = { status: 'error', reason: 'imported: PoC evaluation error or timeout' };
      } else {
        execution = { status: 'error', reason: 'imported: PoC error' };
      }
  }

  const observedModels = Array.isArray(row.observedModels) ? row.observedModels.filter((m): m is string => typeof m === 'string' && MODEL_ID.test(m)) : [];
  const match = determineModelMatch(requested, observedModels);
  if (match === 'mismatch' && eligibility.status === 'eligible') eligibility = { status: 'excluded', reason: 'model mismatch' };
  if (match === 'unverified' && eligibility.status === 'eligible') eligibility = { status: 'unverified', reason: 'model not observed' };

  const metricsRaw = await readJson(join(dir, 'usage.json'));
  const metrics = mapUsageMetrics(metricsRaw);
  for (const w of metrics.warnings) warnings.push(`${basename(dir)}: ${w}`);
  const metricsObject = asObject(metricsRaw);
  const sessionStart = typeof metricsObject.sessionStartTime === 'string' && ISO_Z.test(metricsObject.sessionStartTime) ? metricsObject.sessionStartTime : null;

  // events.jsonl (PoC summary records) → canonical events; unmapped types are skipped.
  const recorder = new EventRecorder({ experimentId, trialId: planned.trialId, sessionId: `poc-${basename(dir)}`, adapter: 'copilot' });
  const calls: CallUsage[] = [];
  const eventsBytes = await readRegular(join(dir, 'events.jsonl'));
  let skipped = 0;
  for (const line of (eventsBytes?.toString('utf8') ?? '').split('\n')) {
    if (line.trim().length === 0) continue;
    let raw: Json;
    try {
      raw = asObject(JSON.parse(line));
    } catch {
      skipped += 1;
      continue;
    }
    const receivedAt = typeof raw.receivedAt === 'string' && ISO_Z.test(raw.receivedAt) ? raw.receivedAt : null;
    const mapped = mapSdkEvent(raw);
    if (mapped.event === null || receivedAt === null) {
      skipped += 1;
      continue;
    }
    recorder.record(mapped.event, receivedAt);
    if (mapped.call !== null) calls.push(mapped.call);
  }
  if (skipped > 0) warnings.push(`${basename(dir)}: ${skipped} PoC event records not mapped`);
  const events: readonly AgentEvent[] = recorder.events;

  const candidate = await readRegular(join(dir, 'candidate.mjs'));
  const artifactFiles: WorkspaceFile[] = candidate === null ? [] : [{ path: 'src/tasks.mjs', content: candidate }];
  const result: TrialResult = {
    kind: 'agentmeter.trial-result',
    schemaVersion: 1,
    experimentId,
    trialId: planned.trialId,
    configurationId: planned.configurationId,
    scenarioId: 'B01',
    origin: 'imported-poc',
    execution,
    evaluation,
    eligibility,
    model: { requested, observed: [...new Set(observedModels)], match },
    effort: { requested: null, applied: null, observed: null, status: 'unverified' },
    timing: {
      startedAt: sessionStart,
      completedAt: null,
      durationsMs: {
        workspace: missing('not_collected'),
        initialization: missing('not_collected'),
        agent: observedCount(row.durationMs),
        api: observedCount(metricsObject.totalApiDurationMs),
        usage: missing('not_collected'),
        evaluation: missing('not_collected'),
        cleanup: missing('not_collected'),
        total: missing('not_collected'),
      },
    },
    artifacts: artifactFiles.map((f) => ({ path: `artifacts/${f.path}`, sha256: createHash('sha256').update(f.content).digest('hex'), sizeBytes: f.content.length })),
  };
  const usage: UsageRecord = {
    kind: 'agentmeter.usage',
    schemaVersion: 1,
    experimentId,
    trialId: planned.trialId,
    origin: 'imported-poc',
    completeness: metrics.completeness,
    inputIncludesCache: metrics.inputIncludesCache,
    outputIncludesReasoning: metrics.outputIncludesReasoning,
    totals: metrics.totals,
    counts: {
      usageEvents: observedCount(row.usageCalls),
      modelRequestsStarted: missing('unsupported'),
      modelRequestsCompleted: missing('unsupported'),
      toolStarts: observedCount(row.toolCalls),
    },
    reportedCost: metrics.reportedCost,
    calls,
  };
  return { records: { result, usage, events }, artifacts: artifactFiles };
}
