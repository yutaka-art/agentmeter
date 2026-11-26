import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { StopResult } from '../../ports/agent-adapter/agent-adapter.js';
import { sanitizeText } from '../telemetry/redact.js';
import type { CommandRunner } from './command-runner.js';
import { CONTAINER_USER, MANAGED_LABEL, isPinnedImage } from './container-policy.js';

/**
 * Default egress allowlist for the Agent Worker (STEP 05-05d), derived from the official
 * "Copilot allowlist reference" (docs.github.com, retrieved 2026-11-26): only the API hosts the
 * SDK needs for authentication, model listing and inference. Telemetry, experimentation, report
 * download and WebSocket hosts are intentionally excluded (no telemetry; not needed by the SDK
 * flow). The minimal working set must be confirmed with a live, Owner-approved run; changing it
 * requires Owner approval.
 */
export const DEFAULT_EGRESS_ALLOWLIST: readonly string[] = [
  'api.github.com',
  '*.githubcopilot.com',
  'copilot-proxy.githubusercontent.com',
  'origin-tracker.githubusercontent.com',
];

export const PROXY_PORT = 3128;
const NETWORK_NAME = /^agentmeter-net-[a-z0-9-]{8,64}$/;

export function isManagedInternalNetworkName(name: string): boolean {
  return NETWORK_NAME.test(name);
}

export interface EgressGatewayOptions {
  readonly runner: CommandRunner;
  /** Digest-pinned image with node (the same base image as the evaluator). */
  readonly image: string;
  readonly proxySource: string;
  readonly allowlist?: readonly string[];
  readonly commandTimeoutMs?: number;
  readonly readyTimeoutMs?: number;
  readonly newId?: () => string;
}

export interface OpenGateway {
  /** Internal network the agent container must join (no external route). */
  readonly internalNetwork: string;
  /** Proxy URL reachable from the internal network only. Not a secret. */
  readonly proxyUrl: string;
}

export interface ProxyDecision {
  readonly decision: 'allow' | 'deny';
  readonly reason?: string;
  readonly host: string | null;
  readonly port: number | null;
}

export async function loadProxySource(sandboxDir: string): Promise<string> {
  return readFile(join(sandboxDir, 'egress-proxy', 'proxy.cjs'), 'utf8');
}

const ABSENT = /no such (network|object|container)|not found/i;

/**
 * Owns the per-run egress topology: an `--internal` network for the agent, a separate egress
 * network, and the allowlist proxy container attached to both (internal first, so the proxy
 * binds only there). `close()` removes everything and verifies absence.
 */
export class EgressGateway {
  readonly #options: EgressGatewayOptions;
  readonly #timeout: number;
  readonly #id: string;
  #opened: OpenGateway | null = null;

  constructor(options: EgressGatewayOptions) {
    if (!isPinnedImage(options.image)) throw new Error('proxy image must be digest-pinned');
    this.#options = options;
    this.#timeout = options.commandTimeoutMs ?? 15_000;
    this.#id = (options.newId ?? (() => randomUUID()))();
  }

  get names(): { readonly internal: string; readonly egress: string; readonly proxy: string } {
    return { internal: `agentmeter-net-${this.#id}`, egress: `agentmeter-egress-${this.#id}`, proxy: `agentmeter-proxy-${this.#id}` };
  }

  async open(): Promise<OpenGateway> {
    if (this.#opened !== null) return this.#opened;
    const { internal, egress, proxy } = this.names;
    const run = this.#options.runner;
    const must = async (args: string[], what: string) => {
      const result = await run.exec(args, this.#timeout);
      if (result.code !== 0) throw new Error(`${what} failed: ${sanitizeText(result.stderr)}`);
      return result.stdout;
    };
    await must(['network', 'create', '--internal', '--label', MANAGED_LABEL, internal], 'create internal network');
    await must(['network', 'create', '--label', MANAGED_LABEL, egress], 'create egress network');
    const config = JSON.stringify({ allowlist: this.#options.allowlist ?? DEFAULT_EGRESS_ALLOWLIST, port: PROXY_PORT });
    await must(
      [
        'run', '--detach', '--name', proxy, '--label', MANAGED_LABEL, '--label', 'agentmeter.role=egress-proxy',
        '--pull', 'never', '--network', internal, '--read-only', '--user', CONTAINER_USER, '--cap-drop', 'ALL',
        '--security-opt', 'no-new-privileges=true', '--cpus', '0.5', '--memory', '134217728', '--memory-swap', '134217728',
        '--pids-limit', '32', '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=16777216', '--ipc', 'none', '--',
        this.#options.image, 'node', '-e', `${this.#options.proxySource}\nmodule.exports.start(JSON.parse(process.argv[1]));`, config,
      ],
      'start proxy',
    );
    const bind = await this.#waitReady();
    await must(['network', 'connect', egress, proxy], 'attach egress network');
    this.#opened = { internalNetwork: internal, proxyUrl: `http://${bind}:${PROXY_PORT}` };
    return this.#opened;
  }

  async #waitReady(): Promise<string> {
    const deadline = Date.now() + (this.#options.readyTimeoutMs ?? 15_000);
    while (Date.now() < deadline) {
      for (const line of await this.#logLines()) {
        try {
          const entry = JSON.parse(line) as { event?: string; bind?: string };
          if (entry.event === 'ready' && typeof entry.bind === 'string') return entry.bind;
        } catch {
          /* ignore non-JSON */
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error('egress proxy did not become ready');
  }

  async #logLines(): Promise<string[]> {
    const result = await this.#options.runner.exec(['logs', this.names.proxy], this.#timeout);
    return result.code === 0 ? result.stdout.split(/\r?\n/).filter((l) => l.length > 0) : [];
  }

  /** Allow / deny decisions recorded by the proxy (host and port only). */
  async decisions(): Promise<ProxyDecision[]> {
    const decisions: ProxyDecision[] = [];
    for (const line of await this.#logLines()) {
      try {
        const entry = JSON.parse(line) as Partial<ProxyDecision>;
        if (entry.decision === 'allow' || entry.decision === 'deny') {
          decisions.push({ decision: entry.decision, ...(entry.reason !== undefined ? { reason: entry.reason } : {}), host: entry.host ?? null, port: entry.port ?? null });
        }
      } catch {
        /* ignore */
      }
    }
    return decisions;
  }

  /** Removes proxy and networks, then verifies they are gone. Never throws. */
  async close(): Promise<StopResult> {
    const { internal, egress, proxy } = this.names;
    const run = this.#options.runner;
    const errors: string[] = [];
    const exec = (args: string[]) => run.exec(args, this.#timeout);
    await exec(['kill', '--signal', 'KILL', proxy]);
    const rm = await exec(['rm', '--force', proxy]);
    if (rm.code !== 0 && !ABSENT.test(rm.stderr)) errors.push(`rm proxy: ${sanitizeText(rm.stderr)}`);
    for (const network of [internal, egress]) {
      const result = await exec(['network', 'rm', network]);
      if (result.code !== 0 && !ABSENT.test(result.stderr)) errors.push(`rm ${network}: ${sanitizeText(result.stderr)}`);
    }
    const proxyGone = await exec(['inspect', '--type', 'container', proxy]);
    if (proxyGone.code === 0 || !ABSENT.test(proxyGone.stderr)) errors.push('proxy container not verified absent');
    for (const network of [internal, egress]) {
      const gone = await exec(['network', 'inspect', network]);
      if (gone.code === 0 || !ABSENT.test(gone.stderr)) errors.push(`${network} not verified absent`);
    }
    this.#opened = null;
    return { stopped: errors.length === 0, errors };
  }
}
