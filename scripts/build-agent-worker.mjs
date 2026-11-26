// Builds the Agent Worker image (STEP 05-05c). Uses network at build time only for Debian
// packages and the locked npm dependencies. Never pass credentials as build args.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

export const AGENT_WORKER_TAG = 'agentmeter-agent-worker:0.2.0-dev';
const context = resolve(import.meta.dirname, '..', 'sandbox', 'agent-worker');
const build = spawnSync('docker', ['build', '--pull=false', '--tag', AGENT_WORKER_TAG, context], { stdio: 'inherit', shell: false });
if (build.status !== 0) process.exit(build.status ?? 1);
const inspect = spawnSync('docker', ['image', 'inspect', AGENT_WORKER_TAG, '--format', '{{.Id}}'], { encoding: 'utf8', shell: false });
process.stdout.write(`image id: ${inspect.stdout.trim()}\n`);
