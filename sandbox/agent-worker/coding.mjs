// AgentMeter Agent Worker — coding mode (STEP 05-06c). Runs ONLY inside the agent container.
//
// Boundaries (defence in depth; the OS boundary is the container itself: read-only rootfs,
// non-root, cap-drop, internal network + allowlist proxy, tmpfs workspace):
//  - Workspace: /tmp/workspace, written from the host bundle, exported back after the session
//    has been disconnected and the SDK stopped.
//  - Permission handler: approve `read` only for readable/allowed paths inside the workspace,
//    `write` only for allowed paths; reject every other request kind (shell, url, mcp, memory,
//    custom-tool, hook, extensions, workflows). Shell-capable built-in tools are also excluded.
//  - Generated code is never executed in this container.
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';

export const WORKSPACE = '/tmp/workspace';
// mode "empty" requires an explicit opt-in. Only file tools are enabled. Built-in tool names are
// model-specific (live B01 run 3: gpt models expose `rg` instead of `grep`, and may use
// `apply_patch` for edits), so the worker asks the runtime (`tools.list({ model })`) and enables
// the intersection with this list. Writes are still gated by the permission handler.
export const FILE_TOOL_NAMES = ['view', 'glob', 'grep', 'rg', 'edit', 'apply_patch', 'str_replace_editor'];
export const AVAILABLE_TOOLS = FILE_TOOL_NAMES.map((n) => `builtin:${n}`);

// Model-specific write tools that `tools.list` does not report (live B01 run 5: gpt-6.2-sol saw
// only read-only tools although `edit` was enabled; the SDK types name apply_patch /
// str_replace_editor as the built-in file tools). They are always enabled; every write they
// attempt is still decided by the permission handler.
export const MODEL_SPECIFIC_WRITE_TOOLS = ['apply_patch', 'str_replace_editor'];

/** Chooses the enabled tools from the runtime's built-in list (falls back to the static list). */
export function selectFileTools(builtinNames, options = {}) {
  if (!Array.isArray(builtinNames) || builtinNames.length === 0) return AVAILABLE_TOOLS;
  const names = new Set([...builtinNames.filter((n) => FILE_TOOL_NAMES.includes(n)), ...MODEL_SPECIFIC_WRITE_TOOLS]);
  // Skills are offered to the model through the built-in `skill` tool (B06 only). It loads SKILL.md
  // content; shell stays excluded, so a skill cannot run scripts.
  if (options.skills === true && builtinNames.includes('skill')) names.add('skill');
  return [...names].map((n) => `builtin:${n}`);
}
export const EXCLUDED_TOOLS = ['builtin:bash', 'builtin:powershell', 'builtin:web_fetch', 'builtin:create', 'mcp:*'];
const SAFE_SEGMENT = /^[A-Za-z0-9_-](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/;
const MAX_EXPORT_BYTES = 2 * 1024 * 1024;
const MAX_EXPORT_FILES = 200;

export function isSafeRelative(rel) {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 255) return false;
  const segments = rel.split('/');
  // Same rule as the host: only a leading `.github/` directory may start with a dot (B05 / B06 context files).
  const rest = segments[0] === '.github' && segments.length > 1 ? segments.slice(1) : segments;
  return rest.every((s) => SAFE_SEGMENT.test(s));
}

/**
 * Maps a path from a permission request to a workspace-relative POSIX path, or null when it
 * points outside the workspace, through a symlink, or is otherwise unsafe.
 */
export function toWorkspaceRelative(candidate, root = WORKSPACE, { mustExist = false } = {}) {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.includes('\0')) return null;
  const absolute = isAbsolute(candidate) ? candidate : join(root, candidate);
  let rel = relative(root, absolute);
  if (rel === '') return '.';
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  rel = rel.split(sep).join('/');
  if (!isSafeRelative(rel)) return null;
  // Every existing component must be a real directory / file, never a link.
  const parts = rel.split('/');
  let current = root;
  for (let i = 0; i < parts.length; i++) {
    current = join(current, parts[i]);
    let info;
    try {
      info = lstatSync(current);
    } catch {
      if (mustExist) return null;
      break;
    }
    if (info.isSymbolicLink()) return null;
    if (i < parts.length - 1 && !info.isDirectory()) return null;
  }
  try {
    const real = realpathSync(dirname(join(root, rel)));
    const realRoot = realpathSync(root);
    if (real !== realRoot && !real.startsWith(realRoot + sep)) return null;
  } catch {
    if (mustExist) return null;
  }
  return rel;
}

