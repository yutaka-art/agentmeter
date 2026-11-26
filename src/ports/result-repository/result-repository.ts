import type { ExperimentRecords, TrialRecords } from '../../domain/benchmark/consistency.js';
import type { ExperimentManifest } from '../../domain/benchmark/manifest.js';
import type { ExperimentProgress } from '../../domain/benchmark/progress.js';
import type { CostAnalysis } from '../../domain/cost/cost-analyzer.js';
import type { ExperimentSummary } from '../../domain/stats/statistics.js';
import type { ValidationIssue } from '../../domain/errors/validation-issue.js';
import type { WorkspaceFile } from '../workspace/workspace.js';

/**
 * Result persistence (data-model.md, ADR 058–067 range). plan / snapshots / final trial records
 * are immutable once written; manifest and progress are replaced atomically. Every document is
 * schema-validated before it is written and after it is read.
 */
export interface ResultRepository {
  /** Creates the experiment directory with snapshots, plan, manifest and initial progress. */
  createExperiment(records: Omit<ExperimentRecords, 'trials'>, progress: ExperimentProgress): Promise<void>;
  /** Persists one final trial (write-once) and its candidate artifacts. */
  saveTrial(experimentId: string, trial: TrialRecords, artifacts: readonly WorkspaceFile[]): Promise<void>;
  updateProgress(progress: ExperimentProgress): Promise<void>;
  updateManifest(manifest: ExperimentManifest): Promise<void>;
}

/** Regenerable analysis documents under `analysis/` (replaced atomically). */
export interface AnalysisStore {
  writeCostAnalysis(analysis: CostAnalysis): Promise<void>;
  readCostAnalysis(experimentId: string): Promise<CostAnalysis | null>;
  writeSummary(summary: ExperimentSummary): Promise<void>;
  readSummary(experimentId: string): Promise<ExperimentSummary | null>;
}

export interface StoredExperimentSummary {
  readonly experimentId: string;
  readonly status: ExperimentManifest['status'];
  readonly origin: ExperimentManifest['origin'];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly trialCount: number;
}

export interface LoadedExperiment {
  readonly records: ExperimentRecords;
  readonly progress: ExperimentProgress | null;
  /** Schema, cross-reference, snapshot-hash and artifact-hash findings. Empty when valid. */
  readonly issues: readonly ValidationIssue[];
}

/** Offline read access; never needs the SDK. */
export interface ResultReader {
  /** Valid manifests (incomplete included), newest first; invalid directories are reported separately. */
  list(): Promise<{ readonly experiments: readonly StoredExperimentSummary[]; readonly invalid: readonly string[] }>;
  load(experimentId: string): Promise<LoadedExperiment>;
}
