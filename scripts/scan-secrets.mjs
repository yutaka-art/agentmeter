#!/usr/bin/env node
/**
 * Scans a directory (default: ./agentmeter-results) for credential-like strings, e.g. after a
 * live run. Prints only file, line and kind, never the value. Exit 0 = clean, 1 = findings,
 * 2 = usage / unreadable. Requires `npm run build`.
 */
import { resolve } from 'node:path';
import { scanTreeForSecrets } from '../dist/infrastructure/telemetry/secret-scan.js';

const target = resolve(process.argv[2] ?? 'agentmeter-results');
try {
  const result = await scanTreeForSecrets(target);
  for (const s of result.skipped) process.stdout.write(`skipped ${s.path} (${s.reason})\n`);
  for (const f of result.findings) process.stdout.write(`FOUND ${f.kind} in ${f.path}:${f.line}\n`);
  process.stdout.write(`${result.filesScanned} file(s) scanned, ${result.findings.length} finding(s)\n`);
  process.exitCode = result.findings.length === 0 ? 0 : 1;
} catch (error) {
  process.stderr.write(`scan failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
