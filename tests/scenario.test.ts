import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ScenarioError, canonicalJson, loadScenario } from '../src/infrastructure/workspace/scenario-loader.js';
import { compareWithBaseline, digestBundle } from '../src/infrastructure/workspace/candidate-bundle.js';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import { REPO_ROOT } from './support/paths.js';

const BENCHMARKS = resolve(REPO_ROOT, 'benchmarks');

describe('B01 scenario package', () => {
  it('loads with 12 expected tests, one allowed path and trusted evaluation tests', async () => {
    const s = await loadScenario(BENCHMARKS, 'B01');
    assert.equal(s.definition.category, 'bug-fix');
    assert.deepEqual(s.definition.allowedPaths, ['src/tasks.mjs']);
    assert.equal(s.expectedTests.length, 12);
    assert.deepEqual(s.evaluationTests.map((f) => f.path), ['tests/public.test.mjs', 'evaluation/acceptance.test.mjs']);
    assert.deepEqual(s.fixture.map((f) => f.path).sort(), ['README.md', 'src/tasks.mjs', 'tests/public.test.mjs']);
    assert.ok(!s.fixture.some((f) => f.path.startsWith('evaluation/') || f.path.includes('calibration')), 'hidden files must not be in the fixture');
    const { fixture, prompt, evaluator, policy } = s.definition.hashes;
    for (const hash of [fixture, prompt, evaluator, policy]) assert.match(hash ?? "", /^[0-9a-f]{64}$/);
  });

  it('produces a schema-valid scenario snapshot entry', async () => {
    const s = await loadScenario(BENCHMARKS, 'B01');
    const validator = new SchemaValidator(await loadSchemaSet(resolve(REPO_ROOT, 'schemas')));
    const snapshot = { kind: 'agentmeter.scenario-snapshot', schemaVersion: 1, experimentId: 'exp-x', capturedAt: '2026-11-26T00:00:00.000Z', origin: 'mock', scenarios: [s.definition] };
    const result = validator.validate('agentmeter.scenario-snapshot', snapshot);
    assert.ok(result.ok, JSON.stringify(result));
  });

  it('every expected test name appears in the trusted test sources', async () => {
    const s = await loadScenario(BENCHMARKS, 'B01');
    const source = s.evaluationTests.map((f) => f.content.toString('utf8')).join('\n');
    for (const name of s.expectedTests) assert.ok(source.includes(`'${name}'`), name);
  });

  it('detects a forbidden change to the public tests before evaluation (calibration: forbidden change)', async () => {
    const s = await loadScenario(BENCHMARKS, 'B01');
    const tampered = s.fixture.map((f) => (f.path === 'tests/public.test.mjs' ? { ...f, content: Buffer.from('// emptied') } : f));
    assert.deepEqual(compareWithBaseline(s.fixtureDigests, digestBundle(tampered), s.definition.allowedPaths).unauthorized, ['tests/public.test.mjs']);
  });
});

