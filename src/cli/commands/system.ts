import { spawnSync } from 'node:child_process';
import { isAutoRoutedModel } from '../../domain/benchmark/planner.js';
import type { ModelInfo } from '../../domain/models/model-snapshot.js';
import { mapUsageMetrics } from '../../infrastructure/copilot/sdk-mapping.js';
import { InMemoryWorkspaceProvider } from '../../infrastructure/workspace/in-memory-workspace.js';
import { MANAGED_LABEL } from '../../infrastructure/sandbox/container-policy.js';
import type { AgentAdapter, DiagnosticCheck } from '../../ports/agent-adapter/agent-adapter.js';
import type { CliContext } from '../context.js';
import { UsageError } from '../context.js';
import { ExitCode } from '../exit-codes.js';
import { emitJson, table } from '../output.js';
import { AGENT_WORKER_TAG, EVALUATOR_TAG, NODE_IMAGE, createCopilotAdapter, createGuard, createMockAdapter, dockerAvailable, localImageId } from '../wiring.js';
import { outputOptions, parseCommand, str } from './common.js';

function adapterOf(values: Record<string, unknown>): 'copilot' | 'mock' {
  const id = str(values, 'adapter') ?? 'copilot';
  if (id !== 'copilot' && id !== 'mock') throw new UsageError('--adapter must be copilot or mock');
  return id;
}

/** `models [--vendor X] [--model ID] [--pricing]` — discovery only (no inference). */
export async function modelsCommand(args: readonly string[], ctx: CliContext): Promise<number> {
  const values = parseCommand(args, { adapter: { type: 'string' }, vendor: { type: 'string' }, model: { type: 'string' }, pricing: { type: 'boolean' } });
  const out = outputOptions(values);
  const adapterId = adapterOf(values);
  let adapter: AgentAdapter;
  let clear = (): void => undefined;
  if (adapterId === 'mock') adapter = createMockAdapter();
  else {
    const created = await createCopilotAdapter(ctx, createGuard(), new InMemoryWorkspaceProvider());
    adapter = created.adapter;
    clear = created.clearToken;
  }
  try {
    await adapter.initialize(ctx.signal);
    let models: readonly ModelInfo[] = await adapter.listModels(ctx.signal);
    const vendor = str(values, 'vendor');
    const model = str(values, 'model');
    if (vendor !== undefined) models = models.filter((m) => m.vendor?.toLowerCase() === vendor.toLowerCase());
    if (model !== undefined) models = models.filter((m) => m.modelId === model);
    const rows = models.map((m) => ({ ...m, fixedModel: !isAutoRoutedModel(m.modelId) }));
    if (out.format === 'json') emitJson(ctx.io, { adapter: adapterId, models: rows });
    else if (values.pricing === true) {
      const price = (m: ModelInfo, k: 'input' | 'cacheRead' | 'cacheWrite' | 'output') => m.pricing?.standard?.[k] ?? '-';
      ctx.io.stdout(
        table(
          ['MODEL', 'VENDOR', 'UNIT', 'PER_TOKENS', 'INPUT', 'CACHE_READ', 'CACHE_WRITE', 'OUTPUT', 'MULTIPLIER'],
          rows.map((m) => [m.modelId, m.vendor ?? '-', m.pricing?.unit ?? '-', m.pricing?.batchSize === null || m.pricing?.batchSize === undefined ? '-' : String(m.pricing.batchSize), price(m, 'input'), price(m, 'cacheRead'), price(m, 'cacheWrite'), price(m, 'output'), m.pricing?.multiplier ?? '-']),
        ),
      );
      ctx.io.stdout('Prices are the model catalog values at discovery time (experimental SDK data), per PER_TOKENS tokens in UNIT. Not converted to money.\n');
    } else ctx.io.stdout(table(['MODEL', 'NAME', 'VENDOR', 'PROVIDER', 'FIXED'], rows.map((m) => [m.modelId, m.displayName ?? '-', m.vendor ?? '-', m.provider ?? '-', m.fixedModel ? 'yes' : 'no (auto routing)'])));
    return models.length === 0 && model !== undefined ? ExitCode.InvalidConfiguration : ExitCode.Success;
  } finally {
    clear();
    await adapter.dispose().catch(() => undefined);
  }
}

