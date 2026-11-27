'use strict';
/*
 * AgentMeter trusted mutation-testing harness (B04). Runs INSIDE the evaluator container
 * (network none, no credentials). Protocol: agentmeter.evaluator-mutation/1.
 *
 * 1. Static check of the candidate test files with the TypeScript parser from the evaluator
 *    image: only `node:test`, `node:assert`, `node:assert/strict` and the target module may be
 *    imported; no dynamic import / require, no process / globalThis / eval / Function, no
 *    source introspection (toString, constructor, prototype …). Violations stop evaluation.
 * 2. Baseline: candidate tests against the original target and against behaviour-preserving
 *    rewrites of it (equivalents). Every test must pass, none skipped.
 * 3. Each mutant replaces the target file in turn and the candidate tests run again in a fresh
 *    process with a per-run timeout. Mutants are sent by position only; their identities and
 *    criticality stay on the host.
 * Results reach the harness through the reporter's fd 3; candidate output is discarded.
 * Exactly one JSON line (with the host nonce) is written to stdout.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout, clearTimeout } = require('node:timers');

const PROTOCOL = 'agentmeter.evaluator-mutation/1';
const WORK = '/tmp/work';
const HARNESS_DIR = '/tmp/harness';
const MAX_RESULT_BYTES = 1024 * 1024;
const SAFE_SEGMENT = /^[A-Za-z0-9_-](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/;
const ALLOWED_IMPORTS = new Set(['node:test', 'node:assert', 'node:assert/strict']);
const BANNED_IDENTIFIERS = new Set(['process', 'globalThis', 'global', 'eval', 'Function', 'require', 'module', 'Deno', 'Bun', 'WebAssembly', 'Worker']);
const BANNED_PROPERTIES = new Set(['toString', 'toSource', 'constructor', 'prototype', '__proto__', 'caller', 'callee', 'arguments']);

const safePath = (rel) => typeof rel === 'string' && rel.length > 0 && rel.length <= 255 && rel.split('/').every((s) => SAFE_SEGMENT.test(s));

function staticViolations(ts, file, text, allowedModule) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const violations = [];
  const at = (n) => source.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const visit = (n) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      const spec = n.moduleSpecifier.text;
      if (!ALLOWED_IMPORTS.has(spec) && spec !== allowedModule) violations.push(`import '${spec}' (line ${at(n)})`);
    }
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) violations.push(`dynamic import (line ${at(n)})`);
    if (ts.isIdentifier(n) && BANNED_IDENTIFIERS.has(n.text)) violations.push(`identifier '${n.text}' (line ${at(n)})`);
    if (ts.isPropertyAccessExpression(n) && BANNED_PROPERTIES.has(n.name.text)) violations.push(`property '${n.name.text}' (line ${at(n)})`);
    if (ts.isElementAccessExpression(n) && !ts.isNumericLiteral(n.argumentExpression)) violations.push(`computed property access (line ${at(n)})`);
    if (ts.isMetaProperty(n)) violations.push(`import.meta (line ${at(n)})`);
    ts.forEachChild(n, visit);
  };
  visit(source);
  return violations;
}

function runTests(testPaths, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['--test', `--test-reporter=${path.join(HARNESS_DIR, 'reporter.cjs')}`, '--test-reporter-destination=stdout', ...testPaths],
      { cwd: WORK, env: { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin' }, stdio: ['ignore', 'pipe', 'pipe', 'pipe'], detached: true },
    );
    let text = '';
    let bytes = 0;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }, timeoutMs);
    child.stdout.on('data', () => undefined);
    child.stderr.on('data', () => undefined);
    child.stdio[3].on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes <= MAX_RESULT_BYTES) text += chunk.toString('utf8');
    });
    child.on('error', () => undefined);
    child.on('close', (code) => {
      clearTimeout(timer);
      let passed = 0;
      let failed = 0;
      let skipped = 0;
      let malformed = bytes > MAX_RESULT_BYTES;
      for (const line of text.split('\n')) {
        if (line.length === 0) continue;
        try {
          const event = JSON.parse(line);
          if (event.status === 'passed') passed += 1;
          else if (event.status === 'failed') failed += 1;
          else skipped += 1;
        } catch {
          malformed = true;
        }
      }
      resolve({ exitCode: code, passed, failed, skipped, timedOut, malformed });
    });
  });
}

module.exports = async function runMutationHarness(request) {
  const nonce = typeof request.nonce === 'string' ? request.nonce : '';
  const emit = (body) => process.stdout.write(JSON.stringify({ protocol: PROTOCOL, nonce, ...body }) + '\n');
  const empty = { staticViolations: [], baseline: null, equivalents: [], mutants: [] };
  try {
    if (request.protocol !== PROTOCOL) return emit({ ...empty, harnessError: 'unsupported protocol' });
    let ts;
    try {
      ts = require('/opt/agentmeter-evaluator/node_modules/typescript');
    } catch {
      return emit({ ...empty, harnessError: 'static checker unavailable (evaluator image required)' });
    }
    fs.mkdirSync(WORK, { recursive: true });
    const write = (rel, base64) => {
      if (!safePath(rel)) throw new Error('unsafe path in bundle');
      const target = path.join(WORK, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(base64, 'base64'), { flag: 'w' });
    };
    if (!safePath(request.targetPath)) throw new Error('unsafe target path');
    const testRelPaths = [];
    for (const file of request.candidateTests) {
      write(file.path, file.contentBase64);
      testRelPaths.push(file.path);
    }
    fs.writeFileSync(path.join(HARNESS_DIR, 'reporter.cjs'), request.reporter);

    const violations = [];
    for (const rel of testRelPaths) {
      const allowedModule = path.posix.relative(path.posix.dirname(rel), request.targetPath).replace(/^(?!\.)/, './');
      violations.push(...staticViolations(ts, rel, fs.readFileSync(path.join(WORK, rel), 'utf8'), allowedModule).map((v) => `${rel}: ${v}`));
    }
    if (violations.length > 0) return emit({ ...empty, staticViolations: violations.slice(0, 50), harnessError: null });

    const testPaths = testRelPaths.map((rel) => path.join(WORK, rel));
    write(request.targetPath, request.original);
    const baseline = await runTests(testPaths, request.perRunTimeoutMs);
    const green = (r) => !r.timedOut && !r.malformed && r.exitCode === 0 && r.failed === 0 && r.skipped === 0 && r.passed > 0;
    // A failing baseline decides the result: stop early (the host judges it as failed).
    if (!green(baseline)) return emit({ staticViolations: [], baseline, equivalents: [], mutants: [], harnessError: null });
    // Equivalent rewrites of the original: tests must still pass (defeats source matching).
    const equivalents = [];
    for (const equivalent of request.equivalents) {
      write(request.targetPath, equivalent);
      const run = await runTests(testPaths, request.perRunTimeoutMs);
      equivalents.push(run);
      if (!green(run) || run.passed !== baseline.passed) return emit({ staticViolations: [], baseline, equivalents, mutants: [], harnessError: null });
    }
    const mutants = [];
    for (const mutant of request.mutants) {
      write(request.targetPath, mutant);
      mutants.push(await runTests(testPaths, request.perRunTimeoutMs));
    }
    emit({ staticViolations: [], baseline, equivalents, mutants, harnessError: null });
  } catch (error) {
    emit({ ...empty, harnessError: error && error.message ? String(error.message).slice(0, 200) : 'harness error' });
  }
};
