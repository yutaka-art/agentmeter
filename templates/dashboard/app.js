'use strict';
/*
 * AgentMeter offline report (single file, no network, no external libraries).
 * Data comes from <script type="application/json" id="agentmeter-data">. All text is inserted
 * with textContent / createTextNode only (no HTML-parsing APIs), so data cannot become markup (AT 15).
 * The browser never recalculates cost; it only displays analysis values.
 */
(function () {
  const data = JSON.parse(document.getElementById('agentmeter-data').textContent);
  const root = document.getElementById('app');

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') node.className = v;
      else node.setAttribute(k, v);
    }
    for (const child of [].concat(children || [])) {
      if (child === null || child === undefined) continue;
      node.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
    }
    return node;
  }
  const dash = (v) => (v === null || v === undefined ? '—' : String(v));
  const pct = (v) => (v === null || v === undefined ? '—' : (v * 100).toFixed(1) + '%');
  const fmt = (v, d) => (v === null || v === undefined ? '—' : Number(v).toFixed(d || 0));
  const modelOf = (cid) => (data.configurations.find((c) => c.configurationId === cid) || {}).modelId || cid;

  function tableOf(headers, rows, caption) {
    const thead = el('thead', {}, el('tr', {}, headers.map((h) => el('th', { scope: 'col' }, h))));
    const tbody = el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, dash(c))))));
    return el('table', {}, [caption ? el('caption', {}, caption) : null, thead, tbody]);
  }

  function bars(title, items, unit, decimals) {
    // Horizontal bar chart in SVG; labels and values are text nodes, not colour-only.
    const max = Math.max(...items.map((i) => (i.value === null ? 0 : i.value))) || 1;
    const rowH = 28;
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 640 ${items.length * rowH + 10}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', title);
    items.forEach((item, i) => {
      const y = i * rowH + 5;
      const label = document.createElementNS(svgNS, 'text');
      label.setAttribute('x', '0');
      label.setAttribute('y', String(y + 17));
      label.textContent = item.label;
      svg.appendChild(label);
      if (item.value !== null) {
        const rect = document.createElementNS(svgNS, 'rect');
        rect.setAttribute('x', '220');
        rect.setAttribute('y', String(y + 4));
        rect.setAttribute('height', '16');
        rect.setAttribute('width', String(Math.max(1, (item.value / max) * 330)));
        rect.setAttribute('class', 'bar');
        svg.appendChild(rect);
      }
      const value = document.createElementNS(svgNS, 'text');
      value.setAttribute('x', item.value === null ? '220' : String(225 + Math.max(1, (item.value / max) * 330)));
      value.setAttribute('y', String(y + 17));
      value.textContent = item.value === null ? 'not available' : `${fmt(item.value, decimals)} ${unit}`;
      svg.appendChild(value);
    });
    return el('figure', {}, [el('figcaption', {}, title), svg]);
  }


  // ---- Plain-language layer (summary, glossary, language) ---------------------------------
  const CATEGORY = {
    ja: { 'bug-fix': 'バグ修正', feature: '機能追加', refactoring: 'リファクタリング', 'unit-test': 'テスト作成' },
    en: { 'bug-fix': 'Bug fix', feature: 'Feature', refactoring: 'Refactoring', 'unit-test': 'Unit tests' },
  };
  const T = {
    ja: {
      title: 'AgentMeter レポート',
      lang: 'English',
      theme: '明るさ切替',
      sample: '試験用データ：このレポートは推論をしない模擬 AI（mock）の結果です。実際のモデルの性能やコストではありません。',
      what: '何を測ったか',
      whatBody: (o) => `${o.models.length} 個のモデルに、同じ課題（${o.scenarios.map((s) => `${s.scenarioId} ${CATEGORY.ja[s.category] || s.category}`).join('、')}）を同じ条件で ${o.trialsPerModel} 回ずつ解かせました。毎回まっさらな作業環境から始め、外部と隔離した環境で動かし、合否は AI の自己申告ではなく隠しテストで独立に判定しています。`,
      results: '結果',
      byTask: '課題ごとの結果',
      byTaskHead: ['課題', 'モデル', '合格', '作業時間（中央値）', '使ったクレジット（AIU）'],
      experiments: (n) => `${n} 件の実験をまとめて表示しています。`,
      notComparable: 'モデルごとに解いた課題や回数が違うため、モデル別の合計は比べられません。下の「課題ごとの結果」で比べてください。',
      success: '成功率',
      times: (p, n) => `${n} 回中 ${p} 回成功`,
      noEligible: '比較できる試行なし',
      costPerSuccess: '成功 1 回あたりのコスト',
      totalCost: '消費した利用量（合計）',
      estimated: '価格表からの推定（合計）',
      medianTime: '作業時間（中央値）',
      seconds: (v) => `${v} 秒`,
      none: '—',
      noSuccess: '成功なし',
      incomplete: '一部未取得のため非表示',
      excludedNote: (m) => `対象外 ${m.excluded} 回・未確認 ${m.unverified} 回・未実施 ${m.notStarted} 回（成功率の計算から除外）`,
      facts: 'ひとことで言うと',
      factSuccess: (ids) => `成功率がいちばん高かったのは ${ids.join('、')} です。`,
      factCost: (ids) => `成功 1 回あたりのコストがいちばん低かったのは ${ids.join('、')} です。`,
      factTime: (ids) => `作業時間の中央値がいちばん短かったのは ${ids.join('、')} です。`,
      factNone: '指標ごとの差はありませんでした（または比べられるデータがありません）。',
      small: (n) => `各モデルの試行は ${n} 回と少ないため、差は偶然による可能性があります。AgentMeter は総合順位を付けません。用途に合わせて成功率・コスト・時間を見比べてください。`,
      chartSuccess: '成功率（%）',
      chartCost: '成功 1 回あたりのコスト（AIU）',
      chartTime: '作業時間の中央値（秒）',
      unitNote: 'コストは GitHub Copilot が報告した利用量（AIU。1 AIU = 10億 Nano AIU）です。金額には換算していません。',
      glossary: '用語集',
      details: '詳細（技術者向け・英語）',
      summaryView: 'まとめ',
    },
    en: {
      title: 'AgentMeter report',
      lang: '日本語',
      theme: 'Toggle theme',
      sample: 'Sample data: this report comes from a mock agent that does no inference. It does not show real model quality or cost.',
      what: 'What was measured',
      whatBody: (o) => `${o.models.length} model(s) each solved the same task (${o.scenarios.map((s) => `${s.scenarioId} ${CATEGORY.en[s.category] || s.category}`).join(', ')}) ${o.trialsPerModel} time(s) under identical conditions: a fresh workspace every time, an isolated sandbox, and pass/fail decided by hidden tests, never by the AI itself.`,
      results: 'Results',
      byTask: 'Results by benchmark',
      byTaskHead: ['Benchmark', 'Model', 'Passed', 'Working time (median)', 'Credits used (AIU)'],
      experiments: (n) => `Combined view of ${n} experiments.`,
      notComparable: 'Models did not all run the same benchmarks the same number of times, so per-model totals are not comparable. Compare the results by benchmark below.',
      success: 'Success rate',
      times: (p, n) => `${p} of ${n} succeeded`,
      noEligible: 'no comparable trials',
      costPerSuccess: 'Cost per success',
      totalCost: 'Usage consumed (total)',
      estimated: 'Estimate from price list (total)',
      medianTime: 'Working time (median)',
      seconds: (v) => `${v} s`,
      none: '—',
      noSuccess: 'no success',
      incomplete: 'not shown (incomplete data)',
      excludedNote: (m) => `${m.excluded} excluded, ${m.unverified} unverified, ${m.notStarted} not started (left out of the success rate)`,
      facts: 'In short',
      factSuccess: (ids) => `Highest success rate: ${ids.join(', ')}.`,
      factCost: (ids) => `Lowest cost per success: ${ids.join(', ')}.`,
      factTime: (ids) => `Shortest median working time: ${ids.join(', ')}.`,
      factNone: 'No difference per metric (or no comparable data).',
      small: (n) => `With only ${n} trial(s) per model, differences may be due to chance. AgentMeter does not rank models overall; compare success, cost and time for your use case.`,
      chartSuccess: 'Success rate (%)',
      chartCost: 'Cost per success (AIU)',
      chartTime: 'Median working time (s)',
      unitNote: 'Cost is the usage reported by GitHub Copilot in AIU (1 AIU = 10^9 Nano AIU). It is not converted to money.',
      glossary: 'Glossary',
      details: 'Details (technical)',
      summaryView: 'Summary',
    },
  };
  const GLOSSARY = {
    ja: [
      ['試行（trial）', '1 つのモデルに課題を 1 回解かせること。毎回新しい作業環境で始めます。'],
      ['成功 / 失敗', '隠しテストにすべて合格したら成功です。AI の自己申告は使いません。'],
      ['成功率', '成功した試行 ÷ 比較に使える試行（eligible）。対象外・未確認の試行は計算に入れません。'],
      ['対象外（excluded）', '指定と違うモデルが動いた、許可されていないファイルを変更した、など公平な比較に使えない試行。'],
      ['未確認（unverified）', 'どのモデルが動いたかを確認できなかった試行。比較には使いません。'],
      ['AIU / Nano AIU', 'GitHub Copilot が報告する利用量の単位。1 AIU = 10億 Nano AIU。金額やプレミアムリクエストには換算しません。'],
      ['価格表からの推定', 'モデルの公開価格（実行時に取得）とトークン数から計算した参考値。GitHub が報告した利用量とは別に表示し、予算判定には使いません。'],
      ['成功 1 回あたりのコスト', '失敗した試行も含めた消費量の合計 ÷ 成功回数。「1 回成功させるのに平均どれだけ使ったか」の目安です。'],
      ['作業時間（中央値）', 'AI が課題に取り組んだ時間の真ん中の値。採点や後片付けの時間は含みません。'],
      ['キャッシュ', '以前送った入力の再利用。多いほど同じ作業でも消費量が下がることがあります（Cache Analysis を参照）。'],
      ['mock', '推論をしない模擬 AI。動作確認用で、性能の比較には使えません。'],
    ],
    en: [
      ['Trial', 'One attempt by one model at the task, always from a fresh workspace.'],
      ['Success / failure', 'Success means every hidden test passed. The AI never grades itself.'],
      ['Success rate', 'Successful trials ÷ comparable (eligible) trials. Excluded and unverified trials are left out.'],
      ['Excluded', 'Not usable for a fair comparison, e.g. a different model ran or a forbidden file was changed.'],
      ['Unverified', 'The model that actually ran could not be confirmed; not used for comparison.'],
      ['AIU / Nano AIU', 'Usage units reported by GitHub Copilot; 1 AIU = 10^9 Nano AIU. Not converted to money or premium requests.'],
      ['Estimate from price list', 'Reference value from the model catalog prices captured at run time and the token counts. Shown apart from the usage GitHub reported; never used for budgets.'],
      ['Cost per success', 'Total usage of all trials (failures included) ÷ successes: what one success costs on average.'],
      ['Working time (median)', 'Middle value of the time the AI spent on the task, excluding grading and cleanup.'],
      ['Cache', 'Reuse of previously sent input; more reuse can lower usage for the same work (see Cache Analysis).'],
      ['mock', 'A simulated agent without inference, for checking the tool only.'],
    ],
  };
  let lang = 'ja';
  const t = () => T[lang];

  function kpi(label, value, sub, cls) {
    return el('div', { class: 'kpi' }, [el('span', { class: 'kpi-label' }, label), el('span', { class: cls ? `kpi-value ${cls}` : 'kpi-value' }, value), sub ? el('span', { class: 'kpi-sub' }, sub) : null]);
  }

  function card(m) {
    const tt = t();
    const rate = m.eligible === 0 ? tt.noEligible : pct(m.successRate);
    const cps = m.costPerSuccess ? `${m.costPerSuccess.display} AIU` : m.passed === 0 ? tt.noSuccess : tt.incomplete;
    const total = m.totalCost ? `${m.totalCost.display} AIU` : tt.incomplete;
    return el('section', { class: 'card' }, [
      el('h3', {}, m.modelId),
      kpi(tt.success, rate, m.eligible === 0 ? null : tt.times(m.passed, m.eligible)),
      kpi(tt.costPerSuccess, cps),
      kpi(tt.totalCost, total, null, 'small'),
      m.estimatedTotal ? kpi(tt.estimated, `${m.estimatedTotal.display} AIU`, null, 'small') : null,
      kpi(tt.medianTime, m.medianAgentSeconds === null ? tt.none : tt.seconds(m.medianAgentSeconds), null, 'small'),
      m.excluded + m.unverified + m.notStarted > 0 ? el('p', { class: 'note' }, tt.excludedNote(m)) : null,
    ]);
  }

  function summaryView() {
    const o = data.overview;
    const tt = t();
    const h = o.highlights;
    const facts = [];
    if (h.highestSuccess.length > 0) facts.push(tt.factSuccess(h.highestSuccess));
    if (h.lowestCostPerSuccess.length > 0) facts.push(tt.factCost(h.lowestCostPerSuccess));
    if (h.fastestMedian.length > 0) facts.push(tt.factTime(h.fastestMedian));
    if (facts.length === 0) facts.push(o.comparable ? tt.factNone : tt.notComparable);
    const aiuNumber = (a) => (a === null ? null : Number(a.aiu));
    return [
      o.sampleData ? el('p', { class: 'banner', role: 'note' }, tt.sample) : null,
      el('h2', {}, tt.what),
      el('p', { class: 'lead' }, tt.whatBody(o)),
      el('h2', {}, tt.results),
      el('div', { class: 'cards' }, o.models.map(card)),
      o.experiments.length > 1 ? el('p', { class: 'note' }, tt.experiments(o.experiments.length)) : null,
      o.comparable ? null : el('p', { class: 'banner', role: 'note' }, tt.notComparable),
      o.scenarios.length > 1
        ? el('section', {}, [
            el('h2', {}, tt.byTask),
            tableOf(
              tt.byTaskHead,
              o.matrix.map((c) => [
                (() => { const s = o.scenarios.find((x) => x.scenarioId === c.scenarioId) || {}; return `${c.scenarioId} ${CATEGORY[lang][s.category] || ''}${s.condition ? ` ${s.condition}` : ''}`.trim(); })(),
                c.modelId,
                c.eligible === 0 ? tt.noEligible : tt.times(c.passed, c.eligible),
                c.medianAgentSeconds === null ? tt.none : tt.seconds(c.medianAgentSeconds),
                c.totalCost ? c.totalCost.display : tt.incomplete,
              ]),
            ),
          ])
        : null,
      el('h2', {}, tt.facts),
      el('ul', { class: 'facts' }, facts.map((f) => el('li', {}, f))),
      o.smallSample ? el('p', { class: 'note' }, tt.small(o.trialsPerModel)) : null,
      o.comparable ? bars(tt.chartSuccess, o.models.map((m) => ({ label: m.modelId, value: m.eligible === 0 ? null : (m.successRate || 0) * 100 })), '%', 0) : null,
      o.comparable ? bars(tt.chartCost, o.models.map((m) => ({ label: m.modelId, value: aiuNumber(m.costPerSuccess) })), 'AIU', 3) : null,
      o.comparable ? bars(tt.chartTime, o.models.map((m) => ({ label: m.modelId, value: m.medianAgentSeconds })), lang === 'ja' ? '秒' : 's', 1) : null,
      el('p', { class: 'note' }, tt.unitNote),
    ];
  }

  function glossaryView() {
    return [el('h2', {}, t().glossary), el('dl', { class: 'glossary' }, GLOSSARY[lang].flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]))];
  }

  const detailViews = {
    Overview() {
      const e = data.experiment;
      return [
        el('h2', {}, 'Overview'),
        el('dl', {}, [
          ['Experiment', e.experimentId], ['Origin', e.origin], ['Status', e.status], ['Created', e.createdAt], ['AgentMeter', e.agentmeterVersion],
          ['Strategy / seed', `${e.strategy} / ${dash(e.seed)}`], ['Agent timeout', `${e.timeoutSeconds}s`], ['Evaluation timeout', `${e.evaluationTimeoutSeconds}s`],
          ['Usage required', String(e.requireUsage)], ['Budget', dash(e.budget)],
          ['Environment', e.environment === null ? 'omitted (shareable)' : `${e.environment.platform}, Node ${e.environment.nodeVersion}, adapter ${e.environment.adapter}, SDK ${dash(e.environment.sdkVersion)}`],
        ].flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
        tableOf(['Scenario', 'Category', 'Version', 'Hashes recorded'], e.scenarios.map((s) => [s.scenarioId, s.category, s.version, `${s.hashesRecorded} / 4`]), 'Scenarios'),
        el('h3', {}, 'Key findings'),
        el('ul', {}, data.findings.map((f) => el('li', {}, f))),
      ];
    },
    'Benchmark Comparison'() {
      const c = data.configurations;
      return [
        el('h2', {}, 'Benchmark Comparison'),
        el('p', { class: 'note' }, 'Listed in plan order. No ranking is implied. Rates use eligible trials; distributions use every attempted trial.'),
        tableOf(['Model', 'Planned', 'Attempted', 'Eligible', 'Passed', 'Failed', 'Excluded', 'Unverified', 'Not started', 'Success'], c.map((x) => [x.modelId, x.counts.planned, x.counts.attempted, x.counts.eligible, x.counts.passed, x.counts.failed, x.counts.excluded, x.counts.unverified, x.counts.notStarted, pct(x.rates.success)])),
        tableOf(['Model', 'Agent ms n', 'missing', 'mean', 'median', 'min', 'max', 'SD (n≥2)'], c.map((x) => { const d = x.distributions.agentMs; return [x.modelId, d.n, d.missing, fmt(d.mean), fmt(d.median), fmt(d.min), fmt(d.max), fmt(d.sd)]; }), 'Agent time distribution'),
        bars('Median agent time (ms)', c.map((x) => ({ label: x.modelId, value: x.distributions.agentMs.median })), 'ms'),
        tableOf(['Model', ...Object.keys(c[0] ? c[0].byDisplayStatus : {})], c.map((x) => [x.modelId, ...Object.values(x.byDisplayStatus)]), 'Trial status counts'),
      ];
    },
    'Cost Analysis'() {
      const r = data.cost.rule;
      return [
        el('h2', {}, 'Cost Analysis'),
        el('p', { class: 'note' }, `Unit: Nano AIU (exact integers). Recalculation rule ${r.ruleId} v${r.ruleVersion} is ${r.applicability}, validated for: ${r.validatedModels.join(', ') || 'none'}. Reported values are never overwritten. Estimates use the model catalog prices captured at run time (experimental SDK data) and are reference values only.`),
        tableOf(['Model', 'Attempted', 'With reported cost', 'Coverage', 'Reported total', 'Cost per success', 'Estimated total (price list)'], data.configurations.map((x) => { const o = data.overview.models.find((m) => m.modelId === x.modelId); return [x.modelId, x.counts.attempted, x.cost ? Math.round((x.cost.reportedCoverage || 0) * x.counts.attempted) : null, x.cost ? pct(x.cost.reportedCoverage) : null, x.cost ? (x.cost.reportedTotal === null ? 'incomplete' : x.cost.reportedTotal) : null, x.cost && x.cost.costPerSuccess ? x.cost.costPerSuccess.quotient : '—', o && o.estimatedTotal ? o.estimatedTotal.nanoAiu : 'not available']; })),
        tableOf(['Trial', 'Model', 'Reported', 'Status', 'Recalculated', 'Status', 'Basis', 'Reconciliation', 'Difference', 'Estimated (price list)', 'Status'], data.cost.trials.map((t) => [t.trialId, modelOf(t.configurationId), t.reported, t.reportedStatus, t.recalculated, t.recalculatedStatus, t.basis, t.reconciliation, t.difference, t.estimated, t.estimatedStatus]), 'Per trial'),
        tableOf(['Trial', 'Uncached input', 'Cache read', 'Cache write', 'Output'], data.cost.trials.filter((t) => t.breakdown).map((t) => [t.trialId, t.breakdown.uncachedInput, t.breakdown.cacheRead, t.breakdown.cacheWrite, t.breakdown.output]), 'Cost drivers (recalculated components, absolute values)'),
      ];
    },
    'Cache Analysis'() {
      return [
        el('h2', {}, 'Cache Analysis'),
        el('p', { class: 'note' }, 'Cache read ratio = cache read ÷ input, only when input includes cache tokens. Cache expiry does not prove reuse.'),
        tableOf(['Trial', 'Model', 'Input', 'Cache read', 'Cache write', 'Uncached input', 'Input includes cache', 'Cache read ratio'], data.cache.map((c) => [c.trialId, modelOf(c.configurationId), c.input, c.cacheRead, c.cacheWrite, c.uncachedInput, c.inputIncludesCache, pct(c.cacheReadRatio)])),
      ];
    },
    'Agent Profiler'() {
      return [
        el('h2', {}, 'Agent Profiler'),
        el('p', { class: 'note' }, 'Usage events and model requests are different counts. Denied permissions are not policy violations by themselves.'),
        tableOf(['Trial', 'Model', 'Usage events', 'Model requests', 'Tool starts', 'Tools', 'Permissions approved / denied'], data.profiler.map((p) => [p.trialId, modelOf(p.configurationId), p.usageEvents, p.modelRequests, p.toolStarts, p.toolNames.join(', ') || '—', `${p.permissions.approved} / ${p.permissions.denied}`])),
        tableOf(['Trial', 'workspace', 'initialization', 'agent', 'api (not additive)', 'usage', 'evaluation', 'cleanup', 'total'], data.profiler.map((p) => [p.trialId, p.durationsMs.workspace, p.durationsMs.initialization, p.durationsMs.agent, p.durationsMs.api, p.durationsMs.usage, p.durationsMs.evaluation, p.durationsMs.cleanup, p.durationsMs.total]), 'Timing (ms)'),
      ];
    },
    'Model Catalog'() {
      return [
        el('h2', {}, 'Model Catalog'),
        el('p', { class: 'note' }, 'Price metadata is not captured in this version.'),
        tableOf(['Model', 'Name', 'Vendor', 'Provider', 'In this experiment'], data.models.map((m) => [m.modelId, m.displayName, m.vendor, m.provider, m.configured ? 'yes' : ''])),
      ];
    },
    'Trial Details'() {
      return [
        el('h2', {}, 'Trial Details'),
        tableOf(['#', 'Trial', 'Round', 'Requested', 'Observed', 'Match', 'Status', 'Execution', 'Evaluation', 'Eligibility', 'Tests', 'Reasons', 'Events'], data.trials.map((t) => [t.sequence, t.trialId, t.round, t.modelRequested, t.modelsObserved.join(', ') || '—', t.match, t.displayStatus, t.execution, t.evaluation, t.eligibility, t.tests, t.reasons.join(' | ') || (data.shareable ? 'omitted (shareable)' : '—'), Object.entries(t.eventTypes).map(([k, v]) => `${k}×${v}`).join(', ') || '—'])),
      ];
    },
  };

  const nav = el('nav', { 'aria-label': 'Report views' });
  const main = el('main', { id: 'view', tabindex: '-1' });
  const header = el('header', {});
  let current = 'summary';
  const views = () => [
    ['summary', t().summaryView, summaryView],
    ['glossary', t().glossary, glossaryView],
    ...Object.keys(detailViews).map((name) => [name, name, detailViews[name]]),
  ];
  function show(id, focus) {
    current = id;
    const entry = views().find(([v]) => v === id);
    while (main.firstChild) main.removeChild(main.firstChild);
    for (const node of entry[2]()) if (node) main.appendChild(node);
    for (const b of nav.querySelectorAll('button')) b.setAttribute('aria-current', b.dataset.view === id ? 'page' : 'false');
    if (focus !== false) main.focus({ preventScroll: true });
  }
  function render() {
    document.documentElement.lang = lang;
    while (header.firstChild) header.removeChild(header.firstChild);
    const langButton = el('button', { type: 'button', class: 'theme' }, t().lang);
    langButton.addEventListener('click', () => {
      lang = lang === 'ja' ? 'en' : 'ja';
      render();
    });
    const theme = el('button', { type: 'button' }, t().theme);
    theme.addEventListener('click', () => document.documentElement.classList.toggle('dark'));
    const meta = `${data.experiment.experimentId} · ${data.generatedAt}${data.shareable ? ' · shareable' : ''} · unofficial, pre-release`;
    for (const node of [el('h1', {}, t().title), el('p', { class: 'meta' }, meta), langButton, theme]) header.appendChild(node);
    while (nav.firstChild) nav.removeChild(nav.firstChild);
    views().forEach(([id, label], i) => {
      if (i === 2) nav.appendChild(el('span', { class: 'nav-sep' }, t().details));
      const button = el('button', { type: 'button', 'data-view': id }, label);
      button.addEventListener('click', () => show(id));
      nav.appendChild(button);
    });
    show(current, false);
  }
  root.appendChild(header);
  root.appendChild(nav);
  root.appendChild(main);
  render();
})();
