import { resolve } from 'node:path';

export interface CliIO {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

export interface CliPaths {
  /** Package root (holds benchmarks/, schemas/, sandbox/). */
  readonly root: string;
  readonly benchmarks: string;
  readonly schemas: string;
  readonly sandbox: string;
  readonly templates: string;
}

export interface CliContext {
  readonly io: CliIO;
  readonly paths: CliPaths;
  readonly cwd: string;
  readonly signal: AbortSignal;
  readonly now: () => string;
  /** Reads a secret from an interactive terminal without echo; null when no TTY is available. */
  readonly readSecret: ((prompt: string) => Promise<string | null>) | null;
}

export function pathsFromRoot(root: string): CliPaths {
  return { root, benchmarks: resolve(root, 'benchmarks'), schemas: resolve(root, 'schemas'), sandbox: resolve(root, 'sandbox'), templates: resolve(root, 'templates') };
}

/** Thrown by commands for user / configuration errors (exit 2). */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

/** Thrown for infrastructure / auth / isolation / storage failures (exit 3). */
export class InfrastructureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InfrastructureError';
  }
}
