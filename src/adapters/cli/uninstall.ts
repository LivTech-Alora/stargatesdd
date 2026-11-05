/**
 * Remove the user-level install (ADR-0057): every client entry, StarGate hooks,
 * legacy project entries, and `~/.stargate`. Optional: the user config dir and
 * the `.StarGate-SDD/` index folders of the roots resolved from the cwd.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { userConfigDir } from '../../domain/auto-index-policy.js';
import { INDEX_DIR } from '../../domain/config.js';
import { resolveRootsFromLocation } from '../../domain/index-unit.js';
import { stargateHome } from './app-install.js';
import { removeClaudeCodeHooks } from './claude-hooks-setup.js';
import { ALL_MCP_CLIENT_IDS, MCP_CLIENT_LABELS } from './mcp-clients.js';
import {
  findProjectRegistrations,
  removeProjectRegistrations,
  unregisterUserClient,
  type RegistrationFsDeps,
} from './mcp-registration.js';

export class UninstallError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'UninstallError';
  }
}

export type UninstallArgs = {
  yes: boolean;
  /** Also remove `~/.stargate-sdd` (user auto-index policy). */
  userConfig: boolean;
  /** Also remove `.StarGate-SDD/` under the roots resolved from the cwd. */
  indexes: boolean;
};

export type UninstallDeps = RegistrationFsDeps & {
  cwd?: () => string;
  claudeSettingsPath?: string;
  rmSync?: (p: string, opts: { recursive: boolean; force: boolean }) => void;
};

export function parseUninstallArgs(argv: string[]): UninstallArgs {
  const args: UninstallArgs = { yes: false, userConfig: false, indexes: false };
  for (const arg of argv) {
    if (arg === '--yes' || arg === '-y') args.yes = true;
    else if (arg === '--user-config') args.userConfig = true;
    else if (arg === '--indexes') args.indexes = true;
    else throw new UninstallError(`Unknown uninstall flag: ${arg}`);
  }
  return args;
}

function displayPath(p: string): string {
  return p.replace(/\\/g, '/');
}

export function runUninstall(argv: string[], deps: UninstallDeps = {}): string[] {
  const args = parseUninstallArgs(argv);
  const log = deps.log ?? console.log;
  if (!args.yes) {
    throw new UninstallError(
      'uninstall removes StarGate from every MCP client and deletes ~/.stargate. Re-run with --yes.',
    );
  }
  const homedir = deps.homedir ?? os.homedir;
  const rmSync = deps.rmSync ?? fs.rmSync;
  const cwd = (deps.cwd ?? process.cwd)();
  const lines: string[] = [];

  for (const client of ALL_MCP_CLIENT_IDS) {
    const file = unregisterUserClient(client, deps);
    if (file) lines.push(`Removed ${MCP_CLIENT_LABELS[client]} entry: ${displayPath(file)}`);
  }
  const hooks = removeClaudeCodeHooks({
    settingsPath: deps.claudeSettingsPath,
    deps: { homedir, existsSync: deps.existsSync, readFileSync: deps.readFileSync, writeFileSync: deps.writeFileSync, mkdirSync: deps.mkdirSync, log: () => undefined },
  });
  if (hooks) lines.push(`Removed StarGate hooks: ${displayPath(hooks)}`);
  for (const r of removeProjectRegistrations(findProjectRegistrations([cwd], deps), deps)) {
    lines.push(`Removed project entry: ${displayPath(r.path)}${r.kind === 'claude-local' ? ` projects["${r.project}"]` : ''}`);
  }

  if (args.indexes) {
    for (const unit of resolveRootsFromLocation({ cwd }).units) {
      const dir = path.join(unit.path, INDEX_DIR);
      if (!fs.existsSync(dir)) continue;
      try {
        rmSync(dir, { recursive: true, force: true });
        lines.push(`Removed index: ${displayPath(dir)}`);
      } catch (e) {
        lines.push(`Could not remove ${displayPath(dir)} (close MCP clients first): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  if (args.userConfig) {
    const dir = userConfigDir();
    rmSync(dir, { recursive: true, force: true });
    lines.push(`Removed user config: ${displayPath(dir)}`);
  }

  const home = stargateHome(homedir);
  try {
    rmSync(home, { recursive: true, force: true });
    lines.push(`Removed ${displayPath(home)}`);
  } catch (e) {
    lines.push(
      `Could not fully remove ${displayPath(home)} (a running MCP server may hold files; close clients and delete it): ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  for (const line of lines) log(line);
  log('Restart your MCP clients.');
  return lines;
}
