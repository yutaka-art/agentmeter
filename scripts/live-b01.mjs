// AgentMeter live B01 run (STEP 05-06c). Owner-run only, with explicit consent per run.
//
//   npm run build && npm run build:agent-worker
//   node scripts/live-b01.mjs --accept-risk [--model <id>]
//
// One fixed model, one B01 trial, through the full Execution Guard: Agent Worker on an internal
// network behind the egress allowlist proxy, workspace-only read/write permissions, shell / MCP /
// URL denied, export validated on the host, independent evaluation in a network-less evaluator.
// The PAT is typed into a hidden prompt, kept in this process only and passed via stdin.
// Results are saved under agentmeter-results/<experiment-id>/ (git-ignored) and printed. Revoke the PAT afterwards.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const root = resolve(import.meta.dirname, '..');
const dist = (p) => new URL(`file:///${resolve(root, 'dist', p).replaceAll('\\', '/')}`).href;
const { DockerCliRunner } = await import(dist('infrastructure/sandbox/command-runner.js'));
const { DockerExecutionGuard } = await import(dist('infrastructure/sandbox/docker-execution-guard.js'));
const { EgressGateway, loadProxySource } = await import(dist('infrastructure/sandbox/egress-gateway.js'));
const { CopilotAgentAdapter } = await import(dist('infrastructure/copilot/copilot-adapter.js'));
const { InMemoryWorkspaceProvider } = await import(dist('infrastructure/workspace/in-memory-workspace.js'));
const { HostCandidateTransfer } = await import(dist('infrastructure/workspace/candidate-transfer.js'));
const { loadScenario } = await import(dist('infrastructure/workspace/scenario-loader.js'));
const { ContainerEvaluator } = await import(dist('infrastructure/evaluation/container-evaluator.js'));
const { loadHarnessSources } = await import(dist('infrastructure/evaluation/evaluator-runner.js'));
const { createPlan } = await import(dist('domain/benchmark/planner.js'));
const { runExperiment } = await import(dist('application/use-cases/run-experiment.js'));
const { checkExperimentConsistency } = await import(dist('domain/benchmark/consistency.js'));
const { redactSecrets } = await import(dist('infrastructure/telemetry/redact.js'));
const { VERSION } = await import(dist('version.js'));
const { FileResultRepository } = await import(dist('infrastructure/storage/file-result-repository.js'));
const { SchemaValidator, loadSchemaSet } = await import(dist('infrastructure/storage/schema-validator.js'));
const { snapshotRefs } = await import(dist('infrastructure/storage/document-io.js'));

const NODE_IMAGE = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';
const WORKER_TAG = 'agentmeter-agent-worker:0.2.0-dev';

const { values } = parseArgs({ options: { 'accept-risk': { type: 'boolean' }, model: { type: 'string' } }, strict: true });
if (values['accept-risk'] !== true) {
  console.error('This runs a live coding agent (tools: workspace read/write only) and consumes Copilot quota. Re-run with --accept-risk.');
  process.exit(2);
}
if (!process.stdin.isTTY) {
  console.error('Run this in an interactive terminal; the PAT must be typed into the hidden prompt.');
  process.exit(2);
}
const worker = spawnSync('docker', ['image', 'inspect', WORKER_TAG, '--format', '{{.Id}}'], { encoding: 'utf8' });
if (worker.status !== 0) {
  console.error('Agent worker image not found. Run: npm run build:agent-worker');
  process.exit(3);
}

function readHidden(prompt) {
  return new Promise((resolvePromise, reject) => {
    process.stdout.write(prompt);
    const stdin = process.stdin;
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          return reject(new Error('cancelled'));
        }
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          return resolvePromise(value);
        }
        if (ch === '\u0008' || ch === '\u007f') value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

let token = (await readHidden('Fine-grained PAT (input hidden): ')).trim();
if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) {
  console.error('That does not look like a GitHub PAT. Nothing was sent.');
  process.exit(2);
}

const runner = new DockerCliRunner();
const guard = new DockerExecutionGuard({ runner });
const proxySource = await loadProxySource(resolve(root, 'sandbox'));
const workspaces = new InMemoryWorkspaceProvider();
const adapter = new CopilotAgentAdapter({
  guard,
  gatewayFactory: () => new EgressGateway({ runner, image: NODE_IMAGE, proxySource }),
  workerImage: worker.stdout.trim(),
  tokenProvider: () => Promise.resolve(token),
  workspaces,
});
// Capture the agent's final message (untrusted model output) for the diagnostic report only.
const responses = new Map();
const createSession = adapter.createSession.bind(adapter);
adapter.createSession = async (config, signal) => {
  const session = await createSession(config, signal);
  const execute = session.execute.bind(session);
  session.execute = async (request, s) => {
    const outcome = await execute(request, s);
    responses.set(config.trialId, outcome.responseText);
    return outcome;
  };
  return session;
};
const controller = new AbortController();
process.on('SIGINT', () => controller.abort());

