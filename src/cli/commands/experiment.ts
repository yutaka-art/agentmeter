import { readdir } from 'node:fs/promises';
import { platform, arch } from 'node:process';
import { runExperiment } from '../../application/use-cases/run-experiment.js';
import type { AbortReason, ExperimentRun, ScenarioRuntime } from '../../application/use-cases/run-experiment.js';
import { createPlan, PlanError } from '../../domain/benchmark/planner.js';
import type { ExecutionStrategy } from '../../domain/benchmark/plan.js';
import { EXECUTION_STRATEGIES } from '../../domain/benchmark/plan.js';
import { analyzeCost } from '../../domain/cost/cost-analyzer.js';
import { isNanoAiu } from '../../domain/cost/nano-aiu.js';
import type { ModelInfo, ModelSnapshot } from '../../domain/models/model-snapshot.js';
import type { ScenarioSnapshot } from '../../domain/catalog/scenario.js';
import { displayStatus, summarizeExperiment } from '../../domain/stats/statistics.js';
import { snapshotRefs } from '../../infrastructure/storage/document-io.js';
import { HostCandidateTransfer } from '../../infrastructure/workspace/candidate-transfer.js';
import { InMemoryWorkspaceProvider } from '../../infrastructure/workspace/in-memory-workspace.js';
import { loadScenario } from '../../infrastructure/workspace/scenario-loader.js';
import type { AgentAdapter } from '../../ports/agent-adapter/agent-adapter.js';
import { VERSION } from '../../version.js';
import type { CliContext } from '../context.js';
import { UsageError } from '../context.js';
import { ExitCode } from '../exit-codes.js';
import { emitJson, progress } from '../output.js';
import { createCopilotAdapter, createEvaluator, createGuard, createMockAdapter, openRepository } from '../wiring.js';
import { int, outputOptions, parseCommand, str } from './common.js';
import { renderSummaryText } from './offline.js';
import { scenarioMatrix } from '../../infrastructure/reporting/view-model.js';
import { table } from '../output.js';

const RUN_OPTIONS = {
  benchmark: { type: 'string' },
  model: { type: 'string', multiple: true },
  trials: { type: 'string' },
  adapter: { type: 'string' },
  strategy: { type: 'string' },
  seed: { type: 'string' },
  timeout: { type: 'string' },
  'evaluation-timeout': { type: 'string' },
  budget: { type: 'string' },
  'plan-only': { type: 'boolean' },
  'require-usage': { type: 'boolean' },
  'accept-risk': { type: 'boolean' },
} as const;

/** Exit code for a finished run (cli-reference.md exit table). */
export function exitCodeFor(run: ExperimentRun, requireUsage: boolean): number {
  const byAbort: Partial<Record<AbortReason, number>> = {
    cancelled: ExitCode.Interrupted,
    budget_exceeded: ExitCode.BudgetStop,
    budget_untrackable: ExitCode.BudgetStop,
    model_mismatch: ExitCode.Unverified,
    model_unverified: ExitCode.Unverified,
    configuration_error: ExitCode.InvalidConfiguration,
    session_stop_unverified: ExitCode.Infrastructure,
    workspace_cleanup_failed: ExitCode.Infrastructure,
    evaluator_stop_unverified: ExitCode.Infrastructure,
    infrastructure_error: ExitCode.Infrastructure,
    persistence_error: ExitCode.Infrastructure,
  };
  if (run.summary.abortReason !== null) return byAbort[run.summary.abortReason] ?? ExitCode.Infrastructure;
  const results = run.records.trials.map((t) => t.result);
  if (requireUsage && run.records.trials.some((t) => t.usage?.completeness === 'missing')) return ExitCode.Unverified;
  if (results.some((r) => r.eligibility.status !== 'eligible')) return ExitCode.Unverified;
  return results.every((r) => displayStatus(r) === 'PASSED') ? ExitCode.Success : ExitCode.BenchmarkFailure;
}

function parseBudget(raw: string | undefined): { unit: 'nano_aiu'; limit: string } | null {
  if (raw === undefined) return null;
  const match = /^nano_aiu:([0-9]+)$/.exec(raw);
  if (match === null || !isNanoAiu(match[1])) throw new UsageError('--budget must look like nano_aiu:<non-negative integer>');
  return { unit: 'nano_aiu', limit: match[1] };
}

