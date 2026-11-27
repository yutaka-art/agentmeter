import type { IsoDateTime, Origin } from '../common.js';
import type { Versioned } from '../schema-kinds.js';

/** Capability support is three-valued; `unknown` is never treated as supported. */
export const CAPABILITY_STATES = ['supported', 'unsupported', 'unknown'] as const;
export type CapabilityState = (typeof CAPABILITY_STATES)[number];

/**
 * Model, provider, vendor and agent are distinct concepts (agent-adapter.md).
 */
export interface ModelInfo {
  readonly modelId: string;
  readonly displayName: string | null;
  readonly vendor: string | null;
  readonly provider: string | null;
  readonly capabilities: Readonly<Record<string, CapabilityState>>;
  /** Effort levels the source reports for this model; `null` when not reported. */
  readonly supportedEfforts: readonly string[] | null;
  /** Published billing metadata at discovery time; absent / null when not reported. */
  readonly pricing?: ModelPricing | null;
}

/** Plain decimal string (no exponent), e.g. "0.0002" or "200". */
export type DecimalString = string;
export const DECIMAL_STRING = /^(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$/;

/** Token prices per billing batch, in `ModelPricing.unit`. */
export interface TokenPriceSet {
  readonly input: DecimalString | null;
  readonly output: DecimalString | null;
  readonly cacheRead: DecimalString | null;
  readonly cacheWrite: DecimalString | null;
  readonly cacheWrite1h: DecimalString | null;
  /** Prompt-token budget of this tier; above it the long-context tier applies. */
  readonly maxPromptTokens: number | null;
}

/**
 * Billing metadata as published by the Copilot model catalog (SDK `models.list`, marked experimental).
 * Stored as reported; never converted to money. `unit` comes from `models.listTokenPriceUnits`; null = unknown.
 */
export interface ModelPricing {
  readonly source: 'copilot-models-list';
  readonly unit: 'nano_aiu' | 'ai_credits' | null;
  readonly multiplier: DecimalString | null;
  readonly batchSize: number | null;
  readonly standard: TokenPriceSet | null;
  readonly longContext: TokenPriceSet | null;
  readonly discountPercent: number | null;
  readonly promo: { readonly discountPercent: number | null; readonly endsAt: string | null } | null;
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
