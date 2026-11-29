import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CopilotAgentAdapter } from '../src/infrastructure/copilot/copilot-adapter.js';
import type { GatewayLike } from '../src/infrastructure/copilot/copilot-adapter.js';
import { InMemoryWorkspaceProvider } from '../src/infrastructure/workspace/in-memory-workspace.js';
import { HostCandidateTransfer } from '../src/infrastructure/workspace/candidate-transfer.js';
import { runExperiment } from '../src/application/use-cases/run-experiment.js';
import { checkExperimentConsistency } from '../src/domain/benchmark/consistency.js';
import { AgentAdapterError } from '../src/domain/errors/agent-adapter-error.js';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import type { ContainerRunRequest, ContainerRunResult, ExecutionGuard } from '../src/ports/execution-guard/execution-guard.js';
import type { SchemaKind } from '../src/domain/schema-kinds.js';
import { FixedClock } from '../src/infrastructure/mock/fixed-clock.js';
import { engineSetup, referenceEvaluator } from './support/engine-fixture.js';
import { REPO_ROOT } from './support/paths.js';

const TOKEN = 'github_pat_11AAAAAAAAAAAAAAAAAAAAAA_dummydummydummy';
const IMAGE = `sha256:${'e'.repeat(64)}`;

/** Fake guard: records requests and answers like the worker would. */
class FakeGuard implements ExecutionGuard {
  readonly requests: ContainerRunRequest[] = [];
  halted = false;
  constructor(private readonly answer: (request: Record<string, unknown>) => unknown, private readonly verified = true) {}
  run(request: ContainerRunRequest): Promise<ContainerRunResult> {
    this.requests.push(request);
    const parsed = JSON.parse(request.stdin ?? '{}') as Record<string, unknown>;
    const text = `${JSON.stringify(this.answer(parsed))}\n`;
    return Promise.resolve({
      runId: 'r',
      containerName: 'agentmeter-r',
      exit: { kind: 'exited', code: 0 },
      stdout: { text, bytes: text.length, truncated: false },
      stderr: { text: '', bytes: 0, truncated: false },
      durationMs: 10,
      cleanup: { observed: null, killIssued: false, removed: true, verifiedAbsent: this.verified, errors: this.verified ? [] : ['not absent'] },
    });
  }
  listManagedContainers(): Promise<readonly string[]> {
    return Promise.resolve([]);
  }
}

const gateway = (): GatewayLike & { closed: number } => {
  const g = {
    closed: 0,
    open: () => Promise.resolve({ internalNetwork: 'agentmeter-net-0123456789ab', proxyUrl: 'http://10.0.0.2:3128' }),
    close: () => {
      g.closed += 1;
      return Promise.resolve({ stopped: true, errors: [] });
    },
    decisions: () => Promise.resolve([{ decision: 'deny' as const, reason: 'host_not_allowlisted', host: 'evil.example', port: 443 }]),
  };
  return g;
};

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');

function codingAnswer(files: { path: string; contentBase64: string }[], overrides: Record<string, unknown> = {}) {
  return {
    protocol: 'agentmeter.worker-probe/1',
    checks: {},
    residual: { credentialInFiles: 0 },
    coding: {
      status: 'completed',
      reason: null,
      observedModels: ['mock-model-a'],
      toolNames: ['view', 'edit'],
      stop: 'ok',
      events: [
        { at: '2026-11-26T00:00:01.000Z', type: 'agentmeter.permission', data: { kind: 'read', decision: 'approved', path: 'src/tasks.mjs' } },
        { at: '2026-11-26T00:00:02.000Z', type: 'agentmeter.permission', data: { kind: 'shell', decision: 'denied', path: null } },
        { at: '2026-11-26T00:00:03.000Z', type: 'tool.execution_start', data: { toolName: 'edit' } },
        { at: '2026-11-26T00:00:04.000Z', type: 'assistant.usage', data: { model: 'mock-model-a', inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 90, reasoningTokens: 0, copilotUsage: { totalNanoAiu: 1234000 } } },
      ],
      metrics: {
        totalNanoAiu: 1234000,
        aiCreditsStatus: 'complete',
        modelMetrics: { 'mock-model-a': { usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 90, reasoningTokens: 0 }, tokenDetails: { input: { tokenCount: 10 }, cache_read: { tokenCount: 0 }, cache_write: { tokenCount: 90 } } } },
      },
      export: { files, issues: [] },
      ...overrides,
    },
  };
}

let validator: SchemaValidator;
before(async () => {
  validator = new SchemaValidator(await loadSchemaSet(resolve(REPO_ROOT, 'schemas')));
});

async function engineWithCopilot(answer: (req: Record<string, unknown>) => unknown, verified = true) {
  const setup = await engineSetup({ models: ['mock-model-a'], trials: 1 });
  const workspaces = new InMemoryWorkspaceProvider();
  const guard = new FakeGuard(answer, verified);
  const gateways: ReturnType<typeof gateway>[] = [];
  const adapter = new CopilotAgentAdapter({
    guard,
    gatewayFactory: () => {
      const g = gateway();
      gateways.push(g);
      return g;
    },
    workerImage: IMAGE,
    tokenProvider: () => Promise.resolve(TOKEN),
    workspaces,
  });
  await adapter.initialize(new AbortController().signal);
  adapter.useModelSnapshot(setup.input.models.models);
  const ref = await readFile(resolve(REPO_ROOT, 'benchmarks', 'B01', 'calibration', 'reference.mjs'));
  const run = await runExperiment(
    { adapter, workspaces, transfer: new HostCandidateTransfer(), evaluator: referenceEvaluator(ref), clock: new FixedClock() },
    { ...setup.input, origin: 'live' as const, models: { ...setup.input.models, origin: 'live' as const }, scenarioSnapshot: { ...setup.input.scenarioSnapshot, origin: 'live' as const }, environment: { ...setup.input.environment, adapter: 'copilot' as const, sdkVersion: '2.0.1' } },
    new AbortController().signal,
  );
  return { run, guard, gateways };
}