/** Directories the agent may list: the workspace root and parents of readable / allowed files. */
export function listableDirectories(policy) {
  const dirs = new Set(['.']);
  for (const file of [...policy.readablePaths, ...policy.allowedPaths]) {
    const parts = file.split('/');
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
  }
  return dirs;
}

/** Non-secret description of a requested path for the decision log (container paths only). */
export function describePath(candidate, root = WORKSPACE) {
  if (typeof candidate !== 'string' || candidate.length === 0) return 'missing';
  const rel = toWorkspaceRelative(candidate, root);
  if (rel !== null) return rel;
  const absolute = isAbsolute(candidate) ? candidate : join(root, candidate);
  return relative(root, absolute).startsWith('..') ? 'outside-workspace' : 'invalid';
}

/** Pure permission decision. Returns { allow, kind, path, requested } (path is workspace-relative or null). */
export function decidePermission(request, policy, root = WORKSPACE) {
  const kind = request && typeof request.kind === 'string' ? request.kind : 'unknown';
  if (kind === 'read') {
    const candidates = [request.path, request.resolvedPath].filter((p) => typeof p === 'string');
    const rels = candidates.map((p) => toWorkspaceRelative(p, root, { mustExist: true }));
    const rel = rels.length > 0 && rels.every((r) => r !== null && r === rels[0]) ? rels[0] : null;
    let allow = false;
    if (rel !== null) {
      const isFile = (() => {
        try {
          return lstatSync(join(root, rel)).isFile();
        } catch {
          return false;
        }
      })();
      allow = isFile ? policy.readablePaths.includes(rel) || policy.allowedPaths.includes(rel) : listableDirectories(policy).has(rel);
    }
    return { allow, kind, path: rel, requested: describePath(request.path, root) };
  }
  if (kind === 'write') {
    const rel = toWorkspaceRelative(request.fileName, root);
    // Multi-file operations (apply_patch) list every touched file; all of them must be allowed,
    // and deletions (no `after`) are never allowed.
    const edits = Array.isArray(request.fileEdits) ? request.fileEdits : [];
    const editsAllowed = edits.every((edit) => {
      if (!edit || typeof edit !== 'object' || !edit.after) return false;
      return [edit.before, edit.after]
        .filter((c) => c && typeof c === 'object')
        .every((c) => {
          const p = toWorkspaceRelative(c.path, root);
          return p !== null && policy.allowedPaths.includes(p);
        });
    });
    const allow = rel !== null && policy.allowedPaths.includes(rel) && editsAllowed;
    return { allow, kind, path: rel, requested: describePath(request.fileName, root) };
  }
  return { allow: false, kind, path: null, requested: null };
}

export function writeWorkspace(files, root = WORKSPACE) {
  mkdirSync(root, { recursive: true });
  for (const file of files) {
    if (!isSafeRelative(file.path)) throw new Error('unsafe path in workspace bundle');
    const target = join(root, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, Buffer.from(file.contentBase64, 'base64'), { flag: 'wx' });
  }
}

/** Exports the workspace without following links; unsafe entries are reported, not exported. */
export function exportWorkspace(root = WORKSPACE) {
  const files = [];
  const issues = [];
  let total = 0;
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir).sort()) {
      const rel = prefix === '' ? name : `${prefix}/${name}`;
      const full = join(dir, name);
      const info = lstatSync(full);
      if (!isSafeRelative(rel) && !(rel === '.github' && info.isDirectory())) issues.push({ code: 'unsafe_path', path: null });
      else if (info.isSymbolicLink()) issues.push({ code: 'link', path: rel });
      else if (info.isDirectory()) walk(full, rel);
      else if (!info.isFile()) issues.push({ code: 'special_file', path: rel });
      else if (info.nlink > 1) issues.push({ code: 'hardlink', path: rel });
      else if (files.length >= MAX_EXPORT_FILES || total + info.size > MAX_EXPORT_BYTES) issues.push({ code: 'export_limit', path: rel });
      else {
        total += info.size;
        files.push({ path: rel, contentBase64: readFileSync(full).toString('base64') });
      }
    }
  };
  walk(root, '');
  return { files, issues };
}
