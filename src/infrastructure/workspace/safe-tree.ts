import { lstat, open, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';
import { isSafeRelativePath } from '../../domain/common.js';
import type { BundleFile, BundleLimits } from './candidate-bundle.js';
import { DEFAULT_BUNDLE_LIMITS } from './candidate-bundle.js';

export class UnsafeTreeError extends Error {
  readonly code: string;
  readonly relativePath: string;

  constructor(code: string, relativePath: string, message: string) {
    super(message);
    this.name = 'UnsafeTreeError';
    this.code = code;
    this.relativePath = relativePath;
  }
}

/**
 * Reads a directory tree on the host into a bundle without following links.
 * Rejects symlinks, Windows junctions (reported as symbolic links by lstat), hardlinked files
 * (nlink > 1), devices, FIFOs, sockets, unsafe names and anything over the limits.
 * Files are opened with O_NOFOLLOW where the platform supports it and re-checked after opening.
 */
export async function readTreeSafely(root: string, limits: BundleLimits = DEFAULT_BUNDLE_LIMITS): Promise<BundleFile[]> {
  const rootInfo = await lstat(root);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw new UnsafeTreeError('unsafe_root', '', 'root must be a real directory');

  const files: BundleFile[] = [];
  let total = 0;

  async function walk(relative: string): Promise<void> {
    const entries = await readdir(join(root, relative), { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const rel = relative === '' ? entry.name : `${relative}/${entry.name}`;
      // A root-level `.github` directory is the only dot-prefixed directory allowed (B05 / B06 context files).
      if (!isSafeRelativePath(rel) && !(rel === '.github' && entry.isDirectory())) throw new UnsafeTreeError('unsafe_path', rel, 'unsafe file name');
      const absolute = join(root, rel);
      const info = await lstat(absolute);
      if (info.isSymbolicLink()) throw new UnsafeTreeError('link', rel, 'symbolic links and junctions are not allowed');
      if (info.isDirectory()) {
        await walk(rel);
        continue;
      }
      if (!info.isFile()) throw new UnsafeTreeError('special_file', rel, 'special files are not allowed');
      if (info.nlink > 1) throw new UnsafeTreeError('hardlink', rel, 'hardlinked files are not allowed');
      if (info.size > limits.maxFileBytes) throw new UnsafeTreeError('file_too_large', rel, 'file exceeds the size limit');
      if (files.length + 1 > limits.maxFiles) throw new UnsafeTreeError('too_many_files', rel, 'too many files');
      total += info.size;
      if (total > limits.maxTotalBytes) throw new UnsafeTreeError('bundle_too_large', rel, 'tree exceeds the total size limit');

      // O_NOFOLLOW is undefined on Windows; lstat + post-open identity checks cover that platform.
      const flags = constants.O_RDONLY | ((constants as Partial<typeof constants>).O_NOFOLLOW ?? 0);
      const handle = await open(absolute, flags);
      try {
        const opened = await handle.stat();
        if (!opened.isFile() || opened.ino !== info.ino || opened.dev !== info.dev || opened.size !== info.size) {
          throw new UnsafeTreeError('changed_during_read', rel, 'file changed while being read');
        }
        const content = await handle.readFile();
        if (content.length !== info.size) throw new UnsafeTreeError('changed_during_read', rel, 'file changed while being read');
        files.push({ path: rel, content });
      } finally {
        await handle.close();
      }
    }
  }

  await walk('');
  return files;
}