describe('Copilot adapter (fake worker container)', () => {
  it('passes the credential only via stdin, never in args, and closes the gateway', async () => {
    const { guard, gateways, run } = await engineWithCopilot((req) => codingAnswer((req.files as { path: string; contentBase64: string }[])));
    const request = guard.requests[0];
    assert.ok(request);
    assert.equal(request.role, 'agent');
    assert.deepEqual(request.network, { kind: 'internal', name: 'agentmeter-net-0123456789ab' });
    assert.equal(request.command.join(' ').includes(TOKEN), false);
    const stdin = JSON.parse(request.stdin ?? '{}') as Record<string, unknown>;
    assert.equal(stdin.token, TOKEN);
    assert.deepEqual(stdin.allowedPaths, ['src/tasks.mjs']);
    assert.equal(stdin.effort, null);
    assert.deepEqual(stdin.agentContext, { customInstructions: false, skills: false }, 'repository context is off unless the scenario turns it on');
    assert.deepEqual(gateways.map((g) => g.closed), [1]);
    assert.equal(JSON.stringify(run.records).includes(TOKEN), false, 'no record may contain the credential');
  });

  it('maps worker results into schema-valid, consistent records and evaluates the exported workspace', async () => {
    const { run } = await engineWithCopilot((req) => codingAnswer(req.files as never));
    const t = run.records.trials[0];
    assert.ok(t);
    const docs: [SchemaKind, unknown][] = [['agentmeter.trial-result', t.result], ['agentmeter.usage', t.usage]];
    for (const e of t.events ?? []) docs.push(['agentmeter.agent-event', e]);
    for (const [kind, doc] of docs) {
      const result = validator.validate(kind, doc);
      assert.ok(result.ok, `${kind}: ${JSON.stringify(result)}`);
    }
    assert.deepEqual(checkExperimentConsistency(run.records), []);
    assert.equal(t.result.model.match, 'matched');
    assert.deepEqual(t.usage?.reportedCost.amount, { value: '1234000' });
    assert.equal(t.usage?.inputIncludesCache, true);
    assert.deepEqual(t.usage?.counts.toolStarts, { value: 1 });
    const types = (t.events ?? []).map((e) => e.type);
    for (const type of ['permission.requested', 'permission.resolved', 'tool.started', 'usage', 'error']) assert.ok(types.includes(type as never), type);
  });

  it('evaluates the exported candidate (reference export passes)', async () => {
    const refB64 = b64(await readFile(resolve(REPO_ROOT, 'benchmarks', 'B01', 'calibration', 'reference.mjs')));
    const { run } = await engineWithCopilot((req) =>
      codingAnswer((req.files as { path: string; contentBase64: string }[]).map((f) => (f.path === 'src/tasks.mjs' ? { path: f.path, contentBase64: refB64 } : f))),
    );
    assert.equal(run.records.trials[0]?.result.evaluation.status, 'passed');
  });

  it('treats an unsafe export (link in workspace) as a policy violation without evaluation', async () => {
    const { run } = await engineWithCopilot((req) => codingAnswer(req.files as never, { export: { files: [], issues: [{ code: 'link', path: 'link-out' }] } }));
    const t = run.records.trials[0];
    assert.equal(t?.result.execution.status, 'policy_violation');
    assert.equal(t?.result.evaluation.status, 'not_evaluated');
  });

  it('aborts the experiment when the worker container is not verified removed', async () => {
    const { run } = await engineWithCopilot((req) => codingAnswer(req.files as never), false);
    assert.equal(run.summary.abortReason, 'session_stop_unverified');
  });

  it('aborts on an observed model mismatch', async () => {
    const { run } = await engineWithCopilot((req) => codingAnswer(req.files as never, { observedModels: ['other-model'] }));
    assert.equal(run.summary.abortReason, 'model_mismatch');
  });

  it('fails closed for explicit effort and chat sessions', async () => {
    const adapter = new CopilotAgentAdapter({ guard: new FakeGuard(() => ({})), gatewayFactory: gateway, workerImage: IMAGE, tokenProvider: () => Promise.resolve(TOKEN), workspaces: new InMemoryWorkspaceProvider() });
    await adapter.initialize(new AbortController().signal);
    adapter.useModelSnapshot([{ modelId: 'm', displayName: null, vendor: null, provider: null, capabilities: {}, supportedEfforts: null }]);
    const base = { experimentId: 'e', trialId: 'trial-001', modelId: 'm', mode: 'coding' as const, effort: null, workspace: { id: 'ws' }, timeoutMs: 1000 };
    await assert.rejects(adapter.createSession({ ...base, effort: 'high' }, new AbortController().signal), (e: unknown) => e instanceof AgentAdapterError && e.code === 'unsupported_effort');
    await assert.rejects(adapter.createSession({ ...base, mode: 'chat', workspace: null }, new AbortController().signal), (e: unknown) => e instanceof AgentAdapterError && e.code === 'invalid_session_config');
    await assert.rejects(adapter.createSession({ ...base, modelId: 'x' }, new AbortController().signal), (e: unknown) => e instanceof AgentAdapterError && e.code === 'unknown_model');
  });
});
