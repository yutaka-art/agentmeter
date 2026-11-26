import { parseArgs } from 'node:util';
import { PRODUCT_NAME, VERSION } from '../version.js';
import { COMMANDS, findCommand } from './commands/registry.js';
import { ExitCode } from './exit-codes.js';

export interface CliIO {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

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
    'No command performs live AI inference or executes candidate code in this version.',
    '',
  ].join('\n');
}

/**
 * Parses argv (without node and script path) and returns the process exit code.
 * Never throws for user input errors; unexpected errors are reported as infrastructure failures.
 */
export function run(argv: readonly string[], io: CliIO): number {
  const commandIndex = argv.findIndex((token) => !token.startsWith('-'));
  const globalArgs = commandIndex === -1 ? argv : argv.slice(0, commandIndex);
  const commandName = commandIndex === -1 ? undefined : argv[commandIndex];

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

  // No command is implemented in v0.2.0. Fail explicitly; never report success.
  io.stderr(`${PRODUCT_NAME}: command '${command.name}' is not implemented in ${VERSION}.\n`);
  return ExitCode.InvalidConfiguration;
}
