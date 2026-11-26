import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createPlan } from '../../src/domain/benchmark/planner.js';
import type { PlanSettings } from '../../src/domain/benchmark/plan.js';
import type { ModelSnapshot } from '../../src/domain/models/model-snapshot.js';
import type { ScenarioSnapshot } from '../../src/domain/catalog/scenario.js';
import type { EngineDependencies, RunExperimentInput, ScenarioRuntime } from '../../src/application/use-cases/run-experiment.js';
import { DEFAULT_MOCK_MODELS, MockAgentAdapter } from '../../src/infrastructure/mock/mock-adapter.js';
import type { MockBehavior } from '../../src/infrastructure/mock/mock-adapter.js';
import { FixedClock } from '../../src/infrastructure/mock/fixed-clock.js';
import { MockWorkspaceProvider } from '../../src/infrastructure/mock/mock-workspace.js';
import { HostCandidateTransfer } from '../../src/infrastructure/workspace/candidate-transfer.js';
import { loadScenario } from '../../src/infrastructure/workspace/scenario-loader.js';
import type { IndependentEvaluator } from '../../src/ports/evaluator/evaluator.js';
import { snapshotRefs } from '../../src/infrastructure/storage/document-io.js';
import { REPO_ROOT } from './paths.js';

export async function b01Runtime(): Promise<{ runtime: ScenarioRuntime; reference: Buffer; partial: Buffer }> {
  const s = await loadScenario(resolve(REPO_ROOT, 'benchmarks'), 'B01');
  return {
    runtime: { definition: s.definition, prompt: s.prompt, fixture: s.fixture, evaluationTests: s.evaluationTests, expectedTests: s.expectedTests, evaluationTimeoutSeconds: s.evaluationTimeoutSeconds, readablePaths: s.readablePaths },
    reference: await readFile(resolve(REPO_ROOT, 'benchmarks', 'B01', 'calibration', 'reference.mjs')),
    partial: await readFile(resolve(REPO_ROOT, 'benchmarks', 'B01', 'calibration', 'partial.mjs')),
  };
}

/** Deterministic evaluator for unit tests: passes only the reference solution. */
export function referenceEvaluator(reference: Buffer, options: { stopped?: boolean } = {}): IndependentEvaluator & { calls: number } {
  const evaluator = {
    calls: 0,
    evaluate: (input: Parameters<IndependentEvaluator['evaluate']>[0]) => {
      evaluator.calls += 1;
      const candidate = input.candidate.find((f) => f.path === 'src/tasks.mjs');
      const ok = candidate !== undefined && Buffer.from(candidate.content).equals(reference);
      return Promise.resolve({ status: ok ? ('passed' as const) : ('failed' as const), reason: ok ? null : 'mismatch with reference', passed: ok ? 12 : 9, failed: ok ? 0 : 3, total: 12, durationMs: 5, stopped: options.stopped ?? true });
    },
  };
  return evaluator;
}

export interface EngineSetup {
  readonly deps: EngineDependencies;
  readonly input: RunExperimentInput;
  readonly workspaces: MockWorkspaceProvider;
}

export async function engineSetup(options: {
  behaviorFor?: (modelId: string, trialId: string) => MockBehavior;
  evaluator?: (reference: Buffer) => IndependentEvaluator;
  trials?: number;
  models?: string[];
  settings?: Partial<PlanSettings>;
  failWorkspaceDestroy?: boolean;
  experimentId?: string;
}): Promise<EngineSetup> {
  const { runtime, reference, partial } = await b01Runtime();
  const clock = new FixedClock('2026-11-26T00:00:00.000Z', 3);
  const workspaces = new MockWorkspaceProvider({ failDestroy: options.failWorkspaceDestroy ?? false });
  const behaviors = new Map<string, MockBehavior>();
  const adapter = new MockAgentAdapter({
    clock,
    behaviorFor: (config) => {
      const behavior = options.behaviorFor?.(config.modelId, config.trialId) ?? 'correct';
      if (config.workspace !== null) behaviors.set(config.workspace.id, behavior);
      return behavior;
    },
    applyEdits: (workspaceId, behavior) => {
      if (behavior === 'correct') workspaces.write(workspaceId, 'src/tasks.mjs', reference);
      if (behavior === 'incorrect') workspaces.write(workspaceId, 'src/tasks.mjs', partial);
      if (behavior === 'policy-violation') {
        workspaces.write(workspaceId, 'src/tasks.mjs', reference);
        workspaces.write(workspaceId, 'tests/public.test.mjs', Buffer.from('// tests removed'));
      }
    },
  });
  await adapter.initialize(new AbortController().signal);
  const modelIds = options.models ?? ['mock-model-a', 'mock-model-b'];
  const settings: PlanSettings = { timeoutSeconds: 1, evaluationTimeoutSeconds: 60, cacheStrategy: 'natural', requireUsage: false, budget: null, ...options.settings };
  const experimentId = options.experimentId ?? 'exp-engine-mock';
  const models: ModelSnapshot = { kind: 'agentmeter.model-snapshot', schemaVersion: 1, experimentId, capturedAt: '2026-11-26T00:00:00.000Z', origin: 'mock', models: DEFAULT_MOCK_MODELS };
  const scenarioSnapshot: ScenarioSnapshot = { kind: 'agentmeter.scenario-snapshot', schemaVersion: 1, experimentId, capturedAt: '2026-11-26T00:00:00.000Z', origin: 'mock', scenarios: [runtime.definition] };
  const plan = createPlan({
    experimentId,
    createdAt: '2026-11-26T00:00:00.000Z',
    models: DEFAULT_MOCK_MODELS,
    configurations: modelIds.map((modelId) => ({ modelId, effort: null })),
    scenarioIds: ['B01'],
    trials: options.trials ?? 2,
    strategy: 'balanced',
    seed: 1,
    settings,
    snapshots: snapshotRefs(models, scenarioSnapshot),
  });
  return {
    workspaces,
    deps: { adapter, workspaces, transfer: new HostCandidateTransfer(), evaluator: (options.evaluator ?? referenceEvaluator)(reference), clock },
    input: {
      plan,
      origin: 'mock',
      agentmeterVersion: '0.2.0',
      environment: { platform: process.platform, arch: process.arch, nodeVersion: process.version, adapter: 'mock', sdkVersion: null },
      models,
      scenarioSnapshot,
      scenarios: new Map([['B01', runtime]]),
    },
  };
}
