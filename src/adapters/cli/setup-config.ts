import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { AutoIndexPolicySchema, type AutoIndexPolicy } from '../../domain/auto-index-policy.js';
import {
  parseRepoKind,
  RepoRegistryError,
  validateRepoPagePaths,
} from '../../domain/repo-registry.js';
import { ALL_MCP_CLIENT_IDS, type McpClientId } from './mcp-clients.js';

/** One "Folders to index" row from the setup page or MrFusion Master Repo Table. Empty paths are dropped on Apply. */
export type SetupRepoRow = {
  kind: string;
  path: string;
  specialists?: ('code' | 'text' | 'db')[];
  codeProfile?: string;
};

/** Machine setup choices (HTML page, `--config`, terminal prompts, or `--yes` defaults). */
export type SetupConfig = {
  clients: McpClientId[];
  /** Claude Code lifecycle hooks in ~/.claude/settings.json (ADR-0051). */
  hooks: boolean;
  /** User-level auto-index policy (ADR-0019). */
  autoIndex: AutoIndexPolicy;
  /** Strip legacy project-scope stargate-sdd entries (ADR-0057 Phase 4). */
  removeProjectEntries: boolean;
  /**
   * Full machine repo list for `~/.stargate-sdd/repos.json`.
   * Absent: repos.json is left as is. Not stored in setup-config.json.
   */
  repos?: SetupRepoRow[];
  /**
   * ADR-0066: the full `pathPrefixes` of each repo whose exclusions changed.
   * Absent repos keep their `text-exclude.json`. Not stored in setup-config.json.
   */
  textExcludes?: SetupTextExclude[];
  /** Enabled enricher plugin IDs written to `~/.stargate/plugins.json`. */
  plugins?: string[];
};

/** One changed `text-exclude.json`: the entries it must hold after Apply. */
export type SetupTextExclude = {
  repo: string;
  pathPrefixes: string[];
};

const SetupConfigSchema = z
  .object({
    clients: z
      .array(z.enum(ALL_MCP_CLIENT_IDS as [McpClientId, ...McpClientId[]]))
      .min(1, 'Select at least one client'),
    hooks: z.boolean(),
    autoIndex: AutoIndexPolicySchema,
    removeProjectEntries: z.boolean(),
    repos: z
      .array(
        z
          .object({
            kind: z.string(),
            path: z.string(),
            specialists: z.array(z.enum(['code', 'text', 'db'])).min(1).optional(),
            codeProfile: z.string().min(1).optional(),
          })
          .strict(),
      )
      .optional(),
    textExcludes: z
      .array(z.object({ repo: z.string().min(1), pathPrefixes: z.array(z.string()) }).strict())
      .optional(),
    plugins: z.array(z.string().min(1)).optional(),
  })
  .strict();

export class SetupConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SetupConfigError';
  }
}

export function parseSetupConfig(raw: unknown, platform: NodeJS.Platform = process.platform): SetupConfig {
  const parsed = SetupConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new SetupConfigError(`Invalid setup config — ${issues.join('; ')}`);
  }
  const clients = ALL_MCP_CLIENT_IDS.filter((c) => parsed.data.clients.includes(c));
  if (parsed.data.repos) validateSetupRepos(parsed.data.repos, platform);
  return { ...parsed.data, clients };
}

/** Same rules as the repos page: allowed characters, no repeated directory, known kinds. */
function validateSetupRepos(rows: readonly SetupRepoRow[], platform: NodeJS.Platform): void {
  const problem = validateRepoPagePaths(
    rows.map((row) => row.path),
    platform,
  );
  if (problem) throw new SetupConfigError(`Invalid setup config — repos: ${problem}`);
  for (const row of rows) {
    if (!row.path.trim()) continue;
    try {
      parseRepoKind(row.kind);
    } catch (e) {
      if (e instanceof RepoRegistryError) throw new SetupConfigError(`Invalid setup config — repos: ${e.message}`);
      throw e;
    }
  }
}

