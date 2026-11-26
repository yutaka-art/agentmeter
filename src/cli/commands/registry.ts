/**
 * Command catalogue from docs/architecture/cli-reference.md.
 * STEP 05-10: all P0 commands are implemented; `init` (P1) fails explicitly instead of
 * pretending to succeed. `report` supports json / csv until the HTML dashboard (STEP 05-11).
 */
export interface CommandInfo {
  readonly name: string;
  readonly summary: string;
  readonly priority: 'P0' | 'P1';
  readonly implemented: boolean;
}

export const COMMANDS: readonly CommandInfo[] = [
  { name: 'doctor', summary: 'Diagnose SDK, auth, runtime, isolation and evaluator', priority: 'P0', implemented: true },
  { name: 'models', summary: 'List available models (optionally with pricing)', priority: 'P0', implemented: true },
  { name: 'benchmarks', summary: 'List benchmark scenarios', priority: 'P0', implemented: true },
  { name: 'smoke', summary: 'Run a tool-less smoke inference against one model', priority: 'P0', implemented: true },
  { name: 'run', summary: 'Run a benchmark against one model', priority: 'P0', implemented: true },
  { name: 'compare', summary: 'Compare models on a benchmark under identical conditions', priority: 'P0', implemented: true },
  { name: 'results', summary: 'List stored experiment results (offline)', priority: 'P0', implemented: true },
  { name: 'analyze', summary: 'Analyze a stored experiment (offline)', priority: 'P0', implemented: true },
  { name: 'report', summary: 'Generate an offline HTML / JSON / CSV report', priority: 'P0', implemented: true },
  { name: 'init', summary: 'Create a configuration file', priority: 'P1', implemented: false },
];

export function findCommand(name: string): CommandInfo | undefined {
  return COMMANDS.find((command) => command.name === name);
}
