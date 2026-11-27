// Builds the Evaluator image (STEP 05-13): pinned node base + locked TypeScript for AST checks.
// Build-time network only; never pass credentials as build args.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

export const EVALUATOR_TAG = 'agentmeter-evaluator:0.2.0-dev';
const context = resolve(import.meta.dirname, '..', 'sandbox', 'evaluator-image');
const build = spawnSync('docker', ['build', '--pull=false', '--tag', EVALUATOR_TAG, context], { stdio: 'inherit', shell: false });
if (build.status !== 0) process.exit(build.status ?? 1);
const inspect = spawnSync('docker', ['image', 'inspect', EVALUATOR_TAG, '--format', '{{.Id}}'], { encoding: 'utf8', shell: false });
process.stdout.write(`image id: ${inspect.stdout.trim()}\n`);
