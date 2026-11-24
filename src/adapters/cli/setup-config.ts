import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { AutoIndexPolicySchema, type AutoIndexPolicy } from '../../domain/auto-index-policy.js';
import { ALL_MCP_CLIENT_IDS, type McpClientId } from './mcp-clients.js';

/** Machine setup choices (HTML page, `--config`, terminal prompts, or `--yes` defaults). */
export type SetupConfig = {
  clients: McpClientId[];
  /** Claude Code lifecycle hooks in ~/.claude/settings.json (ADR-0051). */
  hooks: boolean;
  /** User-level auto-index policy (ADR-0019). */
  autoIndex: AutoIndexPolicy;
  /** Strip legacy project-scope stargate-sdd entries (ADR-0057 Phase 4). */
  removeProjectEntries: boolean;
};

const SetupConfigSchema = z
  .object({
    clients: z
      .array(z.enum(ALL_MCP_CLIENT_IDS as [McpClientId, ...McpClientId[]]))
      .min(1, 'Select at least one client'),
    hooks: z.boolean(),
    autoIndex: AutoIndexPolicySchema,
    removeProjectEntries: z.boolean(),
  })
  .strict();

export class SetupConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SetupConfigError';
  }
}

export function parseSetupConfig(raw: unknown): SetupConfig {
  const parsed = SetupConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new SetupConfigError(`Invalid setup config — ${issues.join('; ')}`);
  }
  const clients = ALL_MCP_CLIENT_IDS.filter((c) => parsed.data.clients.includes(c));
  return { ...parsed.data, clients };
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
  fs.writeFileSync(
    file,
    `${JSON.stringify({ schemaVersion: SETUP_SCHEMA_VERSION, config }, null, 2)}\n`,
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
      { key: 'autoIndex', type: 'off|ask|missing-text', default: 'missing-text', required: false, description: 'User-level auto-index policy.' },
      { key: 'removeProjectEntries', type: 'boolean', default: true, required: false, description: 'Strip legacy project-scope entries.' },
    ],
  };
}

export function defaultSetupConfig(detected: McpClientId[]): SetupConfig {
  return {
    clients: detected,
    hooks: detected.includes('claude-code'),
    autoIndex: 'missing-text',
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
  });
  const clientNames = config.clients.map((c) => labels[c] || c).join(', ');
  const command = `"${ctx.nodePath}" "${ctx.cliMain}" setup --config '${json}'`;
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
    '',
    `If the command fails, show the error and stop. If it succeeds, tell me to restart ${clientNames} so the MCP server is picked up.`,
  ].join('\n');
}
