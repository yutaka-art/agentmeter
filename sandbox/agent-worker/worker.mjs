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
  // eslint-disable-next-line no-useless-assignment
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
