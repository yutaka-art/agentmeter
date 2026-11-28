import { randomBytes, createHash } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isSafeRelativePath } from '../../domain/common.js';
import type { ExperimentRecords, TrialRecords } from '../../domain/benchmark/consistency.js';
import { checkExperimentConsistency } from '../../domain/benchmark/consistency.js';
import type { ExperimentManifest } from '../../domain/benchmark/manifest.js';
import type { ExperimentProgress } from '../../domain/benchmark/progress.js';
import type { ValidationIssue } from '../../domain/errors/validation-issue.js';
import type { AgentEvent } from '../../domain/profiling/agent-event.js';
import type { SchemaKind } from '../../domain/schema-kinds.js';
import type { AnalysisStore, LoadedExperiment, ResultReader, ResultRepository, StoredExperimentSummary } from '../../ports/result-repository/result-repository.js';
import type { CostAnalysis } from '../../domain/cost/cost-analyzer.js';
import type { ExperimentSummary } from '../../domain/stats/statistics.js';
import type { WorkspaceFile } from '../../ports/workspace/workspace.js';
import type { DocumentByKind, SchemaValidator } from './schema-validator.js';
import { SNAPSHOT_PATHS, documentSha256, hasReservedSegment, serializeDocument } from './document-io.js';

export class StorageError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'StorageError';
    this.code = code;
  }
}

const EXPERIMENT_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,126}[A-Za-z0-9])?$/;
const TRIAL_ID = /^trial-[0-9]{3,6}$/;

/**
 * File-system result store: `<root>/<experiment-id>/…` (data-model.md layout).
 * - Atomic writes: temp file in the same directory (exclusive create), fsync, rename.
 * - Immutable documents (plan, snapshots, trial records, artifacts) are never overwritten.
 * - Paths are built only from validated ids and safe relative paths; symlinked or non-directory
 *   components inside the root are rejected; Windows reserved names are refused.
 * - Every document is schema-validated before writing and after reading.
 */
export class FileResultRepository implements ResultRepository, ResultReader, AnalysisStore {
  readonly #root: string;
  readonly #validator: SchemaValidator;

  constructor(root: string, validator: SchemaValidator) {
    this.#root = root;
    this.#validator = validator;
  }

  // ---------- writing ----------

