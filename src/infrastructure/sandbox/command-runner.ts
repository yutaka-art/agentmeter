import { spawn } from 'node:child_process';

/** Abstraction over the Docker CLI so the watchdog logic can be unit-tested without Docker. */
export interface RunningProcess {
  onStdout(listener: (chunk: Buffer) => void): void;
  onStderr(listener: (chunk: Buffer) => void): void;
  /** Resolves with the exit code (null when terminated by a signal) or rejects when spawning fails. */
  readonly exited: Promise<number | null>;
  /** Terminates the local CLI process (not the container). */
  terminate(): void;
}

export interface CommandResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

export interface CommandRunner {
  start(args: readonly string[], stdin: string | null): RunningProcess;
  exec(args: readonly string[], timeoutMs: number): Promise<CommandResult>;
}

/** Runs `docker` with an argument array (never through a shell). */
export class DockerCliRunner implements CommandRunner {
  readonly #binary: string;

  constructor(binary = 'docker') {
    this.#binary = binary;
  }

  start(args: readonly string[], stdin: string | null): RunningProcess {
    const child = spawn(this.#binary, [...args], { shell: false, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const exited = new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) => {
        resolve(code);
      });
    });
    child.stdin.on('error', () => {
      // The container may exit before reading stdin; EPIPE is expected and harmless.
    });
    if (stdin !== null) child.stdin.write(stdin, 'utf8');
    child.stdin.end();
    return {
      onStdout: (listener) => child.stdout.on('data', listener),
      onStderr: (listener) => child.stderr.on('data', listener),
      exited,
      terminate: () => {
        child.kill('SIGKILL');
      },
    };
  }

  exec(args: readonly string[], timeoutMs: number): Promise<CommandResult> {
    return new Promise((resolve) => {
      const child = spawn(this.#binary, [...args], { shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);
      child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
      child.once('error', (error) => {
        clearTimeout(timer);
        resolve({ code: null, stdout, stderr: stderr + error.message, timedOut });
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stdout, stderr, timedOut });
      });
    });
  }
}
