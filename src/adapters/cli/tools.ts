import {
  listMcpToolDefinitions,
  OPERATOR_MCP_TOOLS,
  type McpToolDefinition,
} from '../mcp/tool-definitions.js';

export type ToolsCliOptions = {
  all?: boolean;
  json?: boolean;
};

export type ToolsCliDeps = {
  log?: (message: string) => void;
};

const OPERATOR_NAMES = new Set(OPERATOR_MCP_TOOLS.map((t) => t.name));

function summarizeArgs(tool: McpToolDefinition): string {
  const props = Object.keys(tool.inputSchema.properties ?? {});
  const required = new Set(tool.inputSchema.required ?? []);
  if (props.length === 0) return '(none)';
  return props.map((p) => (required.has(p) ? `${p}*` : p)).join(', ');
}

/** Format operator-facing MCP tools (same schemas as tools/list). */
export function formatMcpToolsList(
  options: ToolsCliOptions = {},
  tools: McpToolDefinition[] = listMcpToolDefinitions({ all: options.all }),
): string {
  if (options.json) {
    return JSON.stringify(
      tools.map((t) => ({
        name: t.name,
        description: t.description,
        required: t.inputSchema.required ?? [],
        properties: Object.keys(t.inputSchema.properties ?? {}),
        unlisted: !OPERATOR_NAMES.has(t.name),
      })),
      null,
      2,
    );
  }

  const lines: string[] = [];
  if (options.all) {
    lines.push('MCP tools (operator-facing + unlisted):');
  } else {
    lines.push(`MCP tools (operator-facing, ${tools.length}):`);
  }
  for (const tool of tools) {
    const unlistedTag = options.all && !OPERATOR_NAMES.has(tool.name) ? ' [unlisted]' : '';
    lines.push('');
    lines.push(`${tool.name}${unlistedTag}`);
    lines.push(`  ${tool.description}`);
    lines.push(`  args: ${summarizeArgs(tool)}`);
  }
  if (!options.all) {
    lines.push('');
    lines.push('Tip: npm run cli -- tools --all  (include unlisted / deferred tools)');
  }
  return lines.join('\n');
}

export function runTools(argv: string[] = [], deps: ToolsCliDeps = {}): void {
  const log = deps.log ?? console.log;
  const all = argv.includes('--all');
  const json = argv.includes('--json');
  log(formatMcpToolsList({ all, json }));
}
