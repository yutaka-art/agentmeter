import { readdir } from 'node:fs/promises';
import { analyzeCost } from '../../domain/cost/cost-analyzer.js';
import { summarizeExperiment } from '../../domain/stats/statistics.js';
import type { ExperimentSummary } from '../../domain/stats/statistics.js';
import { loadScenario } from '../../infrastructure/workspace/scenario-loader.js';
import { buildViewModel, combineViewModels } from '../../infrastructure/reporting/view-model.js';
import { loadDashboardAssets, renderHtmlReport } from '../../infrastructure/reporting/html-report.js';
import type { CostAnalysis } from '../../domain/cost/cost-analyzer.js';
import type { ExperimentRecords } from '../../domain/benchmark/consistency.js';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import type { CliContext } from '../context.js';
import { UsageError } from '../context.js';
import { ExitCode } from '../exit-codes.js';
import { csv, emitJson, num, pct, progress, table } from '../output.js';
import { openRepository } from '../wiring.js';
import { int, outputOptions, parseCommand, selectExperiment, str } from './common.js';

/** `benchmarks [--id B01] [--category bug-fix]` — offline. */
export async function benchmarksCommand(args: readonly string[], ctx: CliContext): Promise<number> {
  const values = parseCommand(args, { id: { type: 'string' }, category: { type: 'string' } });
  const out = outputOptions(values);
  const ids = (await readdir(ctx.paths.benchmarks)).filter((n) => /^B[0-9]{2}$/.test(n)).sort();
  const scenarios = [];
  for (const id of ids) {
    if (str(values, 'id') !== undefined && str(values, 'id') !== id) continue;
    const s = await loadScenario(ctx.paths.benchmarks, id);
    if (str(values, 'category') !== undefined && s.definition.category !== str(values, 'category')) continue;
    scenarios.push({ ...s.definition, title: s.title, expectedTests: s.expectedTests.length, mutants: s.mutation?.mutants.length ?? null, evaluationTimeoutSeconds: s.evaluationTimeoutSeconds });
  }
  if (out.format === 'json') emitJson(ctx.io, { benchmarks: scenarios });
  else ctx.io.stdout(table(['ID', 'CATEGORY', 'TITLE', 'TESTS', 'TIMEOUT'], scenarios.map((s) => [s.scenarioId, s.category, s.title, s.mutants === null ? String(s.expectedTests) : `${s.mutants} mutants`, `${s.timeoutSeconds}s`])));
  return ExitCode.Success;
}

/** `results [--limit N]` — offline, includes incomplete experiments. */
export async function resultsCommand(args: readonly string[], ctx: CliContext): Promise<number> {
  const values = parseCommand(args, { limit: { type: 'string' } });
  const out = outputOptions(values);
  const repo = await openRepository(ctx, str(values, 'results-dir'));
  const { experiments, invalid } = await repo.list();
  const limited = experiments.slice(0, int(values, 'limit', 10, 1, 1000));
  if (out.format === 'json') emitJson(ctx.io, { experiments: limited, invalid });
  else {
    ctx.io.stdout(table(['EXPERIMENT', 'STATUS', 'ORIGIN', 'TRIALS', 'CREATED'], limited.map((e) => [e.experimentId, e.status, e.origin, String(e.trialCount), e.createdAt])));
    if (invalid.length > 0) ctx.io.stderr(`${invalid.length} unreadable result directories: ${invalid.join(', ')}\n`);
  }
  return ExitCode.Success;
}

async function loadAndAnalyze(
  values: Record<string, unknown>,
  ctx: CliContext,
): Promise<{ summary: ExperimentSummary | null; cost: CostAnalysis | null; records: ExperimentRecords | null; issues: readonly { code: string; path: string; message: string }[]; experimentId: string }> {
  const repo = await openRepository(ctx, str(values, 'results-dir'));
  const experimentId = selectExperiment(values, (await repo.list()).experiments);
  const loaded = await repo.load(experimentId);
  if (loaded.issues.length > 0) return { summary: null, cost: null, records: null, issues: loaded.issues, experimentId };
  const generatedAt = ctx.now();
  const cost = analyzeCost(loaded.records, generatedAt);
  const summary = summarizeExperiment(loaded.records, generatedAt, cost);
  await repo.writeCostAnalysis(cost);
  await repo.writeSummary(summary);
  return { summary, cost, records: loaded.records, issues: [], experimentId };
}

