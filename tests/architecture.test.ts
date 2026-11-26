import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { checkImport, extractImports, layerOf, scanSourceTree } from './support/import-scanner.js';
import { REPO_ROOT, SRC_ROOT } from './support/paths.js';

const DESIGNED_DIRECTORIES = [
  'src/cli/commands',
  'src/application/use-cases',
  ...['benchmark', 'catalog', 'evaluation', 'cost', 'stats', 'profiling', 'models', 'errors'].map((d) => `src/domain/${d}`),
  ...['agent-adapter', 'session', 'workspace', 'evaluator', 'result-repository', 'execution-guard', 'clock'].map(
    (d) => `src/ports/${d}`,
  ),
  ...['copilot', 'mock', 'storage', 'workspace', 'sandbox', 'evaluation', 'telemetry', 'reporting'].map(
    (d) => `src/infrastructure/${d}`,
  ),
  'benchmarks',
  'schemas',
  'sandbox',
  'templates/dashboard',
  'tests',
  'examples',
  'docs',
  'scripts',
];

describe('repository layout', () => {
  it('contains every directory of the approved layout', async () => {
    for (const dir of DESIGNED_DIRECTORIES) {
      const info = await stat(resolve(REPO_ROOT, dir)).catch(() => undefined);
      assert.ok(info?.isDirectory(), `missing directory: ${dir}`);
    }
  });
});

describe('layer boundaries', () => {
  it('the current source tree has no boundary violations', async () => {
    assert.deepEqual(await scanSourceTree(SRC_ROOT), []);
  });

  it('extracts static, type-only, dynamic, re-export and require specifiers', () => {
    const source = [
      "import { a } from './a.js';",
      "import type { B } from '../b.js';",
      "import 'side-effect';",
      "export { c } from 'node:fs';",
      "const d = await import('docker-lib');",
      "const e = require('child_process');",
    ].join('\n');
    assert.deepEqual(extractImports(source).sort(), ['../b.js', './a.js', 'child_process', 'docker-lib', 'node:fs', 'side-effect']);
  });

  it('classifies layers', () => {
    assert.equal(layerOf('domain/cost/x.ts'), 'domain');
    assert.equal(layerOf('infrastructure\\copilot\\x.ts'), 'infrastructure');
    assert.equal(layerOf('version.ts'), 'other');
  });

  it('rejects domain imports of runtime, SDK, Docker and other layers', () => {
    const from = 'domain/cost/calculator.ts';
    for (const specifier of ['node:fs', 'fs', 'child_process', 'path', '@github/copilot-sdk', '@microsoft/copilot-sdk', 'dockerode', 'ajv', 'ajv/dist/2020.js', 'ajv-formats']) {
      assert.ok(checkImport(from, specifier), `expected violation for ${specifier}`);
    }
    for (const specifier of ['../../infrastructure/storage/x.js', '../../ports/clock/clock.js', '../../application/use-cases/u.js', '../../cli/run.js']) {
      assert.ok(checkImport(from, specifier), `expected violation for ${specifier}`);
    }
  });

  it('allows domain-internal imports', () => {
    assert.equal(checkImport('domain/cost/calculator.ts', '../models/model.js'), undefined);
    assert.equal(checkImport('domain/cost/calculator.ts', './rule.js'), undefined);
  });

  it('rejects application/ports imports of infrastructure or cli, and allows ports/domain', () => {
    assert.ok(checkImport('application/use-cases/run.ts', '../../infrastructure/copilot/adapter.js'));
    assert.ok(checkImport('ports/session/session.ts', '../../cli/run.js'));
    assert.equal(checkImport('application/use-cases/run.ts', '../../ports/session/session.js'), undefined);
    assert.equal(checkImport('application/use-cases/run.ts', '../../domain/models/model.js'), undefined);
  });
});
