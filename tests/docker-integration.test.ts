import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DockerCliRunner } from '../src/infrastructure/sandbox/command-runner.js';
import { DockerExecutionGuard } from '../src/infrastructure/sandbox/docker-execution-guard.js';
import type { ContainerRunRequest } from '../src/ports/execution-guard/execution-guard.js';

/**
 * Real Docker tests. Opt-in only: set AGENTMETER_DOCKER_TESTS=1.
 * Uses the locally present, digest-pinned base image from STEP 05-01 with --pull never and
 * --network none. No credentials, no network, no live AI.
 */
const ENABLED = process.env.AGENTMETER_DOCKER_TESTS === '1';
const IMAGE = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';

const guard = new DockerExecutionGuard({ runner: new DockerCliRunner() });
const run = (script: string, overrides: Partial<ContainerRunRequest> = {}) =>
  guard.run({ role: 'evaluator', image: IMAGE, command: ['node', '-e', script], stdin: null, deadlineMs: 30_000, ...overrides }, new AbortController().signal);

const PROBE = `
const fs = require('node:fs');
const os = require('node:os');
const read = (n) => fs.readFileSync('/sys/fs/cgroup/' + n, 'utf8').trim();
const [quota, period] = read('cpu.max').split(' ').map(Number);
const tmp = fs.statfsSync('/tmp');
let rootWritable = true;
try { fs.writeFileSync('/probe', 'x'); } catch { rootWritable = false; }
const status = fs.readFileSync('/proc/self/status', 'utf8');
console.log(JSON.stringify({
  uid: process.getuid(), gid: process.getgid(),
  cpu: quota / period, memory: Number(read('memory.max')), swap: Number(read('memory.swap.max')),
  pids: Number(read('pids.max')), tmpBytes: tmp.bsize * tmp.blocks, rootWritable,
  capEff: /CapEff:\\s*(\\S+)/.exec(status)[1], noNewPrivs: /NoNewPrivs:\\s*(\\d)/.exec(status)[1],
  interfaces: Object.keys(os.networkInterfaces()).sort(),
  env: Object.keys(process.env).filter((k) => /TOKEN|SECRET|^PAT$|_PAT$|^GH_|GITHUB|COPILOT/i.test(k)),
  stdin: fs.readFileSync(0, 'utf8'),
}));
`;

describe('docker execution guard (real Docker, opt-in)', { skip: ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run' }, () => {
  after(async () => {
    assert.deepEqual(await guard.listManagedContainers(), [], 'no AgentMeter containers may remain');
  });

  it('applies the evaluator policy inside the container (uid, limits, read-only, caps, no network, stdin)', async () => {
    const result = await run(PROBE, { stdin: 'hello-from-stdin' });
    assert.deepEqual(result.exit, { kind: 'exited', code: 0 }, result.stderr.text);
    const facts = JSON.parse(result.stdout.text) as Record<string, unknown>;
    assert.deepEqual(facts, {
      uid: 1000,
      gid: 1000,
      cpu: 1,
      memory: 536870912,
      swap: 0,
      pids: 64,
      tmpBytes: 134217728,
      rootWritable: false,
      capEff: '0000000000000000',
      noNewPrivs: '1',
      interfaces: ['lo'],
      env: [],
      stdin: 'hello-from-stdin',
    });
    assert.equal(result.cleanup.verifiedAbsent, true);
  });

  it('applies the agent policy values (not yet measured in STEP 05-01)', async () => {
    const result = await run(PROBE, { role: 'agent', stdin: '' });
    const facts = JSON.parse(result.stdout.text) as Record<string, unknown>;
    assert.equal(facts.cpu, 2);
    assert.equal(facts.memory, 1073741824);
    assert.equal(facts.pids, 128);
    assert.equal(facts.tmpBytes, 268435456);
    assert.deepEqual(facts.interfaces, ['lo']);
  });

  it('kills an infinite loop at the deadline and verifies removal', async () => {
    const result = await run('while (true) {}', { deadlineMs: 2_000 });
    assert.deepEqual(result.exit, { kind: 'killed', reason: 'deadline' });
    assert.equal(result.cleanup.verifiedAbsent, true);
    assert.ok(result.durationMs < 20_000, `took ${result.durationMs}ms`);
  });

  it('contains memory exhaustion (OOM) and cleans up', async () => {
    const result = await run('const a = []; for (;;) a.push(Buffer.alloc(16 * 1024 * 1024, 1));');
    assert.deepEqual(result.exit, { kind: 'exited', code: 137 });
    assert.deepEqual(result.cleanup.observed, { running: false, oomKilled: true, exitCode: 137 });
    assert.equal(result.cleanup.verifiedAbsent, true);
  });

  it('enforces the pids limit', async () => {
    const script = `
      const { spawn } = require('node:child_process');
      let ok = 0, failed = 0;
      for (let i = 0; i < 100; i++) {
        try { const c = spawn('sleep', ['5']); c.on('error', () => failed++); ok++; } catch { failed++; }
      }
      setTimeout(() => { console.log(JSON.stringify({ ok, failed })); process.exit(0); }, 1500);
    `;
    const result = await run(script);
    const counts = JSON.parse(result.stdout.text) as { ok: number; failed: number };
    assert.ok(counts.failed > 0, `expected spawn failures under pids limit, got ${result.stdout.text}`);
    assert.equal(result.cleanup.verifiedAbsent, true);
  });

  it('limits /tmp writes', async () => {
    const script = `
      const fs = require('node:fs');
      try { for (let i = 0; i < 200; i++) fs.appendFileSync('/tmp/fill', Buffer.alloc(1024 * 1024)); console.log('no-limit'); }
      catch (e) { console.log(e.code); }
    `;
    const result = await run(script);
    assert.equal(result.stdout.text.trim(), 'ENOSPC');
  });

  it('kills the container when output exceeds the limit', async () => {
    // Writes with back-pressure so data actually flows (a tight synchronous loop only exhausts the heap).
    const result = await run("const s = 'x'.repeat(65536); const w = () => { while (process.stdout.write(s)); process.stdout.once('drain', w); }; w();");
    assert.deepEqual(result.exit, { kind: 'killed', reason: 'output_limit' });
    assert.equal(result.stdout.truncated, true);
    assert.equal(result.cleanup.verifiedAbsent, true);
  });

  it('refuses images that are not present locally instead of pulling', async () => {
    const result = await run('1', { image: `node@sha256:${'0'.repeat(64)}` });
    assert.notDeepEqual(result.exit, { kind: 'exited', code: 0 });
    assert.equal(result.cleanup.verifiedAbsent, true);
  });
});
