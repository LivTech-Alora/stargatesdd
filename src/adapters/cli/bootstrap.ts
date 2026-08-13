import fs from 'node:fs';
import path from 'node:path';
import { resolveCodeWorkspaceFolders } from '../../domain/code-workspace.js';
import { formatExtraRootsCsv, parseExtraRootsEnv } from '../../domain/extra-roots-env.js';
import {
  MCP_SERVER_KEY,
  normalizeWorkspaceRootEnv,
  readMcpJson,
  resolveMcpConfigWriteRoots,
  resolveWorkspaceMcpWriteRoot,
  writeProjectMcpConfig,
  type InitDeps,
  type McpServerEntry,
} from './init.js';
import { projectMcpConfigPath, serversBagKey, type McpClientId } from './mcp-clients.js';
import { runSetup, SetupError, type SetupDeps } from './setup.js';

const ALORA_PLUS_BASENAME = 'alora-plus';
const BOOTSTRAP_CLIENTS = 'vscode,claude-code';

export class BootstrapError extends Error {
  constructor(
    message: string,
    readonly exitCode: number = 1,
  ) {
    super(message);
    this.name = 'BootstrapError';
  }
}

export type BootstrapArgs = {
  workspaceFile: string;
  /** Explicit override; otherwise first workspace folder basename `alora-plus`. */
  target?: string;
  source?: string;
  local?: boolean;
  npx?: boolean;
  /** Pass-through companion CSV (optional; otherwise workspace folders). */
  extraRoots?: string[];
  includeWorkspaceDir?: boolean;
  noWorkspaceMcp?: boolean;
  alsoTargetMcp?: boolean;
  codeProfile?: string;
  seedDefaults?: boolean;
  forceDefaults?: boolean;
  /** Default ON via setup; set false for `--no-gitignore-exclude`. */
  gitignoreExclude?: boolean;
  /** ADR-0048: force Alora product template on/off. */
  aloraTemplate?: boolean;
  includeDb?: boolean;
  indexNow?: boolean;
  mounts?: boolean;
  classicSticky?: boolean;
  enableOptional?: string[];
  connectRepo?: string;
  connectLabel?: string;
  watchEnabled?: boolean;
  /** Pass-through: purge duplicate stargate-sdd MCP outside keep set. */
  purgeDuplicateMcp?: boolean;
  /** Pass-through: opt-in Claude Code hooks (ADR-0051). Off unless `--hooks`. */
  hooks?: boolean;
};

export type BootstrapDeps = SetupDeps &
  InitDeps & {
    runSetupFn?: typeof runSetup;
    existsSync?: (p: string) => boolean;
    readFileSync?: (p: string, encoding: BufferEncoding) => string;
  };

export type BootstrapVerifyIssue = {
  severity: 'error' | 'warn';
  message: string;
};

export type BootstrapVerifyResult = {
  ok: boolean;
  issues: BootstrapVerifyIssue[];
  repaired: string[];
};

/**
 * Parse `stargate-sdd bootstrap` flags (everything after `bootstrap`).
 * Requires `--workspace <file.code-workspace>`.
 */
