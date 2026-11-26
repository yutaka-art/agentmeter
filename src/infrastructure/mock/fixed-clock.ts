import type { Clock } from '../../ports/clock/clock.js';

/** Deterministic clock for mock runs and tests: each call advances by `stepMs`. */
export class FixedClock implements Clock {
  #ms: number;
  readonly #stepMs: number;

  constructor(startIso = '2026-11-26T00:00:00.000Z', stepMs = 1) {
    this.#ms = Date.parse(startIso);
    this.#stepMs = stepMs;
  }

  nowIso(): string {
    const iso = new Date(this.#ms).toISOString();
    this.#ms += this.#stepMs;
    return iso;
  }

  monotonicMs(): number {
    const value = this.#ms;
    this.#ms += this.#stepMs;
    return value;
  }
}
