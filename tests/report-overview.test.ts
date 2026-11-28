import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { runExperiment } from '../src/application/use-cases/run-experiment.js';
import { analyzeCost } from '../src/domain/cost/cost-analyzer.js';
import { summarizeExperiment } from '../src/domain/stats/statistics.js';
import { buildViewModel, combineViewModels, toAiu } from '../src/infrastructure/reporting/view-model.js';
import { loadDashboardAssets, renderHtmlReport } from '../src/infrastructure/reporting/html-report.js';
import { engineSetup } from './support/engine-fixture.js';
import { REPO_ROOT } from './support/paths.js';

const AT = '2026-11-27T12:00:00.000Z';

describe('plain-language report overview', () => {
  it('formats Nano AIU exactly as AIU', () => {
    assert.deepEqual(toAiu('1214050000'), { nanoAiu: '1214050000', aiu: '1.21405', display: '1.21' });
    assert.deepEqual(toAiu('1000000'), { nanoAiu: '1000000', aiu: '0.001', display: '0.001' });
    assert.equal(toAiu('3000000000')?.aiu, '3');
    assert.equal(toAiu('12345678901234567890123')?.display, '12345678901234.57');
    assert.equal(toAiu(null), null);
    assert.equal(toAiu('-1'), null);
  });

  it('summarizes each model and states per-metric facts without ranking', async () => {
    const setup = await engineSetup({ trials: 3, behaviorFor: (m, trial) => (m === 'mock-model-a' || trial.endsWith('2') ? 'correct' : 'incorrect') });
    const run = await runExperiment(setup.deps, setup.input, new AbortController().signal);
    const cost = analyzeCost(run.records, AT);
    const model = buildViewModel(run.records, summarizeExperiment(run.records, AT, cost), cost, { shareable: false, generatedAt: AT });
    const o = model.overview;
    assert.equal(o.sampleData, true, 'mock data is flagged');
    assert.equal(o.trialsPerModel, 3);
    assert.equal(o.smallSample, true);
    const a = o.models.find((m) => m.modelId === 'mock-model-a');
    const b = o.models.find((m) => m.modelId === 'mock-model-b');
    assert.ok(a && b);
    assert.equal(a.passed, 3);
    assert.ok(b.passed < 3);
    assert.ok(a.costPerSuccess !== null);
    assert.deepEqual(o.highlights.highestSuccess, ['mock-model-a']);

    const assets = await loadDashboardAssets(resolve(REPO_ROOT, 'templates'));
    const html = renderHtmlReport(model, assets);
    for (const text of ['まとめ', '用語集', '試験用データ', '成功 1 回あたりのコスト', 'Cost per success']) assert.ok(assets.script.includes(text), text);
    assert.doesNotMatch(assets.script, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|fetch\(|XMLHttpRequest|localStorage/);
    assert.ok(html.includes('"overview"'));
  });

  it('gives no highlight when every model is equal', async () => {
    const setup = await engineSetup({ trials: 1, behaviorFor: () => 'incorrect' });
    const run = await runExperiment(setup.deps, setup.input, new AbortController().signal);
    const cost = analyzeCost(run.records, AT);
    const o = buildViewModel(run.records, summarizeExperiment(run.records, AT, cost), cost, { shareable: true, generatedAt: AT }).overview;
    assert.deepEqual(o.highlights.highestSuccess, []);
    assert.deepEqual(o.highlights.lowestCostPerSuccess, [], 'no successes, no cost per success');
  });

  it('combines several experiments with exact sums and distinct identifiers', async () => {
    const view = async (experimentId: string, behavior: 'correct' | 'incorrect') => {
      const setup = await engineSetup({ experimentId, trials: 2, behaviorFor: (m) => (m === 'mock-model-a' ? 'correct' : behavior) });
      const run = await runExperiment(setup.deps, setup.input, new AbortController().signal);
      const cost = analyzeCost(run.records, AT);
      return buildViewModel(run.records, summarizeExperiment(run.records, AT, cost), cost, { shareable: false, generatedAt: AT });
    };
    const one = await view('exp-one', 'incorrect');
    const two = await view('exp-two', 'correct');
    assert.equal(one.overview.matrix.length, 2, 'one benchmark x two models');
    assert.equal(one.overview.trialsPerModel, 2);
    const combined = combineViewModels([one, two], AT);
    assert.deepEqual(combined.overview.experiments, ['exp-one', 'exp-two']);
    const b = combined.overview.models.find((m) => m.modelId === 'mock-model-b');
    assert.ok(b);
    assert.deepEqual([b.attempted, b.passed], [4, 2]);
    const parts = [one, two].map((v) => v.overview.models.find((m) => m.modelId === 'mock-model-b')?.totalCost?.nanoAiu ?? '0');
    assert.equal(b.totalCost?.nanoAiu, String(parts.reduce((a, x) => a + BigInt(x), 0n)));
    assert.equal(combined.overview.matrix.length, 4);
    assert.equal(new Set(combined.trials.map((t) => t.trialId)).size, combined.trials.length, 'trial ids stay unique');
    assert.ok(combined.trials.every((t) => /^e[12]:/.test(t.trialId)));
    assert.equal(combined.overview.comparable, true, 'same benchmarks and trial counts');
    assert.deepEqual(combined.overview.highlights.highestSuccess, ['mock-model-a']);
    const three = await view('exp-three', 'correct');
    const uneven = combineViewModels([one, { ...three, overview: { ...three.overview, matrix: three.overview.matrix.filter((c) => c.modelId === 'mock-model-a'), models: three.overview.models.filter((m) => m.modelId === 'mock-model-a') } }], AT);
    assert.equal(uneven.overview.comparable, false, 'mock-model-a ran more trials than mock-model-b');
    assert.deepEqual(uneven.overview.highlights, { highestSuccess: [], lowestCostPerSuccess: [], fastestMedian: [] });
    assert.equal(combineViewModels([one], AT), one);
  });
});