export function parseBootstrapArgs(argv: string[], cwd: string = process.cwd()): BootstrapArgs {
  let workspaceFile: string | undefined;
  let target: string | undefined;
  let source: string | undefined;
  let local = false;
  let npx = false;
  let extraRoots: string[] | undefined;
  let includeWorkspaceDir = false;
  let noWorkspaceMcp = false;
  let alsoTargetMcp = false;
  let codeProfile: string | undefined;
  let seedDefaults: boolean | undefined;
  let forceDefaults = false;
  let gitignoreExclude: boolean | undefined;
  let aloraTemplate: boolean | undefined;
  let includeDb: boolean | undefined;
  let indexNow: boolean | undefined;
  let mounts: boolean | undefined;
  let classicSticky = false;
  let enableOptional: string[] | undefined;
  let connectRepo: string | undefined;
  let connectLabel: string | undefined;
  let watchEnabled: boolean | undefined;
  let purgeDuplicateMcp: boolean | undefined;
  let hooks: boolean | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--workspace') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new BootstrapError('Missing path after --workspace (expected a .code-workspace file).');
      }
      workspaceFile = value;
      continue;
    }
    if (arg === '--target' || arg === '--cwd') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new BootstrapError(`Missing path after ${arg}.`);
      }
      target = value;
      continue;
    }
    if (arg === '--source') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new BootstrapError('Missing path after --source.');
      }
      source = value;
      continue;
    }
    if (arg === '--extra-roots') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new BootstrapError('Missing value after --extra-roots (CSV of absolute paths).');
      }
      extraRoots = parseExtraRootsEnv(value);
      continue;
    }
    if (arg === '--code-profile') {
      const value = argv[++i];
      if (value === undefined || value.startsWith('-')) {
        throw new BootstrapError('Missing value after --code-profile (e.g. alora).');
      }
      codeProfile = value;
      continue;
    }
    if (arg === '--local') {
      local = true;
      continue;
    }
    if (arg === '--npx') {
      npx = true;
      continue;
    }
    if (arg === '--include-workspace-dir') {
      includeWorkspaceDir = true;
      continue;
    }
    if (arg === '--no-workspace-mcp') {
      noWorkspaceMcp = true;
      continue;
    }
    if (arg === '--also-target-mcp') {
      alsoTargetMcp = true;
      continue;
    }
    if (arg === '--seed-defaults') {
      seedDefaults = true;
      continue;
    }
    if (arg === '--no-seed-defaults') {
      seedDefaults = false;
      continue;
    }
    if (arg === '--force-defaults') {
      forceDefaults = true;
      continue;
    }
    if (arg === '--no-gitignore-exclude') {
      gitignoreExclude = false;
      continue;
    }
    if (arg === '--alora-template') {
      aloraTemplate = true;
      continue;
    }
    if (arg === '--no-alora-template') {
      aloraTemplate = false;
      continue;
    }
    if (arg === '--include-db') {
      includeDb = true;
      continue;
    }
    if (arg === '--no-db') {
      includeDb = false;
      continue;
    }
    if (arg === '--index-now') {
      indexNow = true;
      continue;
    }
    if (arg === '--no-index-now') {
      indexNow = false;
      continue;
    }
    if (arg === '--mounts') {
      mounts = true;
      continue;
    }
    if (arg === '--no-mounts') {
      mounts = false;
      continue;
    }
    if (arg === '--classic-sticky') {
      classicSticky = true;
      continue;
    }
    if (arg === '--no-watch') {
      watchEnabled = false;
      continue;
    }
    if (arg === '--purge-duplicate-mcp') {
      purgeDuplicateMcp = true;
      continue;
    }
    if (arg === '--no-purge-duplicate-mcp') {
      purgeDuplicateMcp = false;
      continue;
    }
    if (arg === '--hooks') {
      hooks = true;
      continue;
    }
    if (arg === '--no-hooks') {
      hooks = false;
      continue;
    }
    if (arg === '--enable-optional') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new BootstrapError('Missing value after --enable-optional.');
      }
      enableOptional = value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      continue;
    }
    if (arg === '--connect-repo') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new BootstrapError('Missing path after --connect-repo.');
      }
      connectRepo = value;
      continue;
    }
    if (arg === '--connect-label') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new BootstrapError('Missing value after --connect-label.');
      }
      connectLabel = value;
      continue;
    }
    // Absorbed into bootstrap defaults; accept for muscle-memory / copy-paste.
    if (
      arg === '--yes' ||
      arg === '-y' ||
      arg === '--force' ||
      arg === '--quick'
    ) {
      continue;
    }
    if (arg === '--clients') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new BootstrapError('Missing value after --clients.');
      }
      // Fixed to vscode,claude-code for the Alora happy path.
      continue;
    }
    if (arg.startsWith('-')) {
      throw new BootstrapError(`Unknown bootstrap flag: ${arg}`);
    }
    throw new BootstrapError(`Unexpected argument: ${arg}`);
  }

  if (!workspaceFile) {
    throw new BootstrapError(
      'bootstrap requires --workspace <path-to-ALORAMVC-*.code-workspace>. ' +
        'Example: npm run cli -- bootstrap --workspace C:\\Repo\\workspaces\\ALORAMVC-123\\ALORAMVC-123.code-workspace',
    );
  }
  if (local && npx) {
    throw new BootstrapError('Use either --local or --npx, not both.');
  }
  if (npx && source) {
    throw new BootstrapError('Use either --source or --npx, not both.');
  }
  if (noWorkspaceMcp && alsoTargetMcp) {
    throw new BootstrapError('Use either --no-workspace-mcp or --also-target-mcp, not both.');
  }

  return {
    workspaceFile: path.resolve(cwd, workspaceFile),
    target: target ? path.resolve(cwd, target) : undefined,
    source: source ? path.resolve(cwd, source) : undefined,
    local: local || undefined,
    npx: npx || undefined,
    extraRoots,
    includeWorkspaceDir: includeWorkspaceDir || undefined,
    noWorkspaceMcp: noWorkspaceMcp || undefined,
    alsoTargetMcp: alsoTargetMcp || undefined,
    codeProfile,
    seedDefaults,
    forceDefaults: forceDefaults || undefined,
    gitignoreExclude,
    aloraTemplate,
    includeDb,
    indexNow,
    mounts,
    classicSticky: classicSticky || undefined,
    enableOptional,
    connectRepo: connectRepo ? path.resolve(cwd, connectRepo) : undefined,
    connectLabel,
    watchEnabled,
    purgeDuplicateMcp,
    hooks,
  };
}

