import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hasCodeCliSync, userVscodeMcpPath, type VscodeGlobalDeps } from './vscode-global.js';

/** MCP clients supported by `init` / `setup` (ADR-0018). */
export type McpClientId = 'cursor' | 'vscode' | 'claude-code';

/** Subset used by `stargate-sdd init` until Phase 4 adds claude-code there. */
export type InitMcpClientId = 'cursor' | 'vscode';

export type ServersBagKey = 'mcpServers' | 'servers';

export type McpConfigScope = 'project' | 'global';

export type McpClientDescriptor = {
  id: McpClientId;
  serversBagKey: ServersBagKey;
  /** Project config path relative to the target workspace root. */
  projectRelativePath: string;
  supportsGlobal: boolean;
  /** User-profile path relative to homedir when `supportsGlobal` (Phase 3+ for VS Code). */
  globalRelativePath?: string;
};

/**
 * Per-client MCP config shape and path table (ADR-0018 §5).
 * VS Code global uses `code --add-mcp` in Phase 3; path documented here for contract only.
 */
export const MCP_CLIENT_DESCRIPTORS: Record<McpClientId, McpClientDescriptor> = {
  vscode: {
    id: 'vscode',
    serversBagKey: 'servers',
    projectRelativePath: path.join('.vscode', 'mcp.json'),
    supportsGlobal: true,
    globalRelativePath: path.join('Code', 'User', 'mcp.json'),
  },
  cursor: {
    id: 'cursor',
    serversBagKey: 'mcpServers',
    projectRelativePath: path.join('.cursor', 'mcp.json'),
    supportsGlobal: true,
    globalRelativePath: path.join('.cursor', 'mcp.json'),
  },
  'claude-code': {
    id: 'claude-code',
    serversBagKey: 'mcpServers',
    projectRelativePath: '.mcp.json',
    supportsGlobal: false,
  },
};

export const ALL_MCP_CLIENT_IDS: McpClientId[] = ['vscode', 'cursor', 'claude-code'];

export function isMcpClientId(value: string): value is McpClientId {
  return value in MCP_CLIENT_DESCRIPTORS;
}

export function serversBagKey(client: McpClientId): ServersBagKey {
  return MCP_CLIENT_DESCRIPTORS[client].serversBagKey;
}

export function projectMcpConfigPath(target: string, client: McpClientId): string {
  return path.join(target, MCP_CLIENT_DESCRIPTORS[client].projectRelativePath);
}

export function globalMcpConfigPath(
  client: McpClientId,
  homedir: string,
  deps: VscodeGlobalDeps = {},
): string | null {
  const descriptor = MCP_CLIENT_DESCRIPTORS[client];
  if (!descriptor.supportsGlobal) {
    return null;
  }
  if (client === 'vscode') {
    return userVscodeMcpPath({ ...deps, homedir: () => homedir });
  }
  if (!descriptor.globalRelativePath) {
    return null;
  }
  return path.join(homedir, descriptor.globalRelativePath);
}

export function userCursorMcpPath(homedir: string): string {
  return path.join(homedir, '.cursor', 'mcp.json');
}

export type DetectClientsDeps = {
  existsSync?: (p: string) => boolean;
  homedir?: () => string;
  /** When true, VS Code CLI (`code`) is on PATH — used in Phase 3 global registration. */
  hasCodeCli?: () => boolean;
};

/**
 * Heuristic client detection for `setup --clients detected`.
 * VS Code-first ordering; when nothing matches, default to VS Code only.
 */
export function detectClients(target: string, deps: DetectClientsDeps = {}): McpClientId[] {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const homedir = deps.homedir ?? os.homedir;
  const found = new Set<McpClientId>();

  // Prefer explicit hasCodeCli stub (??) so unit tests can disable host PATH probes.
  const codeCli = deps.hasCodeCli?.() ?? hasCodeCliSync(deps);
  if (codeCli || existsSync(path.join(target, '.vscode'))) {
    found.add('vscode');
  }
  if (existsSync(path.join(target, '.cursor')) || existsSync(userCursorMcpPath(homedir()))) {
    found.add('cursor');
  }
  if (existsSync(path.join(target, '.mcp.json'))) {
    found.add('claude-code');
  }

  if (found.size === 0) {
    return ['vscode'];
  }

  return ALL_MCP_CLIENT_IDS.filter((id) => found.has(id));
}
