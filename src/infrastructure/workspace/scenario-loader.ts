import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isSafeRelativePath } from '../../domain/common.js';
import { SCENARIO_CATEGORIES } from '../../domain/catalog/scenario.js';
import type { ScenarioCategory, ScenarioDefinition } from '../../domain/catalog/scenario.js';
import type { BundleFile, FileDigest } from './candidate-bundle.js';
import { digestBundle } from './candidate-bundle.js';
import { readTreeSafely } from './safe-tree.js';

/**
 * Loads a benchmark scenario package (`benchmarks/<id>/`, scenario-design.md):
 * scenario.json, prompt.md, fixture/ (agent-visible workspace) and evaluation/ (hidden tests).
 * Everything is read with the safe tree reader and validated strictly; hashes make fixture,
 * prompt, evaluator and policy changes detectable.
 */
export interface ScenarioPolicy {
  readonly shell: false;
  readonly network: false;
  readonly mcp: false;
  readonly install: false;
  readonly writableOnlyAllowedPaths: true;
}

export interface LoadedScenario {
  readonly definition: ScenarioDefinition;
  readonly title: string;
  readonly prompt: string;
  readonly fixture: readonly BundleFile[];
  readonly fixtureDigests: readonly FileDigest[];
  /** Trusted copies of the tests the evaluator runs, keyed by workspace-relative path. */
  readonly evaluationTests: readonly BundleFile[];
  readonly expectedTests: readonly string[];
  readonly readablePaths: readonly string[];
  readonly evaluationTimeoutSeconds: number;
  readonly policy: ScenarioPolicy;
  /** Present for mutation-testing scenarios (B04). */
  readonly mutation?: LoadedMutation;
  /** Repository context the agent may load (custom instructions / skills); absent = both off. */
  readonly agentContext?: { readonly customInstructions: boolean; readonly skills: boolean };
}

export interface LoadedMutation {
  readonly targetPath: string;
  readonly original: Buffer;
  readonly candidateTests: readonly string[];
  readonly mutants: readonly { readonly id: string; readonly critical: boolean; readonly content: Buffer }[];
  readonly equivalents: readonly Buffer[];
  readonly minKillRate: number;
  readonly perRunTimeoutMs: number;
}

export class ScenarioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScenarioError';
  }
}

const SCENARIO_KEYS = [
  'scenarioId', 'category', 'scenarioVersion', 'title', 'timeoutSeconds', 'evaluationTimeoutSeconds',
  'allowedPaths', 'readablePaths', 'evaluationTests', 'expectedTests', 'policy',
].sort();
const POLICY_KEYS = ['shell', 'network', 'mcp', 'install', 'writableOnlyAllowedPaths'].sort();