export function renderSummaryText(summary: ExperimentSummary): string {
  const head = `Experiment ${summary.experimentId} (${summary.status}, origin ${summary.origin})\n`;
  const rows = summary.configurations.map((c) => [
    c.modelId,
    `${c.counts.attempted}/${c.counts.planned}`,
    String(c.counts.eligible),
    String(c.counts.passed),
    String(c.counts.failed),
    String(c.counts.excluded + c.counts.unverified),
    pct(c.rates.success),
    num(c.distributions.agentMs.median),
    c.cost?.reportedTotal ?? '-',
    c.cost?.costPerSuccess?.quotient ?? '-',
  ]);
  return (
    head +
    table(['MODEL', 'ATTEMPTED', 'ELIGIBLE', 'PASSED', 'FAILED', 'EXCL/UNVER', 'SUCCESS', 'AGENT_MS_MEDIAN', 'COST_NANO_AIU', 'COST_PER_SUCCESS'], rows) +
    'Rates use eligible trials; costs include every attempted trial (failed and excluded). No ranking is implied.\n'
  );
}

/** `analyze --latest | --experiment ID` — offline; writes analysis/cost-analysis.json and summary.json. */
export async function analyzeCommand(args: readonly string[], ctx: CliContext): Promise<number> {
  const values = parseCommand(args, { latest: { type: 'boolean' }, experiment: { type: 'string' } });
  const out = outputOptions(values);
  const { summary, issues, experimentId } = await loadAndAnalyze(values, ctx);
  if (summary === null) {
    if (out.format === 'json') emitJson(ctx.io, { experimentId, issues });
    else ctx.io.stderr(`experiment ${experimentId} failed validation:\n${issues.map((i) => `  ${i.code} ${i.path}: ${i.message}`).join('\n')}\n`);
    return ExitCode.Unverified;
  }
  if (out.format === 'json') emitJson(ctx.io, summary);
  else ctx.io.stdout(renderSummaryText(summary));
  progress(ctx.io, out, `analysis written to ${experimentId}/analysis/`);
  return ExitCode.Success;
}

function openFile(path: string): void {
  // Only on explicit --open. No shell: the path is passed as a single argument.
  const [command, args] = process.platform === 'win32' ? ['explorer.exe', [path]] : process.platform === 'darwin' ? ['open', [path]] : ['xdg-open', [path]];
  spawn(command, args, { detached: true, stdio: 'ignore', shell: false, windowsHide: true }).unref();
}

/** `report --latest|--experiment ID [--report-format html|json|csv] [--shareable] [--open]` — offline. */
/** Labels for scenarios that add agent context (B05 custom instructions, B06 skill), for the report. */
async function scenarioConditions(ctx: CliContext): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const ids = (await readdir(ctx.paths.benchmarks)).filter((n) => /^B[0-9]{2}$/.test(n));
  for (const id of ids) {
    const s = await loadScenario(ctx.paths.benchmarks, id).catch(() => null);
    const c = s?.agentContext;
    if (c === undefined) continue;
    const parts = [c.customInstructions ? 'Custom Instructions' : null, c.skills ? 'Skill' : null].filter((x): x is string => x !== null);
    if (parts.length > 0) out[id] = `+ ${parts.join(' + ')}`;
  }
  return out;
}

