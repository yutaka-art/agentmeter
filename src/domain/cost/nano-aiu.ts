/**
 * Nano AIU amounts are stored as non-negative integer decimal strings and computed with BigInt
 * (docs/architecture/cost-analyzer.md). Never use floating point. Not convertible to premium
 * requests or currency without a verified rule.
 */
export type NanoAiu = string;

const NANO_AIU_PATTERN = /^(0|[1-9][0-9]*)$/;

export function isNanoAiu(value: unknown): value is NanoAiu {
  return typeof value === 'string' && NANO_AIU_PATTERN.test(value);
}

export function nanoAiuToBigInt(value: NanoAiu): bigint {
  if (!isNanoAiu(value)) throw new RangeError('invalid Nano AIU string');
  return BigInt(value);
}

export function nanoAiuFromBigInt(value: bigint): NanoAiu {
  if (value < 0n) throw new RangeError('Nano AIU amount must be non-negative');
  return value.toString(10);
}

export const COST_UNITS = ['nano_aiu'] as const;
export type CostUnit = (typeof COST_UNITS)[number];
