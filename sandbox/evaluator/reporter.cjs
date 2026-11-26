'use strict';
/*
 * node:test custom reporter for the AgentMeter evaluator harness. Runs in the test orchestrator
 * process and writes top-level test results to fd 3 (held only by the orchestrator, not by the
 * test-file processes that load candidate code). Nothing is written to the reporter destination.
 */
const fs = require('node:fs');

module.exports = async function* agentmeterReporter(source) {
  for await (const event of source) {
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    const data = event.data || {};
    if (data.nesting !== 0) continue;
    let status = event.type === 'test:pass' ? 'passed' : 'failed';
    if (data.skip !== undefined && data.skip !== false) status = 'skipped';
    if (data.todo !== undefined && data.todo !== false) status = 'skipped';
    fs.writeSync(3, JSON.stringify({ name: String(data.name), status }) + '\n');
  }
  yield '';
};