/** `smoke --model ID --accept-risk` — one tool-less prompt. */
export async function smokeCommand(args: readonly string[], ctx: CliContext): Promise<number> {
  const values = parseCommand(args, { adapter: { type: 'string' }, model: { type: 'string' }, 'accept-risk': { type: 'boolean' } });
  const out = outputOptions(values);
  const adapterId = adapterOf(values);
  const model = str(values, 'model');
  if (model === undefined) throw new UsageError('--model is required');
  if (isAutoRoutedModel(model)) throw new UsageError(`'${model}' is automatic routing, not a fixed model`);
  if (adapterId === 'copilot' && values['accept-risk'] !== true) throw new UsageError('smoke consumes Copilot quota; pass --accept-risk on the command line');
  if (adapterId === 'mock') {
    const adapter = createMockAdapter();
    await adapter.initialize(ctx.signal);
    const session = await adapter.createSession({ experimentId: 'smoke', trialId: 'trial-001', modelId: model, mode: 'chat', effort: null, workspace: null, timeoutMs: 60_000 }, ctx.signal);
    const outcome = await session.execute({ prompt: 'Reply with exactly OK and nothing else.' }, ctx.signal);
    await session.dispose();
    const result = { adapter: 'mock', model, status: outcome.status, observedModels: outcome.observedModels };
    if (out.format === 'json') emitJson(ctx.io, result);
    else ctx.io.stdout(`mock smoke ${model}: ${outcome.status}, observed ${outcome.observedModels.join(', ') || '-'}\n`);
    return outcome.status === 'completed' && outcome.observedModels.every((m) => m === model) ? ExitCode.Success : ExitCode.BenchmarkFailure;
  }
  const { adapter, clearToken } = await createCopilotAdapter(ctx, createGuard(), new InMemoryWorkspaceProvider());
  try {
    await adapter.initialize(ctx.signal);
    const run = await adapter.runWorker({ mode: 'live-check', smokeModel: model }, true, 240_000, ctx.signal);
    const live = (run.facts?.live ?? {}) as { auth?: { isAuthenticated?: boolean }; smoke?: Record<string, unknown> };
    const smoke = live.smoke ?? null;
    const metrics = smoke?.metrics === undefined ? null : mapUsageMetrics(smoke.metrics);
    const result = {
      adapter: 'copilot',
      model,
      authenticated: live.auth?.isAuthenticated === true,
      responseMatched: smoke?.responseMatched === true,
      observedModels: Array.isArray(smoke?.observedModels) ? smoke.observedModels : [],
      toolStarts: smoke?.toolStarts ?? null,
      durationMs: smoke?.durationMs ?? null,
      usage: metrics,
      stopped: run.stop.stopped,
      proxyDenied: run.proxyDecisions.filter((d) => d.decision === 'deny').map((d) => d.host),
    };
    if (out.format === 'json') emitJson(ctx.io, result);
    else ctx.io.stdout(`smoke ${model}: authenticated=${String(result.authenticated)} responseMatched=${String(result.responseMatched)} observed=${(result.observedModels as string[]).join(',') || '-'} cost=${metrics?.reportedCost.amount.value ?? '-'} nano_aiu stopped=${String(run.stop.stopped)}\nRevoke the PAT when you no longer need it.\n`);
    if (!run.stop.stopped || !result.authenticated) return ExitCode.Infrastructure;
    const observed = result.observedModels as string[];
    if (observed.length === 0 || observed.some((m) => m !== model)) return ExitCode.Unverified;
    return result.responseMatched ? ExitCode.Success : ExitCode.BenchmarkFailure;
  } finally {
    clearToken();
  }
}

/** `doctor` — runtime, Docker, images, orphans and adapter diagnostics. Never runs candidate code. */
export async function doctorCommand(args: readonly string[], ctx: CliContext): Promise<number> {
  const values = parseCommand(args, { adapter: { type: 'string' } });
  const out = outputOptions(values);
  const adapterId = adapterOf(values);
  const checks: DiagnosticCheck[] = [];
  const major = Number(process.versions.node.split('.')[0]);
  checks.push({ area: 'runtime', name: 'Node.js', status: major === 22 || major === 24 ? 'pass' : 'fail', detail: `v${process.versions.node} (supported: 22, 24)` });
  const docker = dockerAvailable();
  checks.push({ area: 'isolation', name: 'Docker engine', status: docker ? 'pass' : 'fail', detail: docker ? 'reachable' : 'not reachable: live coding and evaluation are disabled (fail closed)' });
  if (docker) {
    checks.push({ area: 'isolation', name: 'egress proxy base image', status: localImageId(NODE_IMAGE) === null ? 'fail' : 'pass', detail: 'digest-pinned node image (never pulled automatically)' });
    checks.push({ area: 'evaluator', name: 'Evaluator image', status: localImageId(EVALUATOR_TAG) === null ? 'fail' : 'pass', detail: `${EVALUATOR_TAG} (npm run build:evaluator)` });
    checks.push({ area: 'isolation', name: 'Agent Worker image', status: localImageId(AGENT_WORKER_TAG) === null ? 'fail' : 'pass', detail: `${AGENT_WORKER_TAG} (npm run build:agent-worker)` });
    const orphans = spawnSync('docker', ['ps', '--all', '--quiet', '--filter', `label=${MANAGED_LABEL}`], { encoding: 'utf8', windowsHide: true });
    const networks = spawnSync('docker', ['network', 'ls', '--quiet', '--filter', `label=${MANAGED_LABEL}`], { encoding: 'utf8', windowsHide: true });
    const count = (orphans.stdout.trim().split(/\s+/).filter(Boolean).length) + (networks.stdout.trim().split(/\s+/).filter(Boolean).length);
    checks.push({ area: 'isolation', name: 'leftover AgentMeter containers / networks', status: orphans.status === 0 && count === 0 ? 'pass' : 'fail', detail: `${count} found` });
  }
  if (adapterId === 'mock') checks.push(...(await createMockAdapter().diagnose(ctx.signal)).checks);
  else if (docker && localImageId(AGENT_WORKER_TAG) !== null && localImageId(NODE_IMAGE) !== null) {
    const { adapter } = await createCopilotAdapter({ ...ctx, readSecret: ctx.readSecret ?? (() => Promise.resolve(null)) }, createGuard(), new InMemoryWorkspaceProvider());
    checks.push(...(await adapter.diagnose(ctx.signal)).checks);
  }
  const failed = checks.some((c) => c.status === 'fail');
  if (out.format === 'json') emitJson(ctx.io, { adapter: adapterId, ok: !failed, checks });
  else ctx.io.stdout(table(['AREA', 'CHECK', 'STATUS', 'DETAIL'], checks.map((c) => [c.area, c.name, c.status, c.detail])));
  return failed ? ExitCode.Infrastructure : ExitCode.Success;
}
