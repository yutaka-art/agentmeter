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
  if (JSON.stringify(Object.keys(raw).sort()) !== JSON.stringify(SCENARIO_KEYS)) throw new ScenarioError('scenario.json has unexpected or missing keys');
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
  if (allowedPaths.length === 0 || expectedTests.length === 0 || testPaths.length === 0) throw new ScenarioError('allowedPaths, evaluationTests and expectedTests must not be empty');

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
      evaluator: sha256(`${listingHash(digestBundle(evaluationTests))}${canonicalJson(expectedTests)}`),
      policy: sha256(canonicalJson({ allowedPaths, readablePaths, policy, timeoutSeconds, evaluationTimeoutSeconds })),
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
  };
}
