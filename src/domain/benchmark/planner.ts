import type { IsoDateTime } from '../common.js';
import type { ModelInfo } from '../models/model-snapshot.js';
import type { ExecutionStrategy, ExperimentPlan, ModelConfiguration, PlanSettings, PlannedTrial, SnapshotRef } from './plan.js';
import { MAX_TRIALS_PER_EXPERIMENT } from './plan.js';

/** Immutable plan construction (benchmark-engine.md, cli-reference.md). Pure and deterministic. */

export class PlanError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PlanError';
    this.code = code;
  }
}

export interface PlanRequest {
  readonly experimentId: string;
  readonly createdAt: IsoDateTime;
  readonly models: readonly ModelInfo[];
  readonly configurations: readonly { readonly modelId: string; readonly effort: string | null }[];
  readonly scenarioIds: readonly string[];
  /** Trials per configuration and scenario (rounds). */
  readonly trials: number;
  readonly strategy: ExecutionStrategy;
  readonly seed: number | null;
  readonly settings: PlanSettings;
  readonly snapshots: { readonly models: SnapshotRef; readonly scenarios: SnapshotRef };
}

/** Automatic model routing is never a fixed model. */
export function isAutoRoutedModel(modelId: string): boolean {
  const id = modelId.toLowerCase();
  return id === 'auto' || id.startsWith('auto-') || id.includes('fusion');
}

/** mulberry32: small seeded PRNG, deterministic across platforms. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = copy[i] as T;
    copy[i] = copy[j] as T;
    copy[j] = a;
  }
  return copy;
}

interface Slot {
  readonly configurationId: string;
  readonly scenarioId: string;
}

/**
 * Orders trials. One round = one trial per (configuration, scenario) slot.
 * - sequential: all rounds of a slot before the next slot.
 * - round-robin: slots in the same order every round.
 * - balanced: seeded initial order, rotated by one position every round (default).
 * - random: seeded shuffle of all trials.
 */
export function orderTrials(slots: readonly Slot[], rounds: number, strategy: ExecutionStrategy, seed: number | null): { slot: Slot; round: number }[] {
  const out: { slot: Slot; round: number }[] = [];
  if (strategy === 'sequential') {
    for (const slot of slots) for (let r = 1; r <= rounds; r++) out.push({ slot, round: r });
    return out;
  }
  if (strategy === 'round-robin') {
    for (let r = 1; r <= rounds; r++) for (const slot of slots) out.push({ slot, round: r });
    return out;
  }
  if (seed === null) throw new PlanError('seed_required', `strategy '${strategy}' requires a seed`);
  const random = seededRandom(seed);
  if (strategy === 'balanced') {
    const base = shuffled(slots, random);
    for (let r = 1; r <= rounds; r++) {
      const offset = (r - 1) % base.length;
      for (const slot of [...base.slice(offset), ...base.slice(0, offset)]) out.push({ slot, round: r });
    }
    return out;
  }
  const all: { slot: Slot; round: number }[] = [];
  for (let r = 1; r <= rounds; r++) for (const slot of slots) all.push({ slot, round: r });
  return shuffled(all, random);
}

export function createPlan(request: PlanRequest): ExperimentPlan {
  if (request.configurations.length === 0) throw new PlanError('no_models', 'at least one model is required');
  if (request.scenarioIds.length === 0) throw new PlanError('no_scenarios', 'at least one scenario is required');
  if (!Number.isInteger(request.trials) || request.trials < 1) throw new PlanError('invalid_trials', 'trials must be a positive integer');
  const known = new Map(request.models.map((m) => [m.modelId, m]));
  const seen = new Set<string>();
  const configurations: ModelConfiguration[] = request.configurations.map((c, index) => {
    if (isAutoRoutedModel(c.modelId)) throw new PlanError('auto_model', `'${c.modelId}' is automatic routing, not a fixed model`);
    if (!known.has(c.modelId)) throw new PlanError('unknown_model', `model '${c.modelId}' is not in the model snapshot`);
    if (seen.has(c.modelId)) throw new PlanError('duplicate_model', `model '${c.modelId}' is requested more than once`);
    seen.add(c.modelId);
    return { configurationId: `c${String(index + 1).padStart(2, '0')}`, modelId: c.modelId, effort: c.effort };
  });
  const efforts = new Set(configurations.map((c) => c.effort));
  if (efforts.size > 1) throw new PlanError('mixed_effort', 'all models must use the same effort condition');
  if (new Set(request.scenarioIds).size !== request.scenarioIds.length) throw new PlanError('duplicate_scenario', 'duplicate scenario');

  const slots = request.scenarioIds.flatMap((scenarioId) => configurations.map((c) => ({ configurationId: c.configurationId, scenarioId })));
  const total = slots.length * request.trials;
  if (total > MAX_TRIALS_PER_EXPERIMENT) throw new PlanError('too_many_trials', `${total} trials exceed the limit of ${MAX_TRIALS_PER_EXPERIMENT}`);

  const trials: PlannedTrial[] = orderTrials(slots, request.trials, request.strategy, request.seed).map(({ slot, round }, index) => ({
    trialId: `trial-${String(index + 1).padStart(3, '0')}`,
    configurationId: slot.configurationId,
    scenarioId: slot.scenarioId,
    round,
    sequence: index + 1,
  }));

  return Object.freeze({
    kind: 'agentmeter.plan',
    schemaVersion: 1,
    experimentId: request.experimentId,
    createdAt: request.createdAt,
    executionStrategy: request.strategy,
    seed: request.seed,
    scenarioIds: [...request.scenarioIds],
    configurations,
    trials,
    settings: request.settings,
    snapshots: request.snapshots,
  });
}
