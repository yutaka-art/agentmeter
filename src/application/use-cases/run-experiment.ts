import { isObserved, missing, observed } from '../../domain/common.js';
import type { AgentContext } from '../../ports/session/agent-session.js';
import type { Observed, Origin } from '../../domain/common.js';
import type { ExperimentRecords, TrialRecords } from '../../domain/benchmark/consistency.js';
import type { ExperimentEnvironment, ExperimentManifest, ExperimentStatus } from '../../domain/benchmark/manifest.js';
import type { ExperimentPlan, PlannedTrial } from '../../domain/benchmark/plan.js';
import type { EligibilityStatus, ExecutionStatus, StatusWithReason, TrialResult } from '../../domain/benchmark/trial.js';
import type { ScenarioDefinition, ScenarioSnapshot } from '../../domain/catalog/scenario.js';
import { nanoAiuToBigInt } from '../../domain/cost/nano-aiu.js';
import { AgentAdapterError } from '../../domain/errors/agent-adapter-error.js';
import type { EvaluationRecord, EvaluationStatus } from '../../domain/evaluation/evaluation.js';
import type { ModelSnapshot } from '../../domain/models/model-snapshot.js';
import { determineModelMatch } from '../../domain/models/model-snapshot.js';
import { EventRecorder } from '../../domain/profiling/agent-event.js';
import type { UsageRecord } from '../../domain/profiling/usage.js';
import type { AgentAdapter } from '../../ports/agent-adapter/agent-adapter.js';
import type { Clock } from '../../ports/clock/clock.js';
import type { IndependentEvaluator, MutationConfig } from '../../ports/evaluator/evaluator.js';
import type { ExecutionOutcome, UsageSnapshot } from '../../ports/session/agent-session.js';
import type { CandidateTransfer, WorkspaceFile, WorkspaceProvider } from '../../ports/workspace/workspace.js';
import type { ResultRepository } from '../../ports/result-repository/result-repository.js';
import type { ExperimentProgress } from '../../domain/benchmark/progress.js';
import type { ArtifactRef } from '../../domain/benchmark/trial.js';

/**
 * Benchmark Engine (benchmark-engine.md, ADR 036–047 range): runs an immutable plan strictly
 * sequentially, one active trial at a time, in the approved order:
 * workspace → session → events → agent → final usage → session stop verification →
 * candidate inspection → independent evaluation → result → workspace cleanup.
 * Persistence is STEP 05-07; this use case returns in-memory canonical records.
 */

export interface ScenarioRuntime {
  readonly definition: ScenarioDefinition;
  readonly prompt: string;
  readonly fixture: readonly WorkspaceFile[];
  readonly evaluationTests: readonly WorkspaceFile[];
  readonly expectedTests: readonly string[];
  readonly evaluationTimeoutSeconds: number;
  /** Files the agent may read (in addition to allowed paths). */
  readonly readablePaths: readonly string[];
  /** Mutation-testing configuration (B04); trusted, never shown to the agent. */
  readonly mutation?: MutationConfig | undefined;
  /** Repository context (custom instructions / skills) the agent may load; absent = both off. */
  readonly agentContext?: AgentContext | undefined;
}

export interface EngineDependencies {
  readonly adapter: AgentAdapter;
  readonly workspaces: WorkspaceProvider;
  readonly transfer: CandidateTransfer;
  readonly evaluator: IndependentEvaluator;
  readonly clock: Clock;
  /** When given, every trial is persisted as soon as it ends (partial results survive aborts). */
  readonly repository?: ResultRepository;
}

export interface RunExperimentInput {
  readonly plan: ExperimentPlan;
  readonly origin: Origin;
  readonly agentmeterVersion: string;
  readonly environment: ExperimentEnvironment;
  readonly models: ModelSnapshot;
  readonly scenarioSnapshot: ScenarioSnapshot;
  readonly scenarios: ReadonlyMap<string, ScenarioRuntime>;
}

export const ABORT_REASONS = [
  'cancelled',
  'session_stop_unverified',
  'workspace_cleanup_failed',
  'evaluator_stop_unverified',
  'model_mismatch',
  'model_unverified',
  'budget_exceeded',
  'budget_untrackable',
  'configuration_error',
  'infrastructure_error',
  'persistence_error',
] as const;
export type AbortReason = (typeof ABORT_REASONS)[number];

export interface ExperimentRun {
  readonly records: ExperimentRecords;
  readonly summary: {
    readonly planned: number;
    readonly attempted: number;
    readonly notStarted: number;
    readonly abortReason: AbortReason | null;
  };
}

