import { missing, observed } from '../../domain/common.js';
import type { Observed } from '../../domain/common.js';
import { AgentAdapterError } from '../../domain/errors/agent-adapter-error.js';
import type { ModelInfo } from '../../domain/models/model-snapshot.js';
import type { AdapterEvent } from '../../domain/profiling/agent-event.js';
import type { TokenUsage } from '../../domain/profiling/usage.js';
import type {
  AdapterCapabilities,
  AgentAdapter,
  DiagnosticsReport,
  StopResult,
} from '../../ports/agent-adapter/agent-adapter.js';
import type { Clock } from '../../ports/clock/clock.js';
import type {
  AdapterEventListener,
  AgentSession,
  ExecutionOutcome,
  ExecutionRequest,
  SessionConfig,
  UsageSnapshot,
} from '../../ports/session/agent-session.js';

/**
 * Deterministic behaviours required by the mock contract (agent-adapter.md).
 * The mock never calls a network, an SDK, or executes any code.
 */
export const MOCK_BEHAVIORS = [
  'correct',
  'incorrect',
  'timeout',
  'error',
  'missing-usage',
  'model-mismatch',
  'policy-violation',
  'permission-denied',
  'multi-model',
  'cancel',
  'gap',
  'dispose-failure',
] as const;
export type MockBehavior = (typeof MOCK_BEHAVIORS)[number];

export interface MockAdapterOptions {
  readonly clock: Clock;
  readonly models?: readonly ModelInfo[];
  /** Behaviour per session; defaults to `correct`. */
  readonly behaviorFor?: (config: SessionConfig) => MockBehavior;
  /** Fails `dispose()` of the adapter itself (runtime stop failure). */
  readonly failRuntimeStop?: boolean;
  /**
   * Coding sessions only: applies the behaviour's file edits to the workspace (e.g. via the mock
   * workspace provider). The mock itself never executes code.
   */
  readonly applyEdits?: (workspaceId: string, behavior: MockBehavior) => void;
}

export const DEFAULT_MOCK_MODELS: readonly ModelInfo[] = [
  {
    modelId: 'mock-model-a',
    displayName: 'Mock Model A',
    vendor: 'MockVendor',
    provider: 'mock',
    capabilities: { tools: 'supported' },
    supportedEfforts: ['low', 'medium', 'high'],
    pricing: {
      source: 'copilot-models-list',
      unit: 'nano_aiu',
      multiplier: '1',
      batchSize: 1000,
      standard: { input: '490000', output: '5000000', cacheRead: '50000', cacheWrite: '625000', cacheWrite1h: null, maxPromptTokens: 128000 },
      longContext: null,
      discountPercent: null,
      promo: null,
    },
  },
  {
    modelId: 'mock-model-b',
    displayName: 'Mock Model B',
    vendor: 'OtherMockVendor',
    provider: 'mock',
    capabilities: { tools: 'supported' },
    supportedEfforts: null,
  },
];

const MOCK_CAPABILITIES: AdapterCapabilities = {
  toolFreeChat: 'supported',
  coding: 'supported',
  effortControl: 'supported',
  usageReporting: 'supported',
  modelObservation: 'supported',
  permissionEvents: 'supported',
  cancellation: 'supported',
};

const MOCK_TOKENS = { input: 1000, cacheRead: 200, cacheWrite: 0, output: 100, reasoning: 0 } as const;
const MOCK_COST_PER_CALL = '1000000';

function tokenUsage(tokens: typeof MOCK_TOKENS): TokenUsage {
  return {
    input: observed(tokens.input),
    cacheRead: observed(tokens.cacheRead),
    cacheWrite: observed(tokens.cacheWrite),
    output: observed(tokens.output),
    reasoning: observed(tokens.reasoning),
  };
}

function missingTokens(): TokenUsage {
  const m = missing('not_collected');
  return { input: m, cacheRead: m, cacheWrite: m, output: m, reasoning: m };
}

function notCollected(): Observed<number> {
  return missing('not_collected');
}