function sameRoot(a: string, b: string): boolean {
  const left = path.resolve(a).replace(/\\/g, '/').toLowerCase();
  const right = path.resolve(b).replace(/\\/g, '/').toLowerCase();
  return left === right;
}

/**
 * First workspace folder whose basename is `alora-plus` (case-insensitive).
 */
export function inferAloraPlusTarget(workspaceFile: string): string {
  const abs = path.resolve(workspaceFile);
  if (!fs.existsSync(abs)) {
    throw new BootstrapError(`Workspace file not found: ${abs}`);
  }
  if (!abs.toLowerCase().endsWith('.code-workspace')) {
    throw new BootstrapError(
      `Expected a .code-workspace file, got: ${abs}. Pass the ticket .code-workspace path, not a folder.`,
    );
  }
  let folders: string[];
  try {
    folders = resolveCodeWorkspaceFolders(abs);
  } catch (e) {
    throw new BootstrapError(e instanceof Error ? e.message : String(e));
  }
  const match = folders.find(
    (folder) => path.basename(folder).toLowerCase() === ALORA_PLUS_BASENAME,
  );
  if (!match) {
    const listed = folders.map((f) => `  - ${f}`).join('\n');
    throw new BootstrapError(
      `No workspace folder basename "${ALORA_PLUS_BASENAME}" in ${abs}.\n` +
        `Bootstrap needs alora-plus as the primary --target (STARGATE_WORKSPACE_ROOT).\n` +
        `Folders found:\n${listed}\n` +
        `Fix the .code-workspace folders, or pass --target <path-to-alora-plus> explicitly.`,
    );
  }
  return path.resolve(match);
}

