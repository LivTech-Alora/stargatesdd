/**
 * Lean static catalog of operator MCP tools (ADR-0025).
 * Duplicated from StarGate tool-definitions / instructions — no runtime dependency on the main package.
 */

export type ToolCatalogEntry = {
  /** MCP tool name (stargate_*) */
  id: string;
  /** Short Command Palette / QuickPick label */
  label: string;
  /** VS Code codicon id (without $( )) */
  icon: string;
  /** Emoji for QuickPick labels */
  emoji: string;
  /** One-line description */
  description: string;
  /** Copy-paste MCP / Claude Code style example */
  mcpExample: string;
  /** Optional CLI equivalent when it maps cleanly */
  cliExample?: string;
};

export const OPERATOR_TOOLS: readonly ToolCatalogEntry[] = [
  {
    id: 'stargate_discover',
    label: 'Discover',
    icon: 'folder-library',
    emoji: '🔎',
    description: 'Discover repositories, existing indexes, and inferred specialists.',
    mcpExample: `// Claude Code / MCP CallTool
stargate_discover({
  workspaceRoot: "C:/Repo/StarGate-SDD"
})`,
    cliExample: 'stargate-sdd discover',
  },
  {
    id: 'stargate_index',
    label: 'Index',
    icon: 'database',
    emoji: '📦',
    description:
      'Incremental or full indexing (text + applicable code by default). Does not pretend to run from this extension.',
    mcpExample: `// Claude Code / MCP CallTool
stargate_index({
  workspaceRoot: "C:/Repo/StarGate-SDD",
  full: false
})`,
  },
  {
    id: 'stargate_search',
    label: 'Search',
    icon: 'search',
    emoji: '🔍',
    description:
      'Vertical specialist lexical search. Pass specialist (code|text|db) or fuse; pass repo when multi-unit.',
    mcpExample: `// Claude Code / MCP CallTool
stargate_search({
  query: "StatusBarItem",
  specialist: "code",
  repo: "C:/Repo/StarGate-SDD",
  limit: 10
})`,
  },
  {
    id: 'stargate_grep',
    label: 'Grep',
    icon: 'regex',
    emoji: '🧾',
    description: 'Raw FTS file/line search (no query translation, no semantic).',
    mcpExample: `// Claude Code / MCP CallTool
stargate_grep({
  query: "stargate_neighbors",
  limit: 20
})`,
  },
  {
    id: 'stargate_neighbors',
    label: 'Neighbors',
    icon: 'type-hierarchy',
    emoji: '🕸',
    description: 'Code-graph neighbors for a symbol (direct or multi-hop; hops 1–3).',
    mcpExample: `// Claude Code / MCP CallTool
stargate_neighbors({
  repoPath: "C:/Repo/alora-plus",
  artifactId: "<symbol-id-from-search>",
  direction: "both",
  hops: 1
})`,
  },
  {
    id: 'stargate_status',
    label: 'Status',
    icon: 'checklist',
    emoji: '📋',
    description:
      'Index versions, lexical readiness, and durable index job status (not epic repos.json).',
    mcpExample: `// Claude Code / MCP CallTool
stargate_status({
  workspaceRoot: "C:/Repo/StarGate-SDD"
})`,
    cliExample: 'stargate-sdd status',
  },
];

export function findTool(id: string): ToolCatalogEntry | undefined {
  return OPERATOR_TOOLS.find((t) => t.id === id);
}
