#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  RootsListChangedNotificationSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { loadConfig } from '../../domain/config.js';
import { loadRepoRegistry, repoRegistryPath } from '../../domain/repo-registry.js';
import { IndexJobBusyError } from '../../domain/index-job.js';
import { createStarGateContext } from '../../infrastructure/composition.js';
import { FsIndexWatcher } from '../../infrastructure/indexing/fs-index-watcher.js';
import { createThrottledProgressReporter } from '../../infrastructure/indexing/progress-log.js';
import { MCP_SERVER_INSTRUCTIONS } from './instructions.js';
import { McpRootsCache } from './mcp-roots-cache.js';
import { mapMcpStructured, stringifyMcpContent } from './lean-response.js';
import {
  resolveToolRoots,
  statusRootsFromResolution,
  WorkspaceRootNotFoundError,
} from './resolve-tool-roots.js';
import { OPERATOR_MCP_TOOLS, unknownToolMessage } from './tool-definitions.js';

const DiscoverArgs = z.object({
  workspaceRoot: z.string().optional(),
  extraRoots: z.array(z.string()).optional(),
});

const IndexArgs = z.object({
  workspaceRoot: z.string().optional(),
  repos: z.array(z.string()).optional(),
  full: z.boolean().optional(),
  resumeEmbeddings: z.boolean().optional(),
  specialistIds: z.array(z.enum(['code', 'text', 'db'])).optional(),
  /** ADR-0030: run unambiguous edge target_id backfill even on warm noop. */
  repairTargets: z.boolean().optional(),
});

const DetailArg = z
  .enum(['lean', 'full'])
  .optional()
  .describe('Response detail level. "lean" (default) omits empties, caps snippets, drops metadata. "full" returns the complete domain payload.');

const SearchArgs = z
  .object({
    workspaceRoot: z.string().optional(),
    query: z.string().min(1),
    specialist: z.enum(['code', 'text', 'db']).optional(),
    fuse: z.boolean().optional(),
    fuseSpecialists: z.array(z.enum(['code', 'text', 'db'])).min(2).max(3).optional(),
    repo: z.string().optional(),
    /** Legacy callers may still send mode; MCP product cut always forces lexical (ADR-0025). */
    mode: z.string().optional(),
    limit: z.number().int().min(1).max(100).optional(),
    detail: DetailArg,
    /** Optional training / A/B tags (ADR-0021 Phase 1). */
    runLabel: z.string().max(200).optional(),
    goldenId: z.string().max(200).optional(),
    expectedPath: z.string().max(500).optional(),
    operatorNote: z.string().max(200).optional(),
  })
  .superRefine((val, ctx) => {
    const hasFuse =
      val.fuse === true || (Array.isArray(val.fuseSpecialists) && val.fuseSpecialists.length >= 2);
    if (!hasFuse && !val.specialist) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'specialist is required unless fuse or fuseSpecialists is set',
        path: ['specialist'],
      });
    }
  });

const GrepArgs = z.object({
  workspaceRoot: z.string().optional(),
  repos: z.array(z.string()).optional(),
  query: z.string(),
  limit: z.number().int().min(1).max(100).optional(),
  offset: z.number().int().min(0).optional(),
  detail: DetailArg,
});

const NeighborsArgs = z.object({
  repoPath: z.string(),
  artifactId: z.string(),
  limit: z.number().int().optional(),
  relation: z.string().optional(),
  /** Default out (callees). in = callers; both = out then in. */
  direction: z.enum(['out', 'in', 'both']).optional(),
  /** Max graph distance from seed (ADR-0028). Default 1; max 3. */
  hops: z.number().int().min(1).max(3).optional(),
  workspaceRoot: z.string().optional(),
  /** Explicit companion units for ADR-0035 cross-repo SQL name join. */
  companionRepos: z.array(z.string()).optional(),
  detail: DetailArg,
});

const StatusArgs = z.object({
  workspaceRoot: z.string().optional(),
});

const AnswerArgs = z.object({
  workspaceRoot: z.string().optional(),
  query: z.string().min(1),
  specialist: z.enum(['code', 'text', 'db']),
  repo: z.string().optional(),
  mode: z.enum(['lexical', 'semantic', 'hybrid']).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  task: z.enum(['synthesize', 'correct', 'translate']).optional(),
});