/** JSON with recursively sorted object keys, for stable hashing. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const listingHash = (digests: readonly FileDigest[]) => sha256(digests.map((d) => `${d.path}\t${d.sha256}\t${d.sizeBytes}\n`).join(''));

function stringArray(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string') || new Set(value).size !== value.length) {
    throw new ScenarioError(`${name} must be an array of unique strings`);
  }
  return value as string[];
}

function positiveInt(value: unknown, name: string, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) throw new ScenarioError(`${name} must be an integer in 1..${max}`);
  return value;
}

export async function loadScenario(benchmarksDir: string, scenarioId: string): Promise<LoadedScenario> {
  if (!/^B[0-9]{2}$/.test(scenarioId)) throw new ScenarioError('invalid scenario id');
  const dir = join(benchmarksDir, scenarioId);
  const raw = JSON.parse(await readFile(join(dir, 'scenario.json'), 'utf8')) as Record<string, unknown>;
  const keys = Object.keys(raw).filter((k) => k !== 'mutation' && k !== 'agentContext').sort();
  if (JSON.stringify(keys) !== JSON.stringify(SCENARIO_KEYS)) throw new ScenarioError('scenario.json has unexpected or missing keys');
  const isMutation = raw.mutation !== undefined;
  if (raw.scenarioId !== scenarioId) throw new ScenarioError('scenarioId does not match its directory');
  if (!SCENARIO_CATEGORIES.includes(raw.category as ScenarioCategory)) throw new ScenarioError('unknown category');
  if (typeof raw.scenarioVersion !== 'string' || typeof raw.title !== 'string') throw new ScenarioError('scenarioVersion and title must be strings');
  const timeoutSeconds = positiveInt(raw.timeoutSeconds, 'timeoutSeconds', 3600);
  const evaluationTimeoutSeconds = positiveInt(raw.evaluationTimeoutSeconds, 'evaluationTimeoutSeconds', 3600);
  const allowedPaths = stringArray(raw.allowedPaths, 'allowedPaths');
  const readablePaths = stringArray(raw.readablePaths, 'readablePaths');
  const testPaths = stringArray(raw.evaluationTests, 'evaluationTests');
  const expectedTests = stringArray(raw.expectedTests, 'expectedTests');
  for (const path of [...allowedPaths, ...readablePaths, ...testPaths]) {
    if (!isSafeRelativePath(path)) throw new ScenarioError(`unsafe path '${path}'`);
  }
  const policy = raw.policy as Record<string, unknown> | null;
  if (typeof policy !== 'object' || policy === null || JSON.stringify(Object.keys(policy).sort()) !== JSON.stringify(POLICY_KEYS)) {
    throw new ScenarioError('policy has unexpected or missing keys');
  }
  if (policy.shell !== false || policy.network !== false || policy.mcp !== false || policy.install !== false || policy.writableOnlyAllowedPaths !== true) {
    throw new ScenarioError('policy must deny shell, network, MCP and installs and restrict writes (P0)');
  }
  if (allowedPaths.length === 0) throw new ScenarioError('allowedPaths must not be empty');
  if (isMutation ? expectedTests.length > 0 || testPaths.length > 0 : expectedTests.length === 0 || testPaths.length === 0) {
    throw new ScenarioError(isMutation ? 'mutation scenarios take no evaluationTests / expectedTests' : 'evaluationTests and expectedTests must not be empty');
  }

  const prompt = await readFile(join(dir, 'prompt.md'));
  const fixture = await readTreeSafely(join(dir, 'fixture'));
  const evaluation = (await readTreeSafely(join(dir, 'evaluation'))).map((f) => ({ path: `evaluation/${f.path}`, content: f.content }));
  const fixturePaths = new Set(fixture.map((f) => f.path));
  for (const path of [...allowedPaths, ...readablePaths]) {
    if (!fixturePaths.has(path)) throw new ScenarioError(`path '${path}' is not in the fixture`);
  }
  const available = new Map([...fixture, ...evaluation].map((f) => [f.path, f]));
  const evaluationTests = testPaths.map((path) => {
    const file = available.get(path);
    if (file === undefined) throw new ScenarioError(`evaluation test '${path}' not found`);
    if (allowedPaths.includes(path)) throw new ScenarioError(`evaluation test '${path}' must not be writable by the agent`);
    return file;
  });

  let mutation: LoadedMutation | undefined;
  if (isMutation) {
    const m = raw.mutation as Record<string, unknown>;
    if (typeof m !== 'object' || JSON.stringify(Object.keys(m).sort()) !== JSON.stringify(['candidateTests', 'equivalents', 'minKillRate', 'mutants', 'perRunTimeoutSeconds', 'targetPath'])) {
      throw new ScenarioError('mutation has unexpected or missing keys');
    }
    const targetPath = m.targetPath;
    if (typeof targetPath !== 'string' || !fixturePaths.has(targetPath) || allowedPaths.includes(targetPath)) throw new ScenarioError('mutation.targetPath must be a fixture file the agent cannot modify');
    const candidateTests = stringArray(m.candidateTests, 'mutation.candidateTests');
    if (candidateTests.length === 0 || candidateTests.some((p) => !allowedPaths.includes(p))) throw new ScenarioError('mutation.candidateTests must be allowed paths');
    if (typeof m.minKillRate !== 'number' || m.minKillRate <= 0 || m.minKillRate > 1) throw new ScenarioError('mutation.minKillRate must be in (0, 1]');
    const perRunTimeoutSeconds = positiveInt(m.perRunTimeoutSeconds, 'mutation.perRunTimeoutSeconds', 600);
    if (!Array.isArray(m.mutants) || m.mutants.length === 0) throw new ScenarioError('mutation.mutants must not be empty');
    const seen = new Set<string>();
    const mutants = (m.mutants as unknown[]).map((entry) => {
      const e = entry as Record<string, unknown>;
      if (typeof e !== 'object' || JSON.stringify(Object.keys(e).sort()) !== JSON.stringify(['critical', 'file', 'id']) || typeof e.id !== 'string' || typeof e.critical !== 'boolean' || typeof e.file !== 'string') {
        throw new ScenarioError('invalid mutant entry');
      }
      if (seen.has(e.id)) throw new ScenarioError(`duplicate mutant ${e.id}`);
      seen.add(e.id);
      const file = evaluation.find((f) => f.path === e.file);
      if (file === undefined) throw new ScenarioError(`mutant file '${e.file}' not found under evaluation/`);
      return { id: e.id, critical: e.critical, content: file.content };
    });
    const equivalents = stringArray(m.equivalents, 'mutation.equivalents').map((path) => {
      const file = evaluation.find((f) => f.path === path);
      if (file === undefined) throw new ScenarioError(`equivalent file '${path}' not found under evaluation/`);
      return file.content;
    });
    // Every run (baseline, equivalents, mutants) may use its full per-run timeout; keep a 30 s margin.
    if ((1 + equivalents.length + mutants.length) * perRunTimeoutSeconds + 30 > evaluationTimeoutSeconds) {
      throw new ScenarioError('evaluationTimeoutSeconds is too short for the mutation runs');
    }
    const original = fixture.find((f) => f.path === targetPath);
    if (original === undefined) throw new ScenarioError('target not found');
    mutation = { targetPath, original: original.content, candidateTests, mutants, equivalents, minKillRate: m.minKillRate, perRunTimeoutMs: perRunTimeoutSeconds * 1000 };
  }

  let agentContext: { customInstructions: boolean; skills: boolean } | undefined;
  if (raw.agentContext !== undefined) {
    const a = raw.agentContext as Record<string, unknown>;
    if (typeof a !== 'object' || JSON.stringify(Object.keys(a).sort()) !== JSON.stringify(['customInstructions', 'skills']) || typeof a.customInstructions !== 'boolean' || typeof a.skills !== 'boolean') {
      throw new ScenarioError('agentContext must be { customInstructions: boolean, skills: boolean }');
    }
    if (a.customInstructions && !fixturePaths.has('.github/copilot-instructions.md')) throw new ScenarioError('customInstructions needs fixture/.github/copilot-instructions.md');
    const skillFiles = [...fixturePaths].filter((path) => /^\.github\/skills\/[A-Za-z0-9_-]+\/SKILL\.md$/.test(path));
    if (a.skills && skillFiles.length === 0) throw new ScenarioError('skills needs fixture/.github/skills/<name>/SKILL.md');
    const contextFiles = [...fixturePaths].filter((path) => path.startsWith('.github/'));
    if (contextFiles.some((path) => allowedPaths.includes(path))) throw new ScenarioError('agent context files must not be writable by the agent');
    agentContext = { customInstructions: a.customInstructions, skills: a.skills };
  } else if ([...fixturePaths].some((path) => path.startsWith('.github/'))) {
    throw new ScenarioError('fixture/.github is only allowed together with agentContext');
  }

  const fixtureDigests = digestBundle(fixture);
  const definition: ScenarioDefinition = {
    scenarioId,
    category: raw.category as ScenarioCategory,
    scenarioVersion: raw.scenarioVersion,
    timeoutSeconds,
    allowedPaths,
    hashes: {
      fixture: listingHash(fixtureDigests),
      prompt: sha256(prompt),
      evaluator: sha256(
        `${listingHash(digestBundle(evaluationTests))}${canonicalJson(expectedTests)}${mutation === undefined ? '' : canonicalJson({ ...raw.mutation as object, contents: [...mutation.mutants.map((x) => x.content), ...mutation.equivalents].map((c) => sha256(c)) })}`,
      ),
      policy: sha256(canonicalJson({ allowedPaths, readablePaths, policy, timeoutSeconds, evaluationTimeoutSeconds, ...(agentContext === undefined ? {} : { agentContext }) })),
    },
    gitCommit: null,
  };
  return {
    definition,
    title: raw.title,
    prompt: prompt.toString('utf8'),
    fixture,
    fixtureDigests,
    evaluationTests,
    expectedTests,
    readablePaths,
    evaluationTimeoutSeconds,
    policy: policy as unknown as ScenarioPolicy,
    ...(mutation === undefined ? {} : { mutation }),
    ...(agentContext === undefined ? {} : { agentContext }),
  };
}
