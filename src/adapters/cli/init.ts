import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

export const MCP_SERVER_KEY = 'stargate-sdd';
export const RELATIVE_MCP_SERVER = path.join('dist', 'adapters', 'mcp', 'server.js');

export type InitClient = 'cursor' | 'vscode';

export type InitArgs = {
  yes: boolean;
  force: boolean;
  global: boolean;
  client: InitClient;
  target: string;
  source?: string;
};

export type McpServerEntry = {
  command: string;
  args: string[];
  env: Record<string, string>;
};

export type McpJson = {
  mcpServers?: Record<string, unknown>;
  servers?: Record<string, unknown>;
  [key: string]: unknown;
};

export class InitError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'InitError';
  }
}

export type InitDeps = {
  existsSync?: (p: string) => boolean;
  readFileSync?: (p: string, encoding: BufferEncoding) => string;
  writeFileSync?: (p: string, data: string, encoding: BufferEncoding) => void;
  copyFileSync?: (src: string, dest: string) => void;
  mkdirSync?: (p: string, opts: { recursive: boolean }) => void;
  homedir?: () => string;
  now?: () => Date;
  confirm?: (message: string) => Promise<boolean>;
  log?: (message: string) => void;
};

/**
 * Parse `stargate-sdd init` flags from argv (everything after `init`).
 */
export function parseInitArgs(argv: string[], cwd: string = process.cwd()): InitArgs {
  let yes = false;
  let force = false;
  let global = false;
  let client: InitClient = 'cursor';
  let target: string | undefined;
  let source: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--yes' || arg === '-y') {
      yes = true;
      continue;
    }
    if (arg === '--force') {
      force = true;
      continue;
    }
    if (arg === '--global') {
      global = true;
      continue;
    }
    if (arg === '--client') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new InitError('Missing value after --client (expected cursor or vscode).');
      }
      if (value !== 'cursor' && value !== 'vscode') {
        throw new InitError(`Unknown init client: ${value}. Use cursor or vscode.`);
      }
      client = value;
      continue;
    }
    if (arg === '--cwd' || arg === '--target') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new InitError(`Missing path after ${arg}.`);
      }
      target = value;
      continue;
    }
    if (arg === '--source') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new InitError('Missing path after --source.');
      }
      source = value;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new InitError(`Unknown init flag: ${arg}`);
    }
    throw new InitError(`Unexpected argument: ${arg}`);
  }

  if (global && client === 'vscode') {
    throw new InitError(
      '--global is only supported for the Cursor client. Omit --global or use --client cursor.',
    );
  }

  return {
    yes,
    force,
    global,
    client,
    target: path.resolve(cwd, target ?? cwd),
    source: source ? path.resolve(cwd, source) : undefined,
  };
}

export function normalizeWorkspaceRootEnv(target: string): string {
  return path.resolve(target).replace(/\\/g, '/');
}

export function buildServerEntry(target: string, source?: string, deps: InitDeps = {}): McpServerEntry {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const env = { STARGATE_WORKSPACE_ROOT: normalizeWorkspaceRootEnv(target) };

  if (!source) {
    return {
      command: 'npx',
      args: ['-y', 'stargate-sdd'],
      env,
    };
  }

  const serverJs = path.resolve(source, RELATIVE_MCP_SERVER);
  if (!existsSync(serverJs)) {
    throw new InitError(
      `Source MCP server not found: ${serverJs}. Build the package (npm run build) or pass a valid --source checkout root.`,
    );
  }

  return {
    command: 'node',
    args: [serverJs.replace(/\\/g, '/')],
    env,
  };
}

export function userCursorMcpPath(deps: InitDeps = {}): string {
  const homedir = deps.homedir ?? os.homedir;
  return path.join(homedir(), '.cursor', 'mcp.json');
}

/**
 * Resolve the mcp.json path for project or user-profile (--global) writes.
 */
export function mcpConfigPath(
  target: string,
  opts: { global?: boolean; client?: InitClient } = {},
  deps: InitDeps = {},
): string {
  const client = opts.client ?? 'cursor';
  if (opts.global) {
    if (client === 'vscode') {
      throw new InitError(
        '--global is only supported for the Cursor client. Omit --global or use --client cursor.',
      );
    }
    return userCursorMcpPath(deps);
  }
  if (client === 'vscode') {
    return path.join(target, '.vscode', 'mcp.json');
  }
  return path.join(target, '.cursor', 'mcp.json');
}

