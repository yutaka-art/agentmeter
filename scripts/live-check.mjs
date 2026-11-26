// AgentMeter live check (STEP 05-05d follow-up). Owner-run only.
//
// Verifies, under the full Execution Guard (internal network + egress allowlist proxy), that a real
// fine-grained PAT can authenticate the Copilot SDK, list models and run ONE tool-less smoke prompt.
//
//   npm run build && npm run build:agent-worker
//   node scripts/live-check.mjs --accept-risk [--model <id>] [--no-smoke]
//
// The PAT is typed into a hidden prompt, kept only in this process's memory and passed to the
// agent container over stdin. It is never printed, logged, written to disk, put in arguments or
// environment variables. Revoke the PAT after the check.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const root = resolve(import.meta.dirname, '..');
const dist = (p) => new URL(`file:///${resolve(root, 'dist', p).replaceAll('\\', '/')}`).href;
const { DockerCliRunner } = await import(dist('infrastructure/sandbox/command-runner.js'));
const { DockerExecutionGuard } = await import(dist('infrastructure/sandbox/docker-execution-guard.js'));
const { EgressGateway, loadProxySource, DEFAULT_EGRESS_ALLOWLIST } = await import(dist('infrastructure/sandbox/egress-gateway.js'));
const { mapUsageMetrics, mapSdkEvent } = await import(dist('infrastructure/copilot/sdk-mapping.js'));
const { redactSecrets } = await import(dist('infrastructure/telemetry/redact.js'));

const PROXY_IMAGE = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';
const WORKER_TAG = 'agentmeter-agent-worker:0.2.0-dev';
const DEFAULT_SMOKE_MODEL = 'gpt-6.2-sol'; // model used in the STEP 05-01 smoke

const { values } = parseArgs({
  options: { 'accept-risk': { type: 'boolean' }, model: { type: 'string' }, 'no-smoke': { type: 'boolean' } },
  strict: true,
});
if (values['accept-risk'] !== true) {
  console.error('This check uses a real PAT and consumes Copilot quota (one short prompt). Re-run with --accept-risk.');
  process.exit(2);
}
if (!process.stdin.isTTY) {
  console.error('Run this in an interactive terminal; the PAT must be typed into the hidden prompt.');
  process.exit(2);
}

const workerImage = spawnSync('docker', ['image', 'inspect', WORKER_TAG, '--format', '{{.Id}}'], { encoding: 'utf8' });
if (workerImage.status !== 0) {
  console.error(`Agent worker image not found. Run: npm run build:agent-worker`);
  process.exit(3);
}

function readHidden(prompt) {
  return new Promise((resolvePromise, reject) => {
    process.stdout.write(prompt);
    const stdin = process.stdin;
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          return reject(new Error('cancelled'));
        }
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          return resolvePromise(value);
        }
        if (ch === '\u0008' || ch === '\u007f') value = value.slice(0, -1);
        else value += ch;
      }
    };
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
    };
    stdin.on('data', onData);
  });
}

let token = (await readHidden('Fine-grained PAT (input hidden): ')).trim();
if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) {
  console.error('That does not look like a GitHub PAT. Nothing was sent.');
  process.exit(2);
}

const runner = new DockerCliRunner();
const guard = new DockerExecutionGuard({ runner });
const gateway = new EgressGateway({ runner, image: PROXY_IMAGE, proxySource: await loadProxySource(resolve(root, 'sandbox')) });
const report = { allowlist: DEFAULT_EGRESS_ALLOWLIST };
let exitCode = 0;
try {
  const open = await gateway.open();
  let stdin = JSON.stringify({
    mode: 'live-check',
    token,
    proxyUrl: open.proxyUrl,
    smokeModel: values['no-smoke'] === true ? null : (values.model ?? DEFAULT_SMOKE_MODEL),
  });
  token = '';
  const result = await guard.run(
    { role: 'agent', image: workerImage.stdout.trim(), command: ['node', '/opt/agentmeter-worker/worker.mjs'], stdin, deadlineMs: 240_000, network: { kind: 'internal', name: open.internalNetwork } },
    new AbortController().signal,
  );
  stdin = '';
  report.container = { exit: result.exit, verifiedAbsent: result.cleanup.verifiedAbsent, durationMs: result.durationMs };
  try {
    const facts = JSON.parse(result.stdout.text);
    report.worker = { checks: facts.checks, residual: facts.residual, error: facts.error ?? null };
    const live = facts.live ?? {};
    report.live = { start: live.start, auth: live.auth, models: live.models, stop: live.stop, error: live.error ?? null };
    if (live.smoke) {
      const { metrics, calls, ...smoke } = live.smoke;
      report.smoke = {
        ...smoke,
        mappedCalls: (calls ?? []).map((c) => mapSdkEvent(c).call),
        mappedMetrics: metrics ? mapUsageMetrics(metrics) : null,
      };
    }
  } catch {
    report.workerOutputUnparsed = true;
    report.stderrTail = result.stderr.text.slice(-500);
  }
  report.proxyDecisions = await gateway.decisions();
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  exitCode = 3;
} finally {
  token = '';
  report.cleanup = await gateway.close();
  report.remainingManagedContainers = await guard.listManagedContainers().catch(() => ['<unable to list>']);
}

const text = redactSecrets(JSON.stringify(report, null, 2));
process.stdout.write(`${text}\n`);
const ok = report.live?.auth?.isAuthenticated === true && report.cleanup.stopped && report.remainingManagedContainers.length === 0;
process.stdout.write(ok ? '\nLIVE CHECK: authenticated under the egress allowlist. Please revoke the PAT now.\n' : '\nLIVE CHECK: not successful (see above). Please revoke the PAT now.\n');
process.exit(exitCode || (ok ? 0 : 1));
