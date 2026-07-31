import fs from 'node:fs';
import path from 'node:path';
import type { CollectResult, RankedHit, TextSnippetRecord } from '../../domain/types.js';
import type {
  CollectOptions,
  RetrievalEngine,
  SearchRankedInput,
  SearchRankedResult,
  Specialist,
  SpecialistDetectContext,
} from '../../domain/ports.js';
import { loadTextExcludePrefixes } from '../../domain/text-exclude-config.js';
import {
  loadMountsConfig,
  mountSkipPredicate,
  toIndexedPath,
} from '../../domain/mounts-config.js';
import { scoreTextSpecialist } from '../../infrastructure/discovery/repo-discovery.js';
import { isIgnoredDir, isProbablyText, resolveRepoPath } from '../../infrastructure/utils.js';

const DEFAULT_MAX = 2 * 1024 * 1024;

export class TextSpecialist implements Specialist {
  readonly id = 'text' as const;
  readonly capabilities = { lexical: true, semantic: false, graph: false };

  constructor(
    private ignoreDirs: string[],
    private maxFileSize = DEFAULT_MAX,
    private retrieval?: RetrievalEngine,
  ) {}

  setRetrieval(retrieval: RetrievalEngine): void {
    this.retrieval = retrieval;
  }

  detect(ctx: SpecialistDetectContext) {
    return scoreTextSpecialist(ctx);
  }

  async searchRankedResult(input: SearchRankedInput): Promise<SearchRankedResult> {
    if (!this.retrieval) return { hits: [] };
    const { repoPath, lexicalQueries, limit } = input;
    const fetchLimit = Math.max(limit * 2, limit);
    const hits: RankedHit[] = [];
    for (const q of lexicalQueries) {
      hits.push(...this.retrieval.textFtsSearch(repoPath, q, fetchLimit));
    }
    const byKey = new Map<string, RankedHit>();
    for (const h of hits) {
      const key = `${h.path}::${h.snippet ?? ''}`;
      const existing = byKey.get(key);
      if (!existing || h.score > existing.score) {
        byKey.set(key, {
          ...h,
          matchedBy: h.matchedBy ?? 'text-fts',
          rankChannel: 'lexical',
        });
      }
    }
    return {
      hits: [...byKey.values()].sort((a, b) => b.score - a.score).slice(0, limit),
    };
  }

  async collect(repoPath: string, options: CollectOptions = {}): Promise<CollectResult> {
    const root = resolveRepoPath(repoPath);
    const textExcludePrefixes = loadTextExcludePrefixes(repoPath);
    const mounts = loadMountsConfig(repoPath).walkRoots;
    const skipPath = mountSkipPredicate(mounts, textExcludePrefixes);
    const textSnippets: TextSnippetRecord[] = [];
    const files = this.listFiles(root, options.changedPaths, mounts);

    for (const abs of files) {
      let stat: fs.Stats;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      if (stat.size > this.maxFileSize) continue;
      let buf: Buffer;
      try {
        buf = fs.readFileSync(abs);
      } catch {
        continue;
      }
      if (!isProbablyText(buf)) continue;
      const rel = toIndexedPath(root, abs, mounts);
      // ADR-0032: text specialist indexes mount artifacts into the same parent DB.
      if (skipPath(rel)) continue;
      textSnippets.push({
        path: rel,
        content: buf.toString('utf8'),
        mtime: Math.floor(stat.mtimeMs),
        size: stat.size,
      });
    }

    return { artifacts: [], edges: [], textSnippets };
  }

  private listFiles(
    root: string,
    changedPaths?: string[],
    mounts: { id: string; path: string }[] = [],
  ): string[] {
    if (changedPaths?.length) {
      return changedPaths.map((p) => (path.isAbsolute(p) ? p : path.join(root, p)));
    }
    const out: string[] = [];
    const walk = (dir: string) => {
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
          walk(abs);
        } else if (e.isFile()) {
          out.push(abs);
        }
      }
    };
    walk(root);
    for (const m of mounts) {
      walk(m.path);
    }
    return out;
  }
}

