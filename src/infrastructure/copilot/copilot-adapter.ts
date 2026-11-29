import { AgentAdapterError } from '../../domain/errors/agent-adapter-error.js';
import { missing, observed } from '../../domain/common.js';
import type { ModelInfo } from '../../domain/models/model-snapshot.js';
import { mapModelDetails } from './model-mapping.js';
import type { AdapterEvent } from '../../domain/profiling/agent-event.js';
import type { CallUsage } from '../../domain/profiling/usage.js';
import type { AdapterCapabilities, AgentAdapter, DiagnosticsReport, StopResult } from '../../ports/agent-adapter/agent-adapter.js';
import type { ExecutionGuard } from '../../ports/execution-guard/execution-guard.js';
import type { AdapterEventListener, AgentSession, ExecutionOutcome, ExecutionRequest, SessionConfig, UsageSnapshot } from '../../ports/session/agent-session.js';
import { validateSessionConfig } from '../mock/mock-adapter.js';
import type { OpenGateway, ProxyDecision } from '../sandbox/egress-gateway.js';
import type { InMemoryWorkspaceProvider } from '../workspace/in-memory-workspace.js';
import { buildCopilotDiagnostics } from './diagnostics.js';
import { mapSdkEvent, mapUsageMetrics } from './sdk-mapping.js';

/**
 * Host-side Copilot adapter (STEP 05-06c). The SDK and the credential exist only inside the
 * Agent Worker container; every operation starts a fresh, isolated worker container on an
 * internal network behind the egress allowlist proxy, and the container is removed (and
 * verified absent) before results are used. No SDK type crosses into this module.
 */
export interface GatewayLike {
  open(): Promise<OpenGateway>;
  close(): Promise<StopResult>;
  decisions(): Promise<ProxyDecision[]>;
}

export interface CopilotAdapterOptions {
  readonly guard: ExecutionGuard;
  /** A new gateway (internal network + proxy) per worker run. */
  readonly gatewayFactory: () => GatewayLike;
  /** Local image id of the Agent Worker (`npm run build:agent-worker`). */
  readonly workerImage: string;
  /** Supplies the PAT for one worker run; never stored by the adapter. */
  readonly tokenProvider: () => Promise<string>;
  readonly workspaces: InMemoryWorkspaceProvider;
  readonly now?: () => string;
}

interface WorkerEvent {
  readonly at?: string;
  readonly type: string;
  readonly data?: Record<string, unknown>;
}

interface WorkerCoding {
  readonly status?: string;
  readonly reason?: string | null;
  readonly observedModels?: unknown[];
  readonly events?: WorkerEvent[];
  readonly metrics?: unknown;
  readonly export?: { files?: { path: string; contentBase64: string }[]; issues?: { code: string; path: string | null }[] } | null;
  readonly toolNames?: string[];
  readonly stop?: string;
  readonly responseExcerpt?: string | null;
}

interface WorkerRun {
  readonly facts: Record<string, unknown> | null;
  readonly stop: StopResult;
  readonly proxyDecisions: ProxyDecision[];
}

const CAPABILITIES: AdapterCapabilities = {
  toolFreeChat: 'unsupported',
  coding: 'supported',
  effortControl: 'unsupported',
  usageReporting: 'supported',
  modelObservation: 'supported',
  permissionEvents: 'supported',
  cancellation: 'supported',
};

const EXECUTION_STATUSES = new Set(['completed', 'timeout', 'error', 'cancelled']);

export class CopilotAgentAdapter implements AgentAdapter {
  readonly id = 'copilot' as const;
  readonly #options: CopilotAdapterOptions;
  #models: readonly ModelInfo[] | null = null;
  #state: 'created' | 'initialized' | 'disposed' = 'created';

  constructor(options: CopilotAdapterOptions) {
    this.#options = options;
  }

