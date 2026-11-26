import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { SchemaValidator, loadSchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import type { SchemaSet } from '../src/infrastructure/storage/schema-validator.js';
import type { SchemaKind } from '../src/domain/schema-kinds.js';
import { MISSING_REASONS, ORIGINS, ADAPTER_IDS } from '../src/domain/common.js';
import { EXECUTION_STATUSES, ELIGIBILITY_STATUSES, EFFORT_STATUSES } from '../src/domain/benchmark/trial.js';
import { EXECUTION_STRATEGIES } from '../src/domain/benchmark/plan.js';
import { EXPERIMENT_STATUSES } from '../src/domain/benchmark/manifest.js';
import { EVALUATION_STATUSES } from '../src/domain/evaluation/evaluation.js';
import { MODEL_MATCH_STATUSES, CAPABILITY_STATES } from '../src/domain/models/model-snapshot.js';
import { SCENARIO_CATEGORIES } from '../src/domain/catalog/scenario.js';
import { USAGE_COMPLETENESS } from '../src/domain/profiling/usage.js';
import { AGENT_EVENT_TYPES, AGENT_EVENT_SOURCES } from '../src/domain/profiling/agent-event.js';
import { SCHEMA_KINDS } from '../src/domain/schema-kinds.js';
import * as fx from './fixtures/experiment.js';
import { REPO_ROOT } from './support/paths.js';

let schemas: SchemaSet;
let validator: SchemaValidator;

before(async () => {
  schemas = await loadSchemaSet(resolve(REPO_ROOT, 'schemas'));
  validator = new SchemaValidator(schemas);
});

function codes(kind: SchemaKind, data: unknown): string[] {
  const result = validator.validate(kind, data);
  return result.ok ? [] : result.issues.map((issue) => issue.code);
}

function assertRejected(kind: SchemaKind, data: unknown, expectedCode?: string): void {
  const result = validator.validate(kind, data);
  if (result.ok) assert.fail(`expected ${kind} to be rejected`);
  if (expectedCode !== undefined) {
    assert.ok(
      result.issues.some((issue) => issue.code === expectedCode),
      `expected issue ${expectedCode}, got ${JSON.stringify(result.issues)}`,
    );
  }
}

const VALID: [SchemaKind, unknown][] = [
  ['agentmeter.manifest', fx.manifest],
  ['agentmeter.plan', fx.plan],
  ['agentmeter.model-snapshot', fx.models],
  ['agentmeter.scenario-snapshot', fx.scenarios],
  ['agentmeter.trial-result', fx.trial1],
  ['agentmeter.trial-result', fx.trial2],
  ['agentmeter.usage', fx.usage1],
  ['agentmeter.evaluation', fx.evaluation1],
  ...fx.events1.map((event): [SchemaKind, unknown] => ['agentmeter.agent-event', event]),
];

describe('schema validation: valid fixtures', () => {
  for (const [kind, data] of VALID) {
    it(`accepts a valid ${kind}`, () => {
      assert.deepEqual(codes(kind, data), []);
    });
  }

  it('does not modify the validated document', () => {
    const copy = fx.mutableCopy(fx.usage1);
    const snapshot = JSON.stringify(copy);
    validator.validate('agentmeter.usage', copy);
    assert.equal(JSON.stringify(copy), snapshot);
  });
});

describe('schema validation: envelope', () => {
  it('rejects non-objects', () => {
    for (const data of [null, [], 'x', 1]) assertRejected('agentmeter.manifest', data, 'not_an_object');
  });
  it('rejects unknown kinds and kind mismatches', () => {
    assertRejected('agentmeter.manifest', { ...fx.manifest, kind: 'agentmeter.other' }, 'unknown_kind');
    assertRejected('agentmeter.manifest', fx.plan, 'kind_mismatch');
  });
  it('rejects unsupported schema versions (no migration in P0)', () => {
    for (const schemaVersion of [0, 2, '1', null, undefined]) {
      assertRejected('agentmeter.plan', { ...fx.plan, schemaVersion }, 'unsupported_schema_version');
    }
  });
});

describe('schema validation: strictness', () => {
  it('rejects additional properties at top level and nested', () => {
    assertRejected('agentmeter.manifest', { ...fx.manifest, extra: true }, 'schema_additionalProperties');
    const nested = fx.mutableCopy(fx.manifest);
    (nested.environment as Record<string, unknown>).token = 'x';
    assertRejected('agentmeter.manifest', nested, 'schema_additionalProperties');
  });

  it('rejects missing required fields (no defaults are applied)', () => {
    const copy = fx.mutableCopy(fx.trial1);
    delete copy.eligibility;
    assertRejected('agentmeter.trial-result', copy, 'schema_required');
  });

  it('distinguishes observed zero from a missing value', () => {
    const zero = fx.mutableCopy(fx.usage1);
    (zero.totals as Record<string, unknown>).cacheWrite = { value: 0 };
    assert.deepEqual(codes('agentmeter.usage', zero), []);

    const bareNull = fx.mutableCopy(fx.usage1);
    (bareNull.totals as Record<string, unknown>).cacheWrite = { value: null };
    assertRejected('agentmeter.usage', bareNull);

    const nullWithoutObject = fx.mutableCopy(fx.usage1);
    (nullWithoutObject.totals as Record<string, unknown>).cacheWrite = null;
    assertRejected('agentmeter.usage', nullWithoutObject);

    const valueWithReason = fx.mutableCopy(fx.usage1);
    (valueWithReason.totals as Record<string, unknown>).cacheWrite = { value: 0, reason: 'not_collected' };
    assertRejected('agentmeter.usage', valueWithReason);

    const unknownReason = fx.mutableCopy(fx.usage1);
    (unknownReason.totals as Record<string, unknown>).cacheWrite = { value: null, reason: 'zero' };
    assertRejected('agentmeter.usage', unknownReason);
  });

  it('rejects negative and fractional counts', () => {
    for (const value of [-1, 1.5, '3']) {
      const copy = fx.mutableCopy(fx.usage1);
      (copy.counts as Record<string, unknown>).toolStarts = { value };
      assertRejected('agentmeter.usage', copy);
    }
  });

  it('accepts only non-negative integer strings for Nano AIU', () => {
    for (const amount of ['0', '540000000', '123456789012345678901234567890']) {
      const copy = fx.mutableCopy(fx.usage1);
      copy.reportedCost = { unit: 'nano_aiu', amount: { value: amount } };
      assert.deepEqual(codes('agentmeter.usage', copy), [], amount);
    }
    for (const amount of [540000000, '1.5', '-1', '01', '1e9', '', ' 1']) {
      const copy = fx.mutableCopy(fx.usage1);
      copy.reportedCost = { unit: 'nano_aiu', amount: { value: amount } };
      assertRejected('agentmeter.usage', copy);
    }
  });

  it('rejects unknown cost units (no conversion to premium requests or currency)', () => {
    const copy = fx.mutableCopy(fx.usage1);
    copy.reportedCost = { unit: 'usd', amount: { value: '1' } };
    assertRejected('agentmeter.usage', copy);
  });

  it('accepts only true / false / "unknown" for tri-state fields', () => {
    for (const value of [null, 'true', 0, 'yes']) {
      assertRejected('agentmeter.usage', { ...fx.usage1, inputIncludesCache: value });
    }
  });

  it('rejects unknown origins and status values', () => {
    assertRejected('agentmeter.trial-result', { ...fx.trial1, origin: 'poc' }, 'schema_enum');
    assertRejected('agentmeter.trial-result', { ...fx.trial1, execution: { status: 'success', reason: null } }, 'schema_enum');
    assertRejected('agentmeter.evaluation', { ...fx.evaluation1, judgedBy: 'evaluator' });
  });

  it('requires UTC date-time strings', () => {
    for (const createdAt of ['2026-11-26', '2026-11-26T05:00:00+09:00', 'yesterday', '2026-13-01T00:00:00Z']) {
      assertRejected('agentmeter.manifest', { ...fx.manifest, createdAt });
    }
  });

  it('rejects unsafe artifact and snapshot paths', () => {
    const unsafe = ['../secret', '/etc/passwd', 'C:/x', 'a\\b', 'a/../b', '.env', 'a/.git/config', 'a//b', 'trailing.', 'a/b/', ''];
    for (const path of unsafe) {
      const copy = fx.mutableCopy(fx.trial1);
      copy.artifacts = [{ path, sha256: 'a'.repeat(64), sizeBytes: 1 }];
      assertRejected('agentmeter.trial-result', copy);
    }
  });

  it('rejects unsafe experiment ids', () => {
    for (const experimentId of ['../x', 'a/b', 'x.', '.x', '', 'a b']) {
      assertRejected('agentmeter.manifest', { ...fx.manifest, experimentId });
    }
  });

  it('enforces the 20 trial limit', () => {
    const copy = fx.mutableCopy(fx.plan);
    copy.trials = Array.from({ length: 21 }, (_, i) => ({
      trialId: `trial-${String(i + 1).padStart(3, '0')}`,
      configurationId: 'c01',
      scenarioId: 'B01',
      round: 1,
      sequence: Math.min(i + 1, 20),
    }));
    assertRejected('agentmeter.plan', copy, 'schema_maxItems');
  });
});

/** Guards against drift between TypeScript enumerations and the JSON Schemas. */
describe('schema / TypeScript consistency', () => {
  const doc = (kind: SchemaKind) => schemas.documents[kind] as Record<string, unknown>;
  const common = () => (schemas.common as { $defs: Record<string, { enum?: unknown[] }> }).$defs;
  const at = (root: unknown, ...keys: string[]): unknown =>
    keys.reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], root);
  const sameSet = (actual: unknown, expected: readonly unknown[]): void => {
    assert.deepEqual([...(actual as unknown[])].map(String).sort(), [...expected].map(String).sort());
  };

  it('kind constants match', () => {
    for (const kind of Object.values(SCHEMA_KINDS)) {
      assert.equal(at(doc(kind), 'properties', 'kind', 'const'), kind);
    }
  });

  it('shared enumerations match', () => {
    sameSet(common().missingReason?.enum, MISSING_REASONS);
    sameSet(common().origin?.enum, ORIGINS);
    sameSet(common().adapterId?.enum, ADAPTER_IDS);
  });

  it('document enumerations match', () => {
    const trial = doc('agentmeter.trial-result');
    sameSet(at(trial, 'properties', 'execution', 'properties', 'status', 'enum'), EXECUTION_STATUSES);
    sameSet(at(trial, 'properties', 'evaluation', 'properties', 'status', 'enum'), EVALUATION_STATUSES);
    sameSet(at(trial, 'properties', 'eligibility', 'properties', 'status', 'enum'), ELIGIBILITY_STATUSES);
    sameSet(at(trial, 'properties', 'effort', 'properties', 'status', 'enum'), EFFORT_STATUSES);
    sameSet(at(trial, 'properties', 'model', 'properties', 'match', 'enum'), MODEL_MATCH_STATUSES);
    sameSet(at(doc('agentmeter.evaluation'), 'properties', 'status', 'enum'), EVALUATION_STATUSES);
    sameSet(at(doc('agentmeter.plan'), 'properties', 'executionStrategy', 'enum'), EXECUTION_STRATEGIES);
    sameSet(at(doc('agentmeter.manifest'), 'properties', 'status', 'enum'), EXPERIMENT_STATUSES);
    sameSet(at(doc('agentmeter.usage'), 'properties', 'completeness', 'enum'), USAGE_COMPLETENESS);
    sameSet(at(doc('agentmeter.agent-event'), 'properties', 'type', 'enum'), AGENT_EVENT_TYPES);
    sameSet(at(doc('agentmeter.agent-event'), 'properties', 'source', 'enum'), AGENT_EVENT_SOURCES);
    sameSet(
      at(doc('agentmeter.scenario-snapshot'), 'properties', 'scenarios', 'items', 'properties', 'category', 'enum'),
      SCENARIO_CATEGORIES,
    );
    sameSet(
      at(doc('agentmeter.model-snapshot'), 'properties', 'models', 'items', 'properties', 'capabilities', 'additionalProperties', 'enum'),
      CAPABILITY_STATES,
    );
  });
});