/** `--config` value: inline JSON or a path to a JSON file. */
export function readSetupConfigArg(value: string): SetupConfig {
  const trimmed = value.trim();
  let text = trimmed;
  if (!trimmed.startsWith('{')) {
    if (!fs.existsSync(trimmed)) {
      throw new SetupConfigError(`--config is neither JSON nor an existing file: ${value}`);
    }
    text = fs.readFileSync(trimmed, 'utf8').replace(/^﻿/, '');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new SetupConfigError(`--config is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  return parseSetupConfig(raw);
}

/** Schema version of the saved setup choices (alora-method ADR-082 settings contract). */
export const SETUP_SCHEMA_VERSION = 1;

/** Last applied choices, so `setup --yes` on an update keeps them (ADR-0059). */
export function savedSetupConfigPath(home: string): string {
  return path.join(home, '.stargate', 'setup-config.json');
}

export function readSavedSetupConfig(home: string): SetupConfig | undefined {
  const file = savedSetupConfigPath(home);
  if (!fs.existsSync(file)) return undefined;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')) as {
      config?: unknown;
    };
    return parseSetupConfig(raw.config);
  } catch {
    return undefined;
  }
}

export function writeSavedSetupConfig(home: string, config: SetupConfig): string {
  const file = savedSetupConfigPath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // repos.json, text-exclude.json, and plugins.json are the sources of truth; do not copy them here.
  const { repos: _repos, textExcludes: _textExcludes, plugins: _plugins, ...stored } = config;
  fs.writeFileSync(
    file,
    `${JSON.stringify({ schemaVersion: SETUP_SCHEMA_VERSION, config: stored }, null, 2)}\n`,
    'utf8',
  );
  return file;
}

/** Settings this tool exposes to the alora-method orchestrator (ADR-0059). */
export function setupSettingsSchema(): {
  tool: string;
  schemaVersion: number;
  settings: { key: string; type: string; default: unknown; required: boolean; description: string }[];
} {
  return {
    tool: 'stargate-sdd',
    schemaVersion: SETUP_SCHEMA_VERSION,
    settings: [
      { key: 'clients', type: 'string[]', default: 'detected clients', required: false, description: 'MCP clients to register.' },
      { key: 'hooks', type: 'boolean', default: true, required: false, description: 'Claude Code lifecycle hooks.' },
      { key: 'autoIndex', type: 'off|ask|missing-text|missing-code', default: 'missing-code', required: false, description: 'User and workspace auto-index policy.' },
      { key: 'workspaceAutoIndex', type: 'off|ask|missing-text|missing-code', default: 'missing-code', required: false, description: 'Workspace-level auto-index policy override.' },
      { key: 'removeProjectEntries', type: 'boolean', default: true, required: false, description: 'Strip legacy project-scope entries.' },
      { key: 'repos', type: '{kind,path,specialists?,codeProfile?}[]', default: 'unchanged', required: false, description: 'Machine list of folders to index (~/.stargate-sdd/repos.json) preserving specialists & codeProfile. Absent: left as is.' },
      { key: 'textExcludes', type: '{repo,pathPrefixes}[]', default: [], required: false, description: 'Per-repo text-search excluded path prefixes (.StarGate-SDD/text-exclude.json).' },
      { key: 'plugins', type: 'string[]', default: ['alora'], required: false, description: 'Enabled enricher plugins (~/.stargate/plugins.json).' },
    ],
  };
}

export function defaultSetupConfig(detected: McpClientId[]): SetupConfig {
  return {
    clients: detected,
    hooks: detected.includes('claude-code'),
    autoIndex: 'missing-code',
    removeProjectEntries: true,
  };
}

/**
 * Copy-prompt fallback text. Self-contained (no imports / closures): the HTML
 * page embeds this function's source so the browser builds the same prompt.
 */
export function buildSetupPrompt(
  config: SetupConfig,
  ctx: { nodePath: string; cliMain: string },
): string {
  const labels: Record<string, string> = {
    'claude-code': 'Claude Code',
    vscode: 'VS Code',
    cursor: 'Cursor',
  };
  const json = JSON.stringify({
    clients: config.clients,
    hooks: config.hooks,
    autoIndex: config.autoIndex,
    removeProjectEntries: config.removeProjectEntries,
    ...(config.repos ? { repos: config.repos } : {}),
    ...(config.textExcludes && config.textExcludes.length ? { textExcludes: config.textExcludes } : {}),
  });
  const repoPaths = (config.repos || [])
    .map((row) => row.path.trim())
    .filter((p) => p.length > 0);
  const clientNames = config.clients.map((c) => labels[c] || c).join(', ');
  // A folder path may contain a single quote; close, escape, and reopen the bash quote.
  const command = `"${ctx.nodePath}" "${ctx.cliMain}" setup --config '${json.split("'").join("'\\''")}'`;
  return [
    'Apply this StarGate-SDD machine setup.',
    '',
    'Run exactly this command in a terminal (Git Bash / bash quoting) and show me its output:',
    '',
    command,
    '',
    'What it does:',
    `- Registers the stargate-sdd MCP server at user level for: ${clientNames}. No env: the server finds the repo from the folder the client is opened in.`,
    config.hooks
      ? '- Installs the StarGate Claude Code hooks in ~/.claude/settings.json.'
      : '- Removes StarGate Claude Code hooks from ~/.claude/settings.json if present.',
    `- Sets the user auto-index policy to "${config.autoIndex}".`,
    config.removeProjectEntries
      ? '- Removes legacy project-scope stargate-sdd entries (.mcp.json, .vscode/mcp.json, .cursor/mcp.json), keeping a .bak of each file.'
      : '- Leaves project-scope MCP files untouched.',
    ...(config.repos
      ? [
          repoPaths.length > 0
            ? `- Replaces the folders to index in ~/.stargate-sdd/repos.json with: ${repoPaths.join(', ')}.`
            : '- Clears the folders to index in ~/.stargate-sdd/repos.json.',
        ]
      : []),
    ...(config.textExcludes && config.textExcludes.length
      ? [
          `- Rewrites .StarGate-SDD/text-exclude.json (folders the index skips) in: ${config.textExcludes
            .map((edit) => edit.repo)
            .join(', ')}.`,
        ]
      : []),
    '',
    `If the command fails, show the error and stop. If it succeeds, tell me to restart ${clientNames} so the MCP server is picked up.`,
  ].join('\n');
}