export async function startMcpServer(): Promise<void> {
  const config = loadConfig();
  const ctx = createStarGateContext(config);
  const rootsCache = new McpRootsCache();

  const server = new Server(
    { name: 'stargate-sdd', version: '1.0.0' },
    { capabilities: { tools: {} }, instructions: MCP_SERVER_INSTRUCTIONS },
  );

  // Same schemas as CLI `tools`; stargate_answer stays unlisted (ADR-0025).
  const tools = [...OPERATOR_MCP_TOOLS];

  const resolveRoots = async (tool?: {
    workspaceRoot?: string;
    extraRoots?: string[];
    repos?: string[];
  }) => {
    await rootsCache.ensureFetched(server);
    return resolveToolRoots({
      cache: rootsCache,
      tool,
      requireRepoRoot: true,
      loadRepoRegistryPaths: () => loadRepoRegistry(repoRegistryPath()).map((entry) => entry.path),
    });
  };

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

  let fsWatcher: FsIndexWatcher | undefined;

  const syncWatcherRoots = async () => {
    if (!fsWatcher) return;
    await rootsCache.ensureFetched(server);
    const roots = await resolveRoots();
    fsWatcher.setRoots(roots.unitPaths);
  };

  server.setNotificationHandler(RootsListChangedNotificationSchema, () => {
    void rootsCache.refresh(server).then(() => syncWatcherRoots());
  });

  server.oninitialized = () => {
    void rootsCache.refresh(server).then(() => syncWatcherRoots());
  };

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const start = Date.now();
    const name = request.params.name;
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;

    try {
      let structured: unknown;
      let detail: import('./lean-response.js').DetailLevel = 'lean';

      switch (name) {
        case 'stargate_discover': {
          const a = DiscoverArgs.parse(args);
          const roots = await resolveRoots({
            workspaceRoot: a.workspaceRoot,
            extraRoots: a.extraRoots,
          });
          structured = {
            ok: true,
            repos: ctx.discover.execute(roots.workspaceRoot, roots.extraRoots, {
              skipNestedGit: roots.skipNestedGit,
            }),
            rootResolution: {
              ...statusRootsFromResolution(roots.resolution),
              unitCount: roots.unitPaths.length,
            },
          };
          break;
        }
        case 'stargate_index': {
          const a = IndexArgs.parse(args);
          const roots = await resolveRoots({
            workspaceRoot: a.workspaceRoot,
            repos: a.repos,
          });
          // When MCP roots or a discovery contract supplied multiple units and
          // caller omitted repos, index those units.
          const indexRepos =
            a.repos?.length
              ? a.repos
              : roots.resolution.resolutionTier === 'mcp_roots' ||
                  roots.resolution.resolutionTier === 'discovery_config' ||
                  roots.resolution.resolutionTier === 'repo_registry'
                ? roots.unitPaths
                : undefined;
          const onProgress = createThrottledProgressReporter((line) =>
            console.error(line),
          );
          structured = {
            ok: true,
            results: await ctx.index.execute(roots.workspaceRoot, {
              ...a,
              repos: indexRepos,
              extraRoots: roots.extraRoots,
              skipNestedGit: roots.skipNestedGit,
              onProgress,
            }),
          };
          break;
        }
        case 'stargate_search': {
          const a = SearchArgs.parse(args);
          detail = a.detail ?? 'lean';
          const roots = await resolveRoots({ workspaceRoot: a.workspaceRoot });
          structured = await ctx.search.execute({
            workspaceRoot: roots.workspaceRoot,
            extraRoots: roots.extraRoots,
            skipNestedGit: roots.skipNestedGit,
            query: a.query,
            specialist: a.specialist,
            fuse: a.fuse,
            fuseSpecialists: a.fuseSpecialists,
            repo: a.repo,
            // ADR-0025: MCP path always lexical (ignore legacy semantic/hybrid).
            mode: 'lexical',
            limit: a.limit,
            runLabel: a.runLabel,
            goldenId: a.goldenId,
            expectedPath: a.expectedPath,
            operatorNote: a.operatorNote,
          });
          break;
        }
        case 'stargate_grep': {
          const a = GrepArgs.parse(args);
          detail = a.detail ?? 'lean';
          const roots = await resolveRoots({
            workspaceRoot: a.workspaceRoot,
            repos: a.repos,
          });
          const repos =
            a.repos ??
            ctx.discover
              .execute(roots.workspaceRoot, roots.extraRoots, {
                skipNestedGit: roots.skipNestedGit,
              })
              .filter((r) => r.hasIndex)
              .map((r) => r.path);
          // Raw grep — never translate (skipGrep / applyTo search only)
          structured = await ctx.grep.execute(repos, a.query, a);
          break;
        }
        case 'stargate_neighbors': {
          const a = NeighborsArgs.parse(args);
          detail = a.detail ?? 'lean';
          let companionRepos = a.companionRepos;
          if (!companionRepos?.length) {
            const roots = await resolveRoots({ workspaceRoot: a.workspaceRoot });
            companionRepos = ctx.discover
              .execute(roots.workspaceRoot, roots.extraRoots, {
                skipNestedGit: roots.skipNestedGit,
              })
              .filter((r) => r.hasIndex)
              .map((r) => r.path)
              .filter((p) => p.toLowerCase() !== a.repoPath.toLowerCase());
          }
          structured = await ctx.neighbors.execute(a.repoPath, a.artifactId, {
            ...a,
            companionRepos,
          });
          break;
        }
        case 'stargate_status': {
          const a = StatusArgs.parse(args);
          const roots = await resolveRoots({ workspaceRoot: a.workspaceRoot });
          structured = await ctx.status.execute(roots.workspaceRoot, roots.extraRoots, {
            skipNestedGit: roots.skipNestedGit,
            roots: statusRootsFromResolution(roots.resolution),
          });
          break;
        }
        case 'stargate_answer': {
          // Schema stays for the dormant generic LLM port (ADR-0060). Do not call a provider.
          AnswerArgs.parse(args);
          throw new Error(
            'stargate_answer is not available in this product cut (ADR-0025). Use stargate_search / stargate_grep / stargate_neighbors.',
          );
        }
        default:
          throw new Error(unknownToolMessage(name));
      }

      // ADR-0024 Phase 1–2: lean retrieval payloads + minified MCP content text.
      const lean = mapMcpStructured(name, structured, detail);
      const contentText = stringifyMcpContent(lean);

      ctx.telemetry.record({
        type: 'mcp_tool',
        ts: new Date().toISOString(),
        tool: name,
        durationMs: Date.now() - start,
        payload: { resultBytes: contentText.length },
      });

      return {
        content: [{ type: 'text', text: contentText }],
        structuredContent: lean as Record<string, unknown>,
      };
    } catch (e) {
      if (e instanceof WorkspaceRootNotFoundError) {
        const payload = {
          ok: false,
          error: e.code,
          message: e.message,
        };
        return {
          content: [{ type: 'text', text: JSON.stringify(payload) }],
          structuredContent: payload,
          isError: true,
        };
      }
      const message = e instanceof Error ? e.message : String(e);
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: message }) }],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);

  // ADR-0020 Phase 2: fire-and-forget lexical resume after connect (do not block handshake).
  // Roots come from location (ADR-0057); outside a repo there is nothing to resume.
  void (async () => {
    let roots: ReturnType<typeof resolveToolRoots>;
    try {
      roots = resolveToolRoots({ cache: rootsCache, requireRepoRoot: true });
    } catch (err) {
      if (err instanceof WorkspaceRootNotFoundError) return;
      throw err;
    }
    await ctx.index.resumeInterrupted(roots.workspaceRoot, {
      extraRoots: roots.extraRoots,
      skipNestedGit: roots.skipNestedGit,
    });
  })().catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[StarGate] resume-on-boot failed: ${message}`);
  });

  // ADR-0040: debounced FS watcher → incremental reindex while MCP is up.
  if (config.watch.enabled) {
    const onProgress = createThrottledProgressReporter((line) => console.error(line));
    fsWatcher = new FsIndexWatcher({
      roots: [],
      ignoreDirs: config.indexing.ignoreDirs,
      debounceMs: config.watch.debounceMs,
      log: (line) => console.error(line),
      onDirtyRepos: async (repos) => {
        try {
          const roots = await resolveRoots();
          await ctx.index.execute(roots.workspaceRoot, {
            repos,
            extraRoots: roots.extraRoots,
            skipNestedGit: roots.skipNestedGit,
            full: false,
            resumeEmbeddings: false,
            onProgress,
          });
        } catch (err) {
          if (err instanceof IndexJobBusyError) {
            console.error(`[StarGate] watch reindex skipped (lock busy): ${err.message}`);
            return;
          }
          throw err;
        }
      },
    });
    fsWatcher.start();
    void syncWatcherRoots().catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[StarGate] watch roots sync failed: ${message}`);
    });
  } else {
    console.error('[StarGate] FS watcher disabled (STARGATE_WATCH=0)');
  }
}

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * True when this module is the entry script. Compares real paths: Node resolves
 * the `~/.stargate/app/current` junction for `import.meta.url` but not argv[1].
 */
export function isEntryModule(moduleUrl: string, argv1: string | undefined): boolean {
  if (!argv1) return false;
  try {
    const self = realpathSync(fileURLToPath(moduleUrl)).toLowerCase();
    return realpathSync(argv1).toLowerCase() === self;
  } catch {
    return false;
  }
}

if (isEntryModule(import.meta.url, process.argv[1])) {
  startMcpServer().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
