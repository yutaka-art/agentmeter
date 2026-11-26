import { isObserved } from '../common.js';
import type { ValidationIssue } from '../errors/validation-issue.js';
import type { EvaluationRecord } from '../evaluation/evaluation.js';
import type { ModelSnapshot } from '../models/model-snapshot.js';
import { determineModelMatch } from '../models/model-snapshot.js';
import type { ScenarioSnapshot } from '../catalog/scenario.js';
import type { AgentEvent } from '../profiling/agent-event.js';
import type { UsageRecord } from '../profiling/usage.js';
import type { ExperimentManifest } from './manifest.js';
import type { ExperimentPlan } from './plan.js';
import { MAX_TRIALS_PER_EXPERIMENT } from './plan.js';
import type { TrialResult } from './trial.js';

/**
 * Semantic cross-reference checks that JSON Schema cannot express.
 * Inputs are assumed to be schema-valid already.
 */

export interface TrialRecords {
  readonly result: TrialResult;
  readonly usage?: UsageRecord | undefined;
  readonly evaluation?: EvaluationRecord | undefined;
  readonly events?: readonly AgentEvent[] | undefined;
}

export interface ExperimentRecords {
  readonly manifest: ExperimentManifest;
  readonly plan: ExperimentPlan;
  readonly models: ModelSnapshot;
  readonly scenarios: ScenarioSnapshot;
  readonly trials: readonly TrialRecords[];
}

function issue(code: string, path: string, message: string): ValidationIssue {
  return { code, path, message };
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) dup.add(value);
    seen.add(value);
  }
  return [...dup];
}

export function checkPlan(plan: ExperimentPlan): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const id of duplicates(plan.configurations.map((c) => c.configurationId))) {
    issues.push(issue('duplicate_configuration', '/configurations', `duplicate configurationId '${id}'`));
  }
  for (const id of duplicates(plan.configurations.map((c) => c.modelId))) {
    issues.push(issue('duplicate_model', '/configurations', `model '${id}' is configured more than once`));
  }
  for (const id of duplicates(plan.scenarioIds)) {
    issues.push(issue('duplicate_scenario', '/scenarioIds', `duplicate scenarioId '${id}'`));
  }
  for (const id of duplicates(plan.trials.map((t) => t.trialId))) {
    issues.push(issue('duplicate_trial', '/trials', `duplicate trialId '${id}'`));
  }
  if (plan.trials.length > MAX_TRIALS_PER_EXPERIMENT) {
    issues.push(issue('too_many_trials', '/trials', `at most ${MAX_TRIALS_PER_EXPERIMENT} trials are allowed`));
  }
  if ((plan.executionStrategy === 'balanced' || plan.executionStrategy === 'random') && plan.seed === null) {
    issues.push(issue('seed_required', '/seed', `strategy '${plan.executionStrategy}' requires a seed`));
  }
  const configurationIds = new Set(plan.configurations.map((c) => c.configurationId));
  const scenarioIds = new Set(plan.scenarioIds);
  const sequences = plan.trials.map((t) => t.sequence).sort((a, b) => a - b);
  if (!sequences.every((value, index) => value === index + 1)) {
    issues.push(issue('invalid_sequence', '/trials', 'trial sequence numbers must be 1..n without gaps or duplicates'));
  }
  plan.trials.forEach((trial, index) => {
    if (!configurationIds.has(trial.configurationId)) {
      issues.push(issue('unknown_configuration', `/trials/${index}/configurationId`, `unknown configuration '${trial.configurationId}'`));
    }
    if (!scenarioIds.has(trial.scenarioId)) {
      issues.push(issue('unknown_scenario', `/trials/${index}/scenarioId`, `scenario '${trial.scenarioId}' is not in scenarioIds`));
    }
  });
  return issues;
}

/** Event sequences must be strictly increasing from 1 and ids unique within a trial. */
export function checkEventSequence(events: readonly AgentEvent[], basePath = '/events'): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  events.forEach((event, index) => {
    if (event.sequence !== index + 1) {
      issues.push(issue('event_sequence', `${basePath}/${index}/sequence`, `expected sequence ${index + 1}, got ${event.sequence}`));
    }
  });
  for (const id of duplicates(events.map((e) => e.id))) {
    issues.push(issue('duplicate_event', basePath, `duplicate event id '${id}'`));
  }
  return issues;
}