interface TrialOutcome {
  readonly records: TrialRecords;
  readonly abort: AbortReason | null;
  readonly reportedCost: Observed<string>;
  readonly artifacts: readonly WorkspaceFile[];
}

const withReason = <S extends string>(status: S, reason: string | null = null): StatusWithReason<S> => ({ status, reason });

function missingUsage(): UsageSnapshot {
  const m = missing('collection_error');
  return {
    completeness: 'missing',
    inputIncludesCache: 'unknown',
    outputIncludesReasoning: 'unknown',
    totals: { input: m, cacheRead: m, cacheWrite: m, output: m, reasoning: m },
    counts: { usageEvents: m, modelRequestsStarted: m, modelRequestsCompleted: m, toolStarts: m },
    reportedCost: { unit: 'nano_aiu', amount: m },
    calls: [],
  };
}

export async function runExperiment(deps: EngineDependencies, input: RunExperimentInput, signal: AbortSignal): Promise<ExperimentRun> {
  const { plan } = input;
  const { clock, repository } = deps;
  const createdAt = clock.nowIso();
  const trials: TrialRecords[] = [];
  let abort: AbortReason | null = null;
  let spent = 0n;

  const manifestWith = (status: ExperimentStatus): ExperimentManifest => ({
    kind: 'agentmeter.manifest',
    schemaVersion: 1,
    experimentId: plan.experimentId,
    origin: input.origin,
    agentmeterVersion: input.agentmeterVersion,
    createdAt,
    updatedAt: clock.nowIso(),
    status,
    environment: input.environment,
  });
  const progressWith = (status: ExperimentStatus): ExperimentProgress => ({
    kind: 'agentmeter.progress',
    schemaVersion: 1,
    experimentId: plan.experimentId,
    updatedAt: clock.nowIso(),
    status,
    plannedTrials: plan.trials.length,
    completedTrialIds: trials.map((t) => t.result.trialId),
    abortReason: abort,
  });
  const persist = async (action: () => Promise<void>): Promise<boolean> => {
    if (repository === undefined) return true;
    try {
      await action();
      return true;
    } catch {
      return false;
    }
  };

  const created = await persist(() =>
    (repository as ResultRepository).createExperiment(
      { manifest: manifestWith('running'), plan, models: input.models, scenarios: input.scenarioSnapshot },
      progressWith('running'),
    ),
  );
  if (!created) abort = 'persistence_error';

  for (const planned of abort === null ? plan.trials : []) {
    if (signal.aborted) {
      abort = 'cancelled';
      break;
    }
    const budget = plan.settings.budget;
    if (budget !== null && spent >= nanoAiuToBigInt(budget.limit)) {
      abort = 'budget_exceeded';
      break;
    }
    const outcome = await runTrial(deps, input, planned, signal);
    trials.push(outcome.records);
    const repo = repository;
    if (
      repo !== undefined &&
      !(await persist(async () => {
        await repo.saveTrial(plan.experimentId, outcome.records, outcome.artifacts);
        await repo.updateProgress(progressWith('running'));
      }))
    ) {
      abort = 'persistence_error';
      break;
    }
    if (budget !== null) {
      if (isObserved(outcome.reportedCost)) spent += nanoAiuToBigInt(outcome.reportedCost.value);
      else if (outcome.abort === null) {
        abort = 'budget_untrackable';
        break;
      }
    }
    if (outcome.abort !== null) {
      abort = outcome.abort;
      break;
    }
  }

  const status: ExperimentStatus = abort === null ? 'completed' : trials.length > 0 ? 'incomplete' : 'aborted';
  const manifest = manifestWith(status);
  if (created && repository !== undefined) {
    const finished = await persist(async () => {
      await repository.updateProgress(progressWith(status));
      await repository.updateManifest(manifest);
    });
    if (!finished && abort === null) abort = 'persistence_error';
  }
  return {
    records: { manifest, plan, models: input.models, scenarios: input.scenarioSnapshot, trials },
    summary: { planned: plan.trials.length, attempted: trials.length, notStarted: plan.trials.length - trials.length, abortReason: abort },
  };
}

