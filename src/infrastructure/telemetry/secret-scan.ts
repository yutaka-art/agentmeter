import { lstat, readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { findSecrets } from './redact.js';

export interface SecretFinding {
  /** Path relative to the scanned root, POSIX separators. */
  readonly path: string;
  readonly kind: string;
  readonly line: number;
}

export interface SecretScanResult {
  readonly filesScanned: number;
  readonly findings: readonly SecretFinding[];
  /** Links, special files and oversized files that were not read. */
  readonly skipped: readonly { readonly path: string; readonly reason: string }[];
}

const MAX_FILE_BYTES = 50 * 1024 * 1024;

/**
 * Scans a results tree (or any directory) for credential-like strings after a live run
 * (security acceptance 17). Links are never followed. Matching values are not returned.
 */
export async function scanTreeForSecrets(root: string): Promise<SecretScanResult> {
  const findings: SecretFinding[] = [];
  const skipped: { path: string; reason: string }[] = [];
  let filesScanned = 0;
  const rel = (p: string) => relative(root, p).split(sep).join('/');
  const walk = async (dir: string): Promise<void> => {
    for (const name of (await readdir(dir)).sort()) {
      const full = join(dir, name);
      const info = await lstat(full);
      if (info.isSymbolicLink()) skipped.push({ path: rel(full), reason: 'link' });
      else if (info.isDirectory()) await walk(full);
      else if (!info.isFile()) skipped.push({ path: rel(full), reason: 'special file' });
      else if (info.size > MAX_FILE_BYTES) skipped.push({ path: rel(full), reason: 'too large' });
      else {
        filesScanned += 1;
        for (const f of findSecrets(await readFile(full, 'utf8'))) findings.push({ path: rel(full), ...f });
      }
    }
  };
  await walk(root);
  return { filesScanned, findings, skipped };
}
