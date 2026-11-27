import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ContainerPolicyError, ROLE_POLICIES, buildDockerRunArgs, isPinnedImage } from '../src/infrastructure/sandbox/container-policy.js';
import { DockerExecutionGuard, GuardHaltedError } from '../src/infrastructure/sandbox/docker-execution-guard.js';
import type { CommandResult, CommandRunner, RunningProcess } from '../src/infrastructure/sandbox/command-runner.js';
import type { ContainerRunRequest } from '../src/ports/execution-guard/execution-guard.js';

const IMAGE = `node@sha256:${'b'.repeat(64)}`;
const RUN_ID = '00000000-0000-4000-8000-000000000001';

const request = (overrides: Partial<ContainerRunRequest> = {}): ContainerRunRequest => ({
  role: 'evaluator',
  image: IMAGE,
  command: ['node', '-e', 'console.log(1)'],
  stdin: 'secret-input',
  deadlineMs: 1000,
  ...overrides,
});

const flagValue = (args: readonly string[], flag: string): string | undefined => args[args.indexOf(flag) + 1];

describe('container policy', () => {
  it('builds hardened docker run arguments for each role', () => {
    for (const role of ['agent', 'evaluator'] as const) {
      const args = buildDockerRunArgs(request({ role }), RUN_ID);
      const policy = ROLE_POLICIES[role];
      assert.equal(args[0], 'run');
      assert.equal(flagValue(args, '--network'), 'none');
      assert.equal(flagValue(args, '--pull'), 'never');
      assert.equal(flagValue(args, '--user'), '1000:1000');
      assert.equal(flagValue(args, '--cap-drop'), 'ALL');
      assert.equal(flagValue(args, '--security-opt'), 'no-new-privileges=true');
      assert.equal(flagValue(args, '--memory'), String(policy.memoryBytes));
      assert.equal(flagValue(args, '--memory-swap'), String(policy.memoryBytes), 'no additional swap');
      assert.equal(flagValue(args, '--pids-limit'), String(policy.pidsLimit));
      assert.equal(flagValue(args, '--cpus'), policy.cpus);
      assert.equal(flagValue(args, '--log-driver'), 'none');
      assert.ok(args.includes('--read-only'));
      assert.match(flagValue(args, '--tmpfs') ?? '', /^\/tmp:rw,noexec,nosuid,nodev,size=\d+$/);
    }
  });

  it('never mounts host paths, passes env, publishes ports, adds privileges or uses a shell', () => {
    const args = buildDockerRunArgs(request(), RUN_ID);
    const flags = args.slice(0, args.indexOf('--'));
    for (const forbidden of ['-v', '--volume', '--mount', '-e', '--env', '--env-file', '-p', '--publish', '--privileged', '--cap-add', '--device', '--pid', '--userns', '--network=host']) {
      assert.ok(!flags.includes(forbidden), forbidden);
    }
    assert.ok(!args.some((a) => a.includes('docker.sock')));
    assert.ok(!args.includes('secret-input'), 'stdin must not appear in arguments');
    assert.deepEqual(args.slice(args.indexOf('--') + 1), [IMAGE, 'node', '-e', 'console.log(1)']);
  });

  it('requires digest-pinned images', () => {
    assert.equal(isPinnedImage(IMAGE), true);
    assert.equal(isPinnedImage(`sha256:${'c'.repeat(64)}`), true);
    assert.equal(isPinnedImage(`registry.example.com:5000/team/img@sha256:${'d'.repeat(64)}`), true);
    for (const image of ['node:22', 'node', 'node:latest', `node@sha256:${'b'.repeat(63)}`, '--privileged', `-v@sha256:${'b'.repeat(64)}`]) {
      assert.equal(isPinnedImage(image), false, image);
      assert.throws(() => buildDockerRunArgs(request({ image }), RUN_ID), ContainerPolicyError);
    }
  });

  it('rejects invalid deadlines, empty commands, NUL bytes, oversized stdin and bad run ids', () => {
    for (const deadlineMs of [0, -1, 1.5, 31 * 60 * 1000]) assert.throws(() => buildDockerRunArgs(request({ deadlineMs }), RUN_ID), ContainerPolicyError);
    assert.throws(() => buildDockerRunArgs(request({ command: [] }), RUN_ID), ContainerPolicyError);
    assert.throws(() => buildDockerRunArgs(request({ command: ['a\0b'] }), RUN_ID), ContainerPolicyError);
    assert.throws(() => buildDockerRunArgs(request({ stdin: 'x'.repeat(5 * 1024 * 1024) }), RUN_ID), ContainerPolicyError);
    assert.throws(() => buildDockerRunArgs(request(), 'Bad Id; rm -rf'), ContainerPolicyError);
  });
});

