// AgentMeter Agent Worker (runs ONLY inside the isolated agent container).
// STEP 05-05c: offline probe mode. Reads one JSON request from stdin, never from argv or env.
// The credential, when given, is held in memory only and never printed, logged or written.
// Output: exactly one JSON line of sanitized facts on stdout.
import { readFileSync, readdirSync, lstatSync, existsSync, symlinkSync, linkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXCLUDED_TOOLS, WORKSPACE, selectFileTools, decidePermission, exportWorkspace, writeWorkspace } from './coding.mjs';

const started = Date.now();
const facts = { protocol: 'agentmeter.worker-probe/1', checks: {}, residual: {} };

function readStdin() {
  const data = readFileSync(0);
  if (data.length > 4 * 1024 * 1024) throw new Error('stdin too large');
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

const SHORT_TEXT = /^[\p{L}\p{N} ._:/()+,&'-]{1,100}$/u;
const shortText = (v) => (typeof v === 'string' && SHORT_TEXT.test(v) ? v : null);

/** Finite non-negative number as a plain decimal string (no exponent); null otherwise. */
function decimalString(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
  if (Number.isInteger(v) && Number.isSafeInteger(v)) return String(v);
  const fixed = v.toFixed(12).replace(/0+$/, '').replace(/\.$/, '');
  return /^[0-9]+(\.[0-9]{1,12})?$/.test(fixed) ? fixed : null;
}
const positiveInt = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
const percent = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null);

function tokenPrices(p) {
  if (p === null || typeof p !== 'object') return null;
  return {
    input: decimalString(p.inputPrice),
    output: decimalString(p.outputPrice),
    cacheRead: decimalString(p.cacheReadPrice),
    cacheWrite: decimalString(p.cacheWritePrice),
    cacheWrite1h: decimalString(p.cacheWrite1hPrice),
    maxPromptTokens: positiveInt(p.maxPromptTokens),
  };
}

/** Non-secret model metadata (STEP 05-17 A-1): names, vendor, efforts and published billing data only. */
function modelDetails(models, units) {
  const out = [];
  for (const m of models) {
    if (typeof m?.id !== 'string' || !MODEL_ID.test(m.id)) continue;
    const b = m.billing && typeof m.billing === 'object' ? m.billing : null;
    const tp = b && b.tokenPrices && typeof b.tokenPrices === 'object' ? b.tokenPrices : null;
    const efforts = Array.isArray(m.supportedReasoningEfforts) ? m.supportedReasoningEfforts.map(shortText).filter((e) => e !== null).slice(0, 20) : null;
    out.push({
      id: m.id,
      name: shortText(m.name),
      vendor: shortText(m.vendor),
      efforts,
      billing:
        b === null
          ? null
          : {
              unit: units.get(m.id) ?? null,
              multiplier: decimalString(b.multiplier),
              batchSize: tp ? positiveInt(tp.batchSize) : null,
              standard: tokenPrices(tp),
              longContext: tp ? tokenPrices(tp.longContext) : null,
              discountPercent: percent(b.discountPercent),
              promo: b.promo && typeof b.promo === 'object' ? { discountPercent: percent(b.promo.discountPercent), endsAt: typeof b.promo.endsAt === 'string' && /^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/.test(b.promo.endsAt) ? b.promo.endsAt : null } : null,
            },
    });
  }
  return out;
}

/** Price units are an experimental RPC; failure leaves units unknown (never guessed). */
async function priceUnits(client) {
  const units = new Map();
  try {
    const result = await withTimeout(client.rpc.models.listTokenPriceUnits(), 30_000, 'listTokenPriceUnits');
    for (const u of Array.isArray(result?.units) ? result.units : []) {
      if (typeof u?.modelId === 'string' && (u.unit === 'nano_aiu' || u.unit === 'ai_credits')) units.set(u.modelId, u.unit);
    }
  } catch {
    /* unknown units */
  }
  return units;
}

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
    live.models.details = modelDetails(models, await priceUnits(client));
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

const TOOL_NAME = /^[A-Za-z0-9_.:-]{1,64}$/;

/** Sanitized view of an SDK event for the host (no prompt text, arguments or messages). */
function sanitizeEvent(event) {
  const d = event.data || {};
  const at = new Date().toISOString();
  if (event.type === 'assistant.usage') {
    return {
      at,
      type: event.type,
      data: {
        model: d.model,
        inputTokens: d.inputTokens,
        outputTokens: d.outputTokens,
        cacheReadTokens: d.cacheReadTokens,
        cacheWriteTokens: d.cacheWriteTokens,
        reasoningTokens: d.reasoningTokens,
        copilotUsage: d.copilotUsage ? { totalNanoAiu: d.copilotUsage.totalNanoAiu } : undefined,
      },
    };
  }
  if (event.type === 'tool.execution_start') {
    return { at, type: event.type, data: { toolName: typeof d.toolName === 'string' && TOOL_NAME.test(d.toolName) ? d.toolName : null } };
  }
  if (event.type === 'session.error') return { at, type: event.type, data: {} };
  return null;
}

/**
 * coding mode (STEP 05-06c): one prompt in a fresh session restricted to the workspace.
 * Output: status, sanitized events, permission decisions, usage metrics and the exported
 * workspace. The host decides everything else (transfer validation, evaluation).
 */
async function coding(sdk, token, request) {
  const result = { status: 'error', reason: null, observedModels: [], events: [], metrics: null, export: null, toolNames: [] };
  facts.coding = result;
  if (request.effort !== null) {
    result.reason = 'effort_unsupported';
    return;
  }
  const policy = { allowedPaths: request.allowedPaths, readablePaths: request.readablePaths };
  writeWorkspace(request.files);
  const proxy = new URL(request.proxyUrl);
  const proxyEntry = `PROXY ${proxy.hostname}:${proxy.port}`;
  process.env.HTTPS_PROXY = request.proxyUrl;
  process.env.HTTP_PROXY = request.proxyUrl;
  // "coding-agent" mode, as in the approved PoC v0.1.0 coding runs (live B01 run 4 in "empty"
  // mode searched but never edited). The empty-mode safety defaults are set explicitly below.
  const client = new sdk.CopilotClient({
    mode: 'coding-agent',
    runtime: sdk.RuntimeConnection.forDefault({ baseDirectory: '/tmp/agentmeter-runtime' }),
    github: { token, useLoggedInUser: false },
    network: { scope: 'runtime', resolveProxy: async () => proxyEntry },
  });
  let session;
  try {
    await withTimeout(client.start(), 30_000, 'start');
    let builtin = [];
    try {
      const list = await withTimeout(client.rpc.tools.list({ model: request.model }), 30_000, 'tools.list');
      builtin = (list.tools || []).map((t) => t.name).filter((n) => typeof n === 'string' && TOOL_NAME.test(n));
    } catch {
      builtin = [];
    }
    const availableTools = selectFileTools(builtin, { skills: request.agentContext?.skills === true });
    result.builtinTools = builtin;
    result.availableTools = availableTools;
    result.events.push({ at: new Date().toISOString(), type: 'agentmeter.tools', data: { builtinTools: builtin, availableTools } });
    result.events.push({ at: new Date().toISOString(), type: 'agentmeter.context', data: { customInstructions: request.agentContext?.customInstructions === true, skills: request.agentContext?.skills === true } });
    session = await withTimeout(
      client.createSession({
        model: request.model,
        workingDirectory: WORKSPACE,
        tools: { availableTools, excludedTools: EXCLUDED_TOOLS },
        state: { memory: { enabled: false }, enableCrossSessionStore: false, skipEmbeddingRetrieval: true, embeddingCacheStorage: 'in-memory' },
        github: { telemetryEnabled: false },
        mcp: { oauthTokenStorage: 'in-memory' },
        // Repository context is off unless the scenario turns it on (B05 / B06). Only the workspace
        // copy of the trusted fixture is visible; HOME is an empty temporary directory.
        instructions: { skipCustomInstructions: request.agentContext?.customInstructions !== true, onDemandDiscovery: false },
        hooks: { enableRepositoryHooks: false },
        git: { enableHostGitOperations: false },
        skills: request.agentContext?.skills === true ? { enabled: true, directories: ['.github/skills'], includedBuiltinSkills: [] } : { enabled: false },
        agents: { localDiscoveryOnly: true },
        permissions: {
          onRequest: (permissionRequest) => {
            const decision = decidePermission(permissionRequest, policy);
            result.events.push({
              at: new Date().toISOString(),
              type: 'agentmeter.permission',
              data: { kind: decision.kind, decision: decision.allow ? 'approved' : 'denied', path: decision.path, requested: decision.requested },
            });
            return decision.allow ? { kind: 'approve-once' } : { kind: 'reject', feedback: 'Not permitted by the AgentMeter benchmark policy.' };
          },
        },
      }),
      30_000,
      'createSession',
    );
    const unsubscribe = session.on((event) => {
      const sanitized = sanitizeEvent(event);
      if (sanitized === null) return;
      result.events.push(sanitized);
      if (sanitized.type === 'assistant.usage' && typeof sanitized.data.model === 'string' && !result.observedModels.includes(sanitized.data.model)) {
        result.observedModels.push(sanitized.data.model);
      }
      if (sanitized.type === 'tool.execution_start' && sanitized.data.toolName && !result.toolNames.includes(sanitized.data.toolName)) {
        result.toolNames.push(sanitized.data.toolName);
      }
    });
    try {
      const response = await withTimeout(session.sendAndWait({ prompt: request.prompt }, request.timeoutMs), request.timeoutMs + 5_000, 'agent');
      const content = response && response.data && typeof response.data.content === 'string' ? response.data.content : null;
      // Untrusted model output, kept only as a short diagnostic excerpt.
      result.responseExcerpt = content === null ? null : content.replaceAll(token, '[REDACTED]').slice(0, 1000);
      result.status = 'completed';
    } catch (error) {
      const timedOut = error && /timed out|timeout/i.test(String(error.message));
      result.status = timedOut ? 'timeout' : 'error';
      result.reason = timedOut ? 'agent timeout' : 'agent error';
    }
    try {
      result.metrics = await withTimeout(session.rpc.usage.getMetrics(), 30_000, 'getMetrics');
    } catch {
      result.metrics = null;
    }
    unsubscribe();
  } catch (error) {
    result.status = 'error';
    result.reason = error && error.message ? String(error.message).replaceAll(token, '[REDACTED]').slice(0, 200) : 'error';
  } finally {
    if (session) {
      try {
        await withTimeout(session.disconnect(), 15_000, 'disconnect');
      } catch {
        result.disconnect = 'failed';
      }
    }
    try {
      const errors = await withTimeout(client.stop(), 15_000, 'stop');
      result.stop = Array.isArray(errors) && errors.length === 0 ? 'ok' : 'errors';
    } catch {
      result.stop = 'failed';
    }
  }
  // Export only after the session is disconnected and the SDK runtime is stopped.
  result.export = exportWorkspace();
}

/** Exercises the workspace policy inside the real container without the SDK (tests only). */
function codingSelftest(request) {
  const policy = { allowedPaths: request.allowedPaths, readablePaths: request.readablePaths };
  writeWorkspace(request.files);
  symlinkSync('/etc/passwd', join(WORKSPACE, 'link-out'));
  symlinkSync(WORKSPACE, join(WORKSPACE, 'src', 'loop'));
  writeFileSync('/tmp/outside.txt', 'x');
  linkSync('/tmp/outside.txt', join(WORKSPACE, 'hard'));
  const decisions = request.cases.map((c) => decidePermission(c, policy));
  facts.selftest = { decisions, export: exportWorkspace() };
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

  if (request.mode === 'coding-selftest') {
    codingSelftest(request);
    return;
  }
  if (request.mode === 'coding') {
    if (!sdk || token === null || typeof request.proxyUrl !== 'string') {
      facts.error = 'coding requires the SDK, a credential on stdin and a proxy URL';
    } else {
      await coding(sdk, token, request);
      facts.residual.credentialInWorkspace = filesContaining(WORKSPACE, token).length;
      facts.residual.credentialInFiles = filesContaining('/tmp', token).length;
      facts.residual.credentialInChildEnvAfterStop = processesWithNeedleInEnv(token).length;
    }
    token = null;
    facts.durationMs = Date.now() - started;
    return;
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
