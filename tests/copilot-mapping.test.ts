import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { inferInputIncludesCache, mapSdkEvent, mapUsageMetrics, nanoAiuFromSdk } from '../src/infrastructure/copilot/sdk-mapping.js';
import { buildCopilotDiagnostics } from '../src/infrastructure/copilot/diagnostics.js';
import type { CopilotProbeFacts } from '../src/infrastructure/copilot/diagnostics.js';
import { redactSecrets, sanitizeText } from '../src/infrastructure/telemetry/redact.js';

/** Shape copied from docs/evidence/log-01.md (usage.json of one PoC coding trial, masked). */
const LOG01_METRICS = {
  totalPremiumRequestCost: 1,
  totalUserRequests: 1,
  totalNanoAiu: 4769220000,
  aiCreditsStatus: 'complete',
  tokenDetails: { input: { tokenCount: 15 }, cache_read: { tokenCount: 58172 }, cache_write: { tokenCount: 15102 }, output: { tokenCount: 409 } },
  totalApiDurationMs: 9810,
  modelMetrics: {
    'gpt-6.2-sol': {
      requests: { count: 5, cost: 1 },
      usage: { inputTokens: 73289, outputTokens: 409, cacheReadTokens: 58172, cacheWriteTokens: 15102, reasoningTokens: 0 },
      totalNanoAiu: 4769220000,
      aiCreditsStatus: 'complete',
      tokenDetails: { input: { tokenCount: 15 }, cache_read: { tokenCount: 58172 }, cache_write: { tokenCount: 15102 }, output: { tokenCount: 409 } },
    },
  },
  currentModel: 'gpt-6.2-sol',
};

describe('SDK usage metrics mapping (evidence log-01)', () => {
  it('maps totals, exact Nano AIU, observed models and cache inclusion', () => {
    const mapped = mapUsageMetrics(LOG01_METRICS);
    assert.deepEqual(mapped.totals, {
      input: { value: 73289 },
      cacheRead: { value: 58172 },
      cacheWrite: { value: 15102 },
      output: { value: 409 },
      reasoning: { value: 0 },
    });
    assert.deepEqual(mapped.reportedCost, { unit: 'nano_aiu', amount: { value: '4769220000' } });
    assert.deepEqual(mapped.observedModels, ['gpt-6.2-sol']);
    assert.equal(mapped.inputIncludesCache, true);
    assert.equal(mapped.outputIncludesReasoning, 'unknown');
    assert.equal(mapped.completeness, 'complete');
    assert.deepEqual(mapped.warnings, []);
  });

  it('marks cost incomplete when aiCreditsStatus is not complete', () => {
    const mapped = mapUsageMetrics({ ...LOG01_METRICS, aiCreditsStatus: 'partial' });
    assert.equal(mapped.completeness, 'partial');
    assert.equal(mapped.warnings.length, 1);
  });

  it('never zero-fills missing or malformed fields', () => {
    const mapped = mapUsageMetrics({ modelMetrics: { m: { usage: { inputTokens: -1, outputTokens: '5' } } } });
    assert.deepEqual(mapped.totals.input, { value: null, reason: 'collection_error' });
    assert.deepEqual(mapped.totals.output, { value: null, reason: 'collection_error' });
    assert.deepEqual(mapped.totals.cacheRead, { value: null, reason: 'not_collected' });
    assert.deepEqual(mapped.reportedCost.amount, { value: null, reason: 'not_collected' });
    assert.equal(mapped.completeness, 'missing');
    assert.equal(mapUsageMetrics(undefined).completeness, 'missing');
    assert.equal(mapUsageMetrics({}).totals.input.value, null);
  });

  it('accepts Nano AIU only as safe integers or integer strings', () => {
    assert.deepEqual(nanoAiuFromSdk(4769220000), { value: '4769220000' });
    assert.deepEqual(nanoAiuFromSdk('123456789012345678901234567890'), { value: '123456789012345678901234567890' });
    for (const bad of [1.5, -1, 2 ** 60, '1.0', 'x']) assert.deepEqual(nanoAiuFromSdk(bad), { value: null, reason: 'collection_error' });
    assert.deepEqual(nanoAiuFromSdk(undefined), { value: null, reason: 'not_collected' });
  });

  it('infers cache inclusion conservatively', () => {
    const details = { input: { tokenCount: 15 }, cache_read: { tokenCount: 58172 }, cache_write: { tokenCount: 15102 } };
    assert.equal(inferInputIncludesCache(73289, details), true);
    assert.equal(inferInputIncludesCache(15, details), false);
    assert.equal(inferInputIncludesCache(100, details), 'unknown');
    assert.equal(inferInputIncludesCache(15, { input: { tokenCount: 15 } }), 'unknown');
    assert.equal(inferInputIncludesCache(undefined, details), 'unknown');
  });

  it('flags inconsistent cache semantics across models as unknown', () => {
    const second = { usage: { inputTokens: 15, outputTokens: 1, cacheReadTokens: 58172, cacheWriteTokens: 15102, reasoningTokens: 0 }, tokenDetails: LOG01_METRICS.modelMetrics['gpt-6.2-sol'].tokenDetails };
    const mapped = mapUsageMetrics({ ...LOG01_METRICS, modelMetrics: { ...LOG01_METRICS.modelMetrics, other: second } });
    assert.equal(mapped.inputIncludesCache, 'unknown');
    assert.deepEqual(mapped.observedModels, ['gpt-6.2-sol', 'other']);
  });
});

