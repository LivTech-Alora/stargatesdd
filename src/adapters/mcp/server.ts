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
import { createStarGateContext } from '../../infrastructure/composition.js';
import { MCP_SERVER_INSTRUCTIONS } from './instructions.js';
import { McpRootsCache } from './mcp-roots-cache.js';
import { mapMcpStructured, stringifyMcpContent } from './lean-response.js';
import { resolveToolRoots } from './resolve-tool-roots.js';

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

const SearchArgs = z.object({
  workspaceRoot: z.string().optional(),
  query: z.string().min(1),
  specialist: z.enum(['code', 'text', 'db']),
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

  const tools = [
    {
      name: 'stargate_discover',
      description: 'Discover repositories, existing indexes, and inferred specialists.',
      inputSchema: {
        type: 'object',
        properties: {
          workspaceRoot: { type: 'string' },
          extraRoots: { type: 'array', items: { type: 'string' } },
        },
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'stargate_index',
      description:
        'Incremental or full indexing with resumable embedding jobs. When specialistIds is omitted, always indexes text (grep corpus) plus applicable code.',
      inputSchema: {
        type: 'object',
        properties: {
          workspaceRoot: { type: 'string' },
          repos: { type: 'array', items: { type: 'string' } },
          full: { type: 'boolean' },
          resumeEmbeddings: { type: 'boolean' },
          repairTargets: {
            type: 'boolean',
            description:
              'Run unambiguous edge target_id backfill even when no code batch was written (ADR-0030).',
          },
          specialistIds: {
            type: 'array',
            items: { type: 'string', enum: ['code', 'text', 'db'] },
            description:
              'Optional override. Omit to default to text plus applicable code (ADR-0016). Pass db for SSDT/SQL objects (ADR-0035; opt-in).',
          },
        },
      },
      annotations: { destructiveHint: false },
    },
    {
      name: 'stargate_search',
      description:
        'Vertical specialist lexical search (requires specialist). Pass repo when multiple repos exist; no silent cross-repo fan-out. Optional runLabel/goldenId/expectedPath/operatorNote tag retrieval telemetry for manual A/B. Product cut (ADR-0025): lexical only.',
      inputSchema: {
        type: 'object',
        required: ['query', 'specialist'],
        properties: {
          workspaceRoot: { type: 'string' },
          query: { type: 'string' },
          specialist: { type: 'string', enum: ['code', 'text', 'db'] },
          repo: { type: 'string' },
          mode: {
            type: 'string',
            enum: ['lexical'],
            description: 'Search mode. Product cut exposes lexical only (ADR-0025).',
          },
          limit: { type: 'number' },
          detail: {
            type: 'string',
            enum: ['lean', 'full'],
            description: 'Response detail level. "lean" (default) omits empties, caps snippets, drops metadata. "full" returns the complete domain payload.',
          },
          runLabel: { type: 'string', description: 'A/B run tag (e.g. before, after)' },
          goldenId: { type: 'string', description: 'Golden query id (e.g. T1, C1)' },
          expectedPath: {
            type: 'string',
            description: 'Optional path substring for later expected-path match rate',
          },
          operatorNote: { type: 'string', description: 'Short free-text note (max 200 chars)' },
        },
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'stargate_grep',
      description: 'Raw FTS file/line search (no query translation, no semantic).',
      inputSchema: {
        type: 'object',
        required: ['query'],
        properties: {
          workspaceRoot: { type: 'string' },
          repos: { type: 'array', items: { type: 'string' } },
          query: { type: 'string' },
          limit: { type: 'number' },
          offset: { type: 'number' },
          detail: {
            type: 'string',
            enum: ['lean', 'full'],
            description: 'Response detail level. "lean" (default) omits empties, caps snippets, drops metadata. "full" returns the complete domain payload.',
          },
        },
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'stargate_neighbors',
      description:
        'Code-graph neighbors for a symbol (direct or multi-hop). Optional hops (1–3, default 1).',
      inputSchema: {
        type: 'object',
        required: ['repoPath', 'artifactId'],
        properties: {
          repoPath: { type: 'string' },
          artifactId: { type: 'string' },
          limit: { type: 'number' },
          relation: { type: 'string' },
          direction: {
            type: 'string',
            enum: ['out', 'in', 'both'],
            description:
              'Graph traversal relative to artifactId. "out" (default) = callees / outbound edges; "in" = callers / inbound; "both" = out then in.',
          },
          hops: {
            type: 'number',
            description:
              'Max graph distance from the seed (ADR-0028). Default 1 (single edge). Max 3. Multi-hop only expands resolved neighbor ids.',
          },
          workspaceRoot: { type: 'string' },
          companionRepos: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Optional companion index units for cross-repo SQL name join (ADR-0035). When omitted, other indexed MCP roots / STARGATE_EXTRA_ROOTS companions are used.',
          },
          detail: {
            type: 'string',
            enum: ['lean', 'full'],
            description: 'Response detail level. "lean" (default) omits empties, caps snippets, drops metadata. "full" returns the complete domain payload.',
          },
        },
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'stargate_status',
      description: 'Index versions, lexical readiness, and durable index job status.',
      inputSchema: {
        type: 'object',
        properties: { workspaceRoot: { type: 'string' } },
      },
      annotations: { readOnlyHint: true },
    },
    // stargate_answer intentionally omitted from tools/list (ADR-0025 product cut).
    // tools/call still answers with an explicit product-cut error if invoked by name.
  ];

  const resolveRoots = async (tool?: {
    workspaceRoot?: string;
    extraRoots?: string[];
    repos?: string[];
  }) => {
    await rootsCache.ensureFetched(server);
    return resolveToolRoots({
      cache: rootsCache,
      tool,
      envWorkspaceRoot: config.workspaceRoot,
      envExtraRoots: config.extraRoots,
    });
  };

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

  server.setNotificationHandler(RootsListChangedNotificationSchema, () => {
    void rootsCache.refresh(server);
  });

  server.oninitialized = () => {
    void rootsCache.refresh(server);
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
            repos: ctx.discover.execute(roots.workspaceRoot, roots.extraRoots),
            rootResolution: {
              tier: roots.resolution.resolutionTier,
              mcpRootsFallback: roots.resolution.mcpRootsFallback,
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
          // When MCP roots supplied multiple units and caller omitted repos, index those units.
          const indexRepos =
            a.repos?.length
              ? a.repos
              : roots.resolution.resolutionTier === 'mcp_roots'
                ? roots.unitPaths
                : undefined;
          structured = {
            ok: true,
            results: await ctx.index.execute(roots.workspaceRoot, {
              ...a,
              repos: indexRepos,
              extraRoots: roots.extraRoots,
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
            query: a.query,
            specialist: a.specialist,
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
              .execute(roots.workspaceRoot, roots.extraRoots)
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
              .execute(roots.workspaceRoot, roots.extraRoots)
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
          structured = await ctx.status.execute(roots.workspaceRoot, roots.extraRoots);
          break;
        }
        case 'stargate_answer': {
          // Keep Zod schema for future re-enable; do not invoke messIA in product cut.
          AnswerArgs.parse(args);
          throw new Error(
            'stargate_answer is not available in this product cut (ADR-0025). Use stargate_search / stargate_grep / stargate_neighbors.',
          );
        }
        default:
          throw new Error(`Unknown tool: ${name}`);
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
  const resumeRoot = config.workspaceRoot ?? process.cwd();
  void ctx.index.resumeInterrupted(resumeRoot).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[StarGate] resume-on-boot failed: ${message}`);
  });
}

import { pathToFileURL } from 'node:url';

const isMain = Boolean(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href);
if (isMain) {
  startMcpServer().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