let exitCode = 0;
const report = {};
try {
  await adapter.initialize(controller.signal);
  const models = await adapter.listModels(controller.signal);
  const modelId = values.model ?? 'gpt-6.2-sol';
  const scenario = await loadScenario(resolve(root, 'benchmarks'), 'B01');
  const now = () => new Date().toISOString();
  const experimentId = `exp-${now().replace(/[-:.TZ]/g, '').slice(0, 14)}-live-b01`;
  const modelSnapshot = { kind: 'agentmeter.model-snapshot', schemaVersion: 1, experimentId, capturedAt: now(), origin: 'live', models };
  const scenarioSnapshot = { kind: 'agentmeter.scenario-snapshot', schemaVersion: 1, experimentId, capturedAt: now(), origin: 'live', scenarios: [scenario.definition] };
  const plan = createPlan({
    experimentId,
    createdAt: now(),
    models,
    configurations: [{ modelId, effort: null }],
    scenarioIds: ['B01'],
    trials: 1,
    strategy: 'balanced',
    seed: 1,
    settings: { timeoutSeconds: scenario.definition.timeoutSeconds, evaluationTimeoutSeconds: scenario.evaluationTimeoutSeconds, cacheStrategy: 'natural', requireUsage: true, budget: null },
    snapshots: snapshotRefs(modelSnapshot, scenarioSnapshot),
  });
  const clock = { nowIso: now, monotonicMs: () => performance.now() };
  const evaluator = new ContainerEvaluator(guard, await loadHarnessSources(resolve(root, 'sandbox')), NODE_IMAGE);
  const resultsDir = resolve(root, 'agentmeter-results');
  const repository = new FileResultRepository(resultsDir, new SchemaValidator(await loadSchemaSet(resolve(root, 'schemas'))));
  const run = await runExperiment(
    { adapter, workspaces, transfer: new HostCandidateTransfer(), evaluator, clock, repository },
    {
      plan,
      origin: 'live',
      agentmeterVersion: VERSION,
      environment: { platform: process.platform, arch: process.arch, nodeVersion: process.version, adapter: 'copilot', sdkVersion: '2.0.1' },
      models: modelSnapshot,
      scenarioSnapshot,
      scenarios: new Map([['B01', { definition: scenario.definition, prompt: scenario.prompt, fixture: scenario.fixture, evaluationTests: scenario.evaluationTests, expectedTests: scenario.expectedTests, evaluationTimeoutSeconds: scenario.evaluationTimeoutSeconds, readablePaths: scenario.readablePaths }]]),
    },
    controller.signal,
  );
  report.summary = run.summary;
  report.savedTo = `agentmeter-results/${experimentId}`;
  report.reloadIssues = (await repository.load(experimentId)).issues;
  report.consistencyIssues = checkExperimentConsistency(run.records);
  report.trials = run.records.trials.map((t) => ({
    trialId: t.result.trialId,
    model: t.result.model,
    execution: t.result.execution,
    evaluation: t.result.evaluation,
    eligibility: t.result.eligibility,
    tests: t.evaluation?.tests ?? null,
    durationsMs: t.result.timing.durationsMs,
    usage: t.usage ? { completeness: t.usage.completeness, inputIncludesCache: t.usage.inputIncludesCache, totals: t.usage.totals, counts: t.usage.counts, reportedCost: t.usage.reportedCost, calls: t.usage.calls.length } : null,
    events: (t.events ?? []).map((e) => ({ type: e.type, payload: e.payload })),
    responseExcerpt: responses.get(t.result.trialId) ?? null,
  }));
} catch (error) {
  report.error = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  exitCode = 3;
} finally {
  token = '';
  report.remainingManagedContainers = await guard.listManagedContainers().catch(() => ['<unable to list>']);
}

process.stdout.write(`${redactSecrets(JSON.stringify(report, null, 2))}\n`);
process.stdout.write('\nLIVE B01 finished. Please revoke the PAT now.\n');
process.exit(exitCode);