export function serversBagKey(client: InitClient): 'mcpServers' | 'servers' {
  return client === 'vscode' ? 'servers' : 'mcpServers';
}

/**
 * Merge `stargate-sdd` into existing mcp.json.
 * Keeps unrelated server keys; refuses when stargate-sdd exists unless force.
 */
export function mergeMcpConfig(
  existing: McpJson | null,
  entry: McpServerEntry,
  force: boolean,
  client: InitClient = 'cursor',
): McpJson {
  const key = serversBagKey(client);
  const base: McpJson = existing ? { ...existing } : {};
  const current = base[key];
  const servers: Record<string, unknown> =
    current && typeof current === 'object' && !Array.isArray(current)
      ? { ...(current as Record<string, unknown>) }
      : {};

  if (servers[MCP_SERVER_KEY] !== undefined && !force) {
    throw new InitError(
      `MCP server "${MCP_SERVER_KEY}" already exists in mcp.json. Re-run with --force to replace it.`,
    );
  }

  servers[MCP_SERVER_KEY] = entry;
  base[key] = servers;
  return base;
}

export function readMcpJson(filePath: string, deps: InitDeps = {}): McpJson | null {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readFileSync = deps.readFileSync ?? fs.readFileSync;
  if (!existsSync(filePath)) {
    return null;
  }
  const raw = readFileSync(filePath, 'utf8');
  if (!raw.trim()) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new InitError(`Invalid mcp.json (expected a JSON object): ${filePath}`);
    }
    return parsed as McpJson;
  } catch (e) {
    if (e instanceof InitError) throw e;
    throw new InitError(`Failed to parse mcp.json: ${filePath}`);
  }
}

export function writeMcpJson(filePath: string, doc: McpJson, deps: InitDeps = {}): void {
  const mkdirSync = deps.mkdirSync ?? fs.mkdirSync;
  const writeFileSync = deps.writeFileSync ?? fs.writeFileSync;
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

/**
 * Copy an existing mcp.json to a timestamped `.bak` beside it (global init safety).
 */
export function backupMcpJson(filePath: string, deps: InitDeps = {}): string | null {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const copyFileSync = deps.copyFileSync ?? fs.copyFileSync;
  if (!existsSync(filePath)) {
    return null;
  }
  const now = deps.now ?? (() => new Date());
  const stamp = now()
    .toISOString()
    .replace(/[:.]/g, '-');
  const backupPath = `${filePath}.bak.${stamp}`;
  copyFileSync(filePath, backupPath);
  return backupPath;
}

async function defaultConfirm(message: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    throw new InitError(
      'Refusing to write mcp.json without confirmation. Re-run with --yes (non-interactive) or confirm in a TTY.',
    );
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await new Promise<string>((resolve) => {
      rl.question(`${message} [y/N] `, resolve);
    });
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

export async function runInit(argv: string[], deps: InitDeps = {}): Promise<string> {
  const log = deps.log ?? console.log;
  const args = parseInitArgs(argv);
  const entry = buildServerEntry(args.target, args.source, deps);
  const filePath = mcpConfigPath(args.target, { global: args.global, client: args.client }, deps);
  const existing = readMcpJson(filePath, deps);
  const merged = mergeMcpConfig(existing, entry, args.force, args.client);

  const mode = args.source ? 'source (node …/server.js)' : 'npx -y stargate-sdd';
  const scope = args.global ? 'user-profile (--global)' : `project (${args.client})`;
  log(`Will write MCP config:`);
  log(`  scope: ${scope}`);
  log(`  file: ${filePath}`);
  log(`  entry: ${mode}`);
  log(`  STARGATE_WORKSPACE_ROOT=${entry.env.STARGATE_WORKSPACE_ROOT}`);

  if (!args.yes) {
    const confirm = deps.confirm ?? defaultConfirm;
    const ok = await confirm('Write this mcp.json?');
    if (!ok) {
      throw new InitError('Aborted; mcp.json was not modified.', 0);
    }
  }

  if (args.global && existing) {
    const backupPath = backupMcpJson(filePath, deps);
    if (backupPath) {
      log(`Backed up existing mcp.json to ${backupPath}`);
    }
  }

  writeMcpJson(filePath, merged, deps);
  log(`Wrote ${filePath}`);
  return filePath;
}
