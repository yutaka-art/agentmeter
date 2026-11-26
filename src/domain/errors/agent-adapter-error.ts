export const AGENT_ADAPTER_ERROR_CODES = [
  'not_initialized',
  'disposed',
  'unknown_model',
  'unsupported_effort',
  'invalid_session_config',
  'session_busy',
] as const;
export type AgentAdapterErrorCode = (typeof AGENT_ADAPTER_ERROR_CODES)[number];

/**
 * Raised for contract misuse or configuration that must fail closed (e.g. an explicitly
 * requested effort the model does not support). Agent-side failures during execution are
 * reported as ExecutionOutcome statuses instead of exceptions.
 */
export class AgentAdapterError extends Error {
  readonly code: AgentAdapterErrorCode;

  constructor(code: AgentAdapterErrorCode, message: string) {
    super(message);
    this.name = 'AgentAdapterError';
    this.code = code;
  }
}
