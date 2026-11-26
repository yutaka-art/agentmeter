import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isObserved, isSafeRelativePath, missing, observed } from '../src/domain/common.js';
import { isNanoAiu, nanoAiuFromBigInt, nanoAiuToBigInt } from '../src/domain/cost/nano-aiu.js';
import { determineModelMatch } from '../src/domain/models/model-snapshot.js';
import { checkEventSequence, checkExperimentConsistency, checkPlan } from '../src/domain/benchmark/consistency.js';
import type { ExperimentRecords } from '../src/domain/benchmark/consistency.js';
import * as fx from './fixtures/experiment.js';

const codesOf = (issues: readonly { code: string }[]) => issues.map((issue) => issue.code);

describe('Observed values', () => {
  it('keeps observed zero distinct from missing', () => {
    assert.equal(isObserved(observed(0)), true);
    assert.equal(isObserved(missing('not_collected')), false);
    assert.deepEqual(missing('unsupported'), { value: null, reason: 'unsupported' });
  });
});

describe('Nano AIU', () => {
  it('round-trips exactly through BigInt beyond Number precision', () => {
    const big = '123456789012345678901234567890';
    assert.equal(nanoAiuFromBigInt(nanoAiuToBigInt(big) + 1n), '123456789012345678901234567891');
  });
  it('rejects non-integer, negative, padded and numeric inputs', () => {
    for (const value of ['1.5', '-1', '01', '', '1e3', 5]) assert.equal(isNanoAiu(value), false, String(value));
    assert.throws(() => nanoAiuToBigInt('1.5'), RangeError);
    assert.throws(() => nanoAiuFromBigInt(-1n), RangeError);
  });
});

describe('safe relative paths', () => {
  it('accepts plain relative paths', () => {
    for (const path of ['a', 'trials/trial-001/result.json', 'src/tasks.mjs', 'a_b-c.d/e']) assert.equal(isSafeRelativePath(path), true, path);
  });
  it('rejects traversal, absolute, drive, backslash, dot segments and trailing dots', () => {
    for (const path of ['', '../x', '/x', 'C:/x', 'C:', 'a\\b', 'a/./b', 'a/../b', '.git', 'x.', 'a//b', 'a/', 'a b', 'a'.repeat(256)]) {
      assert.equal(isSafeRelativePath(path), false, path);
    }
  });
});

describe('model verification', () => {
  it('derives matched / mismatch / unverified', () => {
    assert.equal(determineModelMatch('m', ['m']), 'matched');
    assert.equal(determineModelMatch('m', ['m', 'm']), 'matched');
    assert.equal(determineModelMatch('m', ['m', 'n']), 'mismatch');
    assert.equal(determineModelMatch('m', ['n']), 'mismatch');
    assert.equal(determineModelMatch('m', []), 'unverified');
  });
});

describe('plan consistency', () => {
  it('accepts the fixture plan', () => {
    assert.deepEqual(checkPlan(fx.plan), []);
  });
  it('rejects duplicate models and configurations, unknown references and broken sequences', () => {
    const issues = checkPlan({
      ...fx.plan,
      seed: null,
      configurations: [
        { configurationId: 'c01', modelId: 'm', effort: null },
        { configurationId: 'c01', modelId: 'm', effort: null },
      ],
      trials: [
        { trialId: 'trial-001', configurationId: 'c09', scenarioId: 'B01', round: 1, sequence: 1 },
        { trialId: 'trial-001', configurationId: 'c01', scenarioId: 'B09', round: 1, sequence: 3 },
      ],
    });
    assert.deepEqual(codesOf(issues).sort(), [
      'duplicate_configuration',
      'duplicate_model',
      'duplicate_trial',
      'invalid_sequence',
      'seed_required',
      'unknown_configuration',
      'unknown_scenario',
    ]);
  });
});