async function scenarioRuntime(ctx: CliContext, id: string): Promise<ScenarioRuntime> {
  const ids = (await readdir(ctx.paths.benchmarks)).filter((n) => /^B[0-9]{2}$/.test(n));
  if (!ids.includes(id)) throw new UsageError(`unknown benchmark '${id}' (available: ${ids.join(', ')})`);
  const s = await loadScenario(ctx.paths.benchmarks, id);
  return { definition: s.definition, prompt: s.prompt, fixture: s.fixture, evaluationTests: s.evaluationTests, expectedTests: s.expectedTests, evaluationTimeoutSeconds: s.evaluationTimeoutSeconds, readablePaths: s.readablePaths, mutation: s.mutation, agentContext: s.agentContext };
}

/** `run` (one model) and `compare` (two or more models). */
export async function experimentCommand(kind: 'run' | 'compare', args: readonly string[], ctx: CliContext): Promise<number> {
  const values = parseCommand(args, RUN_OPTIONS);
  const out = outputOptions(values);
  const adapterId = str(values, 'adapter') ?? 'copilot';
  if (adapterId !== 'copilot' && adapterId !== 'mock') throw new UsageError('--adapter must be copilot or mock');
  const models = (values.model as string[] | undefined) ?? [];
  if (kind === 'run' && models.length !== 1) throw new UsageError('run requires exactly one --model');
  if (kind === 'compare' && models.length < 2) throw new UsageError('compare requires at least two --model options');
  const benchmarkArg = str(values, 'benchmark');
  if (benchmarkArg === undefined) throw new UsageError('--benchmark is required (see: agentmeter benchmarks)');
  const allIds = (await readdir(ctx.paths.benchmarks)).filter((n) => /^B[0-9]{2}$/.test(n)).sort();
  const benchmarks = benchmarkArg === 'all' ? allIds : benchmarkArg.split(',').map((b) => b.trim());
  if (benchmarks.length === 0 || new Set(benchmarks).size !== benchmarks.length) throw new UsageError('--benchmark must list distinct benchmark ids, or be "all"');
  const planOnly = values['plan-only'] === true;
  if (adapterId === 'copilot' && !planOnly && values['accept-risk'] !== true) {
    throw new UsageError('live runs consume Copilot quota and run a coding agent; pass --accept-risk on the command line for this run');
  }
  const strategy = (str(values, 'strategy') ?? 'balanced') as ExecutionStrategy;
  if (!EXECUTION_STRATEGIES.includes(strategy)) throw new UsageError(`--strategy must be one of ${EXECUTION_STRATEGIES.join(', ')}`);
  const seed = str(values, 'seed') === undefined ? (strategy === 'balanced' || strategy === 'random' ? Math.floor(Math.random() * 2 ** 31) : null) : int(values, 'seed', 0, 0, 4294967295);
  const trials = int(values, 'trials', kind === 'compare' ? 3 : 1, 1, 20);
  const requireUsage = values['require-usage'] === true;
  const loaded = await Promise.all(benchmarks.map((b) => scenarioRuntime(ctx, b)));
  // Defaults come from the scenario definitions so the plan records what the engine really uses;
  // with several benchmarks the agent timeout is the largest one (the same limit for every model).
  const timeoutSeconds = int(values, 'timeout', Math.max(...loaded.map((s) => s.definition.timeoutSeconds)), 1, 3600);
  const evalOverride = str(values, 'evaluation-timeout') === undefined ? null : int(values, 'evaluation-timeout', 60, 1, 3600);
  const runtimes: ScenarioRuntime[] = loaded.map((s) => ({ ...s, evaluationTimeoutSeconds: evalOverride ?? s.evaluationTimeoutSeconds }));
  const evaluationTimeoutSeconds = Math.max(...runtimes.map((r) => r.evaluationTimeoutSeconds));
  const slug = benchmarks.length === 1 ? (benchmarks[0] as string).toLowerCase() : benchmarkArg === 'all' ? 'all' : 'multi';
  const budget = parseBudget(str(values, 'budget'));

  const guard = createGuard();
  const workspaces = new InMemoryWorkspaceProvider();
  let adapter: AgentAdapter;
  let clearToken = (): void => undefined;
  if (adapterId === 'mock') adapter = createMockAdapter();
  else {
    const created = await createCopilotAdapter(ctx, guard, workspaces);
    adapter = created.adapter;
    clearToken = created.clearToken;
  }
  try {
    await adapter.initialize(ctx.signal);
    progress(ctx.io, out, `discovering models (${adapterId})…`);
    const available: readonly ModelInfo[] = await adapter.listModels(ctx.signal);
    const now = ctx.now();
    const origin = adapterId === 'mock' ? 'mock' : 'live';
    const experimentId = `exp-${now.replace(/[-:.TZ]/g, '').slice(0, 14)}-${slug}-${Math.random().toString(16).slice(2, 8)}`;
    const modelSnapshot: ModelSnapshot = { kind: 'agentmeter.model-snapshot', schemaVersion: 1, experimentId, capturedAt: now, origin, models: available };
    const scenarioSnapshot: ScenarioSnapshot = { kind: 'agentmeter.scenario-snapshot', schemaVersion: 1, experimentId, capturedAt: now, origin, scenarios: runtimes.map((r) => r.definition) };
    let plan;
    try {
      plan = createPlan({
        experimentId,
        createdAt: now,
        models: available,
        configurations: models.map((modelId) => ({ modelId, effort: null })),
        scenarioIds: benchmarks,
        trials,
        strategy,
        seed,
        settings: { timeoutSeconds, evaluationTimeoutSeconds, cacheStrategy: 'natural', requireUsage, budget },
        snapshots: snapshotRefs(modelSnapshot, scenarioSnapshot),
      });
    } catch (error: unknown) {
      if (error instanceof PlanError) throw new UsageError(`${error.code}: ${error.message}`);
      throw error;
    }
    if (planOnly) {
      if (out.format === 'json') emitJson(ctx.io, plan);
      else ctx.io.stdout(`${plan.trials.length} trials, strategy ${plan.executionStrategy}, seed ${String(plan.seed)}:\n${plan.trials.map((t) => `  ${t.trialId} round ${t.round} ${plan.configurations.find((c) => c.configurationId === t.configurationId)?.modelId ?? ''}`).join('\n')}\nNo inference was performed (--plan-only).\n`);
      return ExitCode.Success;
    }
    const evaluator = await createEvaluator(ctx, guard);
    const repository = await openRepository(ctx, str(values, 'results-dir'));
    progress(ctx.io, out, `running ${plan.trials.length} trial(s) as ${experimentId}…`);
    const run = await runExperiment(
      { adapter, workspaces, transfer: new HostCandidateTransfer(), evaluator, clock: { nowIso: ctx.now, monotonicMs: () => performance.now() }, repository },
      {
        plan,
        origin,
        agentmeterVersion: VERSION,
        environment: { platform, arch, nodeVersion: process.version, adapter: adapterId, sdkVersion: adapterId === 'copilot' ? '2.0.1' : null },
        models: modelSnapshot,
        scenarioSnapshot,
        scenarios: new Map(runtimes.map((r) => [r.definition.scenarioId, r])),
      },
      ctx.signal,
    );
    const generatedAt = ctx.now();
    const cost = analyzeCost(run.records, generatedAt);
    const summary = summarizeExperiment(run.records, generatedAt, cost);
    if (run.summary.abortReason !== 'persistence_error') {
      await repository.writeCostAnalysis(cost).catch(() => undefined);
      await repository.writeSummary(summary).catch(() => undefined);
    }
    if (out.format === 'json') emitJson(ctx.io, { run: run.summary, summary });
    else {
      ctx.io.stdout(renderSummaryText(summary));
      if (plan.scenarioIds.length > 1) {
        const cells = scenarioMatrix(run.records, cost);
        ctx.io.stdout(`
By benchmark:
${table(['BENCHMARK', 'MODEL', 'PASSED', 'MEDIAN_AGENT_S', 'COST_AIU'], cells.map((c) => [c.scenarioId, c.modelId, `${c.passed}/${c.eligible}`, c.medianAgentSeconds === null ? '-' : String(c.medianAgentSeconds), c.totalCost?.aiu ?? '-']))}`);
      }
      if (run.summary.abortReason !== null) ctx.io.stdout(`Stopped early: ${run.summary.abortReason} (${run.summary.notStarted} trial(s) not started).\n`);
    }
    return exitCodeFor(run, requireUsage);
  } finally {
    clearToken();
    await adapter.dispose().catch(() => undefined);
  }
}
