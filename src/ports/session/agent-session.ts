import type { ExecutionStatus, TrialEffort } from '../../domain/benchmark/trial.js';
import type { AdapterEvent } from '../../domain/profiling/agent-event.js';
import type { UsageRecord } from '../../domain/profiling/usage.js';
import type { StopResult } from '../agent-adapter/agent-adapter.js';

export const SESSION_MODES = ['chat', 'coding'] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

/**
 * Fresh, isolated session settings. Memory / cross-session stores are always disabled and
 * therefore have no option here. Chat sessions never get tools.
 */
export interface SessionConfig {
  readonly experimentId: string;
  readonly trialId: string;
  /** Fixed model; auto / fusion selection is not allowed. */
  readonly modelId: string;
  readonly mode: SessionMode;
  /** Requested effort; `null` requests the provider default. */
  readonly effort: string | null;
  /** Workspace handle for coding sessions (STEP 05-05/06); must be `null` for chat. */
  readonly workspace: { readonly id: string } | null;
  readonly timeoutMs: number;
}

export interface ExecutionRequest {
  readonly prompt: string;
  /**
   * Coding sessions: paths the agent may read and write inside the workspace (scenario policy).
   * Adapters must enforce it at their boundary; the host re-checks the export independently.
   */
  readonly workspacePolicy?: { readonly allowedPaths: readonly string[]; readonly readablePaths: readonly string[] };
  /**
   * Repository context the agent may load, as defined by the scenario (trusted fixture files only):
   * custom instructions (`.github/copilot-instructions.md`) and skills (`.github/skills/<name>/SKILL.md`).
   * Absent = both off, which is the default measurement condition.
   */
  readonly agentContext?: AgentContext;
}

export interface AgentContext {
  readonly customInstructions: boolean;
  readonly skills: boolean;
}

export interface ExecutionOutcome {
  readonly status: ExecutionStatus;
  readonly reason: string | null;
  /** Final assistant text, when available. Untrusted data. */
  readonly responseText: string | null;
  /** All model IDs observed during execution, first-observed order. Empty when not observed. */
  readonly observedModels: readonly string[];
  readonly effort: Omit<TrialEffort, 'requested'>;
}

export type { AdapterEvent };

export type AdapterEventListener = (event: AdapterEvent) => void;

/** Usage as known by the session, without the persisted document envelope. */
export type UsageSnapshot = Omit<UsageRecord, 'kind' | 'schemaVersion' | 'experimentId' | 'trialId' | 'origin'>;

export interface AgentSession {
  readonly sessionId: string;
  /**
   * Runs one prompt. Agent-side failures are returned as statuses, not thrown.
   * Aborting `signal` must end execution with status `cancelled`.
   */
  execute(request: ExecutionRequest, signal: AbortSignal): Promise<ExecutionOutcome>;
  /** Subscribes to events; returns an unsubscribe function. */
  onEvent(listener: AdapterEventListener): () => void;
  /** Final usage. Must be callable after any outcome, including failures. */
  getUsage(): Promise<UsageSnapshot>;
  abort(reason: string): Promise<void>;
  /** Stops the session. Idempotent. `stopped: false` must abort the experiment. */
  dispose(): Promise<StopResult>;
}
