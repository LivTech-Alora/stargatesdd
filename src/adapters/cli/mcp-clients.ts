import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** MCP clients `setup` registers StarGate in (ADR-0057: user scope only). */
export type McpClientId = 'claude-code' | 'vscode' | 'cursor';

export type ServersBagKey = 'mcpServers' | 'servers';

/** Server key every client uses for StarGate. */
export const MCP_SERVER_KEY = 'stargate-sdd';

/** Claude Code first: primary operator path (VS Code host + Claude Code extension). */
export const ALL_MCP_CLIENT_IDS: McpClientId[] = ['claude-code', 'vscode', 'cursor'];

export const MCP_CLIENT_LABELS: Record<McpClientId, string> = {
  'claude-code': 'Claude Code',
  vscode: 'VS Code (Copilot agent)',
  cursor: 'Cursor',
};

export type McpClientPathDeps = {
  homedir?: () => string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
};

export function isMcpClientId(value: string): value is McpClientId {
  return (ALL_MCP_CLIENT_IDS as string[]).includes(value);
}

export function serversBagKey(client: McpClientId): ServersBagKey {
  return client === 'vscode' ? 'servers' : 'mcpServers';
}

/** Claude Code user config (`claude mcp add --scope user` writes `mcpServers` here). */
export function userClaudeJsonPath(deps: McpClientPathDeps = {}): string {
  return path.join((deps.homedir ?? os.homedir)(), '.claude.json');
}

/**
 * VS Code user-profile MCP config.
 * Windows: %APPDATA%/Code/User/mcp.json; macOS: ~/Library/Application Support/Code/User/mcp.json;
 * Linux: ~/.config/Code/User/mcp.json
 */
export function userVscodeMcpPath(deps: McpClientPathDeps = {}): string {
  const platform = deps.platform ?? process.platform;
  const homedir = deps.homedir ?? os.homedir;
  const env = deps.env ?? process.env;
  if (platform === 'win32') {
    const appData = env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Code', 'User', 'mcp.json');
  }
  if (platform === 'darwin') {
    return path.join(homedir(), 'Library', 'Application Support', 'Code', 'User', 'mcp.json');
  }
  return path.join(homedir(), '.config', 'Code', 'User', 'mcp.json');
}

export function userCursorMcpPath(deps: McpClientPathDeps = {}): string {
  return path.join((deps.homedir ?? os.homedir)(), '.cursor', 'mcp.json');
}

/** User-level config file that holds the StarGate entry for a client. */
export function userMcpConfigPath(client: McpClientId, deps: McpClientPathDeps = {}): string {
  if (client === 'claude-code') return userClaudeJsonPath(deps);
  if (client === 'vscode') return userVscodeMcpPath(deps);
  return userCursorMcpPath(deps);
}

/** Legacy project-scope config paths that may still hold a StarGate entry. */
export function projectMcpConfigPaths(root: string): string[] {
  const resolved = path.resolve(root);
  return [
    path.join(resolved, '.mcp.json'),
    path.join(resolved, '.vscode', 'mcp.json'),
    path.join(resolved, '.cursor', 'mcp.json'),
  ];
}

export type DetectClientsDeps = McpClientPathDeps & {
  existsSync?: (p: string) => boolean;
  /** Probe a CLI on PATH (`claude`, `code`); injected in tests. */
  hasCli?: (name: string) => boolean;
};

function defaultHasCli(name: string): boolean {
  try {
    execSync(`${name} --version`, { stdio: 'ignore', timeout: 5000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Clients installed on this machine (CLI on PATH or user config present).
 * Claude Code is always offered first; nothing detected → Claude Code.
 */
export function detectClients(deps: DetectClientsDeps = {}): McpClientId[] {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const hasCli = deps.hasCli ?? defaultHasCli;
  const homedir = deps.homedir ?? os.homedir;
  const found: McpClientId[] = [];
  if (hasCli('claude') || existsSync(userClaudeJsonPath(deps))) found.push('claude-code');
  if (hasCli('code') || existsSync(path.dirname(userVscodeMcpPath(deps)))) found.push('vscode');
  if (existsSync(path.join(homedir(), '.cursor'))) found.push('cursor');
  return found.length > 0 ? found : ['claude-code'];
}
