// Runs the opt-in real-Docker tests (no network, no credentials). Requires a local Docker engine
// and the digest-pinned base image from STEP 05-01 to be present locally.
import { spawnSync } from 'node:child_process';

const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '.test-dist/tests/docker-integration.test.js', '.test-dist/tests/docker-evaluator.test.js', '.test-dist/tests/docker-agent-worker.test.js', '.test-dist/tests/docker-egress.test.js', '.test-dist/tests/docker-calibration.test.js', '.test-dist/tests/docker-engine.test.js', '.test-dist/tests/docker-coding-worker.test.js', '.test-dist/tests/docker-cli.test.js', '.test-dist/tests/docker-e2e.test.js'], {
  stdio: 'inherit',
  env: { ...process.env, AGENTMETER_DOCKER_TESTS: '1' },
});
process.exit(result.status ?? 1);