describe('experiment consistency', () => {
  it('accepts the fixture experiment', () => {
    assert.deepEqual(checkExperimentConsistency(fx.validExperiment()), []);
  });

  const withTrial = (patch: Partial<ExperimentRecords['trials'][number]>): ExperimentRecords => {
    const base = fx.validExperiment();
    const first = base.trials[0];
    assert.ok(first);
    return { ...base, trials: [{ ...first, ...patch }, ...base.trials.slice(1)] };
  };

  it('detects cross-document experiment and origin mismatches', () => {
    const base = fx.validExperiment();
    const issues = checkExperimentConsistency({
      ...base,
      plan: { ...base.plan, experimentId: 'other' },
      models: { ...base.models, origin: 'live' },
    });
    assert.deepEqual(codesOf(issues).sort(), ['experiment_mismatch', 'origin_mismatch']);
  });

  it('detects models and scenarios missing from snapshots', () => {
    const base = fx.validExperiment();
    const issues = checkExperimentConsistency({ ...base, models: { ...base.models, models: [] }, scenarios: { ...base.scenarios, scenarios: [] } });
    assert.deepEqual(codesOf(issues).sort(), ['unknown_model', 'unknown_model', 'unknown_scenario']);
  });

  it('detects unplanned trials and plan/result disagreement', () => {
    const issues = checkExperimentConsistency(
      withTrial({ result: { ...fx.trial1, trialId: 'trial-009' }, usage: undefined, evaluation: undefined, events: undefined }),
    );
    assert.deepEqual(codesOf(issues), ['unplanned_trial']);

    const swapped = checkExperimentConsistency(withTrial({ result: { ...fx.trial1, configurationId: 'c02' } }));
    assert.ok(codesOf(swapped).includes('trial_configuration_mismatch'));
    assert.ok(codesOf(swapped).includes('requested_model_mismatch'));
  });

  it('rejects an eligible trial whose model is not verified as matched', () => {
    const issues = checkExperimentConsistency(
      withTrial({ result: { ...fx.trial1, model: { requested: 'mock-model-a', observed: [], match: 'unverified' } } }),
    );
    assert.deepEqual(codesOf(issues), ['ineligible_model']);
  });

  it('rejects a match status that contradicts the observed models', () => {
    const issues = checkExperimentConsistency(
      withTrial({ result: { ...fx.trial1, model: { requested: 'mock-model-a', observed: ['x'], match: 'matched' } } }),
    );
    assert.ok(codesOf(issues).includes('model_match_inconsistent'));
  });

  it('checks usage, evaluation and events belong to the trial and are internally consistent', () => {
    const issues = checkExperimentConsistency(
      withTrial({
        usage: { ...fx.usage1, trialId: 'trial-002', counts: { ...fx.usage1.counts, modelRequestsCompleted: { value: 3 } } },
        evaluation: { ...fx.evaluation1, status: 'failed', tests: { total: { value: 1 }, passed: { value: 1 }, failed: { value: 1 } } },
        events: [...fx.events1].reverse(),
      }),
    );
    assert.deepEqual(codesOf(issues).sort(), [
      'evaluation_status_mismatch',
      'event_sequence',
      'event_sequence',
      'request_count_inconsistent',
      'test_count_inconsistent',
      'usage_trial_mismatch',
    ]);
  });

  it('detects duplicate trial results', () => {
    const base = fx.validExperiment();
    const first = base.trials[0];
    assert.ok(first);
    assert.ok(codesOf(checkExperimentConsistency({ ...base, trials: [...base.trials, first] })).includes('duplicate_trial'));
  });
});

describe('event sequence', () => {
  it('requires sequence 1..n and unique ids', () => {
    assert.deepEqual(checkEventSequence(fx.events1), []);
    const [first] = fx.events1;
    assert.ok(first);
    assert.deepEqual(codesOf(checkEventSequence([first, { ...first, sequence: 2 }])), ['duplicate_event']);
  });
});
