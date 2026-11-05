import fs from 'node:fs';
import path from 'node:path';
import type { RepoDescriptor, SpecialistId } from '../../domain/types.js';
import type {
  DiscoverOptions,
  RepoDiscovery,
  Specialist,
  SpecialistDetectContext,
} from '../../domain/ports.js';
import { indexDbPath, manifestPath } from '../../domain/config.js';
import {
  collectClaimedMountPaths,
  loadMountsConfig,
  mountsToDescriptors,
} from '../../domain/mounts-config.js';
import { isIgnoredDir, resolveRepoPath, repoName, toPosix } from '../utils.js';

const MARKER_FILES = [
  'package.json',
  'tsconfig.json',
  'pnpm-lock.yaml',
  'Cargo.toml',
  'go.mod',
  'pom.xml',
  '*.sln',
  '*.csproj',
];

const CODE_EXTENSIONS = new Set([
  '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts',
  '.cs', '.py', '.go', '.rs', '.java', '.rb', '.php',
]);

const TEXT_EXTENSIONS = new Set([
  '.md', '.txt', '.json', '.yaml', '.yml', '.xml', '.csv', '.toml',
  '.mdc', '.feature',
]);

const DB_EXTENSIONS = new Set(['.sql']);

export class FilesystemRepoDiscovery implements RepoDiscovery {
  constructor(
    private specialists: Specialist[],
    private ignoreDirs: string[],
  ) {}

  /**
   * Discover index units from resolved roots (ADR-0016 Phase 3).
   *
   * Candidate set = workspaceRoot + extraRoots (MCP/tool-supplied). Nested `.git`
   * expansion is secondary: only when there is a single parent root (no extraRoots),
   * the caller did not pass `skipNestedGit`, and only for clones not already in the
   * candidate set. Contract-resolved discovery always sets `skipNestedGit`.
   */
  discover(
    workspaceRoot: string,
    extraRoots: string[] = [],
    options: DiscoverOptions = {},
  ): RepoDescriptor[] {
    const roots = new Map<string, string>(); // lowercased key → absolute path
    const addRoot = (raw: string) => {
      const abs = resolveRepoPath(raw);
      const key = abs.toLowerCase();
      if (!roots.has(key)) roots.set(key, abs);
    };

    const ws = resolveRepoPath(workspaceRoot);
    addRoot(ws);
    for (const r of extraRoots) {
      addRoot(r);
    }

    // Secondary heuristic: expand nested clones under a single parent only.
    // Multi-root (MCP roots / tool extraRoots) already lists intended units.
    if (extraRoots.length === 0 && !options.skipNestedGit) {
      this.findGitRepos(ws, roots);
    }

    const repos: RepoDescriptor[] = [];
    for (const root of roots.values()) {
      repos.push(this.describeRepo(root));
    }

    // ADR-0032: mounts are walk roots of a parent unit — never sibling index units.
    // Prefer mount config over listing the same path as an independent repo.
    const claimedMounts = collectClaimedMountPaths(repos.map((r) => r.path));
    const filtered = repos.filter((r) => !claimedMounts.has(resolveRepoPath(r.path).toLowerCase()));
    return filtered.sort((a, b) => a.path.localeCompare(b.path));
  }

  private findGitRepos(
    start: string,
    out: Map<string, string>,
    depth = 0,
    walkRoot?: string,
  ): void {
    if (depth > 6) return;
    const root = walkRoot ?? start;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(start, { withFileTypes: true });
    } catch {
      return;
    }
    const hasGit = entries.some((e) => e.isDirectory() && e.name === '.git');
    const abs = resolveRepoPath(start);
    // Add nested git repos (not the walk root — already registered as workspace)
    if (hasGit && abs.toLowerCase() !== resolveRepoPath(root).toLowerCase()) {
      const key = abs.toLowerCase();
      if (!out.has(key)) out.set(key, abs);
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      if (isIgnoredDir(e.name, this.ignoreDirs)) continue;
      if (e.name === '.git') continue;
      this.findGitRepos(path.join(start, e.name), out, depth + 1, root);
    }
  }

  private describeRepo(repoPath: string): RepoDescriptor {
    const root = resolveRepoPath(repoPath);
    const mountsConfig = loadMountsConfig(root);
    const scan = this.scanRepo(
      root,
      mountsConfig.walkRoots.map((m) => m.path),
    );
    const ctx: SpecialistDetectContext = {
      repoPath: root,
      files: scan.files,
      extensions: scan.extensions,
      markers: scan.markers,
    };

    const scores = this.specialists.map((s) => {
      const d = s.detect(ctx);
      return { id: s.id, score: d.score, reasons: d.reasons };
    }).filter((s) => s.score > 0);

    const dbPath = indexDbPath(root);
    const hasIndex = fs.existsSync(dbPath);
    const mounts = mountsToDescriptors(mountsConfig);

    return {
      path: toPosix(root),
      name: repoName(root),
      indexPath: hasIndex ? toPosix(dbPath) : undefined,
      manifestPath: fs.existsSync(manifestPath(root)) ? toPosix(manifestPath(root)) : undefined,
      hasIndex,
      specialists: scores.sort((a, b) => b.score - a.score),
      ...(mounts.length ? { mounts } : {}),
    };
  }

  private scanRepo(
    root: string,
    extraRoots: string[] = [],
  ): {
    files: string[];
    extensions: Map<string, number>;
    markers: string[];
  } {
    const files: string[] = [];
    const extensions = new Map<string, number>();
    const markers: string[] = [];

    const walk = (dir: string, depth: number) => {
      if (depth > 8) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (isIgnoredDir(e.name, this.ignoreDirs)) continue;
          walk(abs, depth + 1);
          continue;
        }
        if (!e.isFile()) continue;
        files.push(toPosix(abs));
        const ext = path.extname(e.name).toLowerCase();
        if (ext) extensions.set(ext, (extensions.get(ext) ?? 0) + 1);
        if (
          MARKER_FILES.includes(e.name) ||
          e.name.endsWith('.sln') ||
          e.name.endsWith('.csproj') ||
          e.name.endsWith('.sqlproj')
        ) {
          markers.push(e.name);
        }
      }
    };

    walk(root, 0);
    for (const extra of extraRoots) {
      walk(extra, 0);
    }
    return { files, extensions, markers };
  }
}

