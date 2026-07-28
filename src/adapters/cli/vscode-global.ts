import { execFile, execSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { McpServerEntry } from './init.js';

export const MCP_SERVER_KEY = 'stargate-sdd';

export type VscodeGlobalDeps = {
  homedir?: () => string;
  execFile?: typeof execFile;
  execSync?: typeof execSync;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  log?: (message: string) => void;
};

/**
 * VS Code user-profile MCP config path (ADR-0018 Phase 3 fallback).
 * Windows: %APPDATA%/Code/User/mcp.json
 * macOS: ~/Library/Application Support/Code/User/mcp.json
 * Linux: ~/.config/Code/User/mcp.json
 */
export function userVscodeMcpPath(deps: VscodeGlobalDeps = {}): string {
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

/** Whether the VS Code `code` CLI is available on PATH. */
export function hasCodeCliSync(deps: VscodeGlobalDeps = {}): boolean {
  const execSyncFn = deps.execSync ?? execSync;
  try {
    execSyncFn('code --version', { stdio: 'ignore', timeout: 5000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Build JSON payload for `code --add-mcp`.
 * Shape: {"name":"stargate-sdd","command":"...","args":[...],"env":{...}?}
 */
export function buildCodeAddMcpPayload(
  entry: McpServerEntry,
  serverKey: string = MCP_SERVER_KEY,
): string {
  const config: Record<string, unknown> = {
    name: serverKey,
    command: entry.command,
    args: entry.args,
  };
  if (entry.env && Object.keys(entry.env).length > 0) {
    config.env = entry.env;
  }
  return JSON.stringify(config);
}

export type RunCodeAddMcpResult = {
  ok: true;
  label: string;
} | {
  ok: false;
  detail: string;
};

/** Invoke `code --add-mcp` for user-profile registration. */
export async function runCodeAddMcp(
  entry: McpServerEntry,
  deps: VscodeGlobalDeps = {},
): Promise<RunCodeAddMcpResult> {
  if (!hasCodeCliSync(deps)) {
    return { ok: false, detail: 'VS Code CLI (code) not found on PATH' };
  }
  const execFileFn = deps.execFile ?? execFile;
  const execFileAsync = promisify(execFileFn);
  const payload = buildCodeAddMcpPayload(entry);
  try {
    await execFileAsync('code', ['--add-mcp', payload, '--mcp-target', 'user'], {
      timeout: 30_000,
      windowsHide: true,
    });
    return { ok: true, label: 'vscode:user-profile (code --add-mcp)' };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    return { ok: false, detail };
  }
}
