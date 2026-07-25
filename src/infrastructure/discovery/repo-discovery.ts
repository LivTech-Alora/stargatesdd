import fs from 'node:fs';
import path from 'node:path';
import type { RepoDescriptor, SpecialistId } from '../../domain/types.js';
import type { RepoDiscovery, Specialist, SpecialistDetectContext } from '../../domain/ports.js';
import { indexDbPath, manifestPath } from '../../domain/config.js';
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

export class FilesystemRepoDiscovery implements RepoDiscovery {
  constructor(
    private specialists: Specialist[],
    private ignoreDirs: string[],
  ) {}

  discover(workspaceRoot: string, extraRoots: string[] = []): RepoDescriptor[] {
    const roots = new Set<string>();
    const ws = resolveRepoPath(workspaceRoot);
    roots.add(ws);

    for (const r of extraRoots) {
      roots.add(resolveRepoPath(r));
    }

    // Walk for nested .git boundaries (workspace root already in set)
    this.findGitRepos(ws, roots);

    const repos: RepoDescriptor[] = [];
    for (const root of roots) {
      repos.push(this.describeRepo(root));
    }
    return repos.sort((a, b) => a.path.localeCompare(b.path));
  }

  private findGitRepos(start: string, out: Set<string>, depth = 0, walkRoot?: string): void {
    if (depth > 6) return;
    const root = walkRoot ?? start;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(start, { withFileTypes: true });
    } catch {
      return;
    }
    const hasGit = entries.some((e) => e.isDirectory() && e.name === '.git');
    // Add nested git repos (not the walk root — already registered as workspace)
    if (hasGit && resolveRepoPath(start) !== resolveRepoPath(root)) {
      out.add(resolveRepoPath(start));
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
    const scan = this.scanRepo(root);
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

    return {
      path: toPosix(root),
      name: repoName(root),
      indexPath: hasIndex ? toPosix(dbPath) : undefined,
      manifestPath: fs.existsSync(manifestPath(root)) ? toPosix(manifestPath(root)) : undefined,
      hasIndex,
      specialists: scores.sort((a, b) => b.score - a.score),
    };
  }

  private scanRepo(root: string): {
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
        if (MARKER_FILES.includes(e.name) || e.name.endsWith('.sln') || e.name.endsWith('.csproj')) {
          markers.push(e.name);
        }
      }
    };

    walk(root, 0);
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

export function activeSpecialists(
  repo: RepoDescriptor,
  threshold = 10,
): SpecialistId[] {
  return repo.specialists.filter((s) => s.score >= threshold).map((s) => s.id);
}
