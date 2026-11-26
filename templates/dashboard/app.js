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

  function bars(title, items, unit) {
    // Horizontal bar chart in SVG; labels and values are text nodes, not colour-only.
    const max = Math.max(1, ...items.map((i) => (i.value === null ? 0 : i.value)));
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
      value.textContent = item.value === null ? 'not available' : `${fmt(item.value)} ${unit}`;
      svg.appendChild(value);
    });
    return el('figure', {}, [el('figcaption', {}, title), svg]);
  }

  const views = {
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
        el('p', { class: 'note' }, `Unit: Nano AIU (exact integers). Recalculation rule ${r.ruleId} v${r.ruleVersion} is ${r.applicability}, validated for: ${r.validatedModels.join(', ') || 'none'}. Reported values are never overwritten. Estimated cost is not implemented.`),
        tableOf(['Model', 'Attempted', 'With reported cost', 'Coverage', 'Reported total', 'Cost per success'], data.configurations.map((x) => [x.modelId, x.counts.attempted, x.cost ? Math.round((x.cost.reportedCoverage || 0) * x.counts.attempted) : null, x.cost ? pct(x.cost.reportedCoverage) : null, x.cost ? (x.cost.reportedTotal === null ? 'incomplete' : x.cost.reportedTotal) : null, x.cost && x.cost.costPerSuccess ? x.cost.costPerSuccess.quotient : '—'])),
        tableOf(['Trial', 'Model', 'Reported', 'Status', 'Recalculated', 'Status', 'Basis', 'Reconciliation', 'Difference'], data.cost.trials.map((t) => [t.trialId, modelOf(t.configurationId), t.reported, t.reportedStatus, t.recalculated, t.recalculatedStatus, t.basis, t.reconciliation, t.difference]), 'Per trial'),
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
  function show(name) {
    while (main.firstChild) main.removeChild(main.firstChild);
    for (const node of views[name]()) main.appendChild(node);
    for (const b of nav.querySelectorAll('button')) b.setAttribute('aria-current', b.dataset.view === name ? 'page' : 'false');
    main.focus({ preventScroll: true });
  }
  for (const name of Object.keys(views)) {
    const button = el('button', { type: 'button', 'data-view': name }, name);
    button.addEventListener('click', () => show(name));
    nav.appendChild(button);
  }
  const theme = el('button', { type: 'button', class: 'theme' }, 'Toggle theme');
  theme.addEventListener('click', () => document.documentElement.classList.toggle('dark'));
  root.appendChild(el('header', {}, [el('h1', {}, 'AgentMeter report'), el('p', { class: 'meta' }, `${data.experiment.experimentId} · generated ${data.generatedAt}${data.shareable ? ' · shareable' : ''} · unofficial, pre-release`), theme]));
  root.appendChild(nav);
  root.appendChild(main);
  show('Overview');
})();
