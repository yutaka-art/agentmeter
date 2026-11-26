'use strict';
/*
 * AgentMeter egress allowlist proxy (STEP 05-05d). Runs in its own container, the only one with
 * an external route. The agent container sits on an internal Docker network whose sole peer is
 * this proxy.
 *
 * Policy (fail closed):
 *  - Only HTTP CONNECT to port 443 is served; every other request gets 403/405.
 *  - The CONNECT host must be a DNS name matching the allowlist (exact, or `*.suffix` at a label
 *    boundary). IP literals are refused.
 *  - The proxy resolves the name itself (IPv4 only) and refuses private, loopback, link-local,
 *    metadata, CGNAT, multicast and reserved addresses (DNS rebinding protection).
 *  - The TLS ClientHello SNI must equal the CONNECT host (no domain fronting). ClientHellos
 *    without SNI are refused.
 *  - One JSON line per decision is written to stdout (host, port, decision, reason; no payload).
 *
 * Loaded two ways: `node -e "<this source>\nmodule.exports.start(config)"` inside the proxy
 * container, and `require()` from unit tests (no side effects on load).
 */
const net = require('node:net');
const dns = require('node:dns');

const MAX_HEADER_BYTES = 8192;
const MAX_CLIENT_HELLO_BYTES = 16384;
const IDLE_TIMEOUT_MS = 120000;
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

function normalizeHost(host) {
  return String(host).trim().toLowerCase().replace(/\.$/, '');
}

/** Exact match, or `*.example.com` matching `a.example.com` / `a.b.example.com` (not `example.com`). */
function hostAllowed(host, allowlist) {
  const h = normalizeHost(host);
  if (!HOSTNAME.test(h)) return false;
  return allowlist.some((entry) => {
    const e = normalizeHost(entry);
    if (e.startsWith('*.')) return h.endsWith(e.slice(1)) && h.length > e.length - 1;
    return h === e;
  });
}

function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const BLOCKED_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [ipv4ToInt(base), bits]);

/** True for addresses the proxy must never connect to. Non-IPv4 input is treated as blocked. */
function isBlockedAddress(ip) {
  if (net.isIPv4(ip)) {
    const value = ipv4ToInt(ip);
    return BLOCKED_V4.some(([base, bits]) => (value >>> (32 - bits)) === (base >>> (32 - bits)));
  }
  return true;
}

/** Extracts the SNI host name from a complete TLS ClientHello record, or null. */
function parseSni(buffer) {
  try {
    if (buffer.length < 5 || buffer[0] !== 0x16) return null;
    const recordLength = buffer.readUInt16BE(3);
    if (buffer.length < 5 + recordLength) return null;
    let p = 5;
    if (buffer[p] !== 0x01) return null;
    p += 4; // handshake type + length
    p += 2 + 32; // client version + random
    p += 1 + buffer[p]; // session id
    p += 2 + buffer.readUInt16BE(p); // cipher suites
    p += 1 + buffer[p]; // compression methods
    if (p + 2 > 5 + recordLength) return null;
    const extensionsEnd = p + 2 + buffer.readUInt16BE(p);
    p += 2;
    while (p + 4 <= extensionsEnd) {
      const type = buffer.readUInt16BE(p);
      const length = buffer.readUInt16BE(p + 2);
      p += 4;
      if (type === 0x0000) {
        let q = p + 2;
        const listEnd = p + length;
        while (q + 3 <= listEnd) {
          const nameType = buffer[q];
          const nameLength = buffer.readUInt16BE(q + 1);
          q += 3;
          if (nameType === 0) return buffer.subarray(q, q + nameLength).toString('ascii');
          q += nameLength;
        }
        return null;
      }
      p += length;
    }
    return null;
  } catch {
    return null;
  }
}

/** Parses a CONNECT request head. Returns { host, port } or null. */
function parseConnect(head) {
  const firstLine = head.split('\r\n', 1)[0];
  const match = /^CONNECT ([^\s:]+|\[[0-9a-fA-F:.]+\]):(\d{1,5}) HTTP\/1\.[01]$/.exec(firstLine);
  if (!match) return null;
  return { host: match[1], port: Number(match[2]) };
}

