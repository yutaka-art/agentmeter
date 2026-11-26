import type { ContainerRole, ContainerRunRequest } from '../../ports/execution-guard/execution-guard.js';

/**
 * Container hardening and resource limits per role (docs/security/isolation-policy.md).
 * Evaluator values were measured in STEP 05-01; agent values are the approved design values
 * and are not yet measured.
 */
export interface RolePolicy {
  readonly cpus: string;
  readonly memoryBytes: number;
  readonly pidsLimit: number;
  readonly tmpBytes: number;
  /** Default network. The agent role may instead join a verified internal network (see validateRunRequest). */
  readonly network: 'none';
}

const MiB = 1024 * 1024;

export const ROLE_POLICIES: Readonly<Record<ContainerRole, RolePolicy>> = {
  agent: { cpus: '2', memoryBytes: 1024 * MiB, pidsLimit: 128, tmpBytes: 256 * MiB, network: 'none' },
  evaluator: { cpus: '1', memoryBytes: 512 * MiB, pidsLimit: 64, tmpBytes: 128 * MiB, network: 'none' },
};

export const CONTAINER_USER = '1000:1000';
export const MANAGED_LABEL = 'agentmeter.managed=true';
export const MAX_DEADLINE_MS = 30 * 60 * 1000;
export const MAX_STDIN_BYTES = 4 * MiB;

const PINNED_IMAGE = /^(?:[a-z0-9]+(?:[._-][a-z0-9]+)*(?::[0-9]+)?\/)*[a-z0-9]+(?:[._-][a-z0-9]+)*@sha256:[0-9a-f]{64}$/;
const LOCAL_IMAGE_ID = /^sha256:[0-9a-f]{64}$/;
const RUN_ID = /^[a-z0-9][a-z0-9-]{7,62}$/;
const INTERNAL_NETWORK = /^agentmeter-net-[a-z0-9-]{8,64}$/;

export class ContainerPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContainerPolicyError';
  }
}

export function isPinnedImage(image: string): boolean {
  return PINNED_IMAGE.test(image) || LOCAL_IMAGE_ID.test(image);
}

export function containerNameFor(runId: string): string {
  return `agentmeter-${runId}`;
}

/** Validates a request against the policy. Throws ContainerPolicyError (fail closed). */
export function validateRunRequest(request: ContainerRunRequest): void {
  if (!isPinnedImage(request.image)) {
    throw new ContainerPolicyError('image must be pinned by digest (repo@sha256:…) or a local image id (sha256:…)');
  }
  if (request.command.length === 0) throw new ContainerPolicyError('command must not be empty');
  for (const part of request.command) {
    if (part.includes('\0')) throw new ContainerPolicyError('command must not contain NUL characters');
  }
  if (!Number.isInteger(request.deadlineMs) || request.deadlineMs <= 0 || request.deadlineMs > MAX_DEADLINE_MS) {
    throw new ContainerPolicyError(`deadlineMs must be an integer in 1..${MAX_DEADLINE_MS}`);
  }
  if (request.stdin !== null && Buffer.byteLength(request.stdin, 'utf8') > MAX_STDIN_BYTES) {
    throw new ContainerPolicyError('stdin exceeds the size limit');
  }
  if (request.network !== undefined) {
    if (request.role !== 'agent') throw new ContainerPolicyError('only the agent role may join a network');
    // Runtime re-check: requests may be built from untyped configuration.
    if ((request.network.kind as string) !== 'internal' || !INTERNAL_NETWORK.test(request.network.name)) {
      throw new ContainerPolicyError('network must be an AgentMeter-managed internal network');
    }
  }
}

/**
 * Builds `docker run` arguments. No shell is involved, nothing is mounted (no host paths,
 * no Docker socket, no home directory), no environment variables are passed, and the image
 * is never pulled.
 */
export function buildDockerRunArgs(request: ContainerRunRequest, runId: string): string[] {
  validateRunRequest(request);
  if (!RUN_ID.test(runId)) throw new ContainerPolicyError('invalid run id');
  const policy = ROLE_POLICIES[request.role];
  const memory = String(policy.memoryBytes);
  return [
    'run',
    '--interactive',
    '--name',
    containerNameFor(runId),
    '--label',
    MANAGED_LABEL,
    '--label',
    `agentmeter.run=${runId}`,
    '--label',
    `agentmeter.role=${request.role}`,
    '--pull',
    'never',
    '--network',
    request.network?.name ?? policy.network,
    '--read-only',
    '--user',
    CONTAINER_USER,
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges=true',
    '--cpus',
    policy.cpus,
    '--memory',
    memory,
    '--memory-swap',
    memory,
    '--pids-limit',
    String(policy.pidsLimit),
    '--tmpfs',
    `/tmp:rw,noexec,nosuid,nodev,size=${policy.tmpBytes}`,
    '--ipc',
    'none',
    '--log-driver',
    'none',
    '--workdir',
    '/tmp',
    '--',
    request.image,
    ...request.command,
  ];
}
