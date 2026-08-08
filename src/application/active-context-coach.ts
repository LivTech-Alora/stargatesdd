import fs from 'node:fs';
import path from 'node:path';
import {
  readActiveContext,
  resolveActiveContextPath,
  type ActiveContext,
} from '../domain/active-context.js';

export type EpicCoachIo = {
  existsSync: (p: string) => boolean;
  readFileSync: (p: string) => string;
};

const defaultIo: EpicCoachIo = {
  existsSync: (p) => fs.existsSync(p),
  readFileSync: (p) => fs.readFileSync(p, 'utf8'),
};

export type EpicWorkspaceGuess = {
  epicRoot: string;
  primaryRoot: string;
  extraRoots: string[];
  codeProfile?: string;
  source: string;
};

export type ActiveContextCoachResult = {
  /** cwd looks like an Alora epic/ticket workspace. */
  detected: boolean;
  cwd: string;
  guess?: EpicWorkspaceGuess;
  /** Suggested CLI line for the operator / systemMessage. */
  suggestedCommand?: string;
  /** Active context already matches this epic+primary (case-insensitive). */
  alreadyActive: boolean;
  activeContext?: ActiveContext | null;
  systemMessage?: string;
};

/**
 * Detect Alora-style epic/ticket folder and suggest `stargate-sdd use` (ADR-0046 O2).
 * Looks for `.claude/repos.json` (preferred) or folder name `ALORAMVC-*`.
 */
export function coachActiveContext(
  cwd: string,
  opts: {
    activeContextPath?: string;
    io?: EpicCoachIo;
    env?: NodeJS.ProcessEnv;
  } = {},
): ActiveContextCoachResult {
  const io = opts.io ?? defaultIo;
  const abs = path.resolve(cwd);
  const activePath = opts.activeContextPath ?? resolveActiveContextPath(opts.env);
  const active = readActiveContext(activePath, {
    readFile: (p) => io.readFileSync(p),
    writeFile: () => {},
    mkdir: () => {},
    exists: (p) => io.existsSync(p),
  });

  const guess = detectEpicWorkspace(abs, io);
  if (!guess) {
    return {
      detected: false,
      cwd: abs,
      alreadyActive: false,
      activeContext: active,
    };
  }

  const alreadyActive =
    !!active &&
    samePath(active.epicRoot, guess.epicRoot) &&
    samePath(active.primaryRoot, guess.primaryRoot);

  const suggestedCommand = buildUseCommand(guess);
  const systemMessage = alreadyActive
    ? `StarGate active-context already matches epic ${path.basename(guess.epicRoot)}.`
    : `StarGate: cwd looks like epic ${path.basename(guess.epicRoot)}. Activate with:\n${suggestedCommand}\n(Or set STARGATE_HOOKS_AUTO_USE=1 for opt-in auto-write.)`;

  return {
    detected: true,
    cwd: abs,
    guess,
    suggestedCommand,
    alreadyActive,
    activeContext: active,
    systemMessage,
  };
}

export function detectEpicWorkspace(
  cwd: string,
  io: EpicCoachIo = defaultIo,
): EpicWorkspaceGuess | null {
  const abs = path.resolve(cwd);
  const reposPath = path.join(abs, '.claude', 'repos.json');
  if (io.existsSync(reposPath)) {
    try {
      const raw = JSON.parse(io.readFileSync(reposPath)) as {
        repos?: Array<{ role?: string; epicRole?: string; path?: string }>;
      };
      const repos = Array.isArray(raw.repos) ? raw.repos : [];
      const code = repos.find(
        (r) => r.epicRole === 'code' || r.role === 'code' || r.role === 'alora-plus',
      );
      if (!code?.path) return null;
      const primaryRoot = path.resolve(abs, code.path);
      const extras = repos
        .filter((r) => {
          const role = r.epicRole ?? r.role;
          return (
            role === 'database' ||
            role === 'ui' ||
            role === 'aloradatabase' ||
            role === 'alora-plus-ui'
          );
        })
        .map((r) => path.resolve(abs, r.path ?? ''))
        .filter((p) => p && !samePath(p, primaryRoot));

      let codeProfile: string | undefined;
      const configPath = path.join(abs, '.claude', 'config.json');
      if (io.existsSync(configPath)) {
        try {
          const cfg = JSON.parse(io.readFileSync(configPath)) as {
            codeProfile?: string;
            stargate?: { codeProfile?: string };
          };
          codeProfile = cfg.codeProfile ?? cfg.stargate?.codeProfile ?? 'alora';
        } catch {
          codeProfile = 'alora';
        }
      } else {
        codeProfile = 'alora';
      }

      return {
        epicRoot: abs,
        primaryRoot,
        extraRoots: extras,
        codeProfile,
        source: 'hook-coach-repos',
      };
    } catch {
      return null;
    }
  }

  // Soft signal: ticket folder name only — cannot invent primary without repos.json.
  if (/ALORAMVC-\d+/i.test(path.basename(abs))) {
    return null;
  }
  return null;
}

function buildUseCommand(guess: EpicWorkspaceGuess): string {
  const parts = [
    'stargate-sdd use',
    `--epic "${guess.epicRoot}"`,
    `--primary "${guess.primaryRoot}"`,
  ];
  if (guess.extraRoots.length) {
    parts.push(`--extra-roots "${guess.extraRoots.join(',')}"`);
  }
  if (guess.codeProfile) {
    parts.push(`--code-profile ${guess.codeProfile}`);
  }
  parts.push('--source hook-coach');
  return parts.join(' ');
}

function samePath(a: string, b: string): boolean {
  return path.resolve(a).replace(/\\/g, '/').toLowerCase() === path.resolve(b).replace(/\\/g, '/').toLowerCase();
}
