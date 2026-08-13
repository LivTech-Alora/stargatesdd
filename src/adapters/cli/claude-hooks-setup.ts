/**
 * Opt-in Claude Code lifecycle hooks merge for setup (ADR-0051).
 * Upserts StarGate hook entries into ~/.claude/settings.json without replacing
 * the whole file. Hooks ≠ MCP registration.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const STARGATE_HOOK_SCRIPT_MARKER = 'adapters/claude-code/scripts/';

export const STARGATE_HOOK_EVENTS = [
  'SessionStart',
  'CwdChanged',
  'DirectoryAdded',
  'PostToolUse',
  'PostToolUseFailure',
] as const;

export type StarGateHookEvent = (typeof STARGATE_HOOK_EVENTS)[number];

export type ClaudeSettingsJson = {
  hooks?: Record<string, unknown>;
  [key: string]: unknown;
};

export type ClaudeHooksSetupDeps = {
  homedir?: () => string;
  existsSync?: (p: string) => boolean;
  readFileSync?: (p: string, encoding: BufferEncoding) => string;
  writeFileSync?: (p: string, data: string, encoding: BufferEncoding) => void;
  mkdirSync?: (p: string, opts: { recursive: boolean }) => void;
  log?: (msg: string) => void;
};

export class ClaudeHooksSetupError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'ClaudeHooksSetupError';
  }
}

/** User Claude Code settings path (preferred install target). */
export function userClaudeSettingsPath(homedir: () => string = () => os.homedir()): string {
  return path.join(homedir(), '.claude', 'settings.json');
}

/** Absolute package root used for hook `command` paths (forward slashes). */
export function normalizeHooksHome(home: string): string {
  return path.resolve(home).replace(/\\/g, '/');
}

export function isStarGateHookCommand(command: unknown): boolean {
  if (typeof command !== 'string') return false;
  const n = command.replace(/\\/g, '/');
  return n.includes(STARGATE_HOOK_SCRIPT_MARKER);
}

