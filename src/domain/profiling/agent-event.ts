import type { AdapterId, IsoDateTime } from '../common.js';
import type { Versioned } from '../schema-kinds.js';

/** Event types from agent-adapter.md. Events that were not observed are never synthesized. */
export const AGENT_EVENT_TYPES = [
  'session.started',
  'session.completed',
  'model_request.started',
  'model_request.completed',
  'usage',
  'tool.started',
  'tool.completed',
  'permission.requested',
  'permission.resolved',
  'file.changed',
  'error',
  'cancelled',
  'gap',
] as const;
export type AgentEventType = (typeof AGENT_EVENT_TYPES)[number];

export const AGENT_EVENT_SOURCES = ['sdk', 'mock', 'harness'] as const;
export type AgentEventSource = (typeof AGENT_EVENT_SOURCES)[number];

/** JSON value allowed inside a sanitized event payload. */
export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** One line of trials/<trialId>/events.jsonl. Payload must be sanitized before persistence. */
export interface AgentEvent extends Versioned<'agentmeter.agent-event'> {
  readonly id: string;
  /** Strictly increasing per trial, starting at 1. */
  readonly sequence: number;
  readonly experimentId: string;
  readonly trialId: string;
  readonly sessionId: string;
  readonly adapter: AdapterId;
  readonly type: AgentEventType;
  readonly receivedAt: IsoDateTime;
  readonly occurredAt: IsoDateTime | null;
  readonly correlationId: string | null;
  readonly source: AgentEventSource;
  readonly payload: { readonly [key: string]: JsonValue };
}
