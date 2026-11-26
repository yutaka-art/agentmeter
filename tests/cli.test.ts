import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { run } from '../src/cli/run.js';
import { COMMANDS } from '../src/cli/commands/registry.js';
import { ExitCode } from '../src/cli/exit-codes.js';
import { VERSION } from '../src/version.js';
import { REPO_ROOT } from './support/paths.js';

function invoke(argv: string[]): { code: number; stdout: string; stderr: string } {
  let stdout = '';
  let stderr = '';
  const code = run(argv, {
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
  });
  return { code, stdout, stderr };
}

describe('cli run()', () => {
  it('prints the version with --version', () => {
    assert.deepEqual(invoke(['--version']), { code: ExitCode.Success, stdout: `${VERSION}\n`, stderr: '' });
  });

  for (const argv of [['--help'], ['-h'], ['help'], []]) {
    it(`prints help for ${JSON.stringify(argv)}`, () => {
      const result = invoke(argv);
      assert.equal(result.code, ExitCode.Success);
      assert.match(result.stdout, /Usage: agentmeter <command>/);
      for (const command of COMMANDS) assert.ok(result.stdout.includes(command.name));
      assert.equal(result.stderr, '');
    });
  }

  it('rejects an unknown command with exit 2', () => {
    const result = invoke(['frobnicate']);
    assert.equal(result.code, ExitCode.InvalidConfiguration);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /unknown command 'frobnicate'/);
  });

  it('rejects an unknown global option with exit 2', () => {
    const result = invoke(['--bogus']);
    assert.equal(result.code, ExitCode.InvalidConfiguration);
    assert.match(result.stderr, /--bogus/);
  });

  for (const command of COMMANDS) {
    it(`fails explicitly for unimplemented '${command.name}' (never exit 0)`, () => {
      const result = invoke([command.name, '--model', 'x']);
      assert.equal(command.implemented, false);
      assert.notEqual(result.code, ExitCode.Success);
      assert.equal(result.code, ExitCode.InvalidConfiguration);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /not implemented/);
    });
  }
});

describe('cli entry point (compiled, child process)', () => {
  const entry = resolve(REPO_ROOT, '.test-dist', 'src', 'cli', 'index.js');
  const exec = (args: string[]) =>
    spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } });

  it('exits 0 with version', () => {
    const result = exec(['--version']);
    assert.equal(result.status, 0);
    assert.equal(result.stdout, `${VERSION}\n`);
  });

  it('exits 2 for an unknown command', () => {
    const result = exec(['nope']);
    assert.equal(result.status, 2);
  });

  it('exits non-zero for an unimplemented command', () => {
    const result = exec(['run', '--benchmark', 'B01']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
  });
});
