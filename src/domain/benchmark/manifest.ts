import type { AdapterId, IsoDateTime, Origin } from '../common.js';
import type { Versioned } from '../schema-kinds.js';

/** Manifest status is mutable; `incomplete` manifests are still valid for results/analyze/report. */
export const EXPERIMENT_STATUSES = ['planned', 'running', 'completed', 'incomplete', 'aborted'] as const;
export type ExperimentStatus = (typeof EXPERIMENT_STATUSES)[number];

export interface ExperimentEnvironment {
  /** process.platform style value, e.g. win32, linux, darwin. */
  readonly platform: string;
  readonly arch: string;
  readonly nodeVersion: string;
  readonly adapter: AdapterId;
  /** Agent SDK version when an SDK adapter is used; `null` for mock or when unknown. */
  readonly sdkVersion: string | null;
}

export interface ExperimentManifest extends Versioned<'agentmeter.manifest'> {
  readonly experimentId: string;
  readonly origin: Origin;
  readonly agentmeterVersion: string;
  readonly createdAt: IsoDateTime;
  readonly updatedAt: IsoDateTime;
  readonly status: ExperimentStatus;
  readonly environment: ExperimentEnvironment;
}
