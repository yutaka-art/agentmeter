import { randomUUID } from 'node:crypto';
import type {
  CapturedOutput,
  CleanupReport,
  ContainerExit,
  ContainerRunRequest,
  ContainerRunResult,
  ExecutionGuard,
} from '../../ports/execution-guard/execution-guard.js';
import { sanitizeText } from '../telemetry/redact.js';
import type { CommandRunner } from './command-runner.js';
import { MANAGED_LABEL, buildDockerRunArgs, containerNameFor } from './container-policy.js';

export class GuardHaltedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuardHaltedError';
  }
}

export interface DockerGuardOptions {
  readonly runner: CommandRunner;
  /** Max captured bytes per stream; exceeding it kills the container (output exhaustion). */
  readonly maxOutputBytes?: number;
  /** Timeout for each docker kill / inspect / rm command. */
  readonly commandTimeoutMs?: number;
  /** How long to wait for the attached CLI to exit after a kill. */
  readonly killGraceMs?: number;
  readonly now?: () => number;
  readonly newRunId?: () => string;
}

class OutputBuffer {
  readonly #limit: number;
  readonly #chunks: Buffer[] = [];
  #kept = 0;
  #total = 0;

  constructor(limit: number) {
    this.#limit = limit;
  }

  /** Returns false once the limit has been exceeded. */
  push(chunk: Buffer): boolean {
    this.#total += chunk.length;
    const room = this.#limit - this.#kept;
    if (room > 0) {
      const part = chunk.subarray(0, room);
      this.#chunks.push(part);
      this.#kept += part.length;
    }
    return this.#total <= this.#limit;
  }

