/**
 * Read-only indexing exclude dump helpers for Environment panel.
 * Built-ins mirrored from StarGate SoT (src/domain/text-exclude-config.ts) —
 * extension cannot import package dist at runtime; keep this list frozen.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { IndexUnitView } from './environment';

/**
 * StarGate builtins (not editable).
 * SoT: `src/domain/text-exclude-config.ts` → `BUILTIN_TEXT_EXCLUDE_SEGMENTS`.
 * Update this mirror when that constant changes.
 */
export const STARGATE_BUILTIN_TEXT_EXCLUDE_SEGMENTS: readonly string[] = [
  '.vs',
  '.vscode',
  '.cursor',
  '.git',
  '.idea',
  'node_modules',
  'packages',
  'bin',
  'obj',
];

export type TextExcludeFileView = {
  path: string;
  present: boolean;
  pathPrefixes: string[];
  invalid?: boolean;
};

export type UnitExcludesView = {
  builtins: readonly string[];
  textExclude: TextExcludeFileView;
};

function normalizePrefix(prefix: string): string {
  let posix = prefix.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (posix.startsWith('/')) posix = posix.slice(1);
  if (posix.endsWith('/')) posix = posix.slice(0, -1);
  return posix;
}

/** Load `<root>/.StarGate-SDD/text-exclude.json` if present (read-only). */
export function loadTextExcludeFileView(root: string): TextExcludeFileView {
  const filePath = path.join(root, '.StarGate-SDD', 'text-exclude.json');
  if (!fs.existsSync(filePath)) {
    return { path: filePath, present: false, pathPrefixes: [] };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')) as {
      pathPrefixes?: unknown;
    };
    const prefixes = Array.isArray(raw.pathPrefixes)
      ? raw.pathPrefixes
          .filter((x): x is string => typeof x === 'string')
          .map(normalizePrefix)
          .filter(Boolean)
      : [];
    return { path: filePath, present: true, pathPrefixes: prefixes };
  } catch {
    return { path: filePath, present: true, pathPrefixes: [], invalid: true };
  }
}

/** Attach builtins + text-exclude.json to each index unit. */
export function enrichIndexUnitsWithExcludes(units: IndexUnitView[]): IndexUnitView[] {
  return units.map((u) => {
    const textExclude = loadTextExcludeFileView(u.root);
    const excludes: UnitExcludesView = {
      builtins: STARGATE_BUILTIN_TEXT_EXCLUDE_SEGMENTS,
      textExclude,
    };
    return { ...u, excludes };
  });
}

/** Format excludes block for plain-text report / dump. */
export function formatUnitExcludesPlain(u: IndexUnitView): string[] {
  const lines: string[] = [];
  const ex = u.excludes;
  if (!ex) return lines;
  lines.push(`  - Built-in excludes (not editable): ${ex.builtins.join(', ')}`);
  if (!ex.textExclude.present) {
    lines.push(`  - text-exclude.json: (missing) \`${ex.textExclude.path}\``);
  } else if (ex.textExclude.invalid) {
    lines.push(`  - text-exclude.json: (invalid) \`${ex.textExclude.path}\``);
  } else {
    lines.push(
      `  - text-exclude.json: \`${ex.textExclude.path}\` → ${
        ex.textExclude.pathPrefixes.length
          ? ex.textExclude.pathPrefixes.map((p) => `\`${p}\``).join(', ')
          : '(empty pathPrefixes)'
      }`,
    );
  }
  return lines;
}
