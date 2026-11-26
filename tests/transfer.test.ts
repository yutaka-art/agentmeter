import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareWithBaseline, digestBundle, validateBundle } from '../src/infrastructure/workspace/candidate-bundle.js';
import type { BundleFile } from '../src/infrastructure/workspace/candidate-bundle.js';
import { UnsafeTreeError, readTreeSafely } from '../src/infrastructure/workspace/safe-tree.js';
import { judge, parseEvaluatorResponse } from '../src/infrastructure/evaluation/evaluator-protocol.js';

const file = (path: string, text = 'x'): BundleFile => ({ path, content: Buffer.from(text) });
const codes = (files: BundleFile[], limits?: Parameters<typeof validateBundle>[1]) => validateBundle(files, limits).map((i) => i.code);

describe('candidate bundle validation', () => {
  it('accepts safe bundles', () => {
    assert.deepEqual(codes([file('src/tasks.mjs'), file('README.md')]), []);
  });
  it('rejects traversal, absolute, drive, backslash and dot paths (AT 3)', () => {
    for (const path of ['../x', '/etc/passwd', 'C:/x', 'a\\b', 'a/../b', '.git/config', 'node_modules/.bin/x']) {
      assert.ok(codes([file(path)]).includes('unsafe_path'), path);
    }
  });
  it('rejects case-insensitive duplicates and limit violations', () => {
    assert.ok(codes([file('a.js'), file('A.js')]).includes('duplicate_path'));
    const limits = { maxFiles: 2, maxFileBytes: 4, maxTotalBytes: 6 };
    assert.deepEqual(codes([file('a', '12345'), file('b', '1234'), file('c')], limits).sort(), ['bundle_too_large', 'file_too_large', 'too_many_files']);
  });
});

describe('baseline comparison (AT 5)', () => {
  const baseline = digestBundle([file('src/tasks.mjs', 'old'), file('tests/public.test.mjs', 't')]);
  it('allows changes only to allowed paths', () => {
    const report = compareWithBaseline(baseline, digestBundle([file('src/tasks.mjs', 'new'), file('tests/public.test.mjs', 't')]), ['src/tasks.mjs']);
    assert.deepEqual(report, { added: [], removed: [], modified: ['src/tasks.mjs'], unauthorized: [] });
  });
  it('flags modified, added and removed files outside allowed paths', () => {
    const report = compareWithBaseline(baseline, digestBundle([file('src/tasks.mjs', 'old'), file('tests/public.test.mjs', 'hacked'), file('evil.mjs')]), ['src/tasks.mjs']);
    assert.deepEqual(report.unauthorized, ['evil.mjs', 'tests/public.test.mjs']);
    const removed = compareWithBaseline(baseline, digestBundle([file('src/tasks.mjs', 'old')]), ['src/tasks.mjs']);
    assert.deepEqual(removed.unauthorized, ['tests/public.test.mjs']);
  });
});

describe('safe host tree reading (AT 4)', () => {
  let root: string;
  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'agentmeter-tree-'));
  });
  after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const fresh = async (name: string) => {
    const dir = join(root, name);
    await mkdir(join(dir, 'src'), { recursive: true });
    await writeFile(join(dir, 'src', 'a.mjs'), 'export const a = 1;\n');
    return dir;
  };
  const rejectsWith = async (dir: string, code: string) => {
    await assert.rejects(readTreeSafely(dir), (e: unknown) => e instanceof UnsafeTreeError && e.code === code);
  };

  it('reads regular files with relative POSIX paths', async () => {
    const dir = await fresh('ok');
    const files = await readTreeSafely(dir);
    assert.deepEqual(files.map((f) => [f.path, f.content.toString()]), [['src/a.mjs', 'export const a = 1;\n']]);
  });

  it('rejects directory junctions / symlinks', async () => {
    const dir = await fresh('junction');
    await symlink(root, join(dir, 'escape'), 'junction');
    await rejectsWith(dir, 'link');
  });

  it('rejects file symlinks when the platform allows creating them', async (t) => {
    const dir = await fresh('symlink');
    try {
      await symlink(join(dir, 'src', 'a.mjs'), join(dir, 'link.mjs'), 'file');
    } catch {
      t.skip('creating file symlinks requires privileges on this host');
      return;
    }
    await rejectsWith(dir, 'link');
  });

  it('rejects hardlinked files', async () => {
    const dir = await fresh('hardlink');
    await link(join(dir, 'src', 'a.mjs'), join(dir, 'src', 'b.mjs'));
    await rejectsWith(dir, 'hardlink');
  });

  it('rejects unsafe names and oversized trees', async () => {
    const dir = await fresh('names');
    await writeFile(join(dir, '.env'), 'SECRET=1');
    await rejectsWith(dir, 'unsafe_path');
    const big = await fresh('big');
    await writeFile(join(big, 'big.bin'), Buffer.alloc(2 * 1024 * 1024));
    await rejectsWith(big, 'file_too_large');
  });

  it('rejects a symlinked root', async () => {
    const dir = await fresh('target');
    const alias = join(root, 'alias');
    await symlink(dir, alias, 'junction');
    await rejectsWith(alias, 'unsafe_root');
  });
});