function firstExternalIPv4() {
  const os = require('node:os');
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses || []) if (address.family === 'IPv4' && !address.internal) return address.address;
  }
  return null;
}

function start(config) {
  const allowlist = config.allowlist;
  const port = config.port || 3128;
  const lookup = config.lookup || ((host, cb) => dns.lookup(host, { family: 4, all: true }, cb));
  const log = (entry) => process.stdout.write(JSON.stringify({ t: new Date().toISOString(), ...entry }) + '\n');

  const server = net.createServer((client) => {
    client.setTimeout(IDLE_TIMEOUT_MS, () => client.destroy());
    client.on('error', () => undefined);
    let head = Buffer.alloc(0);
    const deny = (status, reason, target) => {
      log({ decision: 'deny', reason, host: target ? target.host : null, port: target ? target.port : null });
      client.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    const onHead = (chunk) => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf('\r\n\r\n');
      if (end === -1) {
        if (head.length > MAX_HEADER_BYTES) {
          client.removeListener('data', onHead);
          deny('431 Request Header Fields Too Large', 'header_too_large');
        }
        return;
      }
      client.removeListener('data', onHead);
      const rest = head.subarray(end + 4);
      const target = parseConnect(head.subarray(0, end).toString('latin1'));
      if (!target) return deny('405 Method Not Allowed', 'not_connect');
      if (target.port !== 443) return deny('403 Forbidden', 'port_not_allowed', target);
      if (net.isIP(target.host.replace(/^\[|\]$/g, ''))) return deny('403 Forbidden', 'ip_literal', target);
      if (!hostAllowed(target.host, allowlist)) return deny('403 Forbidden', 'host_not_allowlisted', target);
      lookup(target.host, (error, addresses) => {
        if (error || !addresses || addresses.length === 0) return deny('502 Bad Gateway', 'dns_failed', target);
        const usable = addresses.map((a) => a.address).filter((ip) => !isBlockedAddress(ip));
        if (usable.length !== addresses.length || usable.length === 0) return deny('403 Forbidden', 'resolved_to_blocked_address', target);
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        let hello = rest;
        const onHello = (data) => {
          hello = Buffer.concat([hello, data]);
          if (hello.length > MAX_CLIENT_HELLO_BYTES) {
            client.removeListener('data', onHello);
            log({ decision: 'deny', reason: 'client_hello_too_large', host: target.host, port: target.port });
            return client.destroy();
          }
          if (hello.length < 5) return;
          if (hello[0] !== 0x16) {
            client.removeListener('data', onHello);
            log({ decision: 'deny', reason: 'not_tls', host: target.host, port: target.port });
            return client.destroy();
          }
          if (hello.length < 5 + hello.readUInt16BE(3)) return;
          client.removeListener('data', onHello);
          const sni = parseSni(hello);
          if (sni === null || normalizeHost(sni) !== normalizeHost(target.host)) {
            log({ decision: 'deny', reason: 'sni_mismatch', host: target.host, port: target.port });
            return client.destroy();
          }
          const upstream = net.connect({ host: usable[0], port: 443 });
          upstream.setTimeout(IDLE_TIMEOUT_MS, () => upstream.destroy());
          upstream.on('error', () => client.destroy());
          client.on('close', () => upstream.destroy());
          upstream.on('close', () => client.destroy());
          upstream.once('connect', () => {
            log({ decision: 'allow', host: target.host, port: target.port });
            upstream.write(hello);
            client.pipe(upstream);
            upstream.pipe(client);
          });
        };
        client.on('data', onHello);
        if (rest.length > 0) onHello(Buffer.alloc(0));
      });
    };
    client.on('data', onHead);
  });
  // Bind only to the address present at start-up: the internal agent network. The egress network
  // is attached afterwards, so the proxy is never reachable from it.
  const bind = config.bindAddress || firstExternalIPv4();
  if (!bind) throw new Error('no internal network address to bind');
  server.listen(port, bind, () => log({ event: 'ready', bind, port, allowlist }));
  return server;
}

module.exports = { start, hostAllowed, isBlockedAddress, parseSni, parseConnect };
