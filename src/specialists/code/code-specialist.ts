import fs from 'node:fs';
import path from 'node:path';
import type { CollectResult, EdgeRecord, ArtifactRecord, RankedHit } from '../../domain/types.js';
import type {
  CollectOptions,
  RetrievalEngine,
  SearchRankedInput,
  SearchRankedResult,
  Specialist,
  SpecialistDetectContext,
} from '../../domain/ports.js';
import { scoreCodeSpecialist } from '../../infrastructure/discovery/repo-discovery.js';
import { hashContent, isIgnoredDir, resolveRepoPath } from '../../infrastructure/utils.js';
import { buildEmbeddingText, shortRepoName } from '../../infrastructure/indexing/embedding-text.js';
import { fuseRankings } from '../../infrastructure/retrieval/fusion.js';
import { loadTextExcludePrefixes } from '../../domain/text-exclude-config.js';
import {
  loadMountsConfig,
  mountSkipPredicate,
  toIndexedPath,
} from '../../domain/mounts-config.js';
import { parseSource } from './parsers/index.js';
import { buildExtMap } from './parsers/languages.js';
import { resolveCodeOptions } from './profiles.js';
import { resolveEnrichers } from './enrichers/registry.js';
import type { CodeEnricher } from './enrichers/types.js';
import type { LanguageConfig } from './parsers/languages.js';

export interface CodeSpecialistOptions {
  ignoreDirs: string[];
  languages?: string[];
  enrichers?: string[];
  profile?: string;
  retrieval?: RetrievalEngine;
  rrfK?: number;
}

export class CodeSpecialist implements Specialist {
  readonly id = 'code' as const;
  readonly capabilities = { lexical: true, semantic: true, graph: true };

  private ignoreDirs: string[];
  private extMap: Map<string, LanguageConfig>;
  private enrichers: CodeEnricher[];
  private retrieval?: RetrievalEngine;
  private rrfK: number;

  constructor(opts: CodeSpecialistOptions | string[]) {
    // Back-compat: `new CodeSpecialist(ignoreDirs)`
    if (Array.isArray(opts)) {
      this.ignoreDirs = opts;
      const resolved = resolveCodeOptions({});
      this.extMap = buildExtMap(resolved.languages);
      this.enrichers = resolveEnrichers(resolved.enrichers);
      this.rrfK = 60;
      return;
    }
    this.ignoreDirs = opts.ignoreDirs;
    const resolved = resolveCodeOptions({
      profile: opts.profile,
      languages: opts.languages,
      enrichers: opts.enrichers,
    });
    this.extMap = buildExtMap(resolved.languages);
    this.enrichers = resolveEnrichers(resolved.enrichers);
    this.retrieval = opts.retrieval;
    this.rrfK = opts.rrfK ?? 60;
  }

  setRetrieval(retrieval: RetrievalEngine, rrfK = 60): void {
    this.retrieval = retrieval;
    this.rrfK = rrfK;
  }

  detect(ctx: SpecialistDetectContext) {
    return scoreCodeSpecialist(ctx);
  }

  async searchRankedResult(input: SearchRankedInput): Promise<SearchRankedResult> {
    if (!this.retrieval) return { hits: [] };
    const { repoPath, lexicalQueries, embedText, mode, limit } = input;
    const fetchLimit = Math.max(limit * 2, limit);

    const lexicalHits: RankedHit[] = [];
    for (const q of lexicalQueries) {
      lexicalHits.push(...this.retrieval.lexicalSearch(repoPath, q, fetchLimit, 'code'));
    }
    const lexical = dedupeById(lexicalHits)
      .sort((a, b) => b.score - a.score)
      .map((h) => ({
        ...h,
        matchedBy: h.matchedBy ?? 'lexical',
        rankChannel: 'lexical' as const,
      }));

    if (mode === 'lexical') {
      return { hits: lexical.slice(0, limit) };
    }

    const coverage = this.retrieval.embeddingsCoverage?.(repoPath);
    const semantic = (await this.retrieval.semanticSearch(repoPath, embedText, fetchLimit)).map(
      (h) => ({
        ...h,
        matchedBy: h.matchedBy ?? 'semantic',
        rankChannel: 'semantic' as const,
      }),
    );

    if (mode === 'semantic') {
      return {
        hits: semantic.slice(0, limit),
        embeddingsCoverage: coverage,
        semanticSkipped: semantic.length === 0,
      };
    }

    // hybrid: lexical-dominated when semantic empty; clear signal for agents.
    if (semantic.length === 0) {
      return {
        hits: lexical.slice(0, limit),
        semanticSkipped: true,
        embeddingsCoverage: coverage ?? 0,
      };
    }

    const fused = fuseRankings(
      [
        { name: 'lexical', results: lexical },
        { name: 'semantic', results: semantic },
      ],
      { k: this.rrfK },
    )
      .slice(0, limit)
      .map((h) => {
        const mb = h.matchedBy ?? 'lexical';
        const rankChannel: RankedHit['rankChannel'] = mb.includes('+')
          ? 'fused'
          : mb.includes('semantic')
            ? 'semantic'
            : 'lexical';
        return { ...h, matchedBy: mb, rankChannel };
      });

    return {
      hits: fused,
      semanticSkipped: false,
      embeddingsCoverage: coverage,
    };
  }

  async collect(repoPath: string, options: CollectOptions = {}): Promise<CollectResult> {
    const root = resolveRepoPath(repoPath);
    const repo = shortRepoName(root);
    const textExcludePrefixes = loadTextExcludePrefixes(repoPath);
    const mounts = loadMountsConfig(repoPath).walkRoots;
    const skipPath = mountSkipPredicate(mounts, textExcludePrefixes);
    const artifacts: ArtifactRecord[] = [];
    const edges: EdgeRecord[] = [];
    const files = this.listFiles(root, options.changedPaths, mounts);

    for (const abs of files) {
      const ext = path.extname(abs).toLowerCase();
      if (!this.extMap.has(ext)) continue;
      let content: string;
      try {
        content = fs.readFileSync(abs, 'utf8');
      } catch {
        continue;
      }
      const rel = toIndexedPath(root, abs, mounts);
      // ADR-0029 / ADR-0032: text-exclude + mount excludes on stored path identity.
      if (skipPath(rel)) continue;
      const { symbols, edges: fileEdges } = await parseSource(content, abs, {
        extMap: this.extMap,
        enrichers: this.enrichers,
      });
      for (const sym of symbols) {
        const description = `${sym.type} at line ${sym.startLine}`;
        const indexedBody = buildEmbeddingText({
          repoName: repo,
          path: rel,
          type: sym.type,
          name: sym.name,
          description,
          body: sym.body,
        });
        artifacts.push({
          name: sym.name,
          type: sym.type,
          source: 'code',
          path: rel,
          body: indexedBody,
          description,
          contentHash: hashContent(content + '\0' + sym.name + '\0' + sym.type),
          metadata: {
            startLine: sym.startLine,
            endLine: sym.endLine,
            fileContentHash: hashContent(content),
          },
        });
      }
      edges.push(...fileEdges.map((e) => ({ ...e, sourcePath: rel })));
    }
    return { artifacts, edges };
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

function dedupeById(hits: RankedHit[]): RankedHit[] {
  const byId = new Map<string, RankedHit>();
  for (const h of hits) {
    const existing = byId.get(h.id);
    if (!existing || h.score > existing.score) byId.set(h.id, h);
  }
  return [...byId.values()];
}