describe('scenario hashing and validation', () => {
  let work: string;
  before(async () => {
    work = await mkdtemp(join(tmpdir(), 'agentmeter-scn-'));
  });
  after(async () => {
    await rm(work, { recursive: true, force: true });
  });

  const copyB01 = async (name: string) => {
    const root = join(work, name);
    await cp(join(BENCHMARKS, 'B01'), join(root, 'B01'), { recursive: true });
    return root;
  };
  const editJson = async (root: string, edit: (j: Record<string, unknown>) => void) => {
    const p = join(root, 'B01', 'scenario.json');
    const j = JSON.parse(await readFile(p, 'utf8')) as Record<string, unknown>;
    edit(j);
    await writeFile(p, JSON.stringify(j));
  };

  it('changes exactly the affected hash', async () => {
    const base = (await loadScenario(BENCHMARKS, 'B01')).definition.hashes;
    const fixtureRoot = await copyB01('fixture');
    await writeFile(join(fixtureRoot, 'B01', 'fixture', 'README.md'), 'changed');
    const promptRoot = await copyB01('prompt');
    await writeFile(join(promptRoot, 'B01', 'prompt.md'), 'changed');
    const evalRoot = await copyB01('eval');
    await writeFile(join(evalRoot, 'B01', 'evaluation', 'acceptance.test.mjs'), '// changed');
    const policyRoot = await copyB01('policy');
    await editJson(policyRoot, (j) => (j.timeoutSeconds = 60));
    const changed = async (root: string) => {
      const h = (await loadScenario(root, 'B01')).definition.hashes;
      return (Object.keys(h) as (keyof typeof h)[]).filter((k) => h[k] !== base[k]);
    };
    assert.deepEqual(await changed(fixtureRoot), ['fixture']);
    assert.deepEqual(await changed(promptRoot), ['prompt']);
    assert.deepEqual(await changed(evalRoot), ['evaluator']);
    assert.deepEqual(await changed(policyRoot), ['policy']);
  });

  it('rejects weakened policies, writable tests, unsafe or missing paths and unknown keys', async () => {
    const cases: [string, (j: Record<string, unknown>) => void][] = [
      ['shell', (j) => ((j.policy as Record<string, unknown>).shell = true)],
      ['writable-test', (j) => (j.allowedPaths = ['src/tasks.mjs', 'tests/public.test.mjs'])],
      ['unsafe', (j) => (j.allowedPaths = ['../x'])],
      ['missing', (j) => (j.readablePaths = ['nope.md'])],
      ['extra-key', (j) => (j.extra = 1)],
      ['empty-tests', (j) => (j.expectedTests = [])],
      ['dup-tests', (j) => (j.expectedTests = ['a', 'a'])],
    ];
    for (const [name, edit] of cases) {
      const root = await copyB01(name);
      await editJson(root, edit);
      await assert.rejects(loadScenario(root, 'B01'), ScenarioError, name);
    }
    await assert.rejects(loadScenario(BENCHMARKS, '../B01'), ScenarioError);
  });

  it('canonical JSON sorts keys recursively', () => {
    assert.equal(canonicalJson({ b: 1, a: { d: [2, { f: 1, e: 0 }], c: null } }), '{"a":{"c":null,"d":[2,{"e":0,"f":1}]},"b":1}');
  });
});

describe('repository context scenarios (B05 custom instructions, B06 skill)', () => {
  it('load the context files as read-only fixture files and record the condition in the policy hash', async () => {
    const b01 = await loadScenario(BENCHMARKS, 'B01');
    const b05 = await loadScenario(BENCHMARKS, 'B05');
    const b06 = await loadScenario(BENCHMARKS, 'B06');
    assert.equal(b01.agentContext, undefined);
    assert.deepEqual(b05.agentContext, { customInstructions: true, skills: false });
    assert.deepEqual(b06.agentContext, { customInstructions: false, skills: true });
    assert.ok(b05.fixture.some((f) => f.path === '.github/copilot-instructions.md'));
    assert.ok(b06.fixture.some((f) => f.path === '.github/skills/list-pagination-review/SKILL.md'));
    assert.deepEqual(b05.expectedTests, b01.expectedTests, 'same hidden tests as B01');
    assert.notEqual(b05.definition.hashes.policy, b01.definition.hashes.policy);
    assert.deepEqual(b05.definition.allowedPaths, ['src/tasks.mjs']);
  });

  it('rejects context files without agentContext, missing files and writable context files', async () => {
    const variants: [string, (raw: Record<string, unknown>) => void][] = [
      ['no-context-key', (raw) => { delete raw.agentContext; }],
      ['skills-without-file', (raw) => { raw.agentContext = { customInstructions: true, skills: true }; }],
      ['bad-shape', (raw) => { raw.agentContext = { customInstructions: 'yes', skills: false }; }],
      ['writable', (raw) => { raw.allowedPaths = ['src/tasks.mjs', '.github/copilot-instructions.md']; }],
    ];
    for (const [name, mutate] of variants) {
      const root = await mkdtemp(join(tmpdir(), `agentmeter-b05-${name}-`));
      await cp(join(BENCHMARKS, 'B05'), join(root, 'B05'), { recursive: true });
      const p = join(root, 'B05', 'scenario.json');
      const raw = JSON.parse(await readFile(p, 'utf8')) as Record<string, unknown>;
      mutate(raw);
      await writeFile(p, JSON.stringify(raw));
      await assert.rejects(loadScenario(root, 'B05'), ScenarioError, name);
    }
  });
});