  result(): CapturedOutput {
    return { text: Buffer.concat(this.#chunks).toString('utf8'), bytes: this.#total, truncated: this.#total > this.#limit };
  }
}

const ABSENT = /no such (object|container)/i;

/**
 * Host watchdog around `docker run`. Lifecycle: start → wait for exit, deadline, abort or output
 * limit → (kill) → inspect → rm → verify absent. A run whose container cannot be verified absent
 * halts the guard permanently (IMP-054).
 */
export class DockerExecutionGuard implements ExecutionGuard {
  readonly #runner: CommandRunner;
  readonly #maxOutputBytes: number;
  readonly #commandTimeoutMs: number;
  readonly #killGraceMs: number;
  readonly #now: () => number;
  readonly #newRunId: () => string;
  #halted = false;
  #busy = false;

  constructor(options: DockerGuardOptions) {
    this.#runner = options.runner;
    this.#maxOutputBytes = options.maxOutputBytes ?? 1024 * 1024;
    this.#commandTimeoutMs = options.commandTimeoutMs ?? 15_000;
    this.#killGraceMs = options.killGraceMs ?? 10_000;
    this.#now = options.now ?? (() => performance.now());
    this.#newRunId = options.newRunId ?? (() => randomUUID());
  }

  get halted(): boolean {
    return this.#halted;
  }

  async listManagedContainers(): Promise<readonly string[]> {
    const result = await this.#runner.exec(['ps', '--all', '--filter', `label=${MANAGED_LABEL}`, '--format', '{{.Names}}'], this.#commandTimeoutMs);
    if (result.code !== 0) throw new GuardHaltedError(`cannot list managed containers: ${sanitizeText(result.stderr)}`);
    return result.stdout.split(/\r?\n/).filter((line) => line.length > 0);
  }

  async run(request: ContainerRunRequest, signal: AbortSignal): Promise<ContainerRunResult> {
    if (this.#halted) throw new GuardHaltedError('guard halted: a previous container could not be verified as removed');
    if (this.#busy) throw new GuardHaltedError('only one container may run at a time');
    this.#busy = true;
    try {
      return await this.#run(request, signal);
    } finally {
      this.#busy = false;
    }
  }

  async #run(request: ContainerRunRequest, signal: AbortSignal): Promise<ContainerRunResult> {
    const runId = this.#newRunId();
    const args = buildDockerRunArgs(request, runId);
    if (request.network !== undefined) {
      // Fail closed unless the network exists, is internal and is AgentMeter-managed.
      const inspect = await this.#runner.exec(
        ['network', 'inspect', request.network.name, '--format', '{{.Internal}} {{index .Labels "agentmeter.managed"}}'],
        this.#commandTimeoutMs,
      );
      if (inspect.code !== 0 || inspect.stdout.trim() !== 'true true') {
        throw new GuardHaltedError(`network '${request.network.name}' is not a managed internal network`);
      }
    }
    const name = containerNameFor(runId);
    const started = this.#now();
    const stdout = new OutputBuffer(this.#maxOutputBytes);
    const stderr = new OutputBuffer(this.#maxOutputBytes);

    const stop: { reason: 'deadline' | 'aborted' | 'output_limit' | null } = { reason: null };
    let requestStop: (reason: 'deadline' | 'aborted' | 'output_limit') => void = () => undefined;
    const stopRequested = new Promise<void>((resolve) => {
      requestStop = (reason) => {
        stop.reason ??= reason;
        resolve();
      };
    });

    let exit: ContainerExit;
    let killIssued = false;
    const errors: string[] = [];
    const proc = this.#runner.start(args, request.stdin);
    proc.onStdout((chunk) => {
      if (!stdout.push(chunk)) requestStop('output_limit');
    });
    proc.onStderr((chunk) => {
      if (!stderr.push(chunk)) requestStop('output_limit');
    });
    const timer = setTimeout(() => {
      requestStop('deadline');
    }, request.deadlineMs);
    const onAbort = () => {
      requestStop('aborted');
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });

    try {
      const outcome = await Promise.race([
        proc.exited.then(
          (code) => ({ type: 'exited' as const, code }),
          (error: unknown) => ({ type: 'spawn_error' as const, error }),
        ),
        stopRequested.then(() => ({ type: 'stop' as const })),
      ]);
      if (outcome.type === 'spawn_error') {
        exit = { kind: 'start_failed', detail: sanitizeText(outcome.error instanceof Error ? outcome.error.message : String(outcome.error)) };
      } else if (outcome.type === 'exited') {
        exit = { kind: 'exited', code: outcome.code ?? -1 };
      } else {
        killIssued = await this.#kill(name, errors);
        // A referenced timer: an unref'd one lets Node exit mid-cleanup when nothing else is pending.
        let grace: NodeJS.Timeout | undefined;
        const settled = await Promise.race([
          proc.exited.then(
            () => true,
            () => true,
          ),
          new Promise<false>((resolve) => {
            grace = setTimeout(() => { resolve(false); }, this.#killGraceMs);
          }),
        ]);
        clearTimeout(grace);
        if (!settled) {
          errors.push('docker CLI did not exit after kill; terminating the local CLI process');
          proc.terminate();
        }
        exit = { kind: 'killed', reason: stop.reason ?? 'aborted' };
      }
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }

    const cleanup = await this.#cleanup(name, killIssued, errors);
    if (!cleanup.verifiedAbsent) this.#halted = true;
    return {
      runId,
      containerName: name,
      exit,
      stdout: stdout.result(),
      stderr: stderr.result(),
      durationMs: Math.round(this.#now() - started),
      cleanup,
    };
  }

  async #kill(name: string, errors: string[]): Promise<boolean> {
    const result = await this.#runner.exec(['kill', '--signal', 'KILL', name], this.#commandTimeoutMs);
    if (result.code === 0) return true;
    // The container may already have exited; that is not an error by itself.
    if (!/is not running|no such container/i.test(result.stderr)) errors.push(`kill failed: ${sanitizeText(result.stderr)}`);
    return false;
  }

  async #cleanup(name: string, killIssued: boolean, errors: string[]): Promise<CleanupReport> {
    let observed: CleanupReport['observed'] = null;
    const inspect = await this.#runner.exec(
      ['inspect', '--type', 'container', '--format', '{{.State.Running}} {{.State.OOMKilled}} {{.State.ExitCode}}', name],
      this.#commandTimeoutMs,
    );
    if (inspect.code === 0) {
      const [running, oom, code] = inspect.stdout.trim().split(/\s+/);
      observed = { running: running === 'true', oomKilled: oom === 'true', exitCode: Number(code) };
      if (observed.running) {
        killIssued = (await this.#kill(name, errors)) || killIssued;
      }
    } else if (!ABSENT.test(inspect.stderr)) {
      errors.push(`inspect failed: ${sanitizeText(inspect.stderr)}`);
    }

    const rm = await this.#runner.exec(['rm', '--force', name], this.#commandTimeoutMs);
    const removed = rm.code === 0;
    if (!removed && !ABSENT.test(rm.stderr)) errors.push(`rm failed: ${sanitizeText(rm.stderr)}`);

    const verify = await this.#runner.exec(['inspect', '--type', 'container', '--format', '{{.Id}}', name], this.#commandTimeoutMs);
    const verifiedAbsent = verify.code !== 0 && !verify.timedOut && ABSENT.test(verify.stderr);
    if (!verifiedAbsent) errors.push('container could not be verified as absent');
    return { observed, killIssued, removed, verifiedAbsent, errors };
  }
}