async function runTrial(deps: EngineDependencies, input: RunExperimentInput, planned: PlannedTrial, signal: AbortSignal): Promise<TrialOutcome> {
  const { clock } = deps;
  const { plan } = input;
  const configuration = plan.configurations.find((c) => c.configurationId === planned.configurationId);
  const scenario = input.scenarios.get(planned.scenarioId);
  if (configuration === undefined || scenario === undefined) throw new Error('plan references an unknown configuration or scenario');

  const startedAt = clock.nowIso();
  const t0 = clock.monotonicMs();
  const span = () => {
    const start = clock.monotonicMs();
    return () => observed(Math.max(0, Math.round(clock.monotonicMs() - start)));
  };
  const durations: Record<'workspace' | 'initialization' | 'agent' | 'api' | 'usage' | 'evaluation' | 'cleanup', Observed<number>> = {
    workspace: missing('not_collected'),
    initialization: missing('not_collected'),
    agent: missing('not_collected'),
    api: missing('unsupported'),
    usage: missing('not_collected'),
    evaluation: missing('not_collected'),
    cleanup: missing('not_collected'),
  };

  let execution: StatusWithReason<ExecutionStatus> = withReason('error', 'not started');
  let evaluationStatus: StatusWithReason<EvaluationStatus> = withReason('not_evaluated');
  let eligibility: StatusWithReason<EligibilityStatus> = withReason('eligible');
  let outcome: ExecutionOutcome | null = null;
  let usage: UsageSnapshot = missingUsage();
  let evaluation: EvaluationRecord | undefined;
  let abort: AbortReason | null = null;
  let recorder: EventRecorder | null = null;
  let artifacts: readonly WorkspaceFile[] = [];
  let artifactRefs: ArtifactRef[] = [];

  let endWorkspace = span();
  const workspace = await deps.workspaces.create(scenario.fixture, signal).catch(() => null);
  durations.workspace = endWorkspace();
  if (workspace === null) {
    return finish(withReason('error', 'workspace creation failed'), 'infrastructure_error');
  }

  try {
    const endInit = span();
    let session;
    try {
      session = await deps.adapter.createSession(
        { experimentId: plan.experimentId, trialId: planned.trialId, modelId: configuration.modelId, mode: 'coding', effort: configuration.effort, workspace, timeoutMs: plan.settings.timeoutSeconds * 1000 },
        signal,
      );
    } catch (error: unknown) {
      durations.initialization = endInit();
      const config = error instanceof AgentAdapterError;
      execution = withReason('error', config ? `session rejected: ${error.code}` : 'session creation failed');
      abort = config ? 'configuration_error' : 'infrastructure_error';
      eligibility = withReason('excluded', 'session not created');
      return await cleanupAndFinish();
    }
    durations.initialization = endInit();

    recorder = new EventRecorder({ experimentId: plan.experimentId, trialId: planned.trialId, sessionId: session.sessionId, adapter: deps.adapter.id });
    const activeRecorder = recorder;
    const unsubscribe = session.onEvent((event) => activeRecorder.record(event, clock.nowIso()));

    const endAgent = span();
    try {
      outcome = await session.execute(
        {
          prompt: scenario.prompt,
          workspacePolicy: { allowedPaths: scenario.definition.allowedPaths, readablePaths: scenario.readablePaths },
          ...(scenario.agentContext === undefined ? {} : { agentContext: scenario.agentContext }),
        },
        signal,
      );
      execution = withReason(outcome.status, outcome.reason);
    } catch {
      execution = withReason('error', 'agent execution failed');
    }
    durations.agent = endAgent();

    const endUsage = span();
    usage = await session.getUsage().catch(() => missingUsage());
    durations.usage = endUsage();
    unsubscribe();

    const stop = await session.dispose().catch(() => ({ stopped: false, errors: ['dispose threw'] }));
    if (!stop.stopped) {
      abort = 'session_stop_unverified';
      eligibility = withReason('excluded', 'session stop could not be verified');
      return await cleanupAndFinish();
    }

    const requested = configuration.modelId;
    const observedModels = outcome?.observedModels ?? [];
    const match = determineModelMatch(requested, observedModels);
    if (match === 'mismatch') {
      eligibility = withReason('excluded', 'model mismatch');
      abort = 'model_mismatch';
      return await cleanupAndFinish();
    }
    if (match === 'unverified') {
      // A completed run without any observed model cannot be trusted: abort (fail closed).
      // A timeout / error before any model response is kept as an attempt but is not
      // comparable as a fixed-model result; the experiment continues.
      eligibility = withReason('unverified', execution.status === 'completed' ? 'model not observed' : `model not observed (${execution.status})`);
      if (execution.status === 'completed') {
        abort = 'model_unverified';
        return await cleanupAndFinish();
      }
    }
    if (plan.settings.requireUsage && usage.completeness === 'missing' && eligibility.status === 'eligible') {
      eligibility = withReason('unverified', 'required usage missing');
    }
    if (execution.status === 'cancelled') {
      eligibility = withReason('excluded', 'cancelled');
      abort = 'cancelled';
      return await cleanupAndFinish();
    }
    if (execution.status !== 'completed') return await cleanupAndFinish();

    // Candidate inspection only after the session is verified stopped.
    const exported = await deps.workspaces.export(workspace, signal).catch(() => null);
    if (exported === null) {
      evaluationStatus = withReason('error', 'workspace export failed');
      return await cleanupAndFinish();
    }
    const inspection = deps.transfer.inspect(scenario.fixture, exported, scenario.definition.allowedPaths);
    if (inspection.issues.length > 0 || inspection.unauthorized.length > 0) {
      execution = withReason('policy_violation', inspection.issues.length > 0 ? `invalid transfer: ${inspection.issues.join(', ')}` : `unauthorized changes: ${inspection.unauthorized.length}`);
      return await cleanupAndFinish();
    }

    artifacts = inspection.candidate;
    artifactRefs = inspection.candidateDigests.map((d) => ({ path: `artifacts/${d.path}`, sha256: d.sha256, sizeBytes: d.sizeBytes }));
    const endEvaluation = span();
    const verdict = await deps.evaluator.evaluate(
      { scenarioId: scenario.definition.scenarioId, candidate: inspection.candidate, trustedTests: scenario.evaluationTests, expectedTests: scenario.expectedTests, deadlineMs: scenario.evaluationTimeoutSeconds * 1000, mutation: scenario.mutation },
      signal,
    );
    durations.evaluation = endEvaluation();
    evaluationStatus = withReason(verdict.status, verdict.reason);
    evaluation = {
      kind: 'agentmeter.evaluation',
      schemaVersion: 1,
      experimentId: plan.experimentId,
      trialId: planned.trialId,
      origin: input.origin,
      status: verdict.status,
      reason: verdict.reason,
      judgedBy: 'host',
      evaluatorProtocolVersion: 1,
      evaluatedAt: clock.nowIso(),
      tests: { total: observed(verdict.total), passed: observed(verdict.passed), failed: observed(verdict.failed) },
      durationMs: observed(verdict.durationMs),
    };
    if (!verdict.stopped) abort = 'evaluator_stop_unverified';
    return await cleanupAndFinish();
  } catch {
    execution = withReason('error', 'unexpected engine error');
    abort = 'infrastructure_error';
    return await cleanupAndFinish();
  }

  async function cleanupAndFinish(): Promise<TrialOutcome> {
    endWorkspace = span();
    const stop = await deps.workspaces.destroy(workspace as NonNullable<typeof workspace>).catch(() => ({ stopped: false, errors: ['destroy threw'] }));
    durations.cleanup = endWorkspace();
    if (!stop.stopped && abort === null) abort = 'workspace_cleanup_failed';
    return finish(execution, abort);
  }

  function finish(finalExecution: StatusWithReason<ExecutionStatus>, finalAbort: AbortReason | null): TrialOutcome {
    const completedAt = clock.nowIso();
    const total = observed(Math.max(0, Math.round(clock.monotonicMs() - t0)));
    const result: TrialResult = {
      kind: 'agentmeter.trial-result',
      schemaVersion: 1,
      experimentId: plan.experimentId,
      trialId: planned.trialId,
      configurationId: planned.configurationId,
      scenarioId: planned.scenarioId,
      origin: input.origin,
      execution: finalExecution,
      evaluation: evaluationStatus,
      eligibility,
      model: {
        requested: configuration?.modelId ?? '',
        observed: [...new Set(outcome?.observedModels ?? [])],
        match: determineModelMatch(configuration?.modelId ?? '', outcome?.observedModels ?? []),
      },
      effort: { requested: configuration?.effort ?? null, ...(outcome?.effort ?? { applied: null, observed: null, status: 'unverified' as const }) },
      timing: { startedAt, completedAt, durationsMs: { ...durations, total } },
      artifacts: artifactRefs,
    };
    const usageRecord: UsageRecord = {
      kind: 'agentmeter.usage',
      schemaVersion: 1,
      experimentId: plan.experimentId,
      trialId: planned.trialId,
      origin: input.origin,
      ...usage,
    };
    return {
      records: { result, usage: usageRecord, evaluation, events: recorder?.events ?? [] },
      abort: finalAbort,
      reportedCost: usage.reportedCost.amount,
      artifacts,
    };
  }
}
