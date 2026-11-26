/**
 * Execution Guard port (STEP 05-05, isolation-policy.md / threat-model.md).
 * Every untrusted or credential-bearing process runs in a container started, watched and
 * removed by the trusted host. If removal cannot be verified the guard halts and refuses
 * further runs (fail closed).
 */

export const CONTAINER_ROLES = ['agent', 'evaluator'] as const;
export type ContainerRole = (typeof CONTAINER_ROLES)[number];

export interface ContainerRunRequest {
  readonly role: ContainerRole;
  /** Image pinned by digest (`repo@sha256:…`) or a local image id (`sha256:…`). */
  readonly image: string;
  readonly command: readonly string[];
  /** Data written to the container's stdin, then stdin is closed. Never placed in args or env. */
  readonly stdin: string | null;
  /** Wall-clock deadline for the container process; the host kills it when exceeded. */
  readonly deadlineMs: number;
  /**
   * Network attachment. Omitted means `none`. Only the agent role may join an AgentMeter-managed
   * `--internal` network whose only peer is the egress allowlist proxy (STEP 05-05d); the guard
   * verifies that the network is internal before starting the container.
   */
  readonly network?: { readonly kind: 'internal'; readonly name: string };
}

export interface CapturedOutput {
  readonly text: string;
  readonly bytes: number;
  readonly truncated: boolean;
}

export type ContainerExit =
  | { readonly kind: 'exited'; readonly code: number }
  | { readonly kind: 'killed'; readonly reason: 'deadline' | 'aborted' | 'output_limit' }
  | { readonly kind: 'start_failed'; readonly detail: string };

export interface CleanupReport {
  /** Container state observed before removal; null when it could not be inspected. */
  readonly observed: { readonly running: boolean; readonly oomKilled: boolean; readonly exitCode: number } | null;
  readonly killIssued: boolean;
  readonly removed: boolean;
  /** True only when the container was confirmed absent after removal. */
  readonly verifiedAbsent: boolean;
  readonly errors: readonly string[];
}

export interface ContainerRunResult {
  readonly runId: string;
  readonly containerName: string;
  readonly exit: ContainerExit;
  readonly stdout: CapturedOutput;
  readonly stderr: CapturedOutput;
  readonly durationMs: number;
  readonly cleanup: CleanupReport;
}

export interface ExecutionGuard {
  /** Throws GuardHaltedError when a previous cleanup could not be verified. */
  run(request: ContainerRunRequest, signal: AbortSignal): Promise<ContainerRunResult>;
  /** Names of containers created by AgentMeter that still exist (orphans). */
  listManagedContainers(): Promise<readonly string[]>;
  readonly halted: boolean;
}
