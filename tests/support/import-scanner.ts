import { isBuiltin } from 'node:module';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

export type Layer = 'cli' | 'application' | 'domain' | 'ports' | 'infrastructure' | 'other';

const IMPORT_PATTERNS = [
  /\bimport\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
  /\bexport\s+(?:type\s+)?[^'"]*?\s+from\s+['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

/** Extracts module specifiers from TypeScript source (static, dynamic, re-export, require). */
export function extractImports(source: string): string[] {
  const found = new Set<string>();
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      if (match[1] !== undefined) found.add(match[1]);
    }
  }
  return [...found];
}

/** Layer of a file path relative to the `src` directory, using forward or native separators. */
export function layerOf(pathFromSrc: string): Layer {
  const first = pathFromSrc.split(/[\\/]/)[0];
  switch (first) {
    case 'cli':
    case 'application':
    case 'domain':
    case 'ports':
    case 'infrastructure':
      return first;
    default:
      return 'other';
  }
}

const DOMAIN_FORBIDDEN_PACKAGES = [/^@github\//, /^@microsoft\//, /^dockerode$/, /^docker/, /^ajv(-formats)?(\/|$)/];

/**
 * Returns a violation message, or undefined when the import is allowed.
 * `fromFile` and the resolved target are relative to `src`.
 */
export function checkImport(fromFile: string, specifier: string): string | undefined {
  const fromLayer = layerOf(fromFile);
  const isRelative = specifier.startsWith('.');
  const targetLayer: Layer | 'external' = isRelative
    ? layerOf(relative('.', join(dirname(fromFile), specifier)))
    : 'external';

  if (fromLayer === 'domain') {
    if (!isRelative && (isBuiltin(specifier) || specifier.startsWith('node:'))) {
      return `domain must not import runtime module '${specifier}'`;
    }
    if (!isRelative && DOMAIN_FORBIDDEN_PACKAGES.some((pattern) => pattern.test(specifier))) {
      return `domain must not import SDK/Docker/schema-library package '${specifier}'`;
    }
    if (targetLayer !== 'external' && targetLayer !== 'domain') {
      return `domain must not import from layer '${targetLayer}' ('${specifier}')`;
    }
  }
  if ((fromLayer === 'application' || fromLayer === 'ports') && (targetLayer === 'infrastructure' || targetLayer === 'cli')) {
    return `${fromLayer} must not import from layer '${targetLayer}' ('${specifier}')`;
  }
  return undefined;
}

export async function listTsFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => join(entry.parentPath, entry.name));
}

export async function scanSourceTree(srcRoot: string): Promise<string[]> {
  const violations: string[] = [];
  for (const file of await listTsFiles(srcRoot)) {
    const fromFile = relative(resolve(srcRoot), file).split(sep).join('/');
    const source = await readFile(file, 'utf8');
    for (const specifier of extractImports(source)) {
      const violation = checkImport(fromFile, specifier);
      if (violation !== undefined) violations.push(`${fromFile}: ${violation}`);
    }
  }
  return violations;
}
