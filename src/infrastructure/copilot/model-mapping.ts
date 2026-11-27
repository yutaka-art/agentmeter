import { DECIMAL_STRING } from '../../domain/models/model-snapshot.js';
import type { ModelInfo, ModelPricing, TokenPriceSet } from '../../domain/models/model-snapshot.js';

/**
 * Maps the worker's model facts (live-check `models.details`) to ModelInfo. Everything is
 * re-validated on the host: unknown or malformed values become null, never guessed.
 */
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
const SHORT_TEXT = /^[\p{L}\p{N} ._:/()+,&'-]{1,100}$/u;
const ISO_Z = /^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/;

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Raw) : null);
const text = (v: unknown): string | null => (typeof v === 'string' && SHORT_TEXT.test(v) ? v : null);
const decimal = (v: unknown): string | null => (typeof v === 'string' && DECIMAL_STRING.test(v) ? v : null);
const positiveInt = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);
const percent = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null);

function prices(v: unknown): TokenPriceSet | null {
  const p = obj(v);
  if (p === null) return null;
  const set = {
    input: decimal(p.input),
    output: decimal(p.output),
    cacheRead: decimal(p.cacheRead),
    cacheWrite: decimal(p.cacheWrite),
    cacheWrite1h: decimal(p.cacheWrite1h),
    maxPromptTokens: positiveInt(p.maxPromptTokens),
  };
  return Object.values(set).every((x) => x === null) ? null : set;
}

export function mapPricing(v: unknown): ModelPricing | null {
  const b = obj(v);
  if (b === null) return null;
  const promo = obj(b.promo);
  return {
    source: 'copilot-models-list',
    unit: b.unit === 'nano_aiu' || b.unit === 'ai_credits' ? b.unit : null,
    multiplier: decimal(b.multiplier),
    batchSize: positiveInt(b.batchSize),
    standard: prices(b.standard),
    longContext: prices(b.longContext),
    discountPercent: percent(b.discountPercent),
    promo: promo === null ? null : { discountPercent: percent(promo.discountPercent), endsAt: typeof promo.endsAt === 'string' && ISO_Z.test(promo.endsAt) ? promo.endsAt : null },
  };
}

export function mapModelDetails(ids: readonly string[], details: unknown): ModelInfo[] {
  const byId = new Map<string, Raw>();
  for (const d of Array.isArray(details) ? details : []) {
    const raw = obj(d);
    if (raw !== null && typeof raw.id === 'string' && MODEL_ID.test(raw.id)) byId.set(raw.id, raw);
  }
  return ids
    .filter((id) => MODEL_ID.test(id))
    .map((modelId) => {
      const d = byId.get(modelId);
      const efforts = Array.isArray(d?.efforts) ? d.efforts.map(text).filter((e): e is string => e !== null).slice(0, 20) : null;
      return {
        modelId,
        displayName: text(d?.name),
        vendor: text(d?.vendor),
        provider: null,
        capabilities: {},
        supportedEfforts: efforts === null || efforts.length === 0 ? null : [...new Set(efforts)],
        pricing: mapPricing(d?.billing),
      };
    });
}
