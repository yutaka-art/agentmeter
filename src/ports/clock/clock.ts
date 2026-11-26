import type { IsoDateTime } from '../../domain/common.js';

/** Time source. Injected so that adapters and the engine are deterministic in tests. */
export interface Clock {
  /** Current time as a UTC RFC 3339 string. */
  nowIso(): IsoDateTime;
  /** Monotonic milliseconds for durations; never use wall-clock differences for timing. */
  monotonicMs(): number;
}
