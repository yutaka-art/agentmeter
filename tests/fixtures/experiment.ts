import { missing, observed } from '../../src/domain/common.js';
import type { ExperimentRecords } from '../../src/domain/benchmark/consistency.js';
import type { ExperimentManifest } from '../../src/domain/benchmark/manifest.js';
import type { ExperimentPlan } from '../../src/domain/benchmark/plan.js';
import type { TrialResult } from '../../src/domain/benchmark/trial.js';
import type { ScenarioSnapshot } from '../../src/domain/catalog/scenario.js';
import type { EvaluationRecord } from '../../src/domain/evaluation/evaluation.js';
import type { ModelSnapshot } from '../../src/domain/models/model-snapshot.js';
import type { AgentEvent } from '../../src/domain/profiling/agent-event.js';
import type { UsageRecord } from '../../src/domain/profiling/usage.js';

/**
 * Synthetic mock-origin experiment used by schema and consistency tests.
 * All values are invented test data (origin: mock); none are PoC or live measurements.
 */
const EXPERIMENT_ID = 'exp-20261126-mock';
const HASH = 'a'.repeat(64);

export const manifest: ExperimentManifest = {
  kind: 'agentmeter.manifest',
  schemaVersion: 1,
  experimentId: EXPERIMENT_ID,
  origin: 'mock',
  agentmeterVersion: '0.2.0',
  createdAt: '2026-11-26T05:00:00.000Z',
  updatedAt: '2026-11-26T05:10:00.000Z',
  status: 'completed',
  environment: { platform: 'win32', arch: 'x64', nodeVersion: 'v24.14.1', adapter: 'mock', sdkVersion: null },
};

export const models: ModelSnapshot = {
  kind: 'agentmeter.model-snapshot',
  schemaVersion: 1,
  experimentId: EXPERIMENT_ID,
  capturedAt: '2026-11-26T05:00:00.000Z',
  origin: 'mock',
  models: [
    {
      modelId: 'mock-model-a',
      displayName: 'Mock Model A',
      vendor: 'MockVendor',
      provider: 'mock',
      capabilities: { tools: 'supported', reasoningEffort: 'unknown' },
      supportedEfforts: null,
    },
    {
      modelId: 'mock-model-b',
      displayName: null,
      vendor: null,
      provider: null,
      capabilities: {},
      supportedEfforts: ['low', 'high'],
    },
  ],
};

export const scenarios: ScenarioSnapshot = {
  kind: 'agentmeter.scenario-snapshot',
  schemaVersion: 1,
  experimentId: EXPERIMENT_ID,
  capturedAt: '2026-11-26T05:00:00.000Z',
  origin: 'mock',
  scenarios: [
    {
      scenarioId: 'B01',
      category: 'bug-fix',
      scenarioVersion: '1.0.0',
      timeoutSeconds: 120,
      allowedPaths: ['src/tasks.mjs'],
      hashes: { fixture: HASH, prompt: HASH, evaluator: HASH, policy: HASH },
      gitCommit: null,
    },
  ],
};

export const plan: ExperimentPlan = {
  kind: 'agentmeter.plan',
  schemaVersion: 1,
  experimentId: EXPERIMENT_ID,
  createdAt: '2026-11-26T05:00:00.000Z',
  executionStrategy: 'balanced',
  seed: 42,
  scenarioIds: ['B01'],
  configurations: [
    { configurationId: 'c01', modelId: 'mock-model-a', effort: null },
    { configurationId: 'c02', modelId: 'mock-model-b', effort: 'high' },
  ],
  trials: [
    { trialId: 'trial-001', configurationId: 'c01', scenarioId: 'B01', round: 1, sequence: 1 },
    { trialId: 'trial-002', configurationId: 'c02', scenarioId: 'B01', round: 1, sequence: 2 },
  ],
  settings: {
    timeoutSeconds: 120,
    evaluationTimeoutSeconds: 60,
    cacheStrategy: 'natural',
    requireUsage: false,
    budget: { unit: 'nano_aiu', limit: '20000000000' },
  },
  snapshots: {
    models: { path: 'snapshots/models.json', sha256: HASH },
    scenarios: { path: 'snapshots/scenarios.json', sha256: HASH },
  },
};

