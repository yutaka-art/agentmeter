/**
 * Shared canonical primitives (docs/architecture/data-model.md, ADR 058–067 range).
 * Pure types and functions only: no runtime, SDK, Docker or FS dependency.
 */

/** Why a value is absent. `null` is never used without a reason. */
export const MISSING_REASONS = ['unsupported', 'not_collected', 'collection_error'] as const;
export type MissingReason = (typeof MISSING_REASONS)[number];

/**
 * A value that may be absent. `{ value: 0 }` (observed zero) and
 * `{ value: null, reason }` (not observed) are distinct and must never be conflated.
 */
export type Observed<T> = { readonly value: T } | { readonly value: null; readonly reason: MissingReason };

export function observed<T>(value: T): Observed<T> {
  return { value };
}

export function missing(reason: MissingReason): { readonly value: null; readonly reason: MissingReason } {
  return { value: null, reason };
}

export function isObserved<T>(item: Observed<T>): item is { readonly value: T } {
  return item.value !== null;
}

/** `true` / `false` / `"unknown"` (e.g. inputIncludesCache, outputIncludesReasoning). */
export type TriState = boolean | 'unknown';

/** Where a record came from. Never mix origins silently. */
export const ORIGINS = ['live', 'mock', 'imported-poc'] as const;
export type Origin = (typeof ORIGINS)[number];

export const ADAPTER_IDS = ['copilot', 'mock'] as const;
export type AdapterId = (typeof ADAPTER_IDS)[number];

/** RFC 3339 date-time string in UTC, e.g. 2026-11-26T05:00:00.000Z. */
export type IsoDateTime = string;

/** Lower-case hex SHA-256 digest. */
export type Sha256 = string;

/** Safe relative path inside an experiment directory (validated by schema and isSafeRelativePath). */
export type SafeRelativePath = string;

const SAFE_SEGMENT = /^[A-Za-z0-9_-](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/;

/**
 * Accepts only `seg/seg/...` with conservative characters. Rejects absolute paths, drive letters,
 * backslashes, empty, `.`/`..`, dot-prefixed and dot-suffixed segments (Windows strips trailing dots).
 * Must stay equivalent to the schema pattern `safeRelativePath` in schemas/common.schema.json.
 * Windows reserved device names are handled by the storage layer (STEP 05-07).
 * One exception: a leading `.github/` directory (repository context for B05 / B06: custom
 * instructions and skills). No other dot-prefixed segment is accepted.
 */
export function isSafeRelativePath(path: string): boolean {
  if (path.length === 0 || path.length > 255) return false;
  const segments = path.split('/');
  const rest = segments[0] === '.github' && segments.length > 1 ? segments.slice(1) : segments;
  return rest.every((segment) => SAFE_SEGMENT.test(segment));
}
