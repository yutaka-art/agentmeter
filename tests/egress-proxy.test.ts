import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer, connect } from 'node:net';
import type { AddressInfo, Server, Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { resolve } from 'node:path';
import { ContainerPolicyError, buildDockerRunArgs } from '../src/infrastructure/sandbox/container-policy.js';
import { DEFAULT_EGRESS_ALLOWLIST } from '../src/infrastructure/sandbox/egress-gateway.js';
import { REPO_ROOT } from './support/paths.js';

interface ProxyModule {
  start(config: { allowlist: readonly string[]; port: number; bindAddress: string; lookup: (host: string, cb: (e: Error | null, a: { address: string }[]) => void) => void }): Server;
  hostAllowed(host: string, allowlist: readonly string[]): boolean;
  isBlockedAddress(ip: string): boolean;
  parseSni(buffer: Buffer): string | null;
  parseConnect(head: string): { host: string; port: number } | null;
}

const proxy = createRequire(import.meta.url)(resolve(REPO_ROOT, 'sandbox', 'egress-proxy', 'proxy.cjs')) as ProxyModule;

describe('egress proxy policy (pure)', () => {
  it('matches exact hosts and label-boundary wildcards only', () => {
    const list = ['api.github.com', '*.githubcopilot.com'];
    for (const host of ['api.github.com', 'API.GITHUB.COM', 'api.github.com.', 'a.githubcopilot.com', 'a.b.githubcopilot.com']) assert.equal(proxy.hostAllowed(host, list), true, host);
    for (const host of ['github.com', 'githubcopilot.com', 'evilgithubcopilot.com', 'api.github.com.evil.com', 'x.api.github.com', '1.2.3.4', 'localhost', '', 'a..githubcopilot.com', 'a_b.githubcopilot.com']) {
      assert.equal(proxy.hostAllowed(host, list), false, host);
    }
  });

  it('blocks private, loopback, link-local, metadata, CGNAT, multicast, reserved and non-IPv4 addresses', () => {
    for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.65.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', 'fd00::1', '::ffff:127.0.0.1', 'not-an-ip']) {
      assert.equal(proxy.isBlockedAddress(ip), true, ip);
    }
    for (const ip of ['140.82.112.6', '8.8.8.8', '172.32.0.1', '20.0.0.1']) assert.equal(proxy.isBlockedAddress(ip), false, ip);
  });

  it('parses only well-formed CONNECT request lines', () => {
    assert.deepEqual(proxy.parseConnect('CONNECT api.github.com:443 HTTP/1.1\r\nHost: x'), { host: 'api.github.com', port: 443 });
    for (const head of ['GET http://x/ HTTP/1.1', 'CONNECT api.github.com HTTP/1.1', 'CONNECT a b:443 HTTP/1.1', 'connect api.github.com:443 HTTP/1.1']) {
      assert.equal(proxy.parseConnect(head), null, head);
    }
  });

  it('keeps the default allowlist to official Copilot API hosts (no telemetry hosts)', () => {
    assert.deepEqual([...DEFAULT_EGRESS_ALLOWLIST], ['api.github.com', '*.githubcopilot.com', 'copilot-proxy.githubusercontent.com', 'origin-tracker.githubusercontent.com']);
    for (const telemetry of ['collector.github.com', 'copilot-telemetry.githubusercontent.com', 'default.exp-tas.com']) {
      assert.equal(proxy.hostAllowed(telemetry, DEFAULT_EGRESS_ALLOWLIST), false, telemetry);
    }
  });
});

/** Captures a real TLS ClientHello produced by Node for the given SNI. */
function captureClientHello(servername: string): Promise<Buffer> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((socket) => {
      socket.once('data', (data) => {
        resolvePromise(data);
        socket.destroy();
        server.close();
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      const client = tlsConnect({ host: '127.0.0.1', port, servername });
      client.on('error', () => undefined);
    });
    server.on('error', reject);
  });
}