/** Combined HTML report over several experiments (`--experiment A --experiment B …` or `--last N`). */
async function combinedReport(values: Record<string, unknown>, ids: readonly string[], format: string, ctx: CliContext): Promise<number> {
  const out = outputOptions(values);
  if (format !== 'html') throw new UsageError('combined reports are HTML only');
  if (values.latest === true || (ids.length > 0 && values.last !== undefined)) throw new UsageError('use either --last N or several --experiment options');
  const repo = await openRepository(ctx, str(values, 'results-dir'));
  const listed = (await repo.list()).experiments;
  const selected = ids.length > 0 ? [...ids] : listed.slice(0, int(values, 'last', 2, 2, 20)).map((e) => e.experimentId).reverse();
  if (selected.length < 2) throw new UsageError('a combined report needs at least two experiments');
  const generatedAt = ctx.now();
  const parts = [];
  for (const id of selected) {
    const loaded = await repo.load(id);
    if (loaded.issues.length > 0) {
      ctx.io.stderr(`experiment ${id} failed validation (${loaded.issues.length} issues); run analyze for details\n`);
      return ExitCode.Unverified;
    }
    const cost = analyzeCost(loaded.records, generatedAt);
    parts.push(buildViewModel(loaded.records, summarizeExperiment(loaded.records, generatedAt, cost), cost, { shareable: values.shareable === true, generatedAt, conditions: await scenarioConditions(ctx) }));
  }
  const html = renderHtmlReport(combineViewModels(parts, generatedAt), await loadDashboardAssets(ctx.paths.templates));
  const target = selected[selected.length - 1] as string;
  await repo.writeReport(target, 'combined-report.html', html);
  const written = join(resolve(ctx.cwd, str(values, 'results-dir') ?? 'agentmeter-results'), target, 'reports', 'combined-report.html');
  if (out.format === 'json') emitJson(ctx.io, { experiments: selected, written: `${target}/reports/combined-report.html`, shareable: values.shareable === true });
  else ctx.io.stdout(`${written}\n`);
  if (values.open === true) openFile(written);
  return ExitCode.Success;
}

export async function reportCommand(args: readonly string[], ctx: CliContext): Promise<number> {
  const values = parseCommand(args, {
    latest: { type: 'boolean' },
    experiment: { type: 'string', multiple: true },
    last: { type: 'string' },
    'report-format': { type: 'string' },
    shareable: { type: 'boolean' },
    open: { type: 'boolean' },
  });
  const out = outputOptions(values);
  const format = str(values, 'report-format') ?? 'html';
  if (!['json', 'csv', 'html'].includes(format)) throw new UsageError('--report-format must be html, json or csv');
  if (values.open === true && format !== 'html') throw new UsageError('--open applies to HTML reports only');
  const ids = (values.experiment as string[] | undefined) ?? [];
  if (ids.length > 1 || values.last !== undefined) return combinedReport(values, ids, format, ctx);
  if (ids.length === 1) values.experiment = ids[0];
  const { summary, cost, records, issues, experimentId } = await loadAndAnalyze(values, ctx);
  if (summary === null) {
    ctx.io.stderr(`experiment ${experimentId} failed validation (${issues.length} issues); run analyze for details\n`);
    return ExitCode.Unverified;
  }
  if (format === 'json') {
    emitJson(ctx.io, summary);
    return ExitCode.Success;
  }
  if (format === 'html') {
    if (cost === null || records === null) throw new UsageError('analysis unavailable');
    const model = buildViewModel(records, summary, cost, { shareable: values.shareable === true, generatedAt: ctx.now(), conditions: await scenarioConditions(ctx) });
    const html = renderHtmlReport(model, await loadDashboardAssets(ctx.paths.templates));
    const repo = await openRepository(ctx, str(values, 'results-dir'));
    await repo.writeReport(experimentId, 'report.html', html);
    const written = join(resolve(ctx.cwd, str(values, 'results-dir') ?? 'agentmeter-results'), experimentId, 'reports', 'report.html');
    if (out.format === 'json') emitJson(ctx.io, { experimentId, written: `${experimentId}/reports/report.html`, shareable: values.shareable === true });
    else ctx.io.stdout(`${written}\n`);
    if (values.open === true) openFile(written);
    return ExitCode.Success;
  }
  const text = csv(
    ['trialId', 'sequence', 'round', 'configurationId', 'modelRequested', 'modelsObserved', 'displayStatus', 'eligibility', 'agentMs', 'reportedCostNanoAiu'],
    summary.runs.map((r) => [r.trialId, r.sequence, r.round, r.configurationId, r.modelRequested, r.modelsObserved.join(' '), r.displayStatus, r.eligibility, r.agentMs, r.reportedCost]),
  );
  const repo = await openRepository(ctx, str(values, 'results-dir'));
  await repo.writeReport(experimentId, 'summary.csv', text);
  if (out.format === 'json') emitJson(ctx.io, { experimentId, written: `${experimentId}/reports/summary.csv` });
  else ctx.io.stdout(text);
  progress(ctx.io, out, `report written to ${experimentId}/reports/summary.csv`);
  return ExitCode.Success;
}