export class MockAgentAdapter implements AgentAdapter {
  readonly id = 'mock' as const;
  readonly #options: MockAdapterOptions;
  readonly #models: readonly ModelInfo[];
  #state: 'created' | 'initialized' | 'disposed' = 'created';
  #sessionCounter = 0;

  constructor(options: MockAdapterOptions) {
    this.#options = options;
    this.#models = options.models ?? DEFAULT_MOCK_MODELS;
  }

  initialize(signal: AbortSignal): Promise<void> {
    return settle(() => {
      signal.throwIfAborted();
      if (this.#state === 'disposed') throw new AgentAdapterError('disposed', 'adapter is disposed');
      this.#state = 'initialized';
    });
  }

  diagnose(signal: AbortSignal): Promise<DiagnosticsReport> {
    return settle(() => {
    signal.throwIfAborted();
    return {
      adapter: 'mock',
      checks: [
        { area: 'runtime', name: 'mock runtime', status: 'pass', detail: 'in-process mock, no network' },
        { area: 'sdk', name: 'Copilot SDK', status: 'skipped', detail: 'not used by the mock adapter' },
        { area: 'auth', name: 'authentication', status: 'skipped', detail: 'no credentials are used by the mock adapter' },
        { area: 'isolation', name: 'execution isolation', status: 'unknown', detail: 'not checked by the adapter (Execution Guard, STEP 05-05)' },
      ],
    } satisfies DiagnosticsReport;
    });
  }

  listModels(signal: AbortSignal): Promise<readonly ModelInfo[]> {
    return settle(() => {
      signal.throwIfAborted();
      this.#assertInitialized();
      return this.#models;
    });
  }

  getCapabilities(modelId: string): AdapterCapabilities {
    this.#findModel(modelId);
    return MOCK_CAPABILITIES;
  }

  createSession(config: SessionConfig, signal: AbortSignal): Promise<AgentSession> {
    return settle(() => {
      signal.throwIfAborted();
      this.#assertInitialized();
      const model = this.#findModel(config.modelId);
      validateSessionConfig(config, model);
      this.#sessionCounter += 1;
      const behavior = this.#options.behaviorFor?.(config) ?? 'correct';
      const otherModel = this.#models.find((m) => m.modelId !== config.modelId)?.modelId ?? 'mock-other-model';
      return new MockAgentSession(`mock-session-${this.#sessionCounter}`, config, behavior, otherModel, this.#options.clock, this.#options.applyEdits);
    });
  }

  dispose(): Promise<StopResult> {
    if (this.#options.failRuntimeStop === true) {
      return Promise.resolve({ stopped: false, errors: ['mock runtime stop failure'] });
    }
    this.#state = 'disposed';
    return Promise.resolve({ stopped: true, errors: [] });
  }

  #assertInitialized(): void {
    if (this.#state === 'disposed') throw new AgentAdapterError('disposed', 'adapter is disposed');
    if (this.#state !== 'initialized') throw new AgentAdapterError('not_initialized', 'call initialize() first');
  }

  #findModel(modelId: string): ModelInfo {
    const model = this.#models.find((m) => m.modelId === modelId);
    if (model === undefined) throw new AgentAdapterError('unknown_model', `unknown model '${modelId}'`);
    return model;
  }
}

/** Shared fail-closed session validation (also used by future adapters). */
export function validateSessionConfig(config: SessionConfig, model: ModelInfo): void {
  if (config.mode === 'chat' && config.workspace !== null) {
    throw new AgentAdapterError('invalid_session_config', 'chat sessions must not have a workspace');
  }
  if (config.mode === 'coding' && config.workspace === null) {
    throw new AgentAdapterError('invalid_session_config', 'coding sessions require a workspace');
  }
  if (!Number.isInteger(config.timeoutMs) || config.timeoutMs <= 0) {
    throw new AgentAdapterError('invalid_session_config', 'timeoutMs must be a positive integer');
  }
  if (config.effort !== null && !(model.supportedEfforts?.includes(config.effort) ?? false)) {
    throw new AgentAdapterError('unsupported_effort', `effort '${config.effort}' is not supported or not verifiable for '${model.modelId}'`);
  }
}

class MockAgentSession implements AgentSession {
  readonly sessionId: string;
  readonly #config: SessionConfig;
  readonly #behavior: MockBehavior;
  readonly #otherModel: string;
  readonly #clock: Clock;
  readonly #listeners = new Set<AdapterEventListener>();
  #calls: { model: string }[] = [];
  #state: 'idle' | 'running' | 'done' | 'disposed' = 'idle';
  #abortController = new AbortController();

  readonly #applyEdits: MockAdapterOptions['applyEdits'];

  constructor(sessionId: string, config: SessionConfig, behavior: MockBehavior, otherModel: string, clock: Clock, applyEdits?: MockAdapterOptions['applyEdits']) {
    this.#applyEdits = applyEdits;
    this.sessionId = sessionId;
    this.#config = config;
    this.#behavior = behavior;
    this.#otherModel = otherModel;
    this.#clock = clock;
  }

  onEvent(listener: AdapterEventListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  async execute(request: ExecutionRequest, signal: AbortSignal): Promise<ExecutionOutcome> {
    if (this.#state === 'disposed') throw new AgentAdapterError('disposed', 'session is disposed');
    if (this.#state !== 'idle') throw new AgentAdapterError('session_busy', 'a session executes exactly one prompt');
    this.#state = 'running';
    try {
      return await this.#run(request, AbortSignal.any([signal, this.#abortController.signal]));
    } finally {
      this.#markDone();
    }
  }

  async #run(request: ExecutionRequest, signal: AbortSignal): Promise<ExecutionOutcome> {
    const requested = this.#config.modelId;
    const effort = this.#effortOutcome();
    this.#emit('session.started', null, { mode: this.#config.mode, promptLength: request.prompt.length });

    if (this.#behavior === 'timeout' || this.#behavior === 'cancel') {
      const ended = await waitForAbortOrTimeout(signal, this.#config.timeoutMs);
      const status = ended === 'aborted' ? 'cancelled' : 'timeout';
      this.#emit(status === 'cancelled' ? 'cancelled' : 'error', null, { reason: status });
      return { status, reason: status === 'timeout' ? 'mock timeout' : 'aborted', responseText: null, observedModels: [], effort };
    }
    if (signal.aborted) {
      this.#emit('cancelled', null, { reason: 'aborted' });
      return { status: 'cancelled', reason: 'aborted', responseText: null, observedModels: [], effort };
    }
    if (this.#behavior === 'error') {
      this.#emit('error', null, { message: 'mock agent error' });
      return { status: 'error', reason: 'mock agent error', responseText: null, observedModels: [], effort };
    }

    const models =
      this.#behavior === 'model-mismatch'
        ? [this.#otherModel]
        : this.#behavior === 'multi-model'
          ? [requested, this.#otherModel]
          : [requested];
    models.forEach((model, index) => {
      const correlationId = `req-${index + 1}`;
      this.#emit('model_request.started', correlationId, { model });
      if (this.#behavior !== 'missing-usage') {
        this.#emit('usage', correlationId, { model, ...MOCK_TOKENS });
      }
      this.#emit('model_request.completed', correlationId, { model });
      this.#calls.push({ model });
    });

    if (this.#behavior === 'gap') this.#emit('gap', null, { missedEvents: 1 });
    if (this.#behavior === 'permission-denied' || this.#behavior === 'policy-violation') {
      this.#emit('permission.requested', 'perm-1', { kind: 'shell' });
      this.#emit('permission.resolved', 'perm-1', { kind: 'shell', decision: 'denied' });
    }
    if (this.#config.mode === 'coding') {
      // Path facts only; whether a change is allowed is judged by the guard/engine, not the adapter.
      const path = this.#behavior === 'policy-violation' ? 'tests/public.test.mjs' : 'src/tasks.mjs';
      this.#emit('file.changed', null, { path, change: 'modified' });
      if (this.#config.workspace !== null) this.#applyEdits?.(this.#config.workspace.id, this.#behavior);
    }
    this.#emit('session.completed', null, {});

    const responseText = this.#behavior === 'incorrect' ? 'mock incorrect answer' : 'mock correct answer';
    return { status: 'completed', reason: null, responseText, observedModels: models, effort };
  }

  getUsage(): Promise<UsageSnapshot> {
    if (this.#behavior === 'missing-usage' || this.#calls.length === 0) {
      return Promise.resolve({
        completeness: 'missing',
        inputIncludesCache: 'unknown',
        outputIncludesReasoning: 'unknown',
        totals: missingTokens(),
        counts: {
          usageEvents: this.#behavior === 'missing-usage' ? observed(0) : notCollected(),
          modelRequestsStarted: observed(this.#calls.length),
          modelRequestsCompleted: observed(this.#calls.length),
          toolStarts: observed(0),
        },
        reportedCost: { unit: 'nano_aiu', amount: missing('not_collected') },
        calls: [],
      });
    }
    const n = this.#calls.length;
    const total = (value: number) => observed(value * n);
    return Promise.resolve({
      completeness: 'complete',
      inputIncludesCache: false,
      outputIncludesReasoning: false,
      totals: {
        input: total(MOCK_TOKENS.input),
        cacheRead: total(MOCK_TOKENS.cacheRead),
        cacheWrite: total(MOCK_TOKENS.cacheWrite),
        output: total(MOCK_TOKENS.output),
        reasoning: total(MOCK_TOKENS.reasoning),
      },
      counts: {
        usageEvents: observed(n),
        modelRequestsStarted: observed(n),
        modelRequestsCompleted: observed(n),
        toolStarts: observed(0),
      },
      reportedCost: { unit: 'nano_aiu', amount: observed((BigInt(MOCK_COST_PER_CALL) * BigInt(n)).toString()) },
      calls: this.#calls.map((call) => ({
        model: call.model,
        tokens: tokenUsage(MOCK_TOKENS),
        reportedCost: { unit: 'nano_aiu', amount: observed(MOCK_COST_PER_CALL) },
      })),
    });
  }

  abort(reason: string): Promise<void> {
    this.#abortController.abort(new Error(reason));
    return Promise.resolve();
  }

  dispose(): Promise<StopResult> {
    if (this.#behavior === 'dispose-failure') {
      return Promise.resolve({ stopped: false, errors: ['mock session stop failure'] });
    }
    this.#abortController.abort(new Error('disposed'));
    this.#state = 'disposed';
    this.#listeners.clear();
    return Promise.resolve({ stopped: true, errors: [] });
  }

  /** dispose() may run concurrently with execute(); only a still-running session becomes done. */
  #markDone(): void {
    if (this.#state === 'running') this.#state = 'done';
  }

  #effortOutcome(): ExecutionOutcome['effort'] {
    if (this.#config.effort === null) return { applied: null, observed: null, status: 'provider-default' };
    return { applied: this.#config.effort, observed: null, status: 'applied' };
  }

  #emit(type: AdapterEvent['type'], correlationId: string | null, payload: AdapterEvent['payload']): void {
    const event: AdapterEvent = { type, source: 'mock', occurredAt: this.#clock.nowIso(), correlationId, payload };
    for (const listener of [...this.#listeners]) listener(event);
  }
}

/** Runs synchronous adapter logic so that thrown errors become promise rejections (contract). */
function settle<T>(fn: () => T): Promise<T> {
  try {
    return Promise.resolve(fn());
  } catch (error: unknown) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

function waitForAbortOrTimeout(signal: AbortSignal, timeoutMs: number): Promise<'aborted' | 'timeout'> {
  if (signal.aborted) return Promise.resolve('aborted');
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve('timeout');
    }, timeoutMs);
    const onAbort = () => {
      clearTimeout(timer);
      resolve('aborted');
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
