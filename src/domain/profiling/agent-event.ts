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

/**
 * Event as emitted by an adapter. The recorder assigns id, sequence, receivedAt and the
 * experiment/trial/session envelope, so adapters cannot forge ordering. Payload must be sanitized.
 */
export interface AdapterEvent {
  readonly type: AgentEventType;
  readonly source: AgentEventSource;
  readonly occurredAt: IsoDateTime | null;
  readonly correlationId: string | null;
  readonly payload: { readonly [key: string]: JsonValue };
}

export interface EventEnvelope {
  readonly experimentId: string;
  readonly trialId: string;
  readonly sessionId: string;
  readonly adapter: AdapterId;
}

/**
 * Converts adapter events into canonical AgentEvents with recorder-assigned
 * sequence (1..n), id and receivedAt. Pure: the caller supplies the receive time.
 */
export class EventRecorder {
  readonly #envelope: EventEnvelope;
  readonly #events: AgentEvent[] = [];

  constructor(envelope: EventEnvelope) {
    this.#envelope = envelope;
  }

  record(event: AdapterEvent, receivedAt: IsoDateTime): AgentEvent {
    const sequence = this.#events.length + 1;
    const recorded: AgentEvent = {
      kind: 'agentmeter.agent-event',
      schemaVersion: 1,
      id: `evt-${String(sequence).padStart(6, '0')}`,
      sequence,
      ...this.#envelope,
      type: event.type,
      receivedAt,
      occurredAt: event.occurredAt,
      correlationId: event.correlationId,
      source: event.source,
      payload: event.payload,
    };
    this.#events.push(recorded);
    return recorded;
  }

  get events(): readonly AgentEvent[] {
    return this.#events;
  }
}
