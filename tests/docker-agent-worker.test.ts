import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { DockerCliRunner } from '../src/infrastructure/sandbox/command-runner.js';
import { DockerExecutionGuard } from '../src/infrastructure/sandbox/docker-execution-guard.js';
import { buildDockerRunArgs } from '../src/infrastructure/sandbox/container-policy.js';

/**
 * Opt-in Agent Worker tests (AGENTMETER_DOCKER_TESTS=1; image from `npm run build:agent-worker`).
 * network none, no real credential: a dummy token checks the stdin-only path and residue.
 */
const ENABLED = process.env.AGENTMETER_DOCKER_TESTS === '1';
const TAG = 'agentmeter-agent-worker:0.2.0-dev';
const DUMMY_TOKEN = 'ghp_AGENTMETERDUMMY0000000000000000000000';

const imageId = (): string | null => {
  const r = spawnSync('docker', ['image', 'inspect', TAG, '--format', '{{.Id}}'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};

const guard = new DockerExecutionGuard({ runner: new DockerCliRunner() });
let image = '';

interface ProbeFacts {
  protocol: string;
  checks: Record<string, unknown>;
  residual: Record<string, number>;
  error?: string;
}

async function probe(token: string | null): Promise<{ facts: ProbeFacts; stdout: string; stderr: string }> {
  const result = await guard.run(
    { role: 'agent', image, command: ['node', '/opt/agentmeter-worker/worker.mjs'], stdin: JSON.stringify({ mode: 'probe', token }), deadlineMs: 60_000 },
    new AbortController().signal,
  );
  assert.deepEqual(result.exit, { kind: 'exited', code: 0 }, result.stderr.text);
  assert.equal(result.cleanup.verifiedAbsent, true);
  return { facts: JSON.parse(result.stdout.text) as ProbeFacts, stdout: result.stdout.text, stderr: result.stderr.text };
}

const skip = !ENABLED ? 'set AGENTMETER_DOCKER_TESTS=1 to run' : imageId() === null ? `image ${TAG} not built (npm run build:agent-worker)` : false;

describe('agent worker image (real Docker, opt-in)', { skip }, () => {
  before(() => {
    image = imageId() ?? '';
  });
  after(async () => {
    assert.deepEqual(await guard.listManagedContainers(), []);
  });

  it('has CA certificates, imports SDK 2.0.1 and starts/stops it offline (IMP-048/049)', async () => {
    const { facts } = await probe(null);
    assert.equal(facts.error, undefined);
    assert.equal(facts.checks.certificates, 'present');
    assert.ok(Number(facts.checks.certificateCount) > 100);
    assert.equal(facts.checks.sdkImport, 'ok');
    assert.deepEqual(facts.checks.sdkExports, ['CopilotClient', 'RuntimeConnection']);
    assert.equal(facts.checks.sdkStart, 'ok');
    assert.equal(facts.checks.sdkStop, 'ok');
    assert.deepEqual(facts.checks.envCredentialKeys, []);
  });

  it('receives the credential via stdin only and leaves no residue in output or files (IMP-052, AT 17)', async () => {
    const { facts, stdout, stderr } = await probe(DUMMY_TOKEN);
    assert.equal(stdout.includes(DUMMY_TOKEN), false, 'stdout must not contain the credential');
    assert.equal(stderr.includes(DUMMY_TOKEN), false, 'stderr must not contain the credential');
    assert.equal(facts.residual.credentialInFiles, 0, 'no file under /tmp may contain the credential');
    assert.equal(facts.residual.credentialInChildEnvAfterStop, 0, 'no process may hold the credential in env after stop');
    // Known residual risk (isolation-policy.md): the SDK passes the token to its runtime process env while running.
    assert.equal(typeof facts.residual.credentialInChildEnvPids, 'number');
  });

  it('never puts the credential in docker arguments', () => {
    const args = buildDockerRunArgs({ role: 'agent', image, command: ['node', 'worker.mjs'], stdin: DUMMY_TOKEN, deadlineMs: 1000 }, '00000000-0000-4000-8000-0000000000aa');
    assert.equal(args.join(' ').includes(DUMMY_TOKEN), false);
  });

  it('image config and history contain no credential-like values', () => {
    const config = spawnSync('docker', ['image', 'inspect', image, '--format', '{{json .Config}}'], { encoding: 'utf8' });
    const history = spawnSync('docker', ['history', '--no-trunc', '--format', '{{.CreatedBy}}', image], { encoding: 'utf8' });
    for (const text of [config.stdout, history.stdout]) {
      assert.doesNotMatch(text, /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|TOKEN=|PAT=/);
    }
    const env = (JSON.parse(config.stdout) as { Env: string[]; User: string }).Env;
    assert.deepEqual(env.map((e) => e.split('=')[0]).sort(), ['COPILOT_SDK_DEFAULT_CONNECTION', 'HOME', 'NODE_ENV', 'NODE_VERSION', 'PATH', 'YARN_VERSION']);
  });
});