/** Scripted fake of the Docker CLI. */
class FakeRunner implements CommandRunner {
  readonly calls: string[][] = [];
  constructor(
    private readonly script: {
      exitAfterMs?: number | null;
      exitCode?: number;
      stdout?: Buffer[];
      killExitsProcess?: boolean;
      inspect?: CommandResult;
      rm?: CommandResult;
      verify?: CommandResult;
    },
  ) {}

  #resolveExit: (code: number | null) => void = () => undefined;

  start(args: readonly string[]): RunningProcess {
    this.calls.push(['start', ...args]);
    let stdoutListener: (chunk: Buffer) => void = () => undefined;
    const exited = new Promise<number | null>((resolve) => {
      this.#resolveExit = resolve;
    });
    setImmediate(() => {
      for (const chunk of this.script.stdout ?? []) stdoutListener(chunk);
      const after = this.script.exitAfterMs;
      if (after !== null && after !== undefined) setTimeout(() => { this.#resolveExit(this.script.exitCode ?? 0); }, after);
    });
    return {
      onStdout: (listener) => (stdoutListener = listener),
      onStderr: () => undefined,
      exited,
      terminate: () => { this.#resolveExit(null); },
    };
  }

  exec(args: readonly string[]): Promise<CommandResult> {
    this.calls.push([...args]);
    const ok = (stdout = ''): CommandResult => ({ code: 0, stdout, stderr: '', timedOut: false });
    const absent: CommandResult = { code: 1, stdout: '', stderr: 'Error: No such object: x', timedOut: false };
    switch (args[0]) {
      case 'kill':
        if (this.script.killExitsProcess !== false) this.#resolveExit(137);
        return Promise.resolve(ok());
      case 'inspect':
        if (args.includes('{{.Id}}')) return Promise.resolve(this.script.verify ?? absent);
        return Promise.resolve(this.script.inspect ?? ok('false false 0'));
      case 'rm':
        return Promise.resolve(this.script.rm ?? ok());
      case 'ps':
        return Promise.resolve(ok('agentmeter-a\nagentmeter-b\n'));
      default:
        return Promise.resolve(ok());
    }
  }
}

const guardWith = (runner: FakeRunner, extra: { maxOutputBytes?: number } = {}) =>
  new DockerExecutionGuard({ runner, killGraceMs: 50, newRunId: () => RUN_ID, ...extra });

describe('docker execution guard lifecycle (fake docker)', () => {
  it('returns the exit code, then inspects, removes and verifies absence', async () => {
    const runner = new FakeRunner({ exitAfterMs: 5, exitCode: 3, stdout: [Buffer.from('hello')] });
    const result = await guardWith(runner).run(request(), new AbortController().signal);
    assert.deepEqual(result.exit, { kind: 'exited', code: 3 });
    assert.equal(result.stdout.text, 'hello');
    assert.equal(result.cleanup.verifiedAbsent, true);
    assert.equal(result.cleanup.killIssued, false);
    assert.deepEqual(runner.calls.slice(1).map((c) => c[0]), ['inspect', 'rm', 'inspect']);
  });

  it('kills on deadline and still cleans up', async () => {
    const runner = new FakeRunner({ exitAfterMs: null });
    const result = await guardWith(runner).run(request({ deadlineMs: 20 }), new AbortController().signal);
    assert.deepEqual(result.exit, { kind: 'killed', reason: 'deadline' });
    assert.equal(result.cleanup.killIssued, true);
    assert.equal(result.cleanup.verifiedAbsent, true);
  });

  it('kills on abort', async () => {
    const runner = new FakeRunner({ exitAfterMs: null });
    const controller = new AbortController();
    const running = guardWith(runner).run(request({ deadlineMs: 10_000 }), controller.signal);
    setTimeout(() => { controller.abort(); }, 10);
    assert.deepEqual((await running).exit, { kind: 'killed', reason: 'aborted' });
  });

  it('kills when output exceeds the limit and reports truncation', async () => {
    const runner = new FakeRunner({ exitAfterMs: null, stdout: [Buffer.alloc(600, 'a'), Buffer.alloc(600, 'b')] });
    const result = await guardWith(runner, { maxOutputBytes: 1000 }).run(request({ deadlineMs: 10_000 }), new AbortController().signal);
    assert.deepEqual(result.exit, { kind: 'killed', reason: 'output_limit' });
    assert.equal(result.stdout.truncated, true);
    assert.equal(result.stdout.bytes, 1200);
    assert.equal(result.stdout.text.length, 1000);
  });

  it('terminates the local CLI if it does not exit after kill', async () => {
    const runner = new FakeRunner({ exitAfterMs: null, killExitsProcess: false });
    const result = await guardWith(runner).run(request({ deadlineMs: 10 }), new AbortController().signal);
    assert.ok(result.cleanup.errors.some((e) => e.includes('did not exit')));
  });

  it('reports OOM kills observed before removal', async () => {
    const runner = new FakeRunner({ exitAfterMs: 1, exitCode: 137, inspect: { code: 0, stdout: 'false true 137', stderr: '', timedOut: false } });
    const result = await guardWith(runner).run(request(), new AbortController().signal);
    assert.deepEqual(result.cleanup.observed, { running: false, oomKilled: true, exitCode: 137 });
  });

  it('halts permanently when absence cannot be verified (fail closed)', async () => {
    const runner = new FakeRunner({
      exitAfterMs: 1,
      rm: { code: 1, stdout: '', stderr: 'Error response from daemon: removal in progress', timedOut: false },
      verify: { code: 0, stdout: 'abc', stderr: '', timedOut: false },
    });
    const guard = guardWith(runner);
    const result = await guard.run(request(), new AbortController().signal);
    assert.equal(result.cleanup.verifiedAbsent, false);
    assert.equal(guard.halted, true);
    await assert.rejects(guard.run(request(), new AbortController().signal), GuardHaltedError);
  });

  it('treats an unreachable Docker daemon during cleanup as not verified (never as absent)', async () => {
    const down = { code: 1, stdout: '', stderr: 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?', timedOut: false };
    const runner = new FakeRunner({ exitAfterMs: null, inspect: down, rm: down, verify: down, killExitsProcess: false });
    const guard = guardWith(runner);
    const result = await guard.run(request({ deadlineMs: 20 }), new AbortController().signal);
    assert.equal(result.cleanup.verifiedAbsent, false);
    assert.equal(guard.halted, true);
    await assert.rejects(guard.run(request(), new AbortController().signal), GuardHaltedError);
  });

  it('treats a timed-out verification as not verified', async () => {
    const runner = new FakeRunner({ exitAfterMs: 1, verify: { code: null, stdout: '', stderr: '', timedOut: true } });
    const guard = guardWith(runner);
    await guard.run(request(), new AbortController().signal);
    assert.equal(guard.halted, true);
  });

  it('runs one container at a time', async () => {
    const runner = new FakeRunner({ exitAfterMs: 30 });
    const guard = guardWith(runner);
    const first = guard.run(request(), new AbortController().signal);
    await assert.rejects(guard.run(request(), new AbortController().signal), GuardHaltedError);
    await first;
  });

  it('lists managed containers by label', async () => {
    const runner = new FakeRunner({});
    assert.deepEqual(await guardWith(runner).listManagedContainers(), ['agentmeter-a', 'agentmeter-b']);
    assert.ok(runner.calls[0]?.includes('label=agentmeter.managed=true'));
  });
});
