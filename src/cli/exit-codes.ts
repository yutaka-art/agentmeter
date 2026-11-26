/**
 * Process exit codes (docs/architecture/cli-reference.md, ADR 079–089 range).
 * The numeric contract is approved design; do not renumber.
 */
export const ExitCode = {
  Success: 0,
  BenchmarkFailure: 1,
  InvalidConfiguration: 2,
  Infrastructure: 3,
  Unverified: 4,
  BudgetStop: 5,
  Interrupted: 130,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];
