import type { CandidateInspection, CandidateTransfer, WorkspaceFile } from '../../ports/workspace/workspace.js';
import type { BundleFile, BundleLimits } from './candidate-bundle.js';
import { DEFAULT_BUNDLE_LIMITS, compareWithBaseline, digestBundle, validateBundle } from './candidate-bundle.js';

const toBundle = (files: readonly WorkspaceFile[]): BundleFile[] => files.map((f) => ({ path: f.path, content: Buffer.from(f.content) }));

/** Host-side transfer validation: bundle limits and paths, then baseline comparison (AT 3 / AT 5). */
export class HostCandidateTransfer implements CandidateTransfer {
  readonly #limits: BundleLimits;

  constructor(limits: BundleLimits = DEFAULT_BUNDLE_LIMITS) {
    this.#limits = limits;
  }

  inspect(baseline: readonly WorkspaceFile[], exported: readonly WorkspaceFile[], allowedPaths: readonly string[]): CandidateInspection {
    const bundle = toBundle(exported);
    const issues = validateBundle(bundle, this.#limits).map((i) => i.code);
    if (issues.length > 0) return { issues, unauthorized: [], modified: [], candidate: [], candidateDigests: [] };
    const report = compareWithBaseline(digestBundle(toBundle(baseline)), digestBundle(bundle), allowedPaths);
    const allowed = new Set(allowedPaths);
    const candidate = exported.filter((f) => allowed.has(f.path));
    return {
      issues: [],
      unauthorized: report.unauthorized,
      modified: report.modified,
      candidate,
      candidateDigests: digestBundle(toBundle(candidate)),
    };
  }
}
