/**
 * MCP tool schemas shared by the stdio server (tools/list) and CLI `tools`.
 * Operator-facing list is the product cut (ADR-0025); unlisted tools stay out of tools/list.
 */

export type McpToolDefinition = {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    required?: string[];
    properties: Record<string, unknown>;
  };
  annotations?: Record<string, boolean>;
};

/** Six tools returned by MCP tools/list (lexical + graph product cut). */
export const OPERATOR_MCP_TOOLS: readonly McpToolDefinition[] = [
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
      'Vertical specialist lexical search (requires specialist unless fuse). Pass repo when multiple repos exist; no silent cross-repo fan-out. Opt-in fuse (ADR-0039): fuse:true (code+text) or fuseSpecialists:[...] merges lists via RRF — do not sort fused hits by leftover BM25. Optional runLabel/goldenId/expectedPath/operatorNote tag retrieval telemetry for manual A/B. Product cut (ADR-0025): lexical only.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        workspaceRoot: { type: 'string' },
        query: { type: 'string' },
        specialist: {
          type: 'string',
          enum: ['code', 'text', 'db'],
          description: 'Required for single-specialist search. Omit when fuse / fuseSpecialists is set.',
        },
        fuse: {
          type: 'boolean',
          description:
            'Opt-in RRF fusion of code+text (ADR-0039). Ignored when fuseSpecialists is set. Never includes db unless listed explicitly.',
        },
        fuseSpecialists: {
          type: 'array',
          items: { type: 'string', enum: ['code', 'text', 'db'] },
          minItems: 2,
          maxItems: 3,
          description: 'Explicit specialists to fuse via RRF (min 2, max 3). Wins over fuse:true.',
        },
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
          description:
            'Response detail level. "lean" (default) omits empties, caps snippets, drops metadata. "full" returns the complete domain payload.',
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
          description:
            'Response detail level. "lean" (default) omits empties, caps snippets, drops metadata. "full" returns the complete domain payload.',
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
            'Optional companion index units for cross-repo SQL name join (ADR-0035). When omitted, the other indexed units of the resolved roots (discovery.json / MCP roots) are used.',
        },
        detail: {
          type: 'string',
          enum: ['lean', 'full'],
          description:
            'Response detail level. "lean" (default) omits empties, caps snippets, drops metadata. "full" returns the complete domain payload.',
        },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'stargate_status',
    description:
      'Index versions, lexical readiness, and durable index job status. Returns workspaceRoot, repos (path, lexicalReady, fileCount, artifactCount, indexJob, …), roots (tier + reason: how the index units were chosen), optional telemetry — not epic repos.json; do not invent alternate health JSON.',
    inputSchema: {
      type: 'object',
      properties: { workspaceRoot: { type: 'string' } },
    },
    annotations: { readOnlyHint: true },
  },
];

/**
 * Present in CallTool handlers but omitted from MCP tools/list (ADR-0025).
 * Shown only by CLI `tools --all`.
 */
export const UNLISTED_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'stargate_answer',
    description:
      'Unlisted (ADR-0025 product cut): dormant generic LLM port after retrieval (ADR-0060). Not operator-facing; CallTool returns a product-cut error. messIA is permanently deprecated.',
    inputSchema: {
      type: 'object',
      required: ['query', 'specialist'],
      properties: {
        workspaceRoot: { type: 'string' },
        query: { type: 'string' },
        specialist: { type: 'string', enum: ['code', 'text', 'db'] },
        repo: { type: 'string' },
        mode: { type: 'string', enum: ['lexical', 'semantic', 'hybrid'] },
        limit: { type: 'number' },
        task: { type: 'string', enum: ['synthesize', 'correct', 'translate'] },
      },
    },
    annotations: { readOnlyHint: true },
  },
];

export function listMcpToolDefinitions(options?: { all?: boolean }): McpToolDefinition[] {
  if (options?.all) {
    return [...OPERATOR_MCP_TOOLS, ...UNLISTED_MCP_TOOLS];
  }
  return [...OPERATOR_MCP_TOOLS];
}
