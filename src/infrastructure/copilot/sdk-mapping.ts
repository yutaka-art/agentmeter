import { missing, observed } from '../../domain/common.js';
import type { Observed, TriState } from '../../domain/common.js';
import type { AdapterEvent } from '../../domain/profiling/agent-event.js';
import type { CallUsage, ReportedCost, TokenUsage, UsageCompleteness } from '../../domain/profiling/usage.js';

/**
 * Pure mapping from Copilot SDK 2.0.1 runtime data to canonical types.
 *
 * Provenance (docs/development/adapter-decisions.md): only shapes observed in the evidence are
 * mapped — `assistant.usage`, `tool.execution_start`, `session.error` events and the
 * `session.rpc.usage.getMetrics()` result (PoC v0.1.0 source and log-01), cross-checked against
 * the SDK 2.0.1 declarations in the Agent Worker image (STEP 05-05c:
 * dist/generated/session-events.d.ts, AssistantUsageData / AssistantUsageCopilotUsage).
 * The SDK package is not imported here; input is treated as untrusted `unknown` and parsed
 * defensively. Anything not evidenced is left unmapped instead of guessed.
 */

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : undefined;
}

/** Non-negative safe integer, or undefined. Never coerces strings. */
function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function observedCount(value: unknown, absent: 'not_collected' | 'collection_error' = 'not_collected'): Observed<number> {
  const n = count(value);
  if (n !== undefined) return observed(n);
  return value === undefined || value === null ? missing(absent) : missing('collection_error');
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;

function modelId(value: unknown): string | undefined {
  return typeof value === 'string' && MODEL_ID.test(value) ? value : undefined;
}

/**
 * Nano AIU from the SDK. A JSON number is accepted only while it is a safe integer
 * (larger values may already have lost precision); integer strings are accepted as-is.
 */
export function nanoAiuFromSdk(value: unknown): Observed<string> {
  if (value === undefined || value === null) return missing('not_collected');
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? observed(String(value)) : missing('collection_error');
  }
  if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) return observed(value);
  return missing('collection_error');
}

/** Result of mapping one SDK event; `event: null` means the type is not mapped (counted by the caller). */
export interface MappedSdkEvent {
  readonly sdkType: string | null;
  readonly event: AdapterEvent | null;
  readonly observedModel: string | null;
  readonly call: CallUsage | null;
}

const MAPPED_SDK_EVENT_TYPES = ['assistant.usage', 'tool.execution_start', 'session.error'] as const;
export type MappedSdkEventType = (typeof MAPPED_SDK_EVENT_TYPES)[number];
export { MAPPED_SDK_EVENT_TYPES };

export function mapSdkEvent(raw: unknown, occurredAt: string | null = null): MappedSdkEvent {
  const event = asObject(raw);
  const sdkType = typeof event?.type === 'string' ? event.type : null;
  const data = asObject(event?.data) ?? {};
  const base = { source: 'sdk' as const, occurredAt, correlationId: null };

  switch (sdkType) {
    case 'assistant.usage': {
      const model = modelId(data.model) ?? null;
      const tokens: TokenUsage = {
        input: observedCount(data.inputTokens),
        cacheRead: observedCount(data.cacheReadTokens),
        cacheWrite: observedCount(data.cacheWriteTokens),
        output: observedCount(data.outputTokens),
        reasoning: observedCount(data.reasoningTokens),
      };
      const payload: Record<string, string | number | null> = { model };
      for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens'] as const) {
        payload[key] = count(data[key]) ?? null;
      }
      // `data.cost` is the model multiplier ("Model multiplier cost for billing purposes",
      // experimental), not Nano AIU, and is not mapped. Per-request Nano AIU is
      // `data.copilotUsage.totalNanoAiu` per the SDK 2.0.1 declarations.
      const reportedCost: ReportedCost = { unit: 'nano_aiu', amount: nanoAiuFromSdk(asObject(data.copilotUsage)?.totalNanoAiu) };
      return { sdkType, event: { ...base, type: 'usage', payload }, observedModel: model, call: { model, tokens, reportedCost } };
    }
    case 'tool.execution_start': {
      // Only the built-in tool name is kept; arguments are never copied (may contain prompt-derived text).
      const toolName = typeof data.toolName === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(data.toolName) ? data.toolName : null;
      return { sdkType, event: { ...base, type: 'tool.started', payload: { toolName } }, observedModel: null, call: null };
    }
    case 'session.error':
      // Error messages are not copied verbatim; diagnostics sanitize separately.
      return { sdkType, event: { ...base, type: 'error', payload: { origin: 'session.error' } }, observedModel: null, call: null };
    default:
      return { sdkType, event: null, observedModel: null, call: null };
  }
}

export interface MappedUsageMetrics {
  readonly completeness: UsageCompleteness;
  readonly inputIncludesCache: TriState;
  readonly outputIncludesReasoning: TriState;
  readonly totals: TokenUsage;
  readonly reportedCost: ReportedCost;
  /** Model IDs that appear in `modelMetrics`. */
  readonly observedModels: readonly string[];
  readonly warnings: readonly string[];
}

