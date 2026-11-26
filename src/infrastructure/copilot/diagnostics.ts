import type { DiagnosticCheck, DiagnosticsReport } from '../../ports/agent-adapter/agent-adapter.js';
import { sanitizeText } from '../telemetry/redact.js';

/**
 * Probe facts gathered by the Agent Worker (STEP 05-05). Each area is reported independently so
 * that REST, TLS and SDK failures are not conflated (IMP-049 / IMP-050). Probes themselves are not
 * implemented here; this module only turns facts into a sanitized report.
 */
export interface CopilotProbeFacts {
  /** CA certificate store inside the worker (IMP-048/049). */
  readonly certificateStore: 'present' | 'absent' | 'invalid' | 'not_checked';
  /** REST reachability of the authenticated user endpoint. */
  readonly rest:
    | { readonly outcome: 'ok'; readonly httpStatus: number }
    | { readonly outcome: 'http_error'; readonly httpStatus: number }
    | { readonly outcome: 'tls_error' | 'network_error'; readonly detail: string }
    | { readonly outcome: 'not_checked' };
  readonly sdkStart: { readonly outcome: 'ok' | 'failed' | 'not_checked'; readonly detail?: string };
  readonly sdkAuth: { readonly outcome: 'authenticated' | 'not_authenticated' | 'failed' | 'not_checked'; readonly detail?: string };
  readonly models: { readonly outcome: 'listed'; readonly count: number } | { readonly outcome: 'failed' | 'not_checked'; readonly detail?: string };
}

function check(area: DiagnosticCheck['area'], name: string, status: DiagnosticCheck['status'], detail: string): DiagnosticCheck {
  return { area, name, status, detail: sanitizeText(detail) };
}

export function buildCopilotDiagnostics(facts: CopilotProbeFacts): DiagnosticsReport {
  const checks: DiagnosticCheck[] = [];

  const certs = facts.certificateStore;
  checks.push(
    certs === 'present'
      ? check('certificates', 'CA certificate store', 'pass', 'certificate bundle readable')
      : certs === 'not_checked'
        ? check('certificates', 'CA certificate store', 'skipped', 'not checked')
        : check('certificates', 'CA certificate store', 'fail', `certificate store ${certs}; install ca-certificates in the worker image`),
  );

  const rest = facts.rest;
  if (rest.outcome === 'ok') {
    checks.push(check('rest', 'GitHub REST user endpoint', rest.httpStatus === 200 ? 'pass' : 'unknown', `HTTP ${rest.httpStatus}`));
    checks.push(check('tls', 'TLS handshake', 'pass', 'REST request completed over TLS'));
  } else if (rest.outcome === 'http_error') {
    checks.push(check('rest', 'GitHub REST user endpoint', 'fail', `HTTP ${rest.httpStatus}`));
    checks.push(check('tls', 'TLS handshake', 'pass', 'HTTP response received over TLS'));
  } else if (rest.outcome === 'tls_error') {
    checks.push(check('rest', 'GitHub REST user endpoint', 'fail', 'request failed before HTTP response'));
    checks.push(check('tls', 'TLS handshake', 'fail', rest.detail));
  } else if (rest.outcome === 'network_error') {
    checks.push(check('rest', 'GitHub REST user endpoint', 'fail', rest.detail));
    checks.push(check('tls', 'TLS handshake', 'unknown', 'not reached because of a network error'));
  } else {
    checks.push(check('rest', 'GitHub REST user endpoint', 'skipped', 'not checked'));
    checks.push(check('tls', 'TLS handshake', 'skipped', 'not checked'));
  }

  const start = facts.sdkStart;
  checks.push(
    check('sdk', 'SDK runtime start', start.outcome === 'ok' ? 'pass' : start.outcome === 'failed' ? 'fail' : 'skipped', start.detail ?? start.outcome),
  );

  const auth = facts.sdkAuth;
  const authStatus = auth.outcome === 'authenticated' ? 'pass' : auth.outcome === 'not_checked' ? 'skipped' : 'fail';
  let authDetail = auth.detail ?? auth.outcome;
  if (auth.outcome === 'not_authenticated' && rest.outcome === 'ok' && rest.httpStatus === 200) {
    authDetail = 'REST accepted the credential but the SDK is not authenticated; check CA/TLS setup in the worker (see STEP 05-01 evidence)';
  }
  checks.push(check('auth', 'SDK authentication', authStatus, authDetail));

  const models = facts.models;
  checks.push(
    models.outcome === 'listed'
      ? check('models', 'model discovery', models.count > 0 ? 'pass' : 'fail', `${models.count} models`)
      : check('models', 'model discovery', models.outcome === 'failed' ? 'fail' : 'skipped', models.detail ?? models.outcome),
  );

  return { adapter: 'copilot', checks };
}
