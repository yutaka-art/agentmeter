import type { IsoDateTime, SafeRelativePath, Sha256 } from '../common.js';
import type { CostUnit, NanoAiu } from '../cost/nano-aiu.js';
import type { Versioned } from '../schema-kinds.js';

/** benchmark-engine.md: balanced (default), sequential, round-robin, random (seeded). */
export const EXECUTION_STRATEGIES = ['balanced', 'sequential', 'round-robin', 'random'] as const;
export type ExecutionStrategy = (typeof EXECUTION_STRATEGIES)[number];

/** cli-reference.md: at most 20 trials per experiment, executed sequentially. */
export const MAX_TRIALS_PER_EXPERIMENT = 20;

export interface ModelConfiguration {
  readonly configurationId: string;
  readonly modelId: string;
  /** Requested effort; `null` means provider default was requested. */
  readonly effort: string | null;
}

export interface PlannedTrial {
  /** trial-001, trial-002, ... (also the directory name under trials/) */
  readonly trialId: string;
  readonly configurationId: string;
  readonly scenarioId: string;
  /** 1-based round for the strategy rotation. */
  readonly round: number;
  /** 1-based global execution order. */
  readonly sequence: number;
}

export interface SnapshotRef {
  readonly path: SafeRelativePath;
  readonly sha256: Sha256;
}

export interface Budget {
  readonly unit: CostUnit;
  readonly limit: NanoAiu;
}

export interface PlanSettings {
  readonly timeoutSeconds: number;
  readonly evaluationTimeoutSeconds: number;
  /** Only natural caching is supported; cache reset is not guaranteed. */
  readonly cacheStrategy: 'natural';
  readonly requireUsage: boolean;
  /** Best-effort budget; `null` when no budget was set. */
  readonly budget: Budget | null;
}

/** Immutable experiment plan (plan.json). */
export interface ExperimentPlan extends Versioned<'agentmeter.plan'> {
  readonly experimentId: string;
  readonly createdAt: IsoDateTime;
  readonly executionStrategy: ExecutionStrategy;
  /** Required for balanced and random strategies. */
  readonly seed: number | null;
  readonly scenarioIds: readonly string[];
  readonly configurations: readonly ModelConfiguration[];
  readonly trials: readonly PlannedTrial[];
  readonly settings: PlanSettings;
  readonly snapshots: { readonly models: SnapshotRef; readonly scenarios: SnapshotRef };
}
