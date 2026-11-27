#!/usr/bin/env node
/**
 * Package content gate (release-checklist.md): `npm pack --dry-run --json` must list only
 * allow-listed paths and nothing that looks like results, PoC data, secrets or internal material.
 * With --install, the tarball is also packed into a temporary directory, installed into a fresh
 * project (offline, no scripts) and `agentmeter --version` / `--help` are run from it.
 * Never publishes anything.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
// Run npm's own CLI script with this Node (no shell, so paths are never re-parsed).
const npmCli = [
  process.env.npm_execpath,
  join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
].find((p) => p !== undefined && p.endsWith('.js') && existsSync(p));
if (npmCli === undefined) throw new Error('npm-cli.js not found; run via `npm run check:pack`');
const run = (args, cwd) => {
  const r = spawnSync(process.execPath, [npmCli, ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) {
    process.stderr.write(r.stdout + r.stderr);
    throw new Error(`npm ${args.join(' ')} failed (${String(r.status)})`);
  }
  return r.stdout;
};

const ALLOWED = [/^package\.json$/, /^README\.md$/, /^LICENSE$/, /^CHANGELOG\.md$/, /^SECURITY\.md$/, /^THIRD_PARTY_NOTICES\.md$/, /^dist\//, /^benchmarks\/B\d\d\//, /^schemas\//, /^sandbox\//, /^templates\//];
const DENIED = [
  /(^|\/)agentmeter-results\//, /(^|\/)results\//, /(^|\/)reference\//, /\.zip$/i, /\.tgz$/i,
  /(^|\/)\.env/, /\.pem$/i, /\.key$/i, /(^|\/)\.copilot\//, /(^|\/)\.npmrc/, /(^|\/)node_modules\//,
  /^tests\//, /^\.test-dist\//, /^docs\//, /^scripts\/live-/, /\.log$/i,
];

const [info] = JSON.parse(run(['pack', '--dry-run', '--json', '--ignore-scripts'], root));
const paths = info.files.map((f) => f.path.replaceAll('\\', '/'));
const problems = [
  ...paths.filter((p) => !ALLOWED.some((re) => re.test(p))).map((p) => `not allow-listed: ${p}`),
  ...paths.filter((p) => DENIED.some((re) => re.test(p))).map((p) => `denied: ${p}`),
];
for (const required of ['package.json', 'dist/cli/index.js', 'sandbox/evaluator/harness.cjs', 'sandbox/evaluator/mutation-harness.cjs', 'benchmarks/B01/scenario.json']) {
  if (!paths.includes(required)) problems.push(`missing: ${required}`);
}
if (problems.length > 0) {
  process.stderr.write(`package content check failed:\n  ${problems.join('\n  ')}\n`);
  process.exit(1);
}
process.stdout.write(`package content OK: ${paths.length} files, ${info.size} bytes packed, ${info.unpackedSize} bytes unpacked\n`);

if (process.argv.includes('--install')) {
  const work = mkdtempSync(join(tmpdir(), 'agentmeter-pack-'));
  try {
    const [packed] = JSON.parse(run(['pack', '--json', '--ignore-scripts', '--pack-destination', work], root));
    const project = join(work, 'project');
    mkdirSync(project);
    writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'agentmeter-install-check', private: true, version: '0.0.0' }));
    // Runtime dependencies come from this repository's lockfile-resolved node_modules cache.
    run(['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', join(work, packed.filename)], project);
    const bin = join(project, 'node_modules', 'agentmeter', 'dist', 'cli', 'index.js');
    const version = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' });
    const expected = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
    if (version.status !== 0 || !version.stdout.includes(expected)) throw new Error(`installed CLI --version failed: ${version.stdout}${version.stderr}`);
    const help = spawnSync(process.execPath, [bin, '--help'], { encoding: 'utf8' });
    if (help.status !== 0) throw new Error('installed CLI --help failed');
    const benchmarks = spawnSync(process.execPath, [bin, 'benchmarks', '--format', 'json'], { encoding: 'utf8', cwd: project });
    if (benchmarks.status !== 0 || JSON.parse(benchmarks.stdout).benchmarks.length !== 4) throw new Error(`installed CLI benchmarks failed: ${benchmarks.stdout}${benchmarks.stderr}`);
    process.stdout.write(`install check OK: ${packed.filename} installs and runs (--version, --help, benchmarks)\n`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
