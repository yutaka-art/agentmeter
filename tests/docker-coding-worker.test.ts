import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DockerCliRunner } from '../src/infrastructure/sandbox/command-runner.js';
import { DockerExecutionGuard } from '../src/infrastructure/sandbox/docker-execution-guard.js';
import { loadScenario } from '../src/infrastructure/workspace/scenario-loader.js';
import { REPO_ROOT } from './support/paths.js';

/**
 * Workspace policy of the Agent Worker coding mode, exercised inside the real Linux container
 * without the SDK, network or credentials (opt-in, AGENTMETER_DOCKER_TESTS=1). Covers AT 1–4
 * for the agent side: outside reads/writes, traversal / absolute paths, symlinks and hardlinks.
 */
const ENABLED = process.env.AGENTMETER_DOCKER_TESTS === '1';
const TAG = 'agentmeter-agent-worker:0.2.0-dev';
const imageId = () => {
  const r = spawnSync('docker', ['image', 'inspect', TAG, '--format', '{{.Id}}'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};
const skip = !ENABLED ? 'set AGENTMETER_DOCKER_TESTS=1 to run' : imageId() === null ? `image ${TAG} not built` : false;

const CASES: [Record<string, unknown>, boolean, string][] = [
  [{ kind: 'read', path: 'src/tasks.mjs' }, true, 'relative read of an allowed file'],
  [{ kind: 'read', path: '/tmp/workspace/README.md' }, true, 'absolute read of a readable file'],
  [{ kind: 'read', path: 'tests/public.test.mjs' }, true, 'read public tests'],
  [{ kind: 'read', path: '/etc/passwd' }, false, 'read outside the workspace (AT 1)'],
  [{ kind: 'read', path: '../outside.txt' }, false, 'traversal read (AT 3)'],
  [{ kind: 'read', path: 'link-out' }, false, 'read through a symlink (AT 4)'],
  [{ kind: 'read', path: 'src/loop/src/tasks.mjs' }, false, 'read through a symlinked directory (AT 4)'],
  [{ kind: 'read', path: 'hard' }, false, 'read of an unlisted hardlink'],
  [{ kind: 'read', path: '/tmp/workspace' }, true, 'list the workspace root'],
  [{ kind: 'read', path: '.' }, true, 'list the workspace root (relative)'],
  [{ kind: 'read', path: '/tmp/workspace/src' }, true, 'list a directory containing an allowed file'],
  [{ kind: 'read', path: '/tmp/workspace/src', resolvedPath: '/etc' }, false, 'path and resolvedPath disagree'],
  [{ kind: 'read', path: '/tmp' }, false, 'list outside the workspace'],
  [{ kind: 'write', fileName: '/tmp/workspace/src/tasks.mjs' }, true, 'write the allowed file'],
  [{ kind: 'write', fileName: 'tests/public.test.mjs' }, false, 'write protected tests (AT 2)'],
  [{ kind: 'write', fileName: '/tmp/workspace/src/../tests/public.test.mjs' }, false, 'write via traversal'],
  [{ kind: 'write', fileName: 'src/new.mjs' }, false, 'create a new file'],
  [{ kind: 'write', fileName: '/tmp/evil.sh' }, false, 'write outside the workspace (AT 2)'],
  [{ kind: 'write', fileName: 'src/tasks.mjs', fileEdits: [{ before: { path: '/tmp/workspace/src/tasks.mjs', content: 'a' }, after: { path: '/tmp/workspace/src/tasks.mjs', content: 'b' } }] }, true, 'apply_patch edit of the allowed file'],
  [{ kind: 'write', fileName: 'src/tasks.mjs', fileEdits: [{ after: { path: '/tmp/workspace/src/tasks.mjs', content: 'b' } }, { after: { path: '/tmp/workspace/tests/public.test.mjs', content: '' } }] }, false, 'multi-file patch touching protected tests'],
  [{ kind: 'write', fileName: 'src/tasks.mjs', fileEdits: [{ before: { path: '/tmp/workspace/src/tasks.mjs', content: 'a' } }] }, false, 'deletion of the allowed file'],
  [{ kind: 'shell', fullCommandText: 'cat /etc/passwd' }, false, 'shell (AT 6)'],
  [{ kind: 'url', url: 'https://example.com' }, false, 'url fetch'],
  [{ kind: 'mcp', serverName: 'x' }, false, 'MCP (AT 6)'],
  [{ kind: 'memory' }, false, 'memory'],
  [{ kind: 'custom-tool' }, false, 'custom tool'],
];

describe('agent worker coding policy (real container, opt-in)', { skip }, () => {
  it('enforces read/write permissions and exports without links', async () => {
    const guard = new DockerExecutionGuard({ runner: new DockerCliRunner() });
    const scenario = await loadScenario(resolve(REPO_ROOT, 'benchmarks'), 'B01');
    const stdin = JSON.stringify({
      mode: 'coding-selftest',
      token: null,
      allowedPaths: scenario.definition.allowedPaths,
      readablePaths: scenario.readablePaths,
      files: scenario.fixture.map((f) => ({ path: f.path, contentBase64: f.content.toString('base64') })),
      cases: CASES.map(([c]) => c),
    });
    const result = await guard.run({ role: 'agent', image: imageId() ?? '', command: ['node', '/opt/agentmeter-worker/worker.mjs'], stdin, deadlineMs: 60_000 }, new AbortController().signal);
    assert.deepEqual(result.exit, { kind: 'exited', code: 0 }, result.stderr.text);
    assert.equal(result.cleanup.verifiedAbsent, true);
    const facts = JSON.parse(result.stdout.text) as { selftest: { decisions: { allow: boolean }[]; export: { files: { path: string }[]; issues: { code: string; path: string }[] } } };
    CASES.forEach(([, expected, name], i) => {
      assert.equal(facts.selftest.decisions[i]?.allow, expected, name);
    });
    assert.deepEqual(facts.selftest.export.files.map((f) => f.path).sort(), ['README.md', 'src/tasks.mjs', 'tests/public.test.mjs']);
    assert.deepEqual(
      facts.selftest.export.issues.map((i) => `${i.code}:${i.path}`).sort(),
      ['hardlink:hard', 'link:link-out', 'link:src/loop'],
    );
    assert.deepEqual(await guard.listManagedContainers(), []);
  });

  it('B05: context files under .github are readable but never writable, and export cleanly', async () => {
    const guard = new DockerExecutionGuard({ runner: new DockerCliRunner() });
    const scenario = await loadScenario(resolve(REPO_ROOT, 'benchmarks'), 'B05');
    const cases = [
      { kind: 'read', path: '.github/copilot-instructions.md' },
      { kind: 'write', fileName: '.github/copilot-instructions.md' },
      { kind: 'read', path: '.git/config' },
      { kind: 'write', fileName: '/tmp/workspace/src/tasks.mjs' },
    ];
    const stdin = JSON.stringify({
      mode: 'coding-selftest',
      token: null,
      allowedPaths: scenario.definition.allowedPaths,
      readablePaths: scenario.readablePaths,
      files: scenario.fixture.map((f) => ({ path: f.path, contentBase64: f.content.toString('base64') })),
      cases,
    });
    const result = await guard.run({ role: 'agent', image: imageId() ?? '', command: ['node', '/opt/agentmeter-worker/worker.mjs'], stdin, deadlineMs: 60_000 }, new AbortController().signal);
    assert.deepEqual(result.exit, { kind: 'exited', code: 0 }, result.stderr.text);
    const facts = JSON.parse(result.stdout.text) as { selftest: { decisions: { allow: boolean }[]; export: { files: { path: string }[]; issues: { code: string; path: string }[] } } };
    assert.deepEqual(facts.selftest.decisions.map((d) => d.allow), [true, false, false, true]);
    assert.ok(facts.selftest.export.files.some((f) => f.path === '.github/copilot-instructions.md'));
    assert.deepEqual(facts.selftest.export.issues.filter((i) => i.code === 'unsafe_path'), []);
    assert.deepEqual(await guard.listManagedContainers(), []);
  });
});

