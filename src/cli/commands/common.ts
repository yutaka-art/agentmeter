import { parseArgs } from 'node:util';
import type { ParseArgsConfig } from 'node:util';
import type { StoredExperimentSummary } from '../../ports/result-repository/result-repository.js';
import { UsageError } from '../context.js';
import type { OutputOptions } from '../output.js';

/** Options accepted by every command (cli-reference.md). `--config` is P1 and rejected for now. */
export const COMMON_OPTIONS = {
  format: { type: 'string' },
  'results-dir': { type: 'string' },
  verbose: { type: 'boolean' },
  quiet: { type: 'boolean' },
  'no-color': { type: 'boolean' },
  config: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
} as const satisfies ParseArgsConfig['options'];

type Options = NonNullable<ParseArgsConfig['options']>;

export function parseCommand(args: readonly string[], options: Options): Record<string, string | boolean | string[] | undefined> {
  try {
    const { values, positionals } = parseArgs({ args: [...args], options: { ...COMMON_OPTIONS, ...options }, strict: true, allowPositionals: true });
    if (positionals.length > 0) throw new UsageError(`unexpected argument '${positionals[0] ?? ''}'`);
    const v = values as Record<string, string | boolean | string[] | undefined>;
    if (v.config !== undefined) throw new UsageError('--config is not supported in this version (P1); pass options on the command line');
    if (v.format !== undefined && v.format !== 'text' && v.format !== 'json') throw new UsageError('--format must be text or json');
    return v;
  } catch (error: unknown) {
    if (error instanceof UsageError) throw error;
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

export function outputOptions(values: Record<string, unknown>): OutputOptions {
  return { format: values.format === 'json' ? 'json' : 'text', quiet: values.quiet === true, verbose: values.verbose === true };
}

export function str(values: Record<string, unknown>, key: string): string | undefined {
  const v = values[key];
  return typeof v === 'string' ? v : undefined;
}

export function int(values: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
  const raw = str(values, key);
  if (raw === undefined) return fallback;
  if (!/^[0-9]+$/.test(raw)) throw new UsageError(`--${key} must be an integer`);
  const n = Number(raw);
  if (n < min || n > max) throw new UsageError(`--${key} must be between ${min} and ${max}`);
  return n;
}

/** Resolves `--latest` / `--experiment ID` against the stored experiments. */
export function selectExperiment(values: Record<string, unknown>, experiments: readonly StoredExperimentSummary[]): string {
  const id = str(values, 'experiment');
  const latest = values.latest === true;
  if ((id === undefined) === !latest) throw new UsageError('specify exactly one of --latest or --experiment <id>');
  if (id !== undefined) return id;
  const first = experiments[0];
  if (first === undefined) throw new UsageError('no stored experiments found');
  return first.experimentId;
}
