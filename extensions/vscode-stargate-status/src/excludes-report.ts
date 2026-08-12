/**
 * Read-only indexing exclude / mounts dump helpers for Environment panel.
 * Built-ins mirrored from StarGate SoT (src/domain/text-exclude-config.ts) —
 * extension cannot import package dist at runtime; keep this list frozen.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { IndexUnitView, MountView } from './environment';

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

export type MountsFileView = {
  path: string;
  present: boolean;
  globalExcludePathPrefixes: string[];
  walkRoots: Array<{
    id: string;
    path: string;
    excludePathPrefixes: string[];
  }>;
  invalid?: boolean;
};

export type UnitExcludesView = {
  builtins: readonly string[];
  textExclude: TextExcludeFileView;
  mountsFile: MountsFileView;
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

/** Load `<root>/.StarGate-SDD/mounts.json` for excludePathPrefixes (read-only). */
export function loadMountsFileView(root: string): MountsFileView {
  const filePath = path.join(root, '.StarGate-SDD', 'mounts.json');
  if (!fs.existsSync(filePath)) {
    return {
      path: filePath,
      present: false,
      globalExcludePathPrefixes: [],
      walkRoots: [],
    };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')) as {
      excludePathPrefixes?: unknown;
      walkRoots?: unknown;
    };
    const globalExcludePathPrefixes = Array.isArray(raw.excludePathPrefixes)
      ? raw.excludePathPrefixes
          .filter((x): x is string => typeof x === 'string')
          .map(normalizePrefix)
          .filter(Boolean)
      : [];
    const walkRoots: MountsFileView['walkRoots'] = [];
    if (Array.isArray(raw.walkRoots)) {
      for (const row of raw.walkRoots) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const mountPath = typeof r.path === 'string' ? r.path.trim() : '';
        if (!mountPath) continue;
        const id =
          typeof r.id === 'string' && r.id.trim()
            ? r.id.trim()
            : path.basename(mountPath.replace(/\\/g, '/'));
        const excludePathPrefixes = Array.isArray(r.excludePathPrefixes)
          ? r.excludePathPrefixes
              .filter((x): x is string => typeof x === 'string')
              .map(normalizePrefix)
              .filter(Boolean)
          : [];
        walkRoots.push({
          id,
          path: mountPath.replace(/\\/g, '/'),
          excludePathPrefixes: [...globalExcludePathPrefixes, ...excludePathPrefixes],
        });
      }
    }
    return {
      path: filePath,
      present: true,
      globalExcludePathPrefixes,
      walkRoots,
    };
  } catch {
    return {
      path: filePath,
      present: true,
      globalExcludePathPrefixes: [],
      walkRoots: [],
      invalid: true,
    };
  }
}

/**
 * Merge status mounts (id/path) with mounts.json excludes when status omits them.
 */
export function mergeMountsWithExcludes(
  statusMounts: MountView[] | undefined,
  mountsFile: MountsFileView,
): MountView[] | undefined {
  const byId = new Map<string, MountView>();
  for (const m of statusMounts ?? []) {
    byId.set(m.id.toLowerCase(), {
      ...m,
      excludePathPrefixes: m.excludePathPrefixes ?? [],
    });
  }
  for (const w of mountsFile.walkRoots) {
    const key = w.id.toLowerCase();
    const prev = byId.get(key);
    if (prev) {
      byId.set(key, {
        ...prev,
        path: prev.path || w.path,
        excludePathPrefixes:
          prev.excludePathPrefixes && prev.excludePathPrefixes.length > 0
            ? prev.excludePathPrefixes
            : w.excludePathPrefixes,
      });
    } else if (!statusMounts?.length) {
      byId.set(key, {
        id: w.id,
        path: w.path,
        excludePathPrefixes: w.excludePathPrefixes,
      });
    }
  }
  const out = [...byId.values()];
  return out.length ? out : statusMounts;
}

/** Attach builtins + text-exclude + mounts.json excludes to each index unit. */
export function enrichIndexUnitsWithExcludes(units: IndexUnitView[]): IndexUnitView[] {
  return units.map((u) => {
    const textExclude = loadTextExcludeFileView(u.root);
    const mountsFile = loadMountsFileView(u.root);
    const mounts = mergeMountsWithExcludes(u.mounts, mountsFile);
    const excludes: UnitExcludesView = {
      builtins: STARGATE_BUILTIN_TEXT_EXCLUDE_SEGMENTS,
      textExclude,
      mountsFile,
    };
    return {
      ...u,
      ...(mounts ? { mounts } : {}),
      excludes,
    };
  });
}

/** True when a path looks like aloradatabase/dbo (never mount under plus). */
export function looksLikeDatabaseDboMountCandidate(candidatePath: string): boolean {
  const norm = candidatePath.replace(/\\/g, '/').toLowerCase();
  if (norm.includes('/aloradatabase/') && (norm.endsWith('/dbo') || norm.includes('/dbo/'))) {
    return true;
  }
  if (/(^|\/)dbo$/i.test(norm) && norm.includes('aloradatabase')) {
    return true;
  }
  const base = path.basename(norm);
  if (base === 'dbo' && norm.includes('aloradatabase')) {
    return true;
  }
  return false;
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
  if (ex.mountsFile.present) {
    lines.push(`  - mounts.json: \`${ex.mountsFile.path}\``);
    if (ex.mountsFile.globalExcludePathPrefixes.length) {
      lines.push(
        `    - global excludePathPrefixes: ${ex.mountsFile.globalExcludePathPrefixes
          .map((p) => `\`${p}\``)
          .join(', ')}`,
      );
    }
  }
  if (u.mounts?.length) {
    for (const m of u.mounts) {
      const excl =
        m.excludePathPrefixes && m.excludePathPrefixes.length
          ? m.excludePathPrefixes.map((p) => `\`${p}\``).join(', ')
          : '(none)';
      lines.push(`    - MOUNT \`${m.id}\` excludePathPrefixes: ${excl}`);
    }
  }
  return lines;
}
