'use strict';
/*
 * AgentMeter trusted evaluator harness (runs INSIDE the evaluator container, network none,
 * no credentials). Protocol: agentmeter.evaluator/1.
 *
 * - Candidate and trusted test files are written to /tmp/work (candidate first, tests last).
 * - Tests run in a child `node --test` orchestrator whose custom reporter writes results to
 *   fd 3, a pipe only the orchestrator holds; test files (and thus candidate code) run in
 *   grandchild processes without fd 3.
 * - Child stdout/stderr are discarded (only byte counts are kept), so candidate output never
 *   reaches the container's stdout.
 * - The harness writes exactly one JSON line to stdout, carrying the host nonce, which is never
 *   written to disk, argv or the environment of any child.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const PROTOCOL = 'agentmeter.evaluator/1';
const WORK = '/tmp/work';
const HARNESS_DIR = '/tmp/harness';
const MAX_RESULT_BYTES = 1024 * 1024;
const SAFE_SEGMENT = /^[A-Za-z0-9_-](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/;

function safePath(rel) {
  return typeof rel === 'string' && rel.length > 0 && rel.length <= 255 && rel.split('/').every((s) => SAFE_SEGMENT.test(s));
}

function emit(nonce, body) {
  process.stdout.write(JSON.stringify({ protocol: PROTOCOL, nonce, ...body }) + '\n');
}

module.exports = function runHarness(request) {
  const nonce = typeof request.nonce === 'string' ? request.nonce : '';
  let sent = false;
  const send = (body) => {
    if (sent) return;
    sent = true;
    emit(nonce, body);
  };
  const fail = (message) => send({ childExitCode: null, tests: [], harnessError: message, resultBytes: 0 });
  try {
    if (request.protocol !== PROTOCOL) return fail('unsupported protocol');
    fs.mkdirSync(WORK, { recursive: true });
    const write = (file) => {
      if (!safePath(file.path)) throw new Error('unsafe path in bundle');
      const target = path.join(WORK, file.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(file.contentBase64, 'base64'), { flag: 'w' });
    };
    for (const file of request.candidate) write(file);
    for (const file of request.tests) write(file);
    fs.writeFileSync(path.join(HARNESS_DIR, 'reporter.cjs'), request.reporter);

    const testPaths = request.tests.map((file) => path.join(WORK, file.path));
    const child = spawn(
      process.execPath,
      ['--test', `--test-reporter=${path.join(HARNESS_DIR, 'reporter.cjs')}`, '--test-reporter-destination=stdout', ...testPaths],
      { cwd: WORK, env: { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin' }, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] },
    );
    let resultText = '';
    let resultBytes = 0;
    child.stdout.on('data', () => undefined);
    child.stderr.on('data', () => undefined);
    child.stdio[3].on('data', (chunk) => {
      resultBytes += chunk.length;
      if (resultBytes <= MAX_RESULT_BYTES) resultText += chunk.toString('utf8');
    });
    child.on('error', (error) => fail(`spawn failed: ${error.code || 'error'}`));
    child.on('close', (code) => {
      if (resultBytes > MAX_RESULT_BYTES) return fail('result stream too large');
      const tests = [];
      for (const line of resultText.split('\n')) {
        if (line.length === 0) continue;
        try {
          const event = JSON.parse(line);
          tests.push({ name: String(event.name), status: event.status });
        } catch {
          return fail('malformed reporter output');
        }
      }
      send({ childExitCode: code, tests, harnessError: null, resultBytes });
    });
  } catch (error) {
    fail(error && error.message ? String(error.message).slice(0, 200) : 'harness error');
  }
};