describe('evaluator response parsing (AT 10)', () => {
  const nonce = 'n'.repeat(64);
  const line = (body: Record<string, unknown>) =>
    `${JSON.stringify({ protocol: 'agentmeter.evaluator/1', nonce, childExitCode: 0, tests: [], harnessError: null, resultBytes: 0, ...body })}\n`;

  it('accepts a well-formed single line', () => {
    const parsed = parseEvaluatorResponse(line({ tests: [{ name: 't1', status: 'passed' }] }), nonce);
    assert.ok(parsed.ok);
  });

  it('rejects wrong nonce, extra lines, extra fields, non-JSON and oversize', () => {
    const cases: [string, string][] = [
      [line({ nonce: 'guess' }), 'nonce mismatch'],
      [`PASS\n${line({})}`, 'exactly one line'],
      [line({}) + line({}), 'exactly one line'],
      [line({}).trimEnd(), 'exactly one line'],
      [line({ extra: 1 }), 'unexpected response fields'],
      ['not json\n', 'not JSON'],
      [line({ protocol: 'other' }), 'protocol mismatch'],
      [line({ tests: [{ name: 't', status: 'ok' }] }), 'invalid test entry'],
      [`${'x'.repeat(70 * 1024)}\n`, 'too large'],
    ];
    for (const [stdout, reason] of cases) {
      const parsed = parseEvaluatorResponse(stdout, nonce);
      assert.ok(!parsed.ok && parsed.reason.includes(reason), `${reason}: ${JSON.stringify(parsed)}`);
    }
  });
});

describe('host judgment', () => {
  const expected = ['a', 'b'];
  const response = (tests: { name: string; status: 'passed' | 'failed' | 'skipped' }[], childExitCode: number | null = 0) => ({ childExitCode, tests, harnessError: null });

  it('passes only when every expected test passed exactly once', () => {
    assert.equal(judge(response([{ name: 'a', status: 'passed' }, { name: 'b', status: 'passed' }]), expected).status, 'passed');
  });
  it('fails on failing tests', () => {
    const verdict = judge(response([{ name: 'a', status: 'passed' }, { name: 'b', status: 'failed' }], 1), expected);
    assert.deepEqual([verdict.status, verdict.passed, verdict.failed, verdict.total], ['failed', 1, 1, 2]);
  });
  it('treats missing (early exit), extra, duplicated and skipped results as errors, never as passes', () => {
    for (const tests of [
      [{ name: 'a', status: 'passed' as const }],
      [],
      [{ name: 'a', status: 'passed' as const }, { name: 'b', status: 'passed' as const }, { name: 'c', status: 'passed' as const }],
      [{ name: 'a', status: 'passed' as const }, { name: 'a', status: 'passed' as const }, { name: 'b', status: 'passed' as const }],
      [{ name: 'a', status: 'passed' as const }, { name: 'b', status: 'skipped' as const }],
    ]) {
      assert.equal(judge(response(tests), expected).status, 'error', JSON.stringify(tests));
    }
  });
  it('rejects a non-zero runner exit even if all reported tests passed', () => {
    assert.equal(judge(response([{ name: 'a', status: 'passed' }, { name: 'b', status: 'passed' }], 1), expected).status, 'error');
  });
  it('reports harness errors and empty expectations as errors', () => {
    assert.equal(judge({ childExitCode: null, tests: [], harnessError: 'x' }, expected).status, 'error');
    assert.equal(judge(response([]), []).status, 'error');
  });
});
