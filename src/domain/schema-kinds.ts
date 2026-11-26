/**
 * Every persisted document carries `kind` and an integer `schemaVersion` per data kind.
 * Readers reject unknown kinds and unsupported versions (migration is P1).
 */
export const SCHEMA_KINDS = {
  manifest: 'agentmeter.manifest',
  plan: 'agentmeter.plan',
  modelSnapshot: 'agentmeter.model-snapshot',
  scenarioSnapshot: 'agentmeter.scenario-snapshot',
  trialResult: 'agentmeter.trial-result',
  usage: 'agentmeter.usage',
  evaluation: 'agentmeter.evaluation',
  agentEvent: 'agentmeter.agent-event',
  progress: 'agentmeter.progress',
  costAnalysis: 'agentmeter.cost-analysis',
  summary: 'agentmeter.summary',
} as const;

export type SchemaKeyName = keyof typeof SCHEMA_KINDS;
export type SchemaKind = (typeof SCHEMA_KINDS)[SchemaKeyName];

/** Supported schema versions per kind. Only version 1 exists in v0.2.x. */
export const SUPPORTED_SCHEMA_VERSIONS: Readonly<Record<SchemaKind, readonly number[]>> = {
  'agentmeter.manifest': [1],
  'agentmeter.plan': [1],
  'agentmeter.model-snapshot': [1],
  'agentmeter.scenario-snapshot': [1],
  'agentmeter.trial-result': [1],
  'agentmeter.usage': [1],
  'agentmeter.evaluation': [1],
  'agentmeter.agent-event': [1],
  'agentmeter.progress': [1],
  'agentmeter.cost-analysis': [1],
  'agentmeter.summary': [1],
};

export interface Versioned<K extends SchemaKind> {
  readonly kind: K;
  readonly schemaVersion: 1;
}

export function isSchemaKind(value: unknown): value is SchemaKind {
  return typeof value === 'string' && Object.values(SCHEMA_KINDS).includes(value as SchemaKind);
}