/** Build the forced setup argv that bootstrap always applies. */
export function buildSetupArgvFromBootstrap(args: BootstrapArgs, target: string): string[] {
  const argv = [
    '--yes',
    '--quick',
    '--force',
    '--clients',
    BOOTSTRAP_CLIENTS,
    '--target',
    target,
    '--workspace',
    args.workspaceFile,
  ];
  if (args.source) {
    argv.push('--source', args.source);
  }
  if (args.local) {
    argv.push('--local');
  }
  if (args.npx) {
    argv.push('--npx');
  }
  if (args.extraRoots && args.extraRoots.length > 0) {
    argv.push('--extra-roots', formatExtraRootsCsv(args.extraRoots));
  }
  if (args.includeWorkspaceDir) {
    argv.push('--include-workspace-dir');
  }
  if (args.noWorkspaceMcp) {
    argv.push('--no-workspace-mcp');
  }
  if (args.alsoTargetMcp) {
    argv.push('--also-target-mcp');
  }
  if (args.codeProfile) {
    argv.push('--code-profile', args.codeProfile);
  }
  if (args.seedDefaults === true) {
    argv.push('--seed-defaults');
  } else if (args.seedDefaults === false) {
    argv.push('--no-seed-defaults');
  }
  if (args.forceDefaults) {
    argv.push('--force-defaults');
  }
  if (args.gitignoreExclude === false) {
    argv.push('--no-gitignore-exclude');
  }
  if (args.aloraTemplate === true) {
    argv.push('--alora-template');
  } else if (args.aloraTemplate === false) {
    argv.push('--no-alora-template');
  }
  if (args.includeDb === true) {
    argv.push('--include-db');
  } else if (args.includeDb === false) {
    argv.push('--no-db');
  }
  if (args.indexNow === true) {
    argv.push('--index-now');
  } else if (args.indexNow === false) {
    argv.push('--no-index-now');
  }
  if (args.mounts === true) {
    argv.push('--mounts');
  } else if (args.mounts === false) {
    argv.push('--no-mounts');
  }
  if (args.classicSticky) {
    argv.push('--classic-sticky');
  }
  if (args.enableOptional && args.enableOptional.length > 0) {
    argv.push('--enable-optional', args.enableOptional.join(','));
  }
  if (args.connectRepo) {
    argv.push('--connect-repo', args.connectRepo);
  }
  if (args.connectLabel) {
    argv.push('--connect-label', args.connectLabel);
  }
  if (args.watchEnabled === false) {
    argv.push('--no-watch');
  }
  if (args.purgeDuplicateMcp === true) {
    argv.push('--purge-duplicate-mcp');
  } else if (args.purgeDuplicateMcp === false) {
    argv.push('--no-purge-duplicate-mcp');
  }
  if (args.hooks === true) {
    argv.push('--hooks');
  } else if (args.hooks === false) {
    argv.push('--no-hooks');
  }
  return argv;
}