function sumObserved(values: readonly Observed<number>[]): Observed<number> {
  if (values.length === 0) return missing('not_collected');
  let total = 0;
  for (const value of values) {
    if (value.value === null) return value;
    total += value.value;
    if (!Number.isSafeInteger(total)) return missing('collection_error');
  }
  return observed(total);
}

function tokenDetail(details: Json | undefined, key: string): number | undefined {
  return count(asObject(details?.[key])?.tokenCount);
}

/**
 * Determines whether `usage.inputTokens` includes cache tokens, from `tokenDetails`:
 * input + cache_read + cache_write === inputTokens → true; input === inputTokens with
 * non-zero cache → false; otherwise unknown. Evidence: log-01 (15 + 58172 + 15102 = 73289).
 */
export function inferInputIncludesCache(inputTokens: number | undefined, details: Json | undefined): TriState {
  const uncached = tokenDetail(details, 'input');
  const cacheRead = tokenDetail(details, 'cache_read') ?? 0;
  const cacheWrite = tokenDetail(details, 'cache_write') ?? 0;
  if (inputTokens === undefined || uncached === undefined) return 'unknown';
  if (cacheRead + cacheWrite === 0) return 'unknown';
  if (uncached + cacheRead + cacheWrite === inputTokens) return true;
  if (uncached === inputTokens) return false;
  return 'unknown';
}

/** Maps the `session.rpc.usage.getMetrics()` result (shape from log-01). */
export function mapUsageMetrics(raw: unknown): MappedUsageMetrics {
  const metrics = asObject(raw);
  const warnings: string[] = [];
  const modelMetrics = asObject(metrics?.modelMetrics);
  if (metrics === undefined || modelMetrics === undefined) {
    const m = missing(metrics === undefined ? 'not_collected' : 'collection_error');
    return {
      completeness: 'missing',
      inputIncludesCache: 'unknown',
      outputIncludesReasoning: 'unknown',
      totals: { input: m, cacheRead: m, cacheWrite: m, output: m, reasoning: m },
      reportedCost: { unit: 'nano_aiu', amount: nanoAiuFromSdk(metrics?.totalNanoAiu) },
      observedModels: [],
      warnings: ['usage metrics unavailable or malformed'],
    };
  }

  const observedModels: string[] = [];
  const parts: { input: Observed<number>[]; cacheRead: Observed<number>[]; cacheWrite: Observed<number>[]; output: Observed<number>[]; reasoning: Observed<number>[] } = {
    input: [],
    cacheRead: [],
    cacheWrite: [],
    output: [],
    reasoning: [],
  };
  const includesCache: TriState[] = [];
  for (const [key, value] of Object.entries(modelMetrics)) {
    const id = modelId(key);
    if (id === undefined) {
      warnings.push('ignored modelMetrics entry with an invalid model id');
      continue;
    }
    observedModels.push(id);
    const entry = asObject(value);
    const usage = asObject(entry?.usage);
    parts.input.push(observedCount(usage?.inputTokens));
    parts.cacheRead.push(observedCount(usage?.cacheReadTokens));
    parts.cacheWrite.push(observedCount(usage?.cacheWriteTokens));
    parts.output.push(observedCount(usage?.outputTokens));
    parts.reasoning.push(observedCount(usage?.reasoningTokens));
    includesCache.push(inferInputIncludesCache(count(usage?.inputTokens), asObject(entry?.tokenDetails)));
  }

  const totals: TokenUsage = {
    input: sumObserved(parts.input),
    cacheRead: sumObserved(parts.cacheRead),
    cacheWrite: sumObserved(parts.cacheWrite),
    output: sumObserved(parts.output),
    reasoning: sumObserved(parts.reasoning),
  };
  const inputIncludesCache: TriState =
    includesCache.length > 0 && includesCache.every((v) => v === includesCache[0]) ? (includesCache[0] ?? 'unknown') : 'unknown';

  const creditsStatus = metrics.aiCreditsStatus;
  const amount = nanoAiuFromSdk(metrics.totalNanoAiu);
  if (creditsStatus !== 'complete') warnings.push('aiCreditsStatus is not "complete"; reported cost may be incomplete');

  const allObserved = Object.values(totals).every((value: Observed<number>) => value.value !== null);
  const anyObserved = Object.values(totals).some((value: Observed<number>) => value.value !== null);
  const completeness: UsageCompleteness =
    allObserved && amount.value !== null && creditsStatus === 'complete' ? 'complete' : anyObserved ? 'partial' : 'missing';

  return {
    completeness,
    inputIncludesCache,
    // Relationship between output and reasoning tokens is not evidenced.
    outputIncludesReasoning: 'unknown',
    totals,
    reportedCost: { unit: 'nano_aiu', amount },
    observedModels,
    warnings,
  };
}
