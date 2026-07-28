import path from 'node:path';
import {
  ALL_MCP_CLIENT_IDS,
  detectClients,
  isMcpClientId,
  type DetectClientsDeps,
  type McpClientId,
} from './mcp-clients.js';

export type SetupClientsMode = 'detected' | 'all' | McpClientId[];

export type AutoIndexPolicy = 'off' | 'ask' | 'missing-text';

export type SetupArgs = {
  yes: boolean;
  force: boolean;
  quick: boolean;
  global: boolean;
  clients: SetupClientsMode;
  autoIndex: AutoIndexPolicy;
  target: string;
  source?: string;
};

export class SetupError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'SetupError';
  }
}

const AUTO_INDEX_VALUES: AutoIndexPolicy[] = ['off', 'ask', 'missing-text'];

function parseClientsFlag(value: string): SetupClientsMode {
  if (value === 'detected' || value === 'all') {
    return value;
  }
  const ids = value.split(',').map((part) => part.trim());
  if (ids.length === 0) {
    throw new SetupError('Empty --clients value. Use detected, all, or a comma-separated client list.');
  }
  for (const id of ids) {
    if (!isMcpClientId(id)) {
      throw new SetupError(
        `Unknown MCP client: ${id}. Use cursor, vscode, or claude-code (comma-separated).`,
      );
    }
  }
  return ids as McpClientId[];
}

/**
 * Parse `stargate-sdd setup` flags from argv (everything after `setup`).
 * Interactive wizard wiring lands in Phase 2.
 */
export function parseSetupArgs(argv: string[], cwd: string = process.cwd()): SetupArgs {
  let yes = false;
  let force = false;
  let quick = false;
  let global = false;
  let clients: SetupClientsMode = 'detected';
  let autoIndex: AutoIndexPolicy = 'ask';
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
    if (arg === '--quick') {
      quick = true;
      continue;
    }
    if (arg === '--global') {
      global = true;
      continue;
    }
    if (arg === '--clients') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError('Missing value after --clients (expected detected, all, or client list).');
      }
      clients = parseClientsFlag(value);
      continue;
    }
    if (arg === '--auto-index') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError('Missing value after --auto-index (expected off, ask, or missing-text).');
      }
      if (!AUTO_INDEX_VALUES.includes(value as AutoIndexPolicy)) {
        throw new SetupError(`Unknown --auto-index value: ${value}. Use off, ask, or missing-text.`);
      }
      autoIndex = value as AutoIndexPolicy;
      continue;
    }
    if (arg === '--cwd' || arg === '--target') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError(`Missing path after ${arg}.`);
      }
      target = value;
      continue;
    }
    if (arg === '--source') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new SetupError('Missing path after --source.');
      }
      source = value;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new SetupError(`Unknown setup flag: ${arg}`);
    }
    throw new SetupError(`Unexpected argument: ${arg}`);
  }

  return {
    yes,
    force,
    quick,
    global,
    clients,
    autoIndex,
    target: path.resolve(cwd, target ?? cwd),
    source: source ? path.resolve(cwd, source) : undefined,
  };
}

/**
 * Resolve `--clients` to a concrete client list (VS Code-first order preserved).
 */
export function resolveSetupClients(
  args: Pick<SetupArgs, 'clients' | 'target'>,
  deps: DetectClientsDeps = {},
): McpClientId[] {
  if (args.clients === 'all') {
    return [...ALL_MCP_CLIENT_IDS];
  }
  if (args.clients === 'detected') {
    return detectClients(args.target, deps);
  }
  const order = new Map(ALL_MCP_CLIENT_IDS.map((id, index) => [id, index]));
  return [...args.clients].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
}
