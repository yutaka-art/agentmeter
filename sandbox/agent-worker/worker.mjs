// AgentMeter Agent Worker (runs ONLY inside the isolated agent container).
// STEP 05-05c: offline probe mode. Reads one JSON request from stdin, never from argv or env.
// The credential, when given, is held in memory only and never printed, logged or written.
// Output: exactly one JSON line of sanitized facts on stdout.
import { readFileSync, readdirSync, lstatSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const started = Date.now();
const facts = { protocol: 'agentmeter.worker-probe/1', checks: {}, residual: {} };

function readStdin() {
  const data = readFileSync(0);
  if (data.length > 1024 * 1024) throw new Error('stdin too large');
  return data.toString('utf8');
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    }),
  ]);
}

/** Returns the relative paths of files under `root` whose contents include `needle`. */
function filesContaining(root, needle) {
  const hits = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      const full = join(dir, name);
      let info;
      try {
        info = lstatSync(full);
      } catch {
        continue;
      }
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) walk(full);
      else if (info.isFile() && info.size < 8 * 1024 * 1024) {
        try {
          if (readFileSync(full).includes(needle)) hits.push(full);
        } catch {
          /* unreadable */
        }
      }
    }
  };
  walk(root);
  return hits;
}

/** PIDs (other than this process) whose environment contains `needle`. */
function processesWithNeedleInEnv(needle) {
  const pids = [];
  for (const pid of readdirSync('/proc').filter((p) => /^\d+$/.test(p))) {
    if (Number(pid) === process.pid) continue;
    try {
      if (readFileSync(`/proc/${pid}/environ`).includes(needle)) pids.push(Number(pid));
    } catch {
      /* not readable */
    }
  }
  return pids;
}

const SMOKE_PROMPT = 'Reply with exactly OK and nothing else.';
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;

/**
 * live-check mode (STEP 05-05d live verification, Owner-approved): authenticate with the PAT from
 * stdin, list models and optionally run ONE tool-less smoke prompt, all through the egress proxy.
 * Returns only non-secret facts: auth booleans, model ids, counts, usage metrics.
 */
async function liveCheck(sdk, token, request) {
  const proxy = new URL(request.proxyUrl);
  const proxyEntry = `PROXY ${proxy.hostname}:${proxy.port}`;
  process.env.HTTPS_PROXY = request.proxyUrl;
  process.env.HTTP_PROXY = request.proxyUrl;
  const live = { proxy: proxyEntry };
  facts.live = live;
  const client = new sdk.CopilotClient({
    mode: 'empty',
    runtime: sdk.RuntimeConnection.forDefault({ baseDirectory: '/tmp/agentmeter-runtime' }),
    github: { token, useLoggedInUser: false },
    network: { scope: 'runtime', resolveProxy: async () => proxyEntry },
  });
  try {
    await withTimeout(client.start(), 30_000, 'start');
    live.start = 'ok';
    const auth = await withTimeout(client.getAuthStatus(), 30_000, 'auth');
    live.auth = { isAuthenticated: auth.isAuthenticated === true, authType: typeof auth.authType === 'string' ? auth.authType : null };
    if (!live.auth.isAuthenticated) return;
    const models = await withTimeout(client.listModels(), 30_000, 'listModels');
    live.models = { count: models.length, ids: models.map((m) => m.id).filter((id) => typeof id === 'string' && MODEL_ID.test(id)) };
    const smokeModel = typeof request.smokeModel === 'string' ? request.smokeModel : null;
    if (smokeModel === null) return;
    if (!live.models.ids.includes(smokeModel)) {
      live.smoke = { skipped: 'model not listed' };
      return;
    }
    const session = await withTimeout(
      client.createSession({ model: smokeModel, tools: { availableTools: [] }, state: { memory: { enabled: false }, enableCrossSessionStore: false } }),
      30_000,
      'createSession',
    );
    const smoke = { model: smokeModel, usageEvents: 0, toolStarts: 0, observedModels: [], calls: [] };
    live.smoke = smoke;
    const unsubscribe = session.on((event) => {
      if (event.type === 'assistant.usage') {
        smoke.usageEvents += 1;
        const d = event.data || {};
        if (typeof d.model === 'string' && !smoke.observedModels.includes(d.model)) smoke.observedModels.push(d.model);
        smoke.calls.push({ type: event.type, data: { model: d.model, inputTokens: d.inputTokens, outputTokens: d.outputTokens, cacheReadTokens: d.cacheReadTokens, cacheWriteTokens: d.cacheWriteTokens, reasoningTokens: d.reasoningTokens, copilotUsage: d.copilotUsage ? { totalNanoAiu: d.copilotUsage.totalNanoAiu } : undefined } });
      }
      if (event.type === 'tool.execution_start') smoke.toolStarts += 1;
    });
    const begin = Date.now();
    const response = await withTimeout(session.sendAndWait({ prompt: SMOKE_PROMPT }, 60_000), 70_000, 'sendAndWait');
    smoke.durationMs = Date.now() - begin;
    const content = response && response.data && typeof response.data.content === 'string' ? response.data.content.trim() : null;
    smoke.responseMatched = content === 'OK';
    try {
      smoke.metrics = await withTimeout(session.rpc.usage.getMetrics(), 30_000, 'getMetrics');
    } catch (error) {
      smoke.metrics = null;
      smoke.metricsError = error && error.name ? error.name : 'error';
    }
    unsubscribe();
    await withTimeout(session.disconnect(), 15_000, 'disconnect');
    smoke.disconnected = true;
  } catch (error) {
    live.error = error && error.message ? String(error.message).replaceAll(token, '[REDACTED]').slice(0, 300) : 'error';
  } finally {
    try {
      const errors = await withTimeout(client.stop(), 15_000, 'stop');
      live.stop = Array.isArray(errors) && errors.length === 0 ? 'ok' : `errors: ${Array.isArray(errors) ? errors.length : 'unknown'}`;
    } catch {
      live.stop = 'failed';
    }
  }
}

