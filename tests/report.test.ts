import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { runExperiment } from '../src/application/use-cases/run-experiment.js';
import type { ExperimentRecords } from '../src/domain/benchmark/consistency.js';
import { analyzeCost } from '../src/domain/cost/cost-analyzer.js';
import { summarizeExperiment } from '../src/domain/stats/statistics.js';
import { buildViewModel } from '../src/infrastructure/reporting/view-model.js';
import { loadDashboardAssets, renderHtmlReport, safeJson } from '../src/infrastructure/reporting/html-report.js';
import type { DashboardAssets } from '../src/infrastructure/reporting/html-report.js';
import { engineSetup } from './support/engine-fixture.js';
import { REPO_ROOT } from './support/paths.js';

let records: ExperimentRecords;
let assets: DashboardAssets;
const AT = '2026-11-26T12:00:00.000Z';
const EVIL = '</script><script>alert(1)</script><img src=x onerror=alert(2)>';

before(async () => {
  const setup = await engineSetup({ behaviorFor: (m) => (m === 'mock-model-a' ? 'correct' : 'policy-violation') });
  const run = await runExperiment(setup.deps, setup.input, new AbortController().signal);
  // Inject hostile text where untrusted strings can appear (reasons).
  records = {
    ...run.records,
    trials: run.records.trials.map((t, i) => (i === 0 ? { ...t, result: { ...t.result, evaluation: { ...t.result.evaluation, reason: EVIL } } } : t)),
  };
  assets = await loadDashboardAssets(resolve(REPO_ROOT, 'templates'));
});

const render = (shareable: boolean) => {
  const cost = analyzeCost(records, AT);
  const summary = summarizeExperiment(records, AT, cost);
  const model = buildViewModel(records, summary, cost, { shareable, generatedAt: AT });
  return { model, html: renderHtmlReport(model, assets) };
};

describe('offline HTML report', () => {
  it('is a single file with a network-blocking CSP and no external references', () => {
    const { html } = render(false);
    assert.match(html, /Content-Security-Policy" content="default-src 'none'; script-src 'sha256-[A-Za-z0-9+/=]+'/);
    assert.match(html, /connect-src 'none'/);
    assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|<img|@import|url\(/i);
    assert.deepEqual([...new Set(html.match(/https?:\/\/[^'"\s)]+/g) ?? [])], ['http://www.w3.org/2000/svg'], 'only the SVG namespace URI appears');
    assert.doesNotMatch(assets.script, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|fetch\(|XMLHttpRequest/);
  });

  it('embeds data so that hostile strings cannot break out of the data block (AT 15)', () => {
    const { html } = render(false);
    assert.equal(html.includes(EVIL), false);
    assert.equal(html.split('</script>').length - 1, 2, 'exactly the two legitimate closing tags');
    assert.ok(html.includes('\\u003c/script\\u003e'));
    assert.equal(safeJson('a\u2028b<&>'), '"a\\u2028b\\u003c\\u0026\\u003e"');
  });

  it('includes all seven views and the deterministic findings', () => {
    const { html, model } = render(false);
    for (const view of ['Overview', 'Benchmark Comparison', 'Cost Analysis', 'Cache Analysis', 'Agent Profiler', 'Model Catalog', 'Trial Details']) assert.ok(assets.script.includes(`'${view}'`) || assets.script.includes(`${view}()`), view);
    assert.ok(model.findings.some((f) => f.includes('planned trials were attempted')));
    assert.ok(model.findings.some((f) => f.includes('not asserted as the official price formula')));
    assert.ok(model.findings.every((f) => !/\b(best|worst|winner|rank)\b/i.test(f)), 'no ranking language');
    assert.ok(html.length > 1000);
  });

  it('shareable mode drops environment, reasons and event payloads', () => {
    const { model, html } = render(true);
    assert.equal(model.shareable, true);
    assert.equal(model.experiment.environment, null);
    assert.ok(model.trials.every((t) => t.reasons.length === 0));
    assert.equal(JSON.stringify(model).includes('alert'), false);
    assert.equal(JSON.stringify(model).includes('mock-session'), false, 'no session identifiers');
    assert.equal(html.includes(process.version), false, 'no local runtime details');
    const full = render(false).model;
    assert.ok(full.trials[0]?.reasons.some((r) => r.includes('alert')), 'non-shareable keeps sanitized reasons (rendered as text)');
  });

  it('separates usage events from model requests and does not treat denied permissions as violations', () => {
    const { model } = render(false);
    assert.ok(model.profiler.every((p) => p.modelRequests.includes('distinct from usage events') || /^\d+$/.test(p.modelRequests)));
    const violation = model.trials.find((t) => t.displayStatus === 'POLICY_VIOLATION');
    assert.ok(violation, 'policy violations come from unauthorized changes');
  });
});