export const trial1: TrialResult = {
  kind: 'agentmeter.trial-result',
  schemaVersion: 1,
  experimentId: EXPERIMENT_ID,
  trialId: 'trial-001',
  configurationId: 'c01',
  scenarioId: 'B01',
  origin: 'mock',
  execution: { status: 'completed', reason: null },
  evaluation: { status: 'passed', reason: null },
  eligibility: { status: 'eligible', reason: null },
  model: { requested: 'mock-model-a', observed: ['mock-model-a'], match: 'matched' },
  effort: { requested: null, applied: null, observed: null, status: 'provider-default' },
  timing: {
    startedAt: '2026-11-26T05:01:00.000Z',
    completedAt: '2026-11-26T05:02:00.000Z',
    durationsMs: {
      workspace: observed(10),
      initialization: observed(0),
      agent: observed(45000),
      api: missing('unsupported'),
      usage: observed(5),
      evaluation: observed(1200),
      cleanup: observed(300),
      total: observed(46515),
    },
  },
  artifacts: [{ path: 'artifacts/src/tasks.mjs', sha256: HASH, sizeBytes: 514 }],
};

/** Observed model differs from the requested one: mismatch, therefore excluded. */
export const trial2: TrialResult = {
  ...trial1,
  trialId: 'trial-002',
  configurationId: 'c02',
  evaluation: { status: 'failed', reason: 'acceptance tests failed' },
  eligibility: { status: 'excluded', reason: 'model mismatch' },
  model: { requested: 'mock-model-b', observed: ['mock-model-b', 'mock-model-a'], match: 'mismatch' },
  effort: { requested: 'high', applied: 'high', observed: null, status: 'unverified' },
  artifacts: [],
};

export const usage1: UsageRecord = {
  kind: 'agentmeter.usage',
  schemaVersion: 1,
  experimentId: EXPERIMENT_ID,
  trialId: 'trial-001',
  origin: 'mock',
  completeness: 'partial',
  inputIncludesCache: 'unknown',
  outputIncludesReasoning: false,
  totals: {
    input: observed(1200),
    cacheRead: observed(0),
    cacheWrite: missing('not_collected'),
    output: observed(300),
    reasoning: missing('unsupported'),
  },
  counts: {
    usageEvents: observed(2),
    modelRequestsStarted: observed(2),
    modelRequestsCompleted: observed(2),
    toolStarts: observed(3),
  },
  reportedCost: { unit: 'nano_aiu', amount: observed('540000000') },
  calls: [
    {
      model: 'mock-model-a',
      tokens: {
        input: observed(1200),
        cacheRead: observed(0),
        cacheWrite: missing('not_collected'),
        output: observed(300),
        reasoning: missing('unsupported'),
      },
      reportedCost: { unit: 'nano_aiu', amount: observed('540000000') },
    },
  ],
};

export const evaluation1: EvaluationRecord = {
  kind: 'agentmeter.evaluation',
  schemaVersion: 1,
  experimentId: EXPERIMENT_ID,
  trialId: 'trial-001',
  origin: 'mock',
  status: 'passed',
  reason: null,
  judgedBy: 'host',
  evaluatorProtocolVersion: 1,
  evaluatedAt: '2026-11-26T05:01:58.000Z',
  tests: { total: observed(12), passed: observed(12), failed: observed(0) },
  durationMs: observed(1200),
};

export const events1: AgentEvent[] = [
  {
    kind: 'agentmeter.agent-event',
    schemaVersion: 1,
    id: 'evt-0001',
    sequence: 1,
    experimentId: EXPERIMENT_ID,
    trialId: 'trial-001',
    sessionId: 'session-1',
    adapter: 'mock',
    type: 'session.started',
    receivedAt: '2026-11-26T05:01:00.100Z',
    occurredAt: null,
    correlationId: null,
    source: 'mock',
    payload: {},
  },
  {
    kind: 'agentmeter.agent-event',
    schemaVersion: 1,
    id: 'evt-0002',
    sequence: 2,
    experimentId: EXPERIMENT_ID,
    trialId: 'trial-001',
    sessionId: 'session-1',
    adapter: 'mock',
    type: 'usage',
    receivedAt: '2026-11-26T05:01:30.000Z',
    occurredAt: '2026-11-26T05:01:29.900Z',
    correlationId: 'req-1',
    source: 'mock',
    payload: { inputTokens: 1200, outputTokens: 300, model: 'mock-model-a' },
  },
];

export function validExperiment(): ExperimentRecords {
  return {
    manifest,
    plan,
    models,
    scenarios,
    trials: [{ result: trial1, usage: usage1, evaluation: evaluation1, events: events1 }, { result: trial2 }],
  };
}

/** Deep clone into a mutable plain JSON value, for building invalid variants. */
export function mutableCopy(value: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}
