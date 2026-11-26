#!/usr/bin/env node
import { run } from './run.js';
import { ExitCode } from './exit-codes.js';

try {
  process.exitCode = run(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
} catch (error: unknown) {
  // Do not print stack traces or environment details; they may contain sensitive paths.
  const name = error instanceof Error ? error.name : 'Error';
  process.stderr.write(`agentmeter: internal error (${name})\n`);
  process.exitCode = ExitCode.Infrastructure;
}
