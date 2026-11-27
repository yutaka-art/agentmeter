import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { FileResultRepository } from '../infrastructure/storage/file-result-repository.js';
import { SchemaValidator, loadSchemaSet } from '../infrastructure/storage/schema-validator.js';
import { DockerCliRunner } from '../infrastructure/sandbox/command-runner.js';
import { DockerExecutionGuard } from '../infrastructure/sandbox/docker-execution-guard.js';
import { EgressGateway, loadProxySource } from '../infrastructure/sandbox/egress-gateway.js';
import { ContainerEvaluator } from '../infrastructure/evaluation/container-evaluator.js';
import { loadHarnessSources } from '../infrastructure/evaluation/evaluator-runner.js';
import { CopilotAgentAdapter } from '../infrastructure/copilot/copilot-adapter.js';
import { MockAgentAdapter } from '../infrastructure/mock/mock-adapter.js';
import type { InMemoryWorkspaceProvider } from '../infrastructure/workspace/in-memory-workspace.js';
import type { CliContext } from './context.js';
import { InfrastructureError, UsageError } from './context.js';

/** Digest-pinned base image (STEP 05-01) used for the evaluator and the egress proxy. */
export const NODE_IMAGE = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';
export const AGENT_WORKER_TAG = 'agentmeter-agent-worker:0.2.0-dev';
/** Evaluator image: pinned node + locked TypeScript for structural checks (npm run build:evaluator). */
export const EVALUATOR_TAG = 'agentmeter-evaluator:0.2.0-dev';
export const DEFAULT_RESULTS_DIR = 'agentmeter-results';

export async function openRepository(ctx: CliContext, resultsDir: string | undefined): Promise<FileResultRepository> {
  const validator = new SchemaValidator(await loadSchemaSet(ctx.paths.schemas));
  return new FileResultRepository(resolve(ctx.cwd, resultsDir ?? DEFAULT_RESULTS_DIR), validator);
}

export function dockerAvailable(): boolean {
  const r = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
  return r.status === 0 && r.stdout.trim().length > 0;
}

export function localImageId(reference: string): string | null {
  const r = spawnSync('docker', ['image', 'inspect', reference, '--format', '{{.Id}}'], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
  return r.status === 0 ? r.stdout.trim() : null;
}

export function createGuard(): DockerExecutionGuard {
  return new DockerExecutionGuard({ runner: new DockerCliRunner() });
}

export async function createEvaluator(ctx: CliContext, guard: DockerExecutionGuard): Promise<ContainerEvaluator> {
  if (!dockerAvailable()) throw new InfrastructureError('Docker is not available; the independent evaluator requires Docker (fail closed).');
  const image = localImageId(EVALUATOR_TAG);
  if (image === null) throw new InfrastructureError(`evaluator image ${EVALUATOR_TAG} not found. Build it with: npm run build:evaluator (images are never pulled automatically)`);
  return new ContainerEvaluator(guard, await loadHarnessSources(ctx.paths.sandbox), image);
}

export function createMockAdapter(): MockAgentAdapter {
  return new MockAgentAdapter({ clock: { nowIso: () => new Date().toISOString(), monotonicMs: () => performance.now() } });
}

/** Copilot adapter with the full Execution Guard. The PAT is requested lazily, once, without echo. */
export async function createCopilotAdapter(ctx: CliContext, guard: DockerExecutionGuard, workspaces: InMemoryWorkspaceProvider): Promise<{ adapter: CopilotAgentAdapter; clearToken: () => void }> {
  if (!dockerAvailable()) throw new InfrastructureError('Docker is not available; the Copilot adapter runs only inside the Agent Worker container.');
  const workerImage = localImageId(AGENT_WORKER_TAG);
  if (workerImage === null) throw new InfrastructureError(`Agent Worker image ${AGENT_WORKER_TAG} not found. Build it with: npm run build:agent-worker`);
  if (localImageId(NODE_IMAGE) === null) throw new InfrastructureError(`proxy image ${NODE_IMAGE} is not present locally`);
  const readSecret = ctx.readSecret;
  if (readSecret === null) throw new UsageError('the Copilot adapter needs an interactive terminal to read the PAT (it is never accepted from arguments, environment or config)');
  const proxySource = await loadProxySource(ctx.paths.sandbox);
  let token: string | null = null;
  const tokenProvider = async (): Promise<string> => {
    if (token === null) {
      const value = (await readSecret('Fine-grained PAT (input hidden): '))?.trim() ?? '';
      if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(value)) throw new UsageError('that does not look like a GitHub PAT; nothing was sent');
      token = value;
    }
    return token;
  };
  const runner = new DockerCliRunner();
  const adapter = new CopilotAgentAdapter({
    guard,
    gatewayFactory: () => new EgressGateway({ runner, image: NODE_IMAGE, proxySource }),
    workerImage,
    tokenProvider,
    workspaces,
  });
  return {
    adapter,
    clearToken: () => {
      token = null;
    },
  };
}
