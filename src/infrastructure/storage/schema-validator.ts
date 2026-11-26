import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import type { ExperimentManifest } from '../../domain/benchmark/manifest.js';
import type { ExperimentPlan } from '../../domain/benchmark/plan.js';
import type { ExperimentProgress } from '../../domain/benchmark/progress.js';
import type { CostAnalysis } from '../../domain/cost/cost-analyzer.js';
import type { ExperimentSummary } from '../../domain/stats/statistics.js';
import type { TrialResult } from '../../domain/benchmark/trial.js';
import type { ScenarioSnapshot } from '../../domain/catalog/scenario.js';
import type { ValidationIssue, ValidationResult } from '../../domain/errors/validation-issue.js';
import type { EvaluationRecord } from '../../domain/evaluation/evaluation.js';
import type { ModelSnapshot } from '../../domain/models/model-snapshot.js';
import type { AgentEvent } from '../../domain/profiling/agent-event.js';
import type { UsageRecord } from '../../domain/profiling/usage.js';
import type { SchemaKind } from '../../domain/schema-kinds.js';
import { SUPPORTED_SCHEMA_VERSIONS, isSchemaKind } from '../../domain/schema-kinds.js';

/** Canonical document type for each schema kind. */
export interface DocumentByKind {
  'agentmeter.manifest': ExperimentManifest;
  'agentmeter.plan': ExperimentPlan;
  'agentmeter.model-snapshot': ModelSnapshot;
  'agentmeter.scenario-snapshot': ScenarioSnapshot;
  'agentmeter.trial-result': TrialResult;
  'agentmeter.usage': UsageRecord;
  'agentmeter.evaluation': EvaluationRecord;
  'agentmeter.agent-event': AgentEvent;
  'agentmeter.progress': ExperimentProgress;
  'agentmeter.cost-analysis': CostAnalysis;
  'agentmeter.summary': ExperimentSummary;
}

export const COMMON_SCHEMA_FILE = 'common.schema.json';

export const SCHEMA_FILES: Readonly<Record<SchemaKind, string>> = {
  'agentmeter.manifest': 'manifest.schema.json',
  'agentmeter.plan': 'plan.schema.json',
  'agentmeter.model-snapshot': 'model-snapshot.schema.json',
  'agentmeter.scenario-snapshot': 'scenario-snapshot.schema.json',
  'agentmeter.trial-result': 'trial-result.schema.json',
  'agentmeter.usage': 'usage.schema.json',
  'agentmeter.evaluation': 'evaluation.schema.json',
  'agentmeter.agent-event': 'agent-event.schema.json',
  'agentmeter.progress': 'progress.schema.json',
  'agentmeter.cost-analysis': 'cost-analysis.schema.json',
  'agentmeter.summary': 'summary.schema.json',
};

export interface SchemaSet {
  readonly common: object;
  readonly documents: Readonly<Record<SchemaKind, object>>;
}

/** Loads the bundled schemas from a directory (the repository/package `schemas/` folder). */
export async function loadSchemaSet(schemaDir: string): Promise<SchemaSet> {
  const read = async (file: string): Promise<object> => JSON.parse(await readFile(join(schemaDir, file), 'utf8')) as object;
  const entries = await Promise.all(
    (Object.entries(SCHEMA_FILES) as [SchemaKind, string][]).map(async ([kind, file]) => [kind, await read(file)] as const),
  );
  return {
    common: await read(COMMON_SCHEMA_FILE),
    documents: Object.fromEntries(entries) as Record<SchemaKind, object>,
  };
}

function toIssue(error: ErrorObject): ValidationIssue {
  const params = JSON.stringify(error.params);
  return {
    code: `schema_${error.keyword}`,
    path: error.instancePath === '' ? '/' : error.instancePath,
    message: `${error.message ?? 'invalid'} ${params}`,
  };
}

/**
 * Strict JSON Schema 2020-12 validation. Rejects unknown kinds and unsupported schema
 * versions before structural validation. Never coerces, defaults or removes data.
 */
export class SchemaValidator {
  readonly #validators: ReadonlyMap<SchemaKind, ValidateFunction>;

  constructor(schemas: SchemaSet) {
    const ajv = new Ajv2020({
      strict: true,
      allErrors: true,
      allowUnionTypes: false,
      coerceTypes: false,
      useDefaults: false,
      removeAdditional: false,
      validateFormats: true,
    });
    addFormatsModule.default(ajv, ['date-time']);
    ajv.addSchema(schemas.common);
    const validators = new Map<SchemaKind, ValidateFunction>();
    for (const [kind, schema] of Object.entries(schemas.documents) as [SchemaKind, object][]) {
      validators.set(kind, ajv.compile(schema));
    }
    this.#validators = validators;
  }

  validate<K extends SchemaKind>(expectedKind: K, data: unknown): ValidationResult<DocumentByKind[K]> {
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      return { ok: false, issues: [{ code: 'not_an_object', path: '/', message: 'document must be a JSON object' }] };
    }
    const record = data as { kind?: unknown; schemaVersion?: unknown };
    if (!isSchemaKind(record.kind)) {
      return { ok: false, issues: [{ code: 'unknown_kind', path: '/kind', message: `unknown document kind ${JSON.stringify(record.kind)}` }] };
    }
    if (record.kind !== expectedKind) {
      return { ok: false, issues: [{ code: 'kind_mismatch', path: '/kind', message: `expected '${expectedKind}', got '${record.kind}'` }] };
    }
    const version = record.schemaVersion;
    if (typeof version !== 'number' || !SUPPORTED_SCHEMA_VERSIONS[expectedKind].includes(version)) {
      return {
        ok: false,
        issues: [
          {
            code: 'unsupported_schema_version',
            path: '/schemaVersion',
            message: `schemaVersion ${JSON.stringify(version)} is not supported for '${expectedKind}' (supported: ${SUPPORTED_SCHEMA_VERSIONS[expectedKind].join(', ')})`,
          },
        ],
      };
    }
    const validator = this.#validators.get(expectedKind);
    if (validator === undefined) {
      return { ok: false, issues: [{ code: 'schema_missing', path: '/', message: `no schema loaded for '${expectedKind}'` }] };
    }
    if (validator(data)) return { ok: true, value: data as DocumentByKind[K] };
    return { ok: false, issues: (validator.errors ?? []).map(toIssue) };
  }
}
