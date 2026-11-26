import type { IsoDateTime } from '../common.js';
import type { Versioned } from '../schema-kinds.js';
import type { ExperimentStatus } from './manifest.js';

/** progress.json: mutable run progress, rewritten atomically after every trial. */
export interface ExperimentProgress extends Versioned<'agentmeter.progress'> {
  readonly experimentId: string;
  readonly updatedAt: IsoDateTime;
  readonly status: ExperimentStatus;
  readonly plannedTrials: number;
  /** Trial ids whose final records have been persisted, in execution order. */
  readonly completedTrialIds: readonly string[];
  /** Engine abort reason code (snake_case), or null. */
  readonly abortReason: string | null;
}
