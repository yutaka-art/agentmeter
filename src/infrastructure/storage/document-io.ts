import { createHash } from 'node:crypto';
import type { ModelSnapshot } from '../../domain/models/model-snapshot.js';
import type { ScenarioSnapshot } from '../../domain/catalog/scenario.js';
import type { SnapshotRef } from '../../domain/benchmark/plan.js';

/** Deterministic on-disk form of a JSON document: 2-space indent, LF, trailing newline. */
export function serializeDocument(document: unknown): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

export function documentSha256(document: unknown): string {
  return createHash('sha256').update(serializeDocument(document), 'utf8').digest('hex');
}

export const SNAPSHOT_PATHS = { models: 'snapshots/models.json', scenarios: 'snapshots/scenarios.json' } as const;

/** Plan references to the snapshots, hashed exactly as the repository will write them. */
export function snapshotRefs(models: ModelSnapshot, scenarios: ScenarioSnapshot): { models: SnapshotRef; scenarios: SnapshotRef } {
  return {
    models: { path: SNAPSHOT_PATHS.models, sha256: documentSha256(models) },
    scenarios: { path: SNAPSHOT_PATHS.scenarios, sha256: documentSha256(scenarios) },
  };
}

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)(\..*)?$/i;

/** Windows reserved device names are rejected on every platform so results stay portable. */
export function hasReservedSegment(path: string): boolean {
  return path.split('/').some((segment) => RESERVED.test(segment));
}