  async createExperiment(records: Omit<ExperimentRecords, 'trials'>, progress: ExperimentProgress): Promise<void> {
    const id = this.#experimentId(records.manifest.experimentId);
    for (const [path, doc] of [[SNAPSHOT_PATHS.models, records.models], [SNAPSHOT_PATHS.scenarios, records.scenarios]] as const) {
      const ref = path === SNAPSHOT_PATHS.models ? records.plan.snapshots.models : records.plan.snapshots.scenarios;
      if (ref.path !== path || ref.sha256 !== documentSha256(doc)) throw new StorageError('snapshot_hash_mismatch', `plan reference for ${path} does not match the snapshot`);
    }
    await this.#ensureRoot();
    const dir = join(this.#root, id);
    try {
      await mkdir(dir); // not recursive: an existing experiment is never reused
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new StorageError('experiment_exists', `experiment '${id}' already exists`);
      throw error;
    }
    await this.#writeDocument(id, SNAPSHOT_PATHS.models, 'agentmeter.model-snapshot', records.models, 'immutable');
    await this.#writeDocument(id, SNAPSHOT_PATHS.scenarios, 'agentmeter.scenario-snapshot', records.scenarios, 'immutable');
    await this.#writeDocument(id, 'plan.json', 'agentmeter.plan', records.plan, 'immutable');
    await this.#writeDocument(id, 'progress.json', 'agentmeter.progress', progress, 'mutable');
    await this.#writeDocument(id, 'manifest.json', 'agentmeter.manifest', records.manifest, 'mutable');
  }

  async saveTrial(experimentId: string, trial: TrialRecords, artifacts: readonly WorkspaceFile[]): Promise<void> {
    const id = this.#experimentId(experimentId);
    const trialId = trial.result.trialId;
    if (!TRIAL_ID.test(trialId)) throw new StorageError('invalid_trial_id', 'invalid trial id');
    const base = `trials/${trialId}`;
    // Artifacts must match the refs in the (immutable) result exactly.
    const refs = new Map(trial.result.artifacts.map((a) => [a.path, a]));
    if (refs.size !== artifacts.length) throw new StorageError('artifact_mismatch', 'artifact count differs from result refs');
    for (const file of artifacts) {
      const ref = refs.get(`artifacts/${file.path}`);
      const digest = createHash('sha256').update(file.content).digest('hex');
      if (ref === undefined || ref.sha256 !== digest || ref.sizeBytes !== file.content.length) throw new StorageError('artifact_mismatch', `artifact '${file.path}' does not match its ref`);
    }
    for (const file of artifacts) await this.#writeBytes(id, `${base}/artifacts/${file.path}`, file.content, 'immutable');
    const events = trial.events ?? [];
    for (const event of events) this.#assertValid('agentmeter.agent-event', event);
    await this.#writeBytes(id, `${base}/events.jsonl`, Buffer.from(jsonl(events), 'utf8'), 'immutable');
    await this.#writeBytes(id, `${base}/permissions.jsonl`, Buffer.from(jsonl(events.filter((e) => e.type.startsWith('permission.'))), 'utf8'), 'immutable');
    if (trial.usage !== undefined) await this.#writeDocument(id, `${base}/usage.json`, 'agentmeter.usage', trial.usage, 'immutable');
    if (trial.evaluation !== undefined) await this.#writeDocument(id, `${base}/evaluation.json`, 'agentmeter.evaluation', trial.evaluation, 'immutable');
    // result.json last: its presence marks the trial as complete on disk.
    await this.#writeDocument(id, `${base}/result.json`, 'agentmeter.trial-result', trial.result, 'immutable');
  }

  async updateProgress(progress: ExperimentProgress): Promise<void> {
    await this.#writeDocument(this.#experimentId(progress.experimentId), 'progress.json', 'agentmeter.progress', progress, 'mutable');
  }

  async updateManifest(manifest: ExperimentManifest): Promise<void> {
    await this.#writeDocument(this.#experimentId(manifest.experimentId), 'manifest.json', 'agentmeter.manifest', manifest, 'mutable');
  }

  async writeCostAnalysis(analysis: CostAnalysis): Promise<void> {
    const id = this.#experimentId(analysis.experimentId);
    await this.#readDocument(id, 'manifest.json', 'agentmeter.manifest'); // the experiment must exist
    await this.#writeDocument(id, 'analysis/cost-analysis.json', 'agentmeter.cost-analysis', analysis, 'mutable');
  }

  async readCostAnalysis(experimentId: string): Promise<CostAnalysis | null> {
    return (await this.#readOptional(this.#experimentId(experimentId), 'analysis/cost-analysis.json', 'agentmeter.cost-analysis')) ?? null;
  }

  async writeSummary(summary: ExperimentSummary): Promise<void> {
    const id = this.#experimentId(summary.experimentId);
    await this.#readDocument(id, 'manifest.json', 'agentmeter.manifest');
    await this.#writeDocument(id, 'analysis/summary.json', 'agentmeter.summary', summary, 'mutable');
  }

  async readSummary(experimentId: string): Promise<ExperimentSummary | null> {
    return (await this.#readOptional(this.#experimentId(experimentId), 'analysis/summary.json', 'agentmeter.summary')) ?? null;
  }

  /** Writes a regenerable report file under `reports/` (allow-listed names only). */
  async writeReport(experimentId: string, name: 'summary.csv' | 'report.html' | 'combined-report.html', content: string): Promise<void> {
    const id = this.#experimentId(experimentId);
    // Runtime re-check: callers may pass untyped values.
    if (!['summary.csv', 'report.html', 'combined-report.html'].includes(name)) throw new StorageError('unsafe_path', 'unknown report name');
    await this.#readDocument(id, 'manifest.json', 'agentmeter.manifest');
    await this.#writeBytes(id, `reports/${name}`, Buffer.from(content, 'utf8'), 'mutable');
  }

  // ---------- reading ----------

  async list(): Promise<{ experiments: StoredExperimentSummary[]; invalid: string[] }> {
    const experiments: StoredExperimentSummary[] = [];
    const invalid: string[] = [];
    let entries: string[];
    try {
      entries = await readdir(this.#root);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { experiments, invalid };
      throw error;
    }
    for (const name of entries.sort()) {
      if (!EXPERIMENT_ID.test(name) || hasReservedSegment(name)) continue;
      try {
        const manifest = await this.#readDocument(name, 'manifest.json', 'agentmeter.manifest');
        if (manifest.experimentId !== name) throw new StorageError('experiment_mismatch', 'manifest id differs from directory');
        const trials = await this.#trialIds(name);
        experiments.push({ experimentId: name, status: manifest.status, origin: manifest.origin, createdAt: manifest.createdAt, updatedAt: manifest.updatedAt, trialCount: trials.length });
      } catch {
        invalid.push(name);
      }
    }
    experiments.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    return { experiments, invalid };
  }

  async load(experimentId: string): Promise<LoadedExperiment> {
    const id = this.#experimentId(experimentId);
    const issues: ValidationIssue[] = [];
    const manifest = await this.#readDocument(id, 'manifest.json', 'agentmeter.manifest');
    const plan = await this.#readDocument(id, 'plan.json', 'agentmeter.plan');
    const models = await this.#readDocument(id, SNAPSHOT_PATHS.models, 'agentmeter.model-snapshot');
    const scenarios = await this.#readDocument(id, SNAPSHOT_PATHS.scenarios, 'agentmeter.scenario-snapshot');
    for (const [ref, doc, name] of [[plan.snapshots.models, models, 'models'], [plan.snapshots.scenarios, scenarios, 'scenarios']] as const) {
      if (ref.sha256 !== documentSha256(doc)) issues.push({ code: 'snapshot_hash_mismatch', path: `/plan/snapshots/${name}`, message: 'snapshot content differs from the plan reference' });
    }
    let progress: ExperimentProgress | null = null;
    try {
      progress = await this.#readDocument(id, 'progress.json', 'agentmeter.progress');
    } catch {
      issues.push({ code: 'progress_unreadable', path: '/progress', message: 'progress.json is missing or invalid' });
    }

    const trials: TrialRecords[] = [];
    for (const trialId of await this.#trialIds(id)) {
      const base = `trials/${trialId}`;
      try {
        const result = await this.#readDocument(id, `${base}/result.json`, 'agentmeter.trial-result');
        const usage = await this.#readOptional(id, `${base}/usage.json`, 'agentmeter.usage');
        const evaluation = await this.#readOptional(id, `${base}/evaluation.json`, 'agentmeter.evaluation');
        const events = await this.#readEvents(id, `${base}/events.jsonl`);
        for (const ref of result.artifacts) {
          const bytes = await this.#readBytes(id, `${base}/${ref.path}`).catch(() => null);
          if (bytes === null || createHash('sha256').update(bytes).digest('hex') !== ref.sha256 || bytes.length !== ref.sizeBytes) {
            issues.push({ code: 'artifact_hash_mismatch', path: `/trials/${trialId}/${ref.path}`, message: 'artifact missing or modified' });
          }
        }
        trials.push({ result, usage, evaluation, events });
      } catch (error: unknown) {
        // A trial directory without a valid result.json is an interrupted write: reported, not loaded.
        issues.push({ code: 'trial_unreadable', path: `/trials/${trialId}`, message: error instanceof Error ? error.message : 'unreadable' });
      }
    }
    const records: ExperimentRecords = { manifest, plan, models, scenarios, trials };
    issues.push(...checkExperimentConsistency(records));
    return { records, progress, issues };
  }

  // ---------- internals ----------

  #experimentId(id: string): string {
    if (!EXPERIMENT_ID.test(id) || hasReservedSegment(id)) throw new StorageError('invalid_experiment_id', 'invalid experiment id');
    return id;
  }

  #assertValid<K extends SchemaKind>(kind: K, doc: unknown): DocumentByKind[K] {
    const result = this.#validator.validate(kind, doc);
    if (!result.ok) throw new StorageError('schema_invalid', `${kind}: ${result.issues.map((i) => `${i.path} ${i.code}`).join('; ')}`);
    return result.value;
  }

  async #ensureRoot(): Promise<void> {
    await mkdir(this.#root, { recursive: true });
    const info = await lstat(this.#root);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new StorageError('unsafe_root', 'results root must be a real directory');
  }

  /** Resolves `<root>/<id>/<rel>`, creating parent directories one by one and rejecting links. */
  async #prepare(id: string, rel: string, create: boolean): Promise<string> {
    if (!isSafeRelativePath(rel) || hasReservedSegment(rel)) throw new StorageError('unsafe_path', `unsafe path '${rel}'`);
    const parts = rel.split('/');
    let current = join(this.#root, id);
    const checkDir = async (path: string) => {
      const info = await lstat(path);
      if (info.isSymbolicLink() || !info.isDirectory()) throw new StorageError('unsafe_path', 'path component is not a real directory');
    };
    await checkDir(current);
    for (const part of parts.slice(0, -1)) {
      current = join(current, part);
      try {
        await checkDir(current);
      } catch (error: unknown) {
        if (!create || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        await mkdir(current);
      }
    }
    return join(current, parts[parts.length - 1] ?? '');
  }

  async #writeBytes(id: string, rel: string, content: Uint8Array, mode: 'immutable' | 'mutable'): Promise<void> {
    const target = await this.#prepare(id, rel, true);
    const existing = await lstat(target).catch(() => null);
    if (existing !== null) {
      if (mode === 'immutable') throw new StorageError('immutable', `'${rel}' already exists and is immutable`);
      if (!existing.isFile() || existing.isSymbolicLink()) throw new StorageError('unsafe_path', `'${rel}' is not a regular file`);
    }
    const temp = `${target}.tmp-${randomBytes(6).toString('hex')}`;
    const handle = await open(temp, 'wx');
    try {
      await handle.writeFile(content);
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      if (mode === 'immutable' && (await lstat(target).catch(() => null)) !== null) throw new StorageError('immutable', `'${rel}' appeared concurrently`);
      await rename(temp, target);
    } catch (error: unknown) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  async #writeDocument<K extends SchemaKind>(id: string, rel: string, kind: K, doc: DocumentByKind[K], mode: 'immutable' | 'mutable'): Promise<void> {
    this.#assertValid(kind, doc);
    await this.#writeBytes(id, rel, Buffer.from(serializeDocument(doc), 'utf8'), mode);
  }

  async #readBytes(id: string, rel: string): Promise<Buffer> {
    const path = await this.#prepare(id, rel, false);
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink()) throw new StorageError('unsafe_path', `'${rel}' is not a regular file`);
    if (info.size > 16 * 1024 * 1024) throw new StorageError('too_large', `'${rel}' is too large`);
    return readFile(path);
  }

  async #readDocument<K extends SchemaKind>(id: string, rel: string, kind: K): Promise<DocumentByKind[K]> {
    const text = (await this.#readBytes(id, rel)).toString('utf8');
    return this.#assertValid(kind, JSON.parse(text) as unknown);
  }

  async #readOptional<K extends SchemaKind>(id: string, rel: string, kind: K): Promise<DocumentByKind[K] | undefined> {
    const exists = await this.#prepare(id, rel, false).then((p) => lstat(p)).then(() => true, () => false);
    return exists ? this.#readDocument(id, rel, kind) : undefined;
  }

  async #readEvents(id: string, rel: string): Promise<AgentEvent[]> {
    const text = (await this.#readBytes(id, rel)).toString('utf8');
    return text
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => this.#assertValid('agentmeter.agent-event', JSON.parse(line) as unknown));
  }

  async #trialIds(id: string): Promise<string[]> {
    const dir = join(this.#root, id, 'trials');
    const info = await lstat(dir).catch(() => null);
    if (info === null) return [];
    if (info.isSymbolicLink() || !info.isDirectory()) throw new StorageError('unsafe_path', 'trials is not a real directory');
    const names = await readdir(dir);
    return names.filter((n) => TRIAL_ID.test(n)).sort();
  }
}

function jsonl(events: readonly AgentEvent[]): string {
  return events.map((e) => JSON.stringify(e)).join('\n') + (events.length > 0 ? '\n' : '');
}