  initialize(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    if (this.#state === 'disposed') return Promise.reject(new AgentAdapterError('disposed', 'adapter is disposed'));
    this.#state = 'initialized';
    return Promise.resolve();
  }

  /** Runs one worker container with the given request on stdin. */
  async runWorker(request: Record<string, unknown>, withToken: boolean, deadlineMs: number, signal: AbortSignal): Promise<WorkerRun> {
    const gateway = this.#options.gatewayFactory();
    const errors: string[] = [];
    let facts: Record<string, unknown> | null = null;
    let verified = false;
    let proxyDecisions: ProxyDecision[] = [];
    try {
      const open = await gateway.open();
      let stdin = JSON.stringify({ ...request, token: withToken ? await this.#options.tokenProvider() : null, proxyUrl: open.proxyUrl });
      const result = await this.#options.guard.run(
        { role: 'agent', image: this.#options.workerImage, command: ['node', '/opt/agentmeter-worker/worker.mjs'], stdin, deadlineMs, network: { kind: 'internal', name: open.internalNetwork } },
        signal,
      );
      stdin = '';
      verified = result.cleanup.verifiedAbsent;
      if (!verified) errors.push(...result.cleanup.errors);
      if (result.exit.kind === 'exited' && result.exit.code === 0 && !result.stdout.truncated) {
        try {
          facts = JSON.parse(result.stdout.text) as Record<string, unknown>;
        } catch {
          errors.push('worker output is not JSON');
        }
      } else {
        errors.push(`worker exit: ${JSON.stringify(result.exit)}`);
      }
      proxyDecisions = await gateway.decisions().catch(() => []);
    } catch (error: unknown) {
      errors.push(error instanceof Error ? error.name : 'error');
    } finally {
      const closed = await gateway.close();
      if (!closed.stopped) errors.push(...closed.errors);
      verified = verified && closed.stopped;
    }
    return { facts, stop: { stopped: verified, errors }, proxyDecisions };
  }

  async diagnose(signal: AbortSignal): Promise<DiagnosticsReport> {
    const run = await this.runWorker({ mode: 'probe' }, false, 60_000, signal);
    const checks = (run.facts?.checks ?? {}) as Record<string, unknown>;
    return buildCopilotDiagnostics({
      certificateStore: checks.certificates === 'present' ? 'present' : checks.certificates === 'invalid' ? 'invalid' : checks.certificates === 'absent' ? 'absent' : 'not_checked',
      rest: { outcome: 'not_checked' },
      sdkStart: { outcome: checks.sdkStart === 'ok' ? 'ok' : checks.sdkStart === undefined ? 'not_checked' : 'failed' },
      sdkAuth: { outcome: 'not_checked' },
      models: { outcome: 'not_checked' },
    });
  }

  async listModels(signal: AbortSignal): Promise<readonly ModelInfo[]> {
    this.#assertInitialized();
    if (this.#models !== null) return this.#models;
    const run = await this.runWorker({ mode: 'live-check', smokeModel: null }, true, 120_000, signal);
    const live = (run.facts?.live ?? {}) as { auth?: { isAuthenticated?: boolean }; models?: { ids?: unknown[]; details?: unknown } };
    if (live.auth?.isAuthenticated !== true) throw new AgentAdapterError('not_initialized', 'Copilot authentication failed');
    const ids = (live.models?.ids ?? []).filter((id): id is string => typeof id === 'string');
    this.#models = mapModelDetails(ids, live.models?.details);
    return this.#models;
  }

  /** Allows a pre-captured model snapshot (e.g. from a plan) instead of a live discovery run. */
  useModelSnapshot(models: readonly ModelInfo[]): void {
    this.#models = models;
  }

  getCapabilities(modelId: string): AdapterCapabilities {
    if (this.#models !== null && !this.#models.some((m) => m.modelId === modelId)) throw new AgentAdapterError('unknown_model', `unknown model '${modelId}'`);
    return CAPABILITIES;
  }

  createSession(config: SessionConfig, signal: AbortSignal): Promise<AgentSession> {
    try {
      signal.throwIfAborted();
      this.#assertInitialized();
      const model = this.#models?.find((m) => m.modelId === config.modelId);
      if (model === undefined) throw new AgentAdapterError('unknown_model', `unknown model '${config.modelId}'`);
      validateSessionConfig(config, model);
      if (config.mode !== 'coding') throw new AgentAdapterError('invalid_session_config', 'only coding sessions are supported by the Copilot adapter in this version');
      return Promise.resolve(new CopilotSession(this, config, this.#options));
    } catch (error: unknown) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  dispose(): Promise<StopResult> {
    this.#state = 'disposed';
    return Promise.resolve({ stopped: true, errors: [] });
  }

  #assertInitialized(): void {
    if (this.#state === 'disposed') throw new AgentAdapterError('disposed', 'adapter is disposed');
    if (this.#state !== 'initialized') throw new AgentAdapterError('not_initialized', 'call initialize() first');
  }
}

class CopilotSession implements AgentSession {
  readonly sessionId: string;
  readonly #adapter: CopilotAgentAdapter;
  readonly #config: SessionConfig;
  readonly #options: CopilotAdapterOptions;
  readonly #listeners = new Set<AdapterEventListener>();
  readonly #abort = new AbortController();
  #state: 'idle' | 'running' | 'done' | 'disposed' = 'idle';
  #coding: WorkerCoding | null = null;
  #stop: StopResult = { stopped: true, errors: [] };

  constructor(adapter: CopilotAgentAdapter, config: SessionConfig, options: CopilotAdapterOptions) {
    this.#adapter = adapter;
    this.#config = config;
    this.#options = options;
    this.sessionId = `copilot-${config.trialId}`;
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
    const effort = { applied: null, observed: null, status: 'provider-default' as const };
    const workspaceId = this.#config.workspace?.id;
    if (workspaceId === undefined) throw new AgentAdapterError('invalid_session_config', 'coding sessions require a workspace');
    const files = this.#options.workspaces.read(workspaceId).map((f) => ({ path: f.path, contentBase64: Buffer.from(f.content).toString('base64') }));
    const combined = AbortSignal.any([signal, this.#abort.signal]);
    const run = await this.#adapter.runWorker(
      {
        mode: 'coding',
        model: this.#config.modelId,
        effort: this.#config.effort,
        prompt: request.prompt,
        files,
        allowedPaths: request.workspacePolicy?.allowedPaths ?? [],
        readablePaths: request.workspacePolicy?.readablePaths ?? [],
        agentContext: { customInstructions: request.agentContext?.customInstructions === true, skills: request.agentContext?.skills === true },
        timeoutMs: this.#config.timeoutMs,
      },
      true,
      this.#config.timeoutMs + 120_000,
      combined,
    );
    this.#stop = run.stop;
    this.#state = 'done';
    const coding: WorkerCoding | null = (run.facts?.coding as WorkerCoding | undefined) ?? null;
    this.#coding = coding;
    if (coding?.stop !== undefined && coding.stop !== 'ok') this.#stop = { stopped: false, errors: [...run.stop.errors, `sdk stop: ${coding.stop}`] };
    for (const event of coding?.events ?? []) this.#emit(event);
    for (const decision of run.proxyDecisions.filter((d) => d.decision === 'deny')) {
      this.#emitRaw({ type: 'error', source: 'harness', occurredAt: null, correlationId: null, payload: { origin: 'egress_proxy', reason: decision.reason ?? null, host: decision.host } });
    }
    if (combined.aborted) return { status: 'cancelled', reason: 'aborted', responseText: null, observedModels: [], effort };
    if (coding === null) return { status: 'error', reason: 'worker failed', responseText: null, observedModels: [], effort };
    // Write the export back only after the container is verified removed.
    if (run.stop.stopped && coding.export?.files !== undefined && (coding.export.issues ?? []).length === 0) {
      this.#options.workspaces.replace(workspaceId, coding.export.files.map((f) => ({ path: f.path, content: Buffer.from(f.contentBase64, 'base64') })));
    } else if ((coding.export?.issues ?? []).length > 0) {
      // Unsafe entries (links, special files) in the export: keep the workspace unchanged and fail closed.
      return { status: 'policy_violation', reason: `unsafe workspace export: ${(coding.export?.issues ?? []).map((i) => i.code).join(', ')}`, responseText: null, observedModels: this.#observed(), effort };
    }
    const status = EXECUTION_STATUSES.has(coding.status ?? '') ? (coding.status as ExecutionOutcome['status']) : 'error';
    const responseText = typeof coding.responseExcerpt === 'string' ? coding.responseExcerpt : null;
    return { status, reason: coding.reason ?? null, responseText, observedModels: this.#observed(), effort };
  }

  #observed(): string[] {
    return (this.#coding?.observedModels ?? []).filter((m): m is string => typeof m === 'string');
  }

  #emitRaw(event: AdapterEvent): void {
    for (const listener of [...this.#listeners]) listener(event);
  }

  #emit(event: WorkerEvent): void {
    const occurredAt = typeof event.at === 'string' && /Z$/.test(event.at) ? event.at : null;
    if (event.type === 'agentmeter.tools') {
      const names = (v: unknown) => (Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string' && /^[A-Za-z0-9_.:*-]{1,80}$/.test(n)) : []);
      const data = event.data ?? {};
      this.#emitRaw({ type: 'session.started', source: 'harness', occurredAt, correlationId: null, payload: { builtinTools: names(data.builtinTools), availableTools: names(data.availableTools) } });
      return;
    }
    if (event.type === 'agentmeter.permission') {
      const data = event.data ?? {};
      const safe = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9._/-]{1,255}$/.test(v) ? v : null);
      const payload = { kind: typeof data.kind === 'string' ? data.kind : 'unknown', path: safe(data.path), requested: safe(data.requested) };
      this.#emitRaw({ type: 'permission.requested', source: 'sdk', occurredAt, correlationId: null, payload });
      this.#emitRaw({ type: 'permission.resolved', source: 'harness', occurredAt, correlationId: null, payload: { ...payload, decision: data.decision === 'approved' ? 'approved' : 'denied' } });
      return;
    }
    const mapped = mapSdkEvent({ type: event.type, data: event.data }, occurredAt);
    if (mapped.event !== null) this.#emitRaw(mapped.event);
  }

  getUsage(): Promise<UsageSnapshot> {
    const coding = this.#coding;
    const events = coding?.events ?? [];
    const calls: CallUsage[] = events.map((e) => mapSdkEvent({ type: e.type, data: e.data }).call).filter((c): c is CallUsage => c !== null);
    const toolStarts = events.filter((e) => e.type === 'tool.execution_start').length;
    const metrics = mapUsageMetrics(coding?.metrics ?? undefined);
    return Promise.resolve({
      completeness: metrics.completeness,
      inputIncludesCache: metrics.inputIncludesCache,
      outputIncludesReasoning: metrics.outputIncludesReasoning,
      totals: metrics.totals,
      counts: {
        usageEvents: coding === null ? missing('collection_error') : observed(calls.length),
        // The SDK reports `requests.count` per model, whose meaning is not verified (A-12).
        modelRequestsStarted: missing('unsupported'),
        modelRequestsCompleted: missing('unsupported'),
        toolStarts: coding === null ? missing('collection_error') : observed(toolStarts),
      },
      reportedCost: metrics.reportedCost,
      calls,
    });
  }

  abort(reason: string): Promise<void> {
    this.#abort.abort(new Error(reason));
    return Promise.resolve();
  }

  dispose(): Promise<StopResult> {
    this.#state = 'disposed';
    this.#listeners.clear();
    return Promise.resolve(this.#stop);
  }
}