export function scoreCodeSpecialist(ctx: SpecialistDetectContext): { score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];
  let codeCount = 0;
  for (const [ext, n] of ctx.extensions) {
    if (CODE_EXTENSIONS.has(ext)) {
      codeCount += n;
      score += Math.min(n, 50);
    }
  }
  if (codeCount > 0) reasons.push(`${codeCount} source files`);
  if (ctx.markers.includes('package.json')) {
    score += 20;
    reasons.push('package.json');
  }
  if (ctx.markers.some((m) => m.endsWith('.sln') || m.endsWith('.csproj'))) {
    score += 25;
    reasons.push('solution/project files');
  }
  return { score, reasons };
}

export function scoreTextSpecialist(ctx: SpecialistDetectContext): { score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];
  let textCount = 0;
  for (const [ext, n] of ctx.extensions) {
    if (TEXT_EXTENSIONS.has(ext)) {
      textCount += n;
      score += Math.min(n, 30);
    }
  }
  if (textCount > 0) reasons.push(`${textCount} text/doc files`);
  // Text specialist always eligible as fallback
  if (score === 0 && ctx.files.length > 0) {
    score = 5;
    reasons.push('generic file tree');
  }
  return { score, reasons };
}

/** Discovery score for optional `db` specialist (ADR-0035). Not in default index. */
export function scoreDbSpecialist(ctx: SpecialistDetectContext): { score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];
  let sqlCount = 0;
  for (const [ext, n] of ctx.extensions) {
    if (DB_EXTENSIONS.has(ext)) {
      sqlCount += n;
      score += Math.min(n, 80);
    }
  }
  if (sqlCount > 0) reasons.push(`${sqlCount} sql scripts`);
  if (ctx.markers.some((m) => m.endsWith('.sqlproj'))) {
    score += 25;
    reasons.push('sqlproj');
  }
  const dboHint = ctx.files.some((f) => {
    const p = f.replace(/\\/g, '/').toLowerCase();
    return p.includes('/dbo/tables/') || p.includes('/dbo/stored procedures/');
  });
  if (dboHint) {
    score += 15;
    reasons.push('dbo schema layout');
  }
  return { score, reasons };
}

export function activeSpecialists(
  repo: RepoDescriptor,
  threshold = 10,
): SpecialistId[] {
  return repo.specialists.filter((s) => s.score >= threshold).map((s) => s.id);
}

/**
 * Cheap-first specialist order within a unit (ADR-0050): lean lexical `text` before
 * heavier `code` enrichers and opt-in `db`. Unknown ids keep relative input order at end.
 */
export function orderSpecialistsCheapFirst(
  ids: readonly string[],
): SpecialistId[] {
  const preferred: SpecialistId[] = ['text', 'code', 'db'];
  const seen = new Set<string>();
  const out: SpecialistId[] = [];
  for (const id of preferred) {
    if (ids.includes(id) && !seen.has(id)) {
      out.push(id);
      seen.add(id);
    }
  }
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id as SpecialistId);
  }
  return out;
}

/**
 * Default specialists for `stargate_index` when `specialistIds` is omitted (ADR-0016 Phase 4).
 * Always includes `text` (grep corpus); adds `code` when discovery score meets the threshold.
 * `db` stays opt-in (ADR-0035) — pass specialistIds including `db` explicitly.
 * Order is cheap-first (ADR-0050): text before code.
 */
export function defaultIndexSpecialistIds(
  repo: RepoDescriptor,
  threshold = 10,
): SpecialistId[] {
  const ids = new Set<SpecialistId>(activeSpecialists(repo, threshold));
  ids.add('text');
  ids.delete('db');
  return orderSpecialistsCheapFirst(
    (['text', 'code'] as SpecialistId[]).filter((id) => ids.has(id)),
  );
}