describe('SDK event mapping', () => {
  it('maps assistant.usage to a usage event with observed model and per-call tokens', () => {
    const mapped = mapSdkEvent({
      type: 'assistant.usage',
      data: { model: 'gpt-6.2-sol', inputTokens: 3052, outputTokens: 5, cacheReadTokens: 0, cost: 1, secret: 'x', copilotUsage: { totalNanoAiu: 615400000 } },
    });
    assert.equal(mapped.event?.type, 'usage');
    assert.equal(mapped.observedModel, 'gpt-6.2-sol');
    assert.deepEqual(mapped.event.payload, { model: 'gpt-6.2-sol', inputTokens: 3052, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: null, reasoningTokens: null });
    assert.deepEqual(mapped.call?.tokens.cacheWrite, { value: null, reason: 'not_collected' });
    assert.deepEqual(mapped.call.reportedCost.amount, { value: '615400000' }, 'per-call Nano AIU from copilotUsage, never from the multiplier `cost`');
    const noUsage = mapSdkEvent({ type: 'assistant.usage', data: { model: 'm', cost: 1, reasoningTokens: 7 } });
    assert.deepEqual(noUsage.call?.reportedCost.amount, { value: null, reason: 'not_collected' });
    assert.deepEqual(noUsage.call.tokens.reasoning, { value: 7 });
  });

  it('maps tool starts and session errors without copying arguments or messages', () => {
    const tool = mapSdkEvent({ type: 'tool.execution_start', data: { toolName: 'shell', arguments: 'cat ~/.ssh/id_rsa' } });
    assert.deepEqual(tool.event?.payload, { toolName: 'shell' });
    assert.equal(JSON.stringify(tool.event).includes('id_rsa'), false);
    assert.equal(tool.event.type, 'tool.started');
    const error = mapSdkEvent({ type: 'session.error', data: { message: 'token ghp_abcdefghijklmnopqrstuvwxyz0123' } });
    assert.equal(JSON.stringify(error.event).includes('ghp_'), false);
  });

  it('leaves unevidenced and malformed events unmapped instead of guessing', () => {
    for (const raw of [{ type: 'assistant.message', data: {} }, { type: 42 }, null, 'x', []]) {
      assert.equal(mapSdkEvent(raw).event, null);
    }
    assert.equal(mapSdkEvent({ type: 'assistant.usage', data: { model: '../evil' } }).observedModel, null);
  });
});

describe('diagnostics', () => {
  const base: CopilotProbeFacts = {
    certificateStore: 'present',
    rest: { outcome: 'ok', httpStatus: 200 },
    sdkStart: { outcome: 'ok' },
    sdkAuth: { outcome: 'authenticated' },
    models: { outcome: 'listed', count: 30 },
  };
  const status = (facts: CopilotProbeFacts, area: string) => buildCopilotDiagnostics(facts).checks.find((c) => c.area === area)?.status;

  it('reports REST, TLS, SDK, auth, certificates and models independently', () => {
    const report = buildCopilotDiagnostics(base);
    assert.deepEqual(report.checks.map((c) => [c.area, c.status]), [
      ['certificates', 'pass'],
      ['rest', 'pass'],
      ['tls', 'pass'],
      ['sdk', 'pass'],
      ['auth', 'pass'],
      ['models', 'pass'],
    ]);
  });

  it('distinguishes the Spike failure mode: REST 200 but SDK not authenticated', () => {
    const report = buildCopilotDiagnostics({ ...base, certificateStore: 'absent', sdkAuth: { outcome: 'not_authenticated' } });
    assert.equal(status({ ...base, certificateStore: 'absent' }, 'certificates'), 'fail');
    const auth = report.checks.find((c) => c.area === 'auth');
    assert.equal(auth?.status, 'fail');
    assert.match(auth.detail, /CA\/TLS/);
    assert.equal(report.checks.find((c) => c.area === 'rest')?.status, 'pass');
  });

  it('separates TLS errors from network errors', () => {
    assert.equal(status({ ...base, rest: { outcome: 'tls_error', detail: 'unable to get local issuer certificate' } }, 'tls'), 'fail');
    assert.equal(status({ ...base, rest: { outcome: 'network_error', detail: 'ECONNREFUSED' } }, 'tls'), 'unknown');
  });

  it('never includes secrets or home paths in details', () => {
    const report = buildCopilotDiagnostics({
      ...base,
      sdkAuth: { outcome: 'failed', detail: 'bad token github_pat_11AAAAAAAAAAAAAAAAAAAAAA_bbbbbbbbbbbbbbbb at C:\\Users\\alice\\x' },
    });
    const text = JSON.stringify(report);
    assert.equal(text.includes('github_pat_'), false);
    assert.equal(text.includes('alice'), false);
  });
});

describe('redaction', () => {
  it('redacts common credential formats', () => {
    for (const secret of ['ghp_abcdefghijklmnopqrstuvwxyz0123', 'gho_abcdefghijklmnopqrstuvwxyz0123', 'github_pat_11ABCDEFGHIJKLMNOPQRSTUV_xyz', 'Bearer abcdefghijklmnop.qrstuv']) {
      assert.equal(redactSecrets(`x ${secret} y`).includes(secret), false, secret);
    }
    assert.equal(sanitizeText('/home/bob/project and /Users/carol/x').includes('bob'), false);
    assert.equal(sanitizeText('a'.repeat(600)).length, 501);
  });
});
