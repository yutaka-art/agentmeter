import { parseArgs } from 'node:util';
import { PRODUCT_NAME, VERSION } from '../version.js';
import { AgentAdapterError } from '../domain/errors/agent-adapter-error.js';
import { ScenarioError } from '../infrastructure/workspace/scenario-loader.js';
import { StorageError } from '../infrastructure/storage/file-result-repository.js';
import { GuardHaltedError } from '../infrastructure/sandbox/docker-execution-guard.js';
import { sanitizeText } from '../infrastructure/telemetry/redact.js';
import { COMMANDS, findCommand } from './commands/registry.js';
import { analyzeCommand, benchmarksCommand, reportCommand, resultsCommand } from './commands/offline.js';
import { experimentCommand } from './commands/experiment.js';
import { doctorCommand, modelsCommand, smokeCommand } from './commands/system.js';
import type { CliContext, CliIO } from './context.js';
import { InfrastructureError, UsageError, pathsFromRoot } from './context.js';
import { ExitCode } from './exit-codes.js';

export type { CliIO };

const GLOBAL_OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean' },
} as const;

export function renderHelp(): string {
  const width = Math.max(...COMMANDS.map((command) => command.name.length));
  const lines = COMMANDS.map((command) => {
    const status = command.implemented ? '' : command.priority === 'P1' ? ' (P1, not implemented)' : ' (not implemented)';
    return `  ${command.name.padEnd(width)}  ${command.summary}${status}`;
  });
  return [
    `${PRODUCT_NAME} ${VERSION} (pre-release, unofficial)`,
    '',
    `Usage: ${PRODUCT_NAME} <command> [options]`,
    '',
    'Commands:',
    ...lines,
    '',
    'Global options:',
    '  -h, --help     Show this help',
    '  --version      Show version',
    '',
    'Common options: --format text|json, --results-dir <dir>, --adapter copilot|mock, --verbose, --quiet, --no-color',
    'Live commands (run, compare, smoke with the copilot adapter) require --accept-risk on every invocation.',
    'The PAT is read from a hidden prompt only; it is never accepted from arguments, environment or config.',
    '',
  ].join('\n');
}

type Handler = (args: readonly string[], ctx: CliContext) => Promise<number>;
const HANDLERS: Readonly<Record<string, Handler>> = {
  benchmarks: benchmarksCommand,
  results: resultsCommand,
  analyze: analyzeCommand,
  report: reportCommand,
  run: (args, ctx) => experimentCommand('run', args, ctx),
  compare: (args, ctx) => experimentCommand('compare', args, ctx),
  models: modelsCommand,
  smoke: smokeCommand,
  doctor: doctorCommand,
};

const DEFAULT_CONTEXT = (io: CliIO): CliContext => ({
  io,
  paths: pathsFromRoot(process.cwd()),
  cwd: process.cwd(),
  signal: new AbortController().signal,
  now: () => new Date().toISOString(),
  readSecret: null,
});

/**
 * Parses argv (without node and script path) and returns the process exit code.
 * Never throws for user input errors; unexpected errors are reported as infrastructure failures.
 */
export async function run(argv: readonly string[], io: CliIO, context?: Partial<CliContext>): Promise<number> {
  const ctx: CliContext = { ...DEFAULT_CONTEXT(io), ...context, io };
  const commandIndex = argv.findIndex((token) => !token.startsWith('-'));
  const globalArgs = commandIndex === -1 ? argv : argv.slice(0, commandIndex);
  const commandName = commandIndex === -1 ? undefined : argv[commandIndex];
  const commandArgs = commandIndex === -1 ? [] : argv.slice(commandIndex + 1);

  let values: { help?: boolean | undefined; version?: boolean | undefined };
  try {
    ({ values } = parseArgs({ args: [...globalArgs], options: GLOBAL_OPTIONS, strict: true, allowPositionals: false }));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`${PRODUCT_NAME}: ${message}\nRun '${PRODUCT_NAME} --help' for usage.\n`);
    return ExitCode.InvalidConfiguration;
  }

  if (values.version === true) {
    io.stdout(`${VERSION}\n`);
    return ExitCode.Success;
  }
  if (values.help === true || commandName === undefined || commandName === 'help') {
    io.stdout(renderHelp());
    return ExitCode.Success;
  }

  const command = findCommand(commandName);
  if (command === undefined) {
    io.stderr(`${PRODUCT_NAME}: unknown command '${commandName}'\nRun '${PRODUCT_NAME} --help' for usage.\n`);
    return ExitCode.InvalidConfiguration;
  }
  const handler = HANDLERS[command.name];
  if (!command.implemented || handler === undefined) {
    io.stderr(`${PRODUCT_NAME}: command '${command.name}' is not implemented in ${VERSION}.\n`);
    return ExitCode.InvalidConfiguration;
  }
  if (commandArgs.includes('--help') || commandArgs.includes('-h')) {
    io.stdout(`${PRODUCT_NAME} ${command.name}: ${command.summary}\nSee docs/architecture/cli-reference.md for options.\n`);
    return ExitCode.Success;
  }
  try {
    return await handler(commandArgs, ctx);
  } catch (error: unknown) {
    if (ctx.signal.aborted) {
      io.stderr(`${PRODUCT_NAME}: interrupted\n`);
      return ExitCode.Interrupted;
    }
    const message = sanitizeText(error instanceof Error ? error.message : String(error));
    if (error instanceof UsageError || error instanceof ScenarioError || (error instanceof AgentAdapterError && ['unknown_model', 'unsupported_effort', 'invalid_session_config'].includes(error.code))) {
      io.stderr(`${PRODUCT_NAME} ${command.name}: ${message}\n`);
      return ExitCode.InvalidConfiguration;
    }
    if (error instanceof InfrastructureError || error instanceof StorageError || error instanceof GuardHaltedError || error instanceof AgentAdapterError) {
      io.stderr(`${PRODUCT_NAME} ${command.name}: ${message}\n`);
      return ExitCode.Infrastructure;
    }
    io.stderr(`${PRODUCT_NAME} ${command.name}: internal error (${error instanceof Error ? error.name : 'Error'})\n`);
    return ExitCode.Infrastructure;
  }
}
