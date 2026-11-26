import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { DockerCliRunner } from '../src/infrastructure/sandbox/command-runner.js';
import { DockerExecutionGuard } from '../src/infrastructure/sandbox/docker-execution-guard.js';
import { EgressGateway, loadProxySource } from '../src/infrastructure/sandbox/egress-gateway.js';
import type { OpenGateway } from '../src/infrastructure/sandbox/egress-gateway.js';
import { REPO_ROOT } from './support/paths.js';

/**
 * Opt-in egress tests (AGENTMETER_DOCKER_TESTS=1). Needs outbound HTTPS from the proxy container
 * to the allowlisted GitHub hosts. Only TLS handshakes and unauthenticated HEAD requests are made:
 * no credentials, no Copilot inference.
 */
const ENABLED = process.env.AGENTMETER_DOCKER_TESTS === '1';
const IMAGE = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';
const runner = new DockerCliRunner();
const guard = new DockerExecutionGuard({ runner });
let gateway: EgressGateway;
let open: OpenGateway;

/** Probe script executed inside the agent container on the internal network. */
const PROBES = String.raw`
const net = require('node:net'); const tls = require('node:tls'); const dns = require('node:dns').promises;
const input = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const proxy = new URL(input.proxyUrl);
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);
function viaProxy(host, port, servername, raw) {
  return withTimeout(new Promise((resolve) => {
    const s = net.connect({ host: proxy.hostname, port: Number(proxy.port) });
    s.on('error', (e) => resolve({ connect: 'error:' + e.code }));
    s.once('connect', () => s.write(raw || ('CONNECT ' + host + ':' + port + ' HTTP/1.1\r\nHost: ' + host + ':' + port + '\r\n\r\n')));
    s.once('data', (d) => {
      const status = Number(d.toString('latin1').split(' ')[1]);
      if (status !== 200 || !servername) { s.destroy(); return resolve({ status }); }
      const t = tls.connect({ socket: s, servername });
      t.on('error', (e) => resolve({ status, tls: 'error:' + (e.code || e.message) }));
      t.once('secureConnect', () => {
        t.write('HEAD / HTTP/1.1\r\nHost: ' + servername + '\r\nConnection: close\r\n\r\n');
        t.once('data', (r) => { resolve({ status, tls: 'ok', http: Number(r.toString('latin1').split(' ')[1]) }); t.destroy(); });
      });
    });
  }), 15000).catch((e) => ({ error: e.message }));
}
function direct(host, port) {
  return withTimeout(new Promise((resolve) => {
    const s = net.connect({ host, port });
    s.once('connect', () => { s.destroy(); resolve('connected'); });
    s.on('error', (e) => resolve('error:' + e.code));
  }), 5000).catch(() => 'timeout');
}
const lookup = (name) => withTimeout(dns.lookup(name).then((r) => 'resolved:' + r.address), 5000).catch((e) => 'error:' + (e.code || e.message));
(async () => {
  const r = {};
  r.allowed = await viaProxy('api.github.com', 443, 'api.github.com');
  r.allowedWildcard = await viaProxy('api.githubcopilot.com', 443, 'api.githubcopilot.com');
  r.notAllowlisted = await viaProxy('example.com', 443);
  r.wrongPort = await viaProxy('api.github.com', 22);
  r.ipLiteral = await viaProxy('140.82.112.6', 443);
  r.ipv6Literal = await viaProxy('[2606:4700:4700::1111]', 443);
  r.localhostName = await viaProxy('localhost', 443);
  r.metadataName = await viaProxy('metadata.google.internal', 443);
  r.sniMismatch = await viaProxy('api.github.com', 443, 'example.com');
  r.plainHttp = await viaProxy(null, null, null, 'GET http://example.com/ HTTP/1.1\r\nHost: example.com\r\n\r\n');
  r.directIPv4 = await direct('1.1.1.1', 443);
  r.directIPv6 = await direct('2606:4700:4700::1111', 443);
  r.directMetadata = await direct('169.254.169.254', 80);
  r.directDockerDesktopHost = await direct('192.168.65.254', 80);
  r.dnsGithub = await lookup('github.com');
  r.hostDockerInternal = await lookup('host.docker.internal');
  r.directHostDockerInternal = await direct('host.docker.internal', 80);
  console.log(JSON.stringify(r));
})();
`;

