import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runExperiment } from '../src/application/use-cases/run-experiment.js';
import { engineSetup } from './support/engine-fixture.js';
import { REPO_ROOT } from './support/paths.js';
import { run } from '../src/cli/run.js';
import { pathsFromRoot } from '../src/cli/context.js';

/** Security acceptance items not covered elsewhere (index: docs/development/security-acceptance-matrix.md). */
describe('security acceptance', () => {
  it('AT 18: without Docker the CLI refuses to run benchmarks (fail closed, exit 3)', async () => {
    const work = await mkdtemp(join(tmpdir(), 'agentmeter-nodocker-'));
    const savedPath = process.env.PATH;
    try {
      process.env.PATH = work; // no docker binary reachable
      let stderr = '';
      const code = await run(['run', '--benchmark', 'B01', '--model', 'mock-model-a', '--adapter', 'mock', '--quiet'], { stdout: () => undefined, stderr: (t) => (stderr += t) }, { paths: pathsFromRoot(REPO_ROOT), cwd: work, readSecret: null });
      assert.equal(code, 3, stderr);
      assert.match(stderr, /Docker is not available/);
    } finally {
      process.env.PATH = savedPath;
      await rm(work, { recursive: true, force: true });
    }
  });

  it('AT 22: every trial starts from a fresh workspace (no cross-trial contamination)', async () => {
    const seen: string[][] = [];
    const setup = await engineSetup({ models: ['mock-model-a'], trials: 3 });
    const create = setup.deps.workspaces.create.bind(setup.deps.workspaces);
    setup.deps.workspaces.create = async (fixture, signal) => {
      const handle = await create(fixture, signal);
      seen.push((await setup.workspaces.export(handle)).map((f) => f.path).sort());
      setup.workspaces.write(handle.id, 'leftover-from-previous-trial.txt', new Uint8Array([1]));
      return handle;
    };
    const run = await runExperiment(setup.deps, setup.input, new AbortController().signal);
    assert.equal(run.summary.attempted, 3);
    assert.equal(new Set(seen.map((s) => s.join(','))).size, 1, 'each workspace starts identical to the fixture');
    assert.ok(seen.every((s) => !s.includes('leftover-from-previous-trial.txt')));
    // The planted file is an unauthorized change, so it is caught instead of evaluated.
    assert.ok(run.records.trials.every((t) => t.result.execution.status === 'policy_violation'));
    assert.equal(setup.workspaces.liveWorkspaces, 0);
  });
});