function checkTrial(records: ExperimentRecords, trial: TrialRecords, index: number): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { result } = trial;
  const base = `/trials/${index}`;
  const planned = records.plan.trials.find((t) => t.trialId === result.trialId);
  if (planned === undefined) {
    issues.push(issue('unplanned_trial', `${base}/result/trialId`, `trial '${result.trialId}' is not in the plan`));
  } else {
    if (planned.configurationId !== result.configurationId) {
      issues.push(issue('trial_configuration_mismatch', `${base}/result/configurationId`, 'configurationId differs from plan'));
    }
    if (planned.scenarioId !== result.scenarioId) {
      issues.push(issue('trial_scenario_mismatch', `${base}/result/scenarioId`, 'scenarioId differs from plan'));
    }
  }
  const configuration = records.plan.configurations.find((c) => c.configurationId === result.configurationId);
  if (configuration !== undefined && configuration.modelId !== result.model.requested) {
    issues.push(issue('requested_model_mismatch', `${base}/result/model/requested`, 'requested model differs from plan configuration'));
  }
  if (configuration !== undefined && configuration.effort !== result.effort.requested) {
    issues.push(issue('requested_effort_mismatch', `${base}/result/effort/requested`, 'requested effort differs from plan configuration'));
  }
  const expectedMatch = determineModelMatch(result.model.requested, result.model.observed);
  if (result.model.match !== expectedMatch) {
    issues.push(issue('model_match_inconsistent', `${base}/result/model/match`, `match should be '${expectedMatch}'`));
  }
  if (result.model.match !== 'matched' && result.eligibility.status === 'eligible') {
    issues.push(issue('ineligible_model', `${base}/result/eligibility/status`, `a trial with model '${result.model.match}' cannot be eligible`));
  }
  if (result.origin !== records.manifest.origin) {
    issues.push(issue('origin_mismatch', `${base}/result/origin`, 'trial origin differs from manifest origin'));
  }

  if (trial.usage !== undefined) {
    const { usage } = trial;
    if (usage.trialId !== result.trialId) issues.push(issue('usage_trial_mismatch', `${base}/usage/trialId`, 'usage belongs to another trial'));
    if (usage.origin !== result.origin) issues.push(issue('origin_mismatch', `${base}/usage/origin`, 'usage origin differs from trial'));
    const { modelRequestsStarted: started, modelRequestsCompleted: completed } = usage.counts;
    if (isObserved(started) && isObserved(completed) && completed.value > started.value) {
      issues.push(issue('request_count_inconsistent', `${base}/usage/counts`, 'completed model requests exceed started requests'));
    }
  }
  if (trial.evaluation !== undefined) {
    const { evaluation } = trial;
    if (evaluation.trialId !== result.trialId) issues.push(issue('evaluation_trial_mismatch', `${base}/evaluation/trialId`, 'evaluation belongs to another trial'));
    if (evaluation.origin !== result.origin) issues.push(issue('origin_mismatch', `${base}/evaluation/origin`, 'evaluation origin differs from trial'));
    if (evaluation.status !== result.evaluation.status) {
      issues.push(issue('evaluation_status_mismatch', `${base}/evaluation/status`, 'evaluation status differs from trial result'));
    }
    const { total, passed, failed } = evaluation.tests;
    if (isObserved(total) && isObserved(passed) && isObserved(failed) && passed.value + failed.value > total.value) {
      issues.push(issue('test_count_inconsistent', `${base}/evaluation/tests`, 'passed + failed exceeds total'));
    }
  }
  if (trial.events !== undefined) {
    issues.push(...checkEventSequence(trial.events, `${base}/events`));
    trial.events.forEach((event, eventIndex) => {
      if (event.trialId !== result.trialId || event.experimentId !== result.experimentId) {
        issues.push(issue('event_trial_mismatch', `${base}/events/${eventIndex}`, 'event belongs to another trial or experiment'));
      }
    });
  }
  return issues;
}

export function checkExperimentConsistency(records: ExperimentRecords): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const experimentId = records.manifest.experimentId;
  const documents: [string, { readonly experimentId: string }][] = [
    ['/plan', records.plan],
    ['/models', records.models],
    ['/scenarios', records.scenarios],
    ...records.trials.flatMap((trial, index) => {
      const docs: [string, { readonly experimentId: string }][] = [[`/trials/${index}/result`, trial.result]];
      if (trial.usage !== undefined) docs.push([`/trials/${index}/usage`, trial.usage]);
      if (trial.evaluation !== undefined) docs.push([`/trials/${index}/evaluation`, trial.evaluation]);
      return docs;
    }),
  ];
  for (const [path, document] of documents) {
    if (document.experimentId !== experimentId) {
      issues.push(issue('experiment_mismatch', `${path}/experimentId`, `expected experimentId '${experimentId}'`));
    }
  }
  for (const [path, document] of [['/models', records.models], ['/scenarios', records.scenarios]] as const) {
    if (document.origin !== records.manifest.origin) {
      issues.push(issue('origin_mismatch', `${path}/origin`, 'snapshot origin differs from manifest origin'));
    }
  }

  issues.push(...checkPlan(records.plan).map((found) => ({ ...found, path: `/plan${found.path}` })));

  if (records.manifest.origin !== 'imported-poc') {
    records.scenarios.scenarios.forEach((scenario, index) => {
      if (Object.values(scenario.hashes).some((hash) => hash === null)) {
        issues.push(issue('missing_scenario_hash', `/scenarios/scenarios/${index}/hashes`, 'scenario hashes may be null only for imported PoC data'));
      }
    });
    records.trials.forEach((trial, index) => {
      if (trial.result.timing.startedAt === null) {
        issues.push(issue('missing_started_at', `/trials/${index}/result/timing/startedAt`, 'startedAt may be null only for imported PoC data'));
      }
    });
  }

  const knownModels = new Set(records.models.models.map((m) => m.modelId));
  records.plan.configurations.forEach((configuration, index) => {
    if (!knownModels.has(configuration.modelId)) {
      issues.push(issue('unknown_model', `/plan/configurations/${index}/modelId`, `model '${configuration.modelId}' is not in the model snapshot`));
    }
  });
  const knownScenarios = new Set(records.scenarios.scenarios.map((s) => s.scenarioId));
  records.plan.scenarioIds.forEach((scenarioId, index) => {
    if (!knownScenarios.has(scenarioId)) {
      issues.push(issue('unknown_scenario', `/plan/scenarioIds/${index}`, `scenario '${scenarioId}' is not in the scenario snapshot`));
    }
  });

  for (const id of duplicates(records.trials.map((t) => t.result.trialId))) {
    issues.push(issue('duplicate_trial', '/trials', `trial '${id}' has more than one result`));
  }
  records.trials.forEach((trial, index) => issues.push(...checkTrial(records, trial, index)));
  return issues;
}
