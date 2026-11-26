import type { IsoDateTime, Origin, SafeRelativePath, Sha256 } from '../common.js';
import type { Versioned } from '../schema-kinds.js';

/** Four categories approved in Phase 01–02 / scenario-design.md (B01–B04). */
export const SCENARIO_CATEGORIES = ['bug-fix', 'feature', 'refactoring', 'unit-test'] as const;
export type ScenarioCategory = (typeof SCENARIO_CATEGORIES)[number];

/**
 * Hashes recorded so that fixture / prompt / evaluator / policy changes are detectable.
 * `null` is allowed only for imported PoC data that never recorded the value.
 */
export interface ScenarioHashes {
  readonly fixture: Sha256 | null;
  readonly prompt: Sha256 | null;
  readonly evaluator: Sha256 | null;
  readonly policy: Sha256 | null;
}

export interface ScenarioDefinition {
  /** e.g. B01 */
  readonly scenarioId: string;
  readonly category: ScenarioCategory;
  readonly scenarioVersion: string;
  readonly timeoutSeconds: number;
  /** Paths the agent may change, relative to the fixture root. Everything else is protected. */
  readonly allowedPaths: readonly SafeRelativePath[];
  readonly hashes: ScenarioHashes;
  /** Git commit of the scenario definition, when known. */
  readonly gitCommit: string | null;
}

export interface ScenarioSnapshot extends Versioned<'agentmeter.scenario-snapshot'> {
  readonly experimentId: string;
  readonly capturedAt: IsoDateTime;
  readonly origin: Origin;
  readonly scenarios: readonly ScenarioDefinition[];
}
