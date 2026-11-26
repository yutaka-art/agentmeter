import type { IsoDateTime, Origin } from '../common.js';
import type { Versioned } from '../schema-kinds.js';

/** Capability support is three-valued; `unknown` is never treated as supported. */
export const CAPABILITY_STATES = ['supported', 'unsupported', 'unknown'] as const;
export type CapabilityState = (typeof CAPABILITY_STATES)[number];

/**
 * Model, provider, vendor and agent are distinct concepts (agent-adapter.md).
 * Pricing metadata is intentionally not modelled yet (STEP 05-08).
 */
export interface ModelInfo {
  readonly modelId: string;
  readonly displayName: string | null;
  readonly vendor: string | null;
  readonly provider: string | null;
  readonly capabilities: Readonly<Record<string, CapabilityState>>;
  /** Effort levels the source reports for this model; `null` when not reported. */
  readonly supportedEfforts: readonly string[] | null;
}

export interface ModelSnapshot extends Versioned<'agentmeter.model-snapshot'> {
  readonly experimentId: string;
  readonly capturedAt: IsoDateTime;
  readonly origin: Origin;
  readonly models: readonly ModelInfo[];
}

/** Requested vs observed model verification. mismatch / unverified are excluded from fixed-model comparison. */
export const MODEL_MATCH_STATUSES = ['matched', 'mismatch', 'unverified'] as const;
export type ModelMatchStatus = (typeof MODEL_MATCH_STATUSES)[number];

export function determineModelMatch(requested: string, observedModels: readonly string[]): ModelMatchStatus {
  if (observedModels.length === 0) return 'unverified';
  return observedModels.every((model) => model === requested) ? 'matched' : 'mismatch';
}