function readServerEntry(
  configRoot: string,
  client: McpClientId,
  deps: BootstrapDeps,
): McpServerEntry | undefined {
  const filePath = projectMcpConfigPath(configRoot, client);
  const doc = readMcpJson(filePath, deps);
  if (!doc) return undefined;
  const mapKey = serversBagKey(client);
  const map = doc[mapKey];
  if (!map || typeof map !== 'object' || Array.isArray(map)) return undefined;
  const raw = (map as Record<string, unknown>)[MCP_SERVER_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const entry = raw as McpServerEntry;
  if (typeof entry.command !== 'string' || !Array.isArray(entry.args)) return undefined;
  return entry;
}

function hasServerEntry(configRoot: string, client: McpClientId, deps: BootstrapDeps): boolean {
  return readServerEntry(configRoot, client, deps) !== undefined;
}

function assertEnv(
  entry: McpServerEntry | undefined,
  label: string,
  target: string,
  workspaceDir: string | undefined,
  issues: BootstrapVerifyIssue[],
): void {
  if (!entry?.env) {
    issues.push({
      severity: 'error',
      message: `${label}: missing stargate-sdd env block`,
    });
    return;
  }
  const env = entry.env;
  const expectedRoot = normalizeWorkspaceRootEnv(target);
  const actualRoot = env.STARGATE_WORKSPACE_ROOT;
  if (!actualRoot) {
    issues.push({
      severity: 'error',
      message: `${label}: STARGATE_WORKSPACE_ROOT is missing (must be alora-plus / --target, not the ticket folder)`,
    });
  } else if (!sameRoot(actualRoot, expectedRoot)) {
    issues.push({
      severity: 'error',
      message:
        `${label}: STARGATE_WORKSPACE_ROOT is "${actualRoot}" but expected "${expectedRoot}" ` +
        `(IDE workspace folder ≠ StarGate target)`,
    });
  }

  const profile = env.STARGATE_CODE_PROFILE;
  if (!profile || profile.trim().toLowerCase() !== 'alora') {
    issues.push({
      severity: 'error',
      message: `${label}: STARGATE_CODE_PROFILE must be "alora" for alora-plus (got ${profile ?? '(missing)'})`,
    });
  }

  if (workspaceDir && env.STARGATE_EXTRA_ROOTS) {
    const extras = parseExtraRootsEnv(env.STARGATE_EXTRA_ROOTS);
    const ticketHit = extras.find((root) => sameRoot(root, workspaceDir));
    if (ticketHit) {
      issues.push({
        severity: 'error',
        message:
          `${label}: STARGATE_EXTRA_ROOTS includes the ticket/workspace folder (${ticketHit}). ` +
          `Ticket "." is IDE-only — re-run bootstrap without --include-workspace-dir.`,
      });
    }
  }
}

/**
 * Post-write checks for the Alora bootstrap contract.
 * Creates missing `.mcp.json` (Claude Code) when VS Code config already has the entry.
 */
export function verifyBootstrap(
  opts: {
    target: string;
    workspaceFile: string;
    noWorkspaceMcp?: boolean;
    alsoTargetMcp?: boolean;
    source?: string;
    local?: boolean;
    npx?: boolean;
  },
  deps: BootstrapDeps = {},
): BootstrapVerifyResult {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const issues: BootstrapVerifyIssue[] = [];
  const repaired: string[] = [];
  const target = path.resolve(opts.target);
  const workspaceDir = resolveWorkspaceMcpWriteRoot({
    workspaceFile: opts.workspaceFile,
    target,
    noWorkspaceMcp: opts.noWorkspaceMcp,
  });
  // Workspace mode: ticket folder is the primary MCP home (target only with
  // --no-workspace-mcp or --also-target-mcp).
  const roots = resolveMcpConfigWriteRoots({
    workspaceFile: opts.workspaceFile,
    target,
    noWorkspaceMcp: opts.noWorkspaceMcp,
    alsoTargetMcp: opts.alsoTargetMcp,
  });

  // Wrong filename: `mcp.json` (no leading dot) — Claude Code ignores it.
  for (const root of roots) {
    const wrong = path.join(root, 'mcp.json');
    if (existsSync(wrong)) {
      issues.push({
        severity: 'error',
        message:
          `Wrong MCP file: ${wrong} (no leading dot). Claude Code reads ".mcp.json" only — ` +
          `rename/delete mcp.json and keep ${path.join(root, '.mcp.json')}.`,
      });
    }
  }

  for (const root of roots) {
    const vscodePath = projectMcpConfigPath(root, 'vscode');
    const claudePath = projectMcpConfigPath(root, 'claude-code');
    const label = workspaceDir && sameRoot(root, workspaceDir) ? 'workspace folder' : 'target';

    if (!hasServerEntry(root, 'vscode', deps)) {
      issues.push({
        severity: 'error',
        message: `Missing ${vscodePath} → servers.${MCP_SERVER_KEY}`,
      });
    }

    if (!hasServerEntry(root, 'claude-code', deps)) {
      // Repair: copy env/entry from VS Code write when present.
      const vscodeEntry = readServerEntry(root, 'vscode', deps);
      if (vscodeEntry) {
        try {
          const written = writeProjectMcpConfig(
            {
              client: 'claude-code',
              target,
              configRoot: root,
              source: opts.source,
              local: opts.local,
              npx: opts.npx,
              force: true,
              workspaceFile: opts.workspaceFile,
              codeProfile: 'alora',
            },
            deps,
          );
          repaired.push(written);
          issues.push({
            severity: 'warn',
            message: `Created missing Claude Code config: ${written}`,
          });
        } catch (e) {
          issues.push({
            severity: 'error',
            message:
              `Missing ${claudePath} → mcpServers.${MCP_SERVER_KEY}` +
              (e instanceof Error ? ` (repair failed: ${e.message})` : ''),
          });
        }
      } else {
        issues.push({
          severity: 'error',
          message: `Missing ${claudePath} → mcpServers.${MCP_SERVER_KEY}`,
        });
      }
    }

    const entry =
      readServerEntry(root, 'claude-code', deps) ?? readServerEntry(root, 'vscode', deps);
    assertEnv(entry, `${label} (${root})`, target, workspaceDir, issues);
  }

  const ok = !issues.some((i) => i.severity === 'error');
  return { ok, issues, repaired };
}

/** Short post-bootstrap operator banner (English). */
export function printBootstrapDoneBanner(
  log: (message: string) => void = console.log,
): void {
  log('');
  log('══════════════════════════════════════════════════════════');
  log('  StarGate bootstrap — Done in 3 steps');
  log('══════════════════════════════════════════════════════════');
  log('  1. Reload Window (VS Code: Developer: Reload Window; trust project MCP).');
  log('  2. Start a NEW chat / agent session (old sessions keep stale MCP tools).');
  log('  3. Verify:');
  log('       npm run cli -- tools');
  log('       Then in chat ask: "list stargate MCP tools" or call stargate_discover.');
  log('');
  log('  Reminder: IDE multi-root workspace ≠ StarGate roots.');
  log('  STARGATE_WORKSPACE_ROOT = alora-plus (target), not the ticket folder.');
  log('  MCP home = ticket folder (dirname of .code-workspace), not alora-plus.');
  log('  Claude Code reads .mcp.json (leading dot), not mcp.json.');
  log('══════════════════════════════════════════════════════════');
}

/**
 * One-command Alora happy path: infer target, force dual-client setup, verify, banner.
 */
export async function runBootstrap(argv: string[], deps: BootstrapDeps = {}): Promise<string[]> {
  const log = deps.log ?? console.log;
  const args = parseBootstrapArgs(argv);
  const target = args.target ?? inferAloraPlusTarget(args.workspaceFile);

  log('StarGate-SDD bootstrap (Alora happy path)');
  log(`  workspace: ${args.workspaceFile}`);
  log(`  target (inferred or --target): ${target}`);
  log(`  clients: ${BOOTSTRAP_CLIENTS}`);
  log('  flags: --yes --quick --force; seed-defaults on; code-profile alora; ticket-only MCP');

  const setupArgv = buildSetupArgvFromBootstrap(args, target);
  const runSetupFn = deps.runSetupFn ?? runSetup;
  let written: string[];
  try {
    written = await runSetupFn(setupArgv, deps);
  } catch (e) {
    if (e instanceof SetupError) {
      throw new BootstrapError(e.message, e.exitCode);
    }
    throw e;
  }

  log('');
  log('Bootstrap verify…');
  const verify = verifyBootstrap(
    {
      target,
      workspaceFile: args.workspaceFile,
      noWorkspaceMcp: args.noWorkspaceMcp,
      alsoTargetMcp: args.alsoTargetMcp,
      source: args.source,
      local: args.local,
      npx: args.npx,
    },
    deps,
  );
  for (const issue of verify.issues) {
    const prefix = issue.severity === 'error' ? 'VERIFY FAIL' : 'VERIFY WARN';
    log(`  ${prefix}: ${issue.message}`);
  }
  if (verify.repaired.length > 0) {
    written.push(...verify.repaired);
  }
  if (!verify.ok) {
    throw new BootstrapError(
      'Bootstrap verify failed. Fix the issues above (wrong mcp.json name, missing ticket MCP, or bad env), then re-run bootstrap.',
    );
  }
  log('  VERIFY OK');

  printBootstrapDoneBanner(log);
  return written;
}
