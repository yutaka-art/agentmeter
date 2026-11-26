import type { StopResult } from '../agent-adapter/agent-adapter.js';

/** A file inside a workspace, addressed by a safe relative POSIX path. */
export interface WorkspaceFile {
  readonly path: string;
  readonly content: Uint8Array;
}

export interface WorkspaceHandle {
  readonly id: string;
}

/**
 * Fresh, isolated workspace per trial (benchmark-engine.md). The engine never reads the
 * workspace directly; it exports a snapshot after the agent session has been stopped.
 */
export interface WorkspaceProvider {
  create(fixture: readonly WorkspaceFile[], signal: AbortSignal): Promise<WorkspaceHandle>;
  /** Snapshot of all files. Must only be called after the agent session is verified stopped. */
  export(handle: WorkspaceHandle, signal: AbortSignal): Promise<readonly WorkspaceFile[]>;
  destroy(handle: WorkspaceHandle): Promise<StopResult>;
}

export interface CandidateInspection {
  /** Transfer validation failures (unsafe paths, limits, duplicates). */
  readonly issues: readonly string[];
  /** Changes outside the allowed paths. */
  readonly unauthorized: readonly string[];
  readonly modified: readonly string[];
  /** Allowed-path files to hand to the evaluator. */
  readonly candidate: readonly WorkspaceFile[];
  /** Digests of `candidate`, for artifact references. */
  readonly candidateDigests: readonly { readonly path: string; readonly sha256: string; readonly sizeBytes: number }[];
}

/** Validates an exported workspace against the trusted baseline. */
export interface CandidateTransfer {
  inspect(baseline: readonly WorkspaceFile[], exported: readonly WorkspaceFile[], allowedPaths: readonly string[]): CandidateInspection;
}
