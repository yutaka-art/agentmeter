#!/usr/bin/env node
import { resolve } from 'node:path';
import { run } from './run.js';
import { ExitCode } from './exit-codes.js';
import { pathsFromRoot } from './context.js';
import { readSecretFromTty } from './secret.js';

// dist/cli/index.js → package root (benchmarks/, schemas/, sandbox/ ship next to dist/).
const root = resolve(import.meta.dirname, '..', '..');
const controller = new AbortController();
process.once('SIGINT', () => {
  process.stderr.write('\nagentmeter: stopping (Ctrl+C) — cleaning up containers…\n');
  controller.abort();
});

try {
  process.exitCode = await run(
    process.argv.slice(2),
    {
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
    },
    { paths: pathsFromRoot(root), cwd: process.cwd(), signal: controller.signal, readSecret: readSecretFromTty },
  );
  if (controller.signal.aborted) process.exitCode = ExitCode.Interrupted;
} catch (error: unknown) {
  // Do not print stack traces or environment details; they may contain sensitive paths.
  const name = error instanceof Error ? error.name : 'Error';
  process.stderr.write(`agentmeter: internal error (${name})\n`);
  process.exitCode = ExitCode.Infrastructure;
}
