import { createHash } from 'node:crypto';
import { isSafeRelativePath } from '../../domain/common.js';
import type { ValidationIssue } from '../../domain/errors/validation-issue.js';

/**
 * In-memory file set transferred between trust boundaries (agent workspace → host → evaluator).
 * Nothing is mounted: files travel as validated data, so links, devices and traversal cannot
 * be smuggled through the transfer itself (isolation-policy.md "Candidate transfer").
 */
export interface BundleFile {
  readonly path: string;
  readonly content: Buffer;
}

export interface BundleLimits {
  readonly maxFiles: number;
  readonly maxFileBytes: number;
  readonly maxTotalBytes: number;
}

export const DEFAULT_BUNDLE_LIMITS: BundleLimits = { maxFiles: 200, maxFileBytes: 1024 * 1024, maxTotalBytes: 2 * 1024 * 1024 };

export function sha256Hex(content: Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

/** Case-insensitive key, so `A.js` and `a.js` cannot coexist (Windows / macOS hosts). */
function pathKey(path: string): string {
  return path.toLowerCase();
}

export function validateBundle(files: readonly BundleFile[], limits: BundleLimits = DEFAULT_BUNDLE_LIMITS): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (files.length > limits.maxFiles) issues.push({ code: 'too_many_files', path: '/', message: `more than ${limits.maxFiles} files` });
  const seen = new Set<string>();
  let total = 0;
  files.forEach((file, index) => {
    const at = `/files/${index}`;
    if (!isSafeRelativePath(file.path)) issues.push({ code: 'unsafe_path', path: at, message: 'unsafe relative path' });
    const key = pathKey(file.path);
    if (seen.has(key)) issues.push({ code: 'duplicate_path', path: at, message: 'duplicate path (case-insensitive)' });
    seen.add(key);
    if (file.content.length > limits.maxFileBytes) issues.push({ code: 'file_too_large', path: at, message: `file exceeds ${limits.maxFileBytes} bytes` });
    total += file.content.length;
  });
  if (total > limits.maxTotalBytes) issues.push({ code: 'bundle_too_large', path: '/', message: `bundle exceeds ${limits.maxTotalBytes} bytes` });
  return issues;
}

export interface FileDigest {
  readonly path: string;
  readonly sha256: string;
  readonly sizeBytes: number;
}

export function digestBundle(files: readonly BundleFile[]): FileDigest[] {
  return files
    .map((file) => ({ path: file.path, sha256: sha256Hex(file.content), sizeBytes: file.content.length }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export interface ChangeReport {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly modified: readonly string[];
  /** Changes outside the allowed paths: the candidate must not be evaluated (AT 5). */
  readonly unauthorized: readonly string[];
}

/**
 * Compares a candidate against the baseline fixture. Only exact allowed paths may change;
 * adding or removing files elsewhere is unauthorized.
 */
export function compareWithBaseline(
  baseline: readonly FileDigest[],
  candidate: readonly FileDigest[],
  allowedPaths: readonly string[],
): ChangeReport {
  const before = new Map(baseline.map((d) => [d.path, d.sha256]));
  const after = new Map(candidate.map((d) => [d.path, d.sha256]));
  const allowed = new Set(allowedPaths);
  const added = [...after.keys()].filter((p) => !before.has(p)).sort();
  const removed = [...before.keys()].filter((p) => !after.has(p)).sort();
  const modified = [...after.keys()].filter((p) => before.has(p) && before.get(p) !== after.get(p)).sort();
  const unauthorized = [...added, ...removed, ...modified].filter((p) => !allowed.has(p)).sort();
  return { added, removed, modified, unauthorized };
}
