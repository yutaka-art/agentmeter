/**
 * Command catalogue from docs/architecture/cli-reference.md.
 * In v0.2.0 (STEP 05-02) no command is implemented; each one fails explicitly
 * instead of pretending to succeed. Implementation lands in STEP 05-10 and earlier STEPs.
 */
export interface CommandInfo {
  readonly name: string;
  readonly summary: string;
  readonly priority: 'P0' | 'P1';
  readonly implemented: boolean;
}

export const COMMANDS: readonly CommandInfo[] = [
  { name: 'doctor', summary: 'Diagnose SDK, auth, runtime, isolation and evaluator', priority: 'P0', implemented: false },
  { name: 'models', summary: 'List available models (optionally with pricing)', priority: 'P0', implemented: false },
  { name: 'benchmarks', summary: 'List benchmark scenarios', priority: 'P0', implemented: false },
  { name: 'smoke', summary: 'Run a tool-less smoke inference against one model', priority: 'P0', implemented: false },
  { name: 'run', summary: 'Run a benchmark against one model', priority: 'P0', implemented: false },
  { name: 'compare', summary: 'Compare models on a benchmark under identical conditions', priority: 'P0', implemented: false },
  { name: 'results', summary: 'List stored experiment results (offline)', priority: 'P0', implemented: false },
  { name: 'analyze', summary: 'Analyze a stored experiment (offline)', priority: 'P0', implemented: false },
  { name: 'report', summary: 'Generate an offline HTML / JSON / CSV report', priority: 'P0', implemented: false },
  { name: 'init', summary: 'Create a configuration file', priority: 'P1', implemented: false },
];

export function findCommand(name: string): CommandInfo | undefined {
  return COMMANDS.find((command) => command.name === name);
}