function isMatcherGroup(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Drop matcher groups whose hooks contain StarGate adapter script commands.
 * Preserves unrelated hooks and unrelated matcher groups.
 */
export function stripStarGateHookGroups(eventHooks: unknown): unknown[] {
  if (!Array.isArray(eventHooks)) return [];
  const kept: unknown[] = [];
  for (const group of eventHooks) {
    if (!isMatcherGroup(group)) {
      kept.push(group);
      continue;
    }
    const hooks = group.hooks;
    if (!Array.isArray(hooks)) {
      kept.push(group);
      continue;
    }
    const hasStarGate = hooks.some(
      (h) => isMatcherGroup(h) && isStarGateHookCommand(h.command),
    );
    if (!hasStarGate) kept.push(group);
  }
  return kept;
}

export function buildStarGateHookGroups(homeAbs: string): Record<StarGateHookEvent, unknown[]> {
  const root = normalizeHooksHome(homeAbs);
  const script = (name: string) => `node "${root}/${STARGATE_HOOK_SCRIPT_MARKER}${name}"`;

  return {
    SessionStart: [
      {
        hooks: [{ type: 'command', command: script('session-start.mjs') }],
      },
    ],
    CwdChanged: [
      {
        hooks: [{ type: 'command', command: script('cwd-coach.mjs') }],
      },
    ],
    DirectoryAdded: [
      {
        hooks: [{ type: 'command', command: script('cwd-coach.mjs') }],
      },
    ],
    PostToolUse: [
      {
        matcher: 'mcp__stargate-sdd__.*',
        hooks: [
          {
            type: 'command',
            async: true,
            command: script('post-tool-telemetry.mjs'),
          },
        ],
      },
    ],
    PostToolUseFailure: [
      {
        matcher: 'mcp__stargate-sdd__.*',
        hooks: [
          {
            type: 'command',
            async: true,
            command: script('post-tool-telemetry.mjs'),
          },
        ],
      },
    ],
  };
}

/**
 * Idempotent merge: strip prior StarGate hook groups, append fresh ones.
 * Never deletes non-StarGate hooks or unrelated top-level settings keys.
 */
export function mergeStarGateHooksIntoSettings(
  existing: ClaudeSettingsJson | null,
  homeAbs: string,
): ClaudeSettingsJson {
  const base: ClaudeSettingsJson = existing ? { ...existing } : {};
  const prevHooks =
    base.hooks && typeof base.hooks === 'object' && !Array.isArray(base.hooks)
      ? { ...(base.hooks as Record<string, unknown>) }
      : {};

  const groups = buildStarGateHookGroups(homeAbs);
  const nextHooks: Record<string, unknown> = { ...prevHooks };

  for (const event of STARGATE_HOOK_EVENTS) {
    const stripped = stripStarGateHookGroups(prevHooks[event]);
    nextHooks[event] = [...stripped, ...groups[event]];
  }

  base.hooks = nextHooks;
  return base;
}

export function readClaudeSettingsJson(
  filePath: string,
  deps: ClaudeHooksSetupDeps = {},
): ClaudeSettingsJson | null {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const readFileSync = deps.readFileSync ?? fs.readFileSync;
  if (!existsSync(filePath)) return null;
  const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  if (!raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as ClaudeSettingsJson;
  } catch {
    throw new ClaudeHooksSetupError(
      `Unreadable Claude settings JSON at ${filePath}. Fix or remove it, then re-run setup --hooks.`,
    );
  }
}

export function writeClaudeSettingsJson(
  filePath: string,
  doc: ClaudeSettingsJson,
  deps: ClaudeHooksSetupDeps = {},
): void {
  const mkdirSync = deps.mkdirSync ?? fs.mkdirSync;
  const writeFileSync = deps.writeFileSync ?? fs.writeFileSync;
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

/**
 * Resolve StarGate checkout root for hook script paths.
 * Prefer explicit home → STARGATE_SDD_HOME → local package root.
 */
export function resolveHooksPackageHome(opts: {
  explicitHome?: string;
  env?: NodeJS.ProcessEnv;
  resolveLocalPackageRoot?: () => string | undefined;
}): string {
  const explicit = opts.explicitHome?.trim();
  if (explicit) return path.resolve(explicit);

  const envHome = (opts.env ?? process.env).STARGATE_SDD_HOME?.trim();
  if (envHome) return path.resolve(envHome);

  const local = opts.resolveLocalPackageRoot?.();
  if (local) return path.resolve(local);

  throw new ClaudeHooksSetupError(
    'Cannot resolve StarGate home for hooks. Pass --source <checkout>, set STARGATE_SDD_HOME, or run from a built stargate-sdd checkout.',
  );
}

export function assertHooksScriptsPresent(
  homeAbs: string,
  deps: ClaudeHooksSetupDeps = {},
): void {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const root = path.resolve(homeAbs);
  for (const name of ['session-start.mjs', 'cwd-coach.mjs', 'post-tool-telemetry.mjs', 'lib.mjs']) {
    const p = path.join(root, 'adapters', 'claude-code', 'scripts', name);
    if (!existsSync(p)) {
      throw new ClaudeHooksSetupError(
        `Missing hook script at ${p.replace(/\\/g, '/')}. Build/checkout StarGate-SDD and re-run setup --hooks.`,
      );
    }
  }
}

/**
 * Merge StarGate lifecycle hooks into user ~/.claude/settings.json.
 * Returns the written file path.
 */
export function installClaudeCodeHooks(opts: {
  packageHome: string;
  settingsPath?: string;
  deps?: ClaudeHooksSetupDeps;
}): string {
  const deps = opts.deps ?? {};
  const log = deps.log ?? console.log;
  const settingsPath =
    opts.settingsPath ?? userClaudeSettingsPath(deps.homedir ?? (() => os.homedir()));

  assertHooksScriptsPresent(opts.packageHome, deps);
  const existing = readClaudeSettingsJson(settingsPath, deps);
  const merged = mergeStarGateHooksIntoSettings(existing, opts.packageHome);
  writeClaudeSettingsJson(settingsPath, merged, deps);
  log(`Wrote Claude Code hooks (user settings): ${settingsPath.replace(/\\/g, '/')}`);
  return settingsPath;
}