async function main() {
  const request = JSON.parse(readStdin());
  let token = typeof request.token === 'string' && request.token.length > 0 ? request.token : null;
  request.token = undefined;

  // IMP-048 / IMP-049: certificate store.
  const bundle = '/etc/ssl/certs/ca-certificates.crt';
  let certificates = 'absent';
  if (existsSync(bundle)) {
    const text = readFileSync(bundle, 'utf8');
    const count = (text.match(/BEGIN CERTIFICATE/g) || []).length;
    certificates = count > 0 ? 'present' : 'invalid';
    facts.checks.certificateCount = count;
  }
  facts.checks.certificates = certificates;
  facts.checks.envCredentialKeys = Object.keys(process.env).filter((k) => /TOKEN|SECRET|^GH_|GITHUB|COPILOT_.*KEY|PAT$/i.test(k));

  // SDK import and offline lifecycle.
  let sdk;
  try {
    sdk = await import('@microsoft/copilot-sdk');
    facts.checks.sdkImport = 'ok';
    facts.checks.sdkExports = ['CopilotClient', 'RuntimeConnection'].filter((name) => sdk[name] !== undefined);
  } catch (error) {
    facts.checks.sdkImport = `failed: ${error && error.code ? error.code : 'error'}`;
  }

  if (request.mode === 'live-check') {
    if (!sdk || token === null || typeof request.proxyUrl !== 'string') {
      facts.error = 'live-check requires the SDK, a credential on stdin and a proxy URL';
    } else {
      await liveCheck(sdk, token, request);
      facts.residual.credentialInFiles = filesContaining('/tmp', token).length;
      facts.residual.credentialInChildEnvAfterStop = processesWithNeedleInEnv(token).length;
    }
    token = null;
    facts.durationMs = Date.now() - started;
    return;
  }

  if (sdk && typeof sdk.CopilotClient === 'function') {
    const options = {
      mode: 'empty',
      runtime: sdk.RuntimeConnection.forDefault({ baseDirectory: '/tmp/agentmeter-runtime' }),
    };
    if (token !== null) options.github = { token, useLoggedInUser: false };
    let client;
    try {
      client = new sdk.CopilotClient(options);
      await withTimeout(client.start(), 20_000, 'start');
      facts.checks.sdkStart = 'ok';
      if (token !== null) {
        // Residual-risk measurement: does the SDK propagate the credential into child process env?
        facts.residual.credentialInChildEnvPids = processesWithNeedleInEnv(token).length;
      }
    } catch (error) {
      facts.checks.sdkStart = `failed: ${error && error.name ? error.name : 'error'}`;
    } finally {
      if (client) {
        try {
          const errors = await withTimeout(client.stop(), 15_000, 'stop');
          facts.checks.sdkStop = Array.isArray(errors) && errors.length === 0 ? 'ok' : `errors: ${Array.isArray(errors) ? errors.length : 'unknown'}`;
        } catch {
          facts.checks.sdkStop = 'failed';
        }
      }
    }
  }

  if (token !== null) {
    facts.residual.credentialInFiles = filesContaining('/tmp', token).length;
    facts.residual.credentialInChildEnvAfterStop = processesWithNeedleInEnv(token).length;
  }
  // Drop the only reference to the credential as soon as it is no longer needed.
  token = null;
  facts.durationMs = Date.now() - started;
}

main()
  .catch((error) => {
    facts.error = error && error.message ? String(error.message).slice(0, 200) : 'error';
  })
  .finally(() => {
    process.stdout.write(JSON.stringify(facts) + '\n');
  });
