import type { AdapterId } from '../../domain/common.js';
import type { CapabilityState, ModelInfo } from '../../domain/models/model-snapshot.js';
import type { AgentSession, SessionConfig } from '../session/agent-session.js';

/**
 * Adapter capability flags (agent-adapter.md: supported / unsupported / unknown).
 * `unknown` must be treated as not supported when a benchmark depends on it.
 */
export const ADAPTER_CAPABILITY_NAMES = [
  'toolFreeChat',
  'coding',
  'effortControl',
  'usageReporting',
  'modelObservation',
  'permissionEvents',
  'cancellation',
] as const;
export type AdapterCapabilityName = (typeof ADAPTER_CAPABILITY_NAMES)[number];
export type AdapterCapabilities = Readonly<Record<AdapterCapabilityName, CapabilityState>>;

/** Diagnostic check areas. REST, SDK and TLS are reported independently (IMP-050). */
export const DIAGNOSTIC_AREAS = ['runtime', 'sdk', 'auth', 'rest', 'tls', 'certificates', 'models', 'isolation', 'evaluator'] as const;
export type DiagnosticArea = (typeof DIAGNOSTIC_AREAS)[number];

export const DIAGNOSTIC_STATUSES = ['pass', 'fail', 'skipped', 'unknown'] as const;
export type DiagnosticStatus = (typeof DIAGNOSTIC_STATUSES)[number];

export interface DiagnosticCheck {
  readonly area: DiagnosticArea;
  readonly name: string;
  readonly status: DiagnosticStatus;
  /** Human-readable detail. Must never contain tokens, organization data or absolute home paths. */
  readonly detail: string;
}

export interface DiagnosticsReport {
  readonly adapter: AdapterId;
  readonly checks: readonly DiagnosticCheck[];
}

/** Result of stopping a session or runtime. `stopped: false` must abort all later trials. */
export interface StopResult {
  readonly stopped: boolean;
  readonly errors: readonly string[];
}

/**
 * Agent adapter port (agent-adapter.md, ADR 025–035 range).
 * Implementations must not leak SDK types through this interface.
 */
export interface AgentAdapter {
  readonly id: AdapterId;
  initialize(signal: AbortSignal): Promise<void>;
  /** Discovery-only diagnostics; never executes candidate code. */
  diagnose(signal: AbortSignal): Promise<DiagnosticsReport>;
  listModels(signal: AbortSignal): Promise<readonly ModelInfo[]>;
  getCapabilities(modelId: string): AdapterCapabilities;
  /** Creates a fresh session. Fails closed (AgentAdapterError) for unknown models or unsupported explicit effort. */
  createSession(config: SessionConfig, signal: AbortSignal): Promise<AgentSession>;
  /** Stops the runtime. Idempotent. */
  dispose(): Promise<StopResult>;
}