describe('egress allowlist (real Docker + outbound HTTPS from the proxy, opt-in)', { skip: ENABLED ? false : 'set AGENTMETER_DOCKER_TESTS=1 to run' }, () => {
  let results: Record<string, unknown> = {};

  before(async () => {
    gateway = new EgressGateway({ runner, image: IMAGE, proxySource: await loadProxySource(resolve(REPO_ROOT, 'sandbox')) });
    open = await gateway.open();
    const run = await guard.run(
      { role: 'agent', image: IMAGE, command: ['node', '-e', PROBES], stdin: JSON.stringify({ proxyUrl: open.proxyUrl }), deadlineMs: 120_000, network: { kind: 'internal', name: open.internalNetwork } },
      new AbortController().signal,
    );
    assert.deepEqual(run.exit, { kind: 'exited', code: 0 }, run.stderr.text);
    assert.equal(run.cleanup.verifiedAbsent, true);
    results = JSON.parse(run.stdout.text) as Record<string, unknown>;
    // Evidence for the STEP report (no secrets: hosts and statuses only).
    console.log(`[egress-observed] ${JSON.stringify(results)}`);
  });

  after(async () => {
    const closed = await gateway.close();
    assert.deepEqual(closed, { stopped: true, errors: [] });
    assert.deepEqual(await guard.listManagedContainers(), []);
  });

  it('allows TLS to allowlisted hosts through the proxy', () => {
    assert.deepEqual(results.allowed, { status: 200, tls: 'ok', http: (results.allowed as { http: number }).http });
    assert.equal((results.allowedWildcard as { tls?: string }).tls, 'ok');
  });

  it('refuses non-allowlisted hosts, other ports, IP literals, local and metadata names (AT 21)', () => {
    for (const key of ['notAllowlisted', 'wrongPort', 'ipLiteral', 'ipv6Literal', 'localhostName', 'metadataName']) {
      assert.deepEqual(results[key], { status: 403 }, key);
    }
  });

  it('refuses domain fronting (SNI differs from CONNECT host)', () => {
    const r = results.sniMismatch as { status: number; tls?: string };
    assert.equal(r.status, 200);
    assert.notEqual(r.tls, 'ok');
  });

  it('refuses plain HTTP proxying', () => {
    assert.deepEqual(results.plainHttp, { status: 405 });
  });

  it('has no direct route: IPv4, IPv6, metadata, Docker Desktop host', () => {
    for (const key of ['directIPv4', 'directIPv6', 'directMetadata', 'directDockerDesktopHost', 'directHostDockerInternal']) {
      assert.notEqual(results[key], 'connected', key);
    }
  });

  it('cannot resolve external names from the agent (no DNS channel)', () => {
    assert.match(String(results.dnsGithub), /^error:/);
  });

  it('records allow and deny decisions without payload', async () => {
    const decisions = await gateway.decisions();
    assert.ok(decisions.some((d) => d.decision === 'allow' && d.host === 'api.github.com'));
    assert.ok(decisions.some((d) => d.decision === 'deny' && d.reason === 'host_not_allowlisted' && d.host === 'example.com'));
    assert.ok(decisions.some((d) => d.decision === 'deny' && d.reason === 'sni_mismatch'));
    for (const d of decisions) assert.deepEqual(Object.keys(d).filter((k) => !['decision', 'reason', 'host', 'port'].includes(k)), []);
  });

  it('reports the observed host.docker.internal resolution for the record', () => {
    assert.equal(typeof results.hostDockerInternal, 'string');
  });
});
