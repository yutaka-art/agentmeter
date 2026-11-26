/**
 * Best-effort removal of credential-like substrings from text that may be logged or stored
 * (IMP-052). This is a safety net, not a guarantee: secrets must not reach logs in the first place.
 */
const PATTERNS: readonly RegExp[] = [
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\b(?:Bearer|token)\s+[A-Za-z0-9._~+/=-]{16,}/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export const REDACTED = '[REDACTED]';

export function redactSecrets(text: string): string {
  return PATTERNS.reduce((current, pattern) => current.replace(pattern, REDACTED), text);
}

/** Replaces user-specific absolute home paths (Windows and POSIX) with a placeholder. */
export function redactHomePaths(text: string): string {
  return text
    .replace(/[A-Za-z]:\\Users\\[^\\\s"']+/g, '<HOME>')
    .replace(/\/(?:home|Users)\/[^/\s"']+/g, '<HOME>');
}

export function sanitizeText(text: string, maxLength = 500): string {
  const cleaned = redactHomePaths(redactSecrets(text));
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength)}…` : cleaned;
}