describe('SNI parsing', () => {
  it('extracts the SNI from a real ClientHello and rejects garbage', async () => {
    assert.equal(proxy.parseSni(await captureClientHello('api.github.com')), 'api.github.com');
    assert.equal(proxy.parseSni(Buffer.from('GET / HTTP/1.1\r\n\r\n')), null);
    assert.equal(proxy.parseSni(Buffer.from([0x16, 3, 1, 0, 50, 1])), null);
  });
});

describe('egress proxy behaviour (local, fake DNS, no outbound network)', () => {
  let server: Server;
  let port = 0;
  const lookups: string[] = [];

  before(async () => {
    server = proxy.start({
      allowlist: ['allowed.test.example', 'rebind.test.example'],
      port: 0,
      bindAddress: '127.0.0.1',
      lookup: (host, cb) => {
        lookups.push(host);
        cb(null, [{ address: host.startsWith('rebind') ? '10.0.0.5' : '20.0.0.1' }]);
      },
    });
    await new Promise<void>((r) => server.once('listening', () => { r(); }));
    port = (server.address() as AddressInfo).port;
  });
  after(() => {
    server.close();
  });

  const send = (raw: string): Promise<string> =>
    new Promise((resolvePromise) => {
      const socket: Socket = connect({ host: '127.0.0.1', port }, () => socket.write(raw));
      socket.once('data', (d) => {
        resolvePromise(d.toString('latin1').split('\r\n')[0] ?? '');
        socket.destroy();
      });
      socket.on('error', () => { resolvePromise('error'); });
    });

  it('denies before DNS for non-allowlisted hosts, wrong ports, IP literals and non-CONNECT', async () => {
    assert.match(await send('CONNECT evil.example:443 HTTP/1.1\r\n\r\n'), / 403 /);
    assert.match(await send('CONNECT allowed.test.example:80 HTTP/1.1\r\n\r\n'), / 403 /);
    assert.match(await send('CONNECT 192.0.2.10:443 HTTP/1.1\r\n\r\n'), / 403 /);
    assert.match(await send('GET http://allowed.test.example/ HTTP/1.1\r\n\r\n'), / 405 /);
    assert.deepEqual(lookups, []);
  });

  it('denies allowlisted names that resolve to private addresses (DNS rebinding)', async () => {
    assert.match(await send('CONNECT rebind.test.example:443 HTTP/1.1\r\n\r\n'), / 403 /);
  });

  it('denies oversized request heads', async () => {
    assert.match(await send(`CONNECT allowed.test.example:443 HTTP/1.1\r\nX: ${'a'.repeat(9000)}`), / 431 /);
  });

  it('accepts CONNECT for an allowlisted public name (then requires a matching SNI)', async () => {
    assert.match(await send('CONNECT allowed.test.example:443 HTTP/1.1\r\n\r\n'), / 200 /);
  });
});

describe('guard network policy', () => {
  const base = { role: 'agent' as const, image: `node@sha256:${'b'.repeat(64)}`, command: ['node'], stdin: null, deadlineMs: 1000 };
  const runId = '00000000-0000-4000-8000-0000000000bb';

  it('lets only the agent join a managed internal network', () => {
    const args = buildDockerRunArgs({ ...base, network: { kind: 'internal', name: 'agentmeter-net-0123456789ab' } }, runId);
    assert.equal(args[args.indexOf('--network') + 1], 'agentmeter-net-0123456789ab');
    assert.throws(() => buildDockerRunArgs({ ...base, role: 'evaluator', network: { kind: 'internal', name: 'agentmeter-net-0123456789ab' } }, runId), ContainerPolicyError);
    for (const name of ['bridge', 'host', 'agentmeter-egress-0123456789ab', 'agentmeter-net-x', 'container:abc']) {
      assert.throws(() => buildDockerRunArgs({ ...base, network: { kind: 'internal', name } }, runId), ContainerPolicyError, name);
    }
  });
});
