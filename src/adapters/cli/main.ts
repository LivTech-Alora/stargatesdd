#!/usr/bin/env node
import { loadConfig } from '../../domain/config.js';
import { resolveDiscoverRoots } from '../../domain/index-unit.js';
import { createStarGateContext } from '../../infrastructure/composition.js';
import { clampIndexConcurrency } from '../../infrastructure/indexing/concurrency.js';
import { createIndexProgressUi } from '../../infrastructure/indexing/progress-log.js';
import { startMcpServer } from '../mcp/server.js';
import { runDoctor } from './doctor.js';
import { InitError, runInit } from './init.js';
import { runReportCompare } from './report-compare.js';
import { runReportSearch } from './report-search.js';
import { ReportHookError, runReportHook } from './report-hook.js';
import { CliListError, runCliList } from './list.js';
import { CliSearchError, runCliSearch } from './search.js';
import { runBootstrap, BootstrapError } from './bootstrap.js';
import { ExcludeError, runExclude } from './exclude.js';
import { runSetup, SetupError } from './setup.js';
import { runTools } from './tools.js';
import { runUse, UseError } from './use.js';
import { buildLeanBriefing, LEAN_BRIEFING_MAX_CHARS } from '../../application/lean-briefing.js';
import { coachActiveContext } from '../../application/active-context-coach.js';

const [, , cmd, ...rest] = process.argv;

async function main(): Promise<void> {
  // Default / explicit: stdio MCP server (npx stargate-sdd → MCP for client mcp.json).
  if (!cmd || cmd === 'mcp') {
    await startMcpServer();
    return;
  }

  if (cmd === 'init') {
    try {
      await runInit(rest);
    } catch (e) {
      if (e instanceof InitError) {
        if (e.message) {
          console.error(e.message);
        }
        process.exit(e.exitCode);
      }
      throw e;
    }
    return;
  }

  if (cmd === 'bootstrap') {
    try {
      await runBootstrap(rest);
    } catch (e) {
      if (e instanceof BootstrapError) {
        if (e.message) {
          console.error(e.message);
        }
        process.exit(e.exitCode);
      }
      throw e;
    }
    return;
  }

  if (cmd === 'setup') {
    try {
      await runSetup(rest);
    } catch (e) {
      if (e instanceof SetupError) {
        if (e.message) {
          console.error(e.message);
        }
        process.exit(e.exitCode);
      }
      throw e;
    }
    return;
  }

  if (cmd === 'use' || cmd === 'activate') {
    try {
      runUse(rest);
    } catch (e) {
      if (e instanceof UseError) {
        if (e.message) {
          console.error(e.message);
        }
        process.exit(e.exitCode);
      }
      throw e;
    }
    return;
  }

  if (cmd === 'exclude') {
    try {
      runExclude(rest);
    } catch (e) {
      if (e instanceof ExcludeError) {
        if (e.message) {
          console.error(e.message);
        }
        process.exit(e.exitCode);
      }
      throw e;
    }
    return;
  }

  if (cmd === 'doctor') {
    const report = runDoctor();
    process.exit(report.ok ? 0 : 1);
    return;
  }

  if (cmd === 'tools') {
    runTools(rest);
    return;
  }

  const config = loadConfig();
  const ctx = createStarGateContext(config);
  const discoveryRoots = resolveDiscoverRoots({
    envWorkspaceRoot: config.workspaceRoot,
    envExtraRoots: config.extraRoots,
    cwd: process.cwd(),
  });
  const contractResolved = Boolean(discoveryRoots.discoveryResolved);
  const unitPaths = discoveryRoots.units.map((u) => u.path);
  // Absent contract: keep today's CLI fallback (workspace env ?? cwd + env extras).
  const ws = contractResolved
    ? (unitPaths[0] ?? process.cwd())
    : (config.workspaceRoot ?? process.cwd());
  const extraRoots = contractResolved ? unitPaths.slice(1) : config.extraRoots;
  const skipNestedGit = contractResolved;

  switch (cmd) {
    case 'discover': {
      console.log(
        JSON.stringify(ctx.discover.execute(ws, extraRoots, { skipNestedGit }), null, 2),
      );
      break;
    }
    case 'index': {
      const resume = rest.includes('--resume');
      const full = rest.includes('--full');
      const repairTargets = rest.includes('--repair-targets');
      let specialistIds: string[] | undefined;
      const specialistIdsEq = rest.find((a) => a.startsWith('--specialistIds='));
      if (specialistIdsEq) {
        specialistIds = specialistIdsEq
          .slice('--specialistIds='.length)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        const flagIdx = rest.indexOf('--specialistIds');
        if (flagIdx >= 0 && rest[flagIdx + 1] && !rest[flagIdx + 1]!.startsWith('-')) {
          specialistIds = rest[flagIdx + 1]!
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        }
      }
      let concurrencyRaw: number | undefined;
      const concurrencyEq = rest.find((a) => a.startsWith('--concurrency='));
      if (concurrencyEq) {
        concurrencyRaw = Number(concurrencyEq.slice('--concurrency='.length));
      } else {
        const cIdx = rest.indexOf('--concurrency');
        if (cIdx >= 0 && rest[cIdx + 1] && !rest[cIdx + 1]!.startsWith('-')) {
          concurrencyRaw = Number(rest[cIdx + 1]);
        }
      }
      const concurrency = clampIndexConcurrency(concurrencyRaw);
      const skip = new Set([
        '--resume',
        '--full',
        '--repair-targets',
        '--specialistIds',
        '--concurrency',
        ...(specialistIdsEq ? [specialistIdsEq] : []),
        ...(specialistIds && !specialistIdsEq
          ? [rest[rest.indexOf('--specialistIds') + 1]!]
          : []),
        ...(concurrencyEq ? [concurrencyEq] : []),
        ...(concurrencyRaw != null && !concurrencyEq
          ? [rest[rest.indexOf('--concurrency') + 1]!]
          : []),
      ]);
      const repo = rest.find((a) => !a.startsWith('-') && !skip.has(a));
      // ADR-0050: TTY spinner for single-root; newlines when parallel to avoid `\r` fights.
      const progressUi = createIndexProgressUi({
        overwrite: concurrency === 1 && Boolean(process.stderr.isTTY),
      });
      try {
        const results = resume
          ? await ctx.index.resumeInterrupted(ws, {
              ...(repo ? { repos: [repo] } : {}),
              extraRoots,
              skipNestedGit,
              onProgress: progressUi.onProgress,
              concurrency,
            })
          : await ctx.index.execute(ws, {
              ...(repo ? { repos: [repo] } : {}),
              ...(full ? { full: true } : {}),
              ...(repairTargets ? { repairTargets: true } : {}),
              ...(specialistIds?.length ? { specialistIds } : {}),
              extraRoots,
              skipNestedGit,
              onProgress: progressUi.onProgress,
              concurrency,
            });
        console.log(JSON.stringify(results, null, 2));
      } finally {
        progressUi.stop();
      }
      break;
    }
    case 'search': {
      try {
        await runCliSearch(rest, ctx, ws, extraRoots, { skipNestedGit });
      } catch (e) {
        if (e instanceof CliSearchError) {
          console.error(e.message);
          process.exit(e.exitCode);
        }
        throw e;
      }
      break;
    }
    case 'status': {
      const brief = rest.includes('--brief') || rest.includes('-b');
      const withCoach = rest.includes('--with-coach');
      const status = await ctx.status.execute(ws, extraRoots, { skipNestedGit });
      if (brief) {
        let doctorOk: boolean | null = null;
        try {
          doctorOk = runDoctor({ log: () => {} }).ok;
        } catch {
          doctorOk = null;
        }
        let text = buildLeanBriefing({ status, doctorOk });
        if (withCoach) {
          const coach = coachActiveContext(ws);
          if (coach.detected && !coach.alreadyActive && coach.suggestedCommand) {
            const extra = ` Activate: ${coach.suggestedCommand}`;
            const room = LEAN_BRIEFING_MAX_CHARS - text.length;
            if (room > 40) {
              text = `${text}${extra.slice(0, Math.max(0, room - 1))}`;
            }
          }
          if (text.length > LEAN_BRIEFING_MAX_CHARS) {
            text = `${text.slice(0, LEAN_BRIEFING_MAX_CHARS - 1)}…`;
          }
        }
        process.stdout.write(text);
        process.stdout.write('\n');
      } else {
        console.log(JSON.stringify(status, null, 2));
      }
      break;
    }
    case 'list': {
      try {
        runCliList(rest, ctx, ws, extraRoots, { skipNestedGit });
      } catch (e) {
        if (e instanceof CliListError) {
          console.error(e.message);
          process.exit(e.exitCode);
        }
        throw e;
      }
      break;
    }
    case 'workspace': {
      const sub = rest[0];
      if (sub === 'plan') {
        const target = rest[1] ?? ws;
        try {
          const plan = ctx.workspacePlan.execute(target);
          console.log(JSON.stringify(plan, null, 2));
        } catch (e) {
          console.error(e instanceof Error ? e.message : e);
          process.exit(1);
        }
        break;
      }
      if (sub === 'sync') {
        const yes = rest.includes('--yes') || rest.includes('-y');
        const target =
          rest.find((a) => a !== 'sync' && a !== '--yes' && a !== '-y' && !a.startsWith('-')) ?? ws;
        try {
          const result = await ctx.workspaceSync.execute(target, { yes });
          console.log(JSON.stringify(result, null, 2));
        } catch (e) {
          console.error(e instanceof Error ? e.message : e);
          process.exit(1);
        }
        break;
      }
      if (sub === 'enable') {
        const user = rest.includes('--user');
        const positional = rest.filter(
          (a) => a !== 'enable' && a !== '--user' && !a.startsWith('-'),
        );
        const policyArg = positional[0];
        const target = positional[1] ?? ws;
        if (!policyArg || !['off', 'ask', 'missing-text'].includes(policyArg)) {
          console.error(
            'Usage: stargate-sdd workspace enable <off|ask|missing-text> [--user] [path]',
          );
          process.exit(1);
        }
        try {
          const result = ctx.workspaceEnable.execute(
            policyArg as 'off' | 'ask' | 'missing-text',
            target,
            { user },
          );
          console.log(JSON.stringify(result, null, 2));
        } catch (e) {
          console.error(e instanceof Error ? e.message : e);
          process.exit(1);
        }
        break;
      }
      console.error(
        'Usage: stargate-sdd workspace plan|sync|enable …\n' +
          '  plan  <path-to.code-workspace|dir>\n' +
          '  sync  [--yes] <path-to.code-workspace|dir>\n' +
          '  enable <off|ask|missing-text> [--user] [path]',
      );
      process.exit(1);
      break;
    }
    case 'report': {
      const sub = rest[0];
      if (sub === 'search') {
        try {
          await runReportSearch(rest.slice(1), ctx, ws);
        } catch (e) {
          console.error(e instanceof Error ? e.message : e);
          process.exit(1);
        }
        break;
      }
      if (sub === 'compare') {
        try {
          runReportCompare(rest.slice(1));
        } catch (e) {
          console.error(e instanceof Error ? e.message : e);
          process.exit(1);
        }
        break;
      }
      if (sub === 'hook') {
        try {
          await runReportHook(rest.slice(1));
        } catch (e) {
          if (e instanceof ReportHookError) {
            if (e.message) {
              console.error(e.message);
            }
            process.exit(e.exitCode);
          }
          console.error(e instanceof Error ? e.message : e);
          process.exit(1);
        }
        break;
      }
      console.error(
        'Usage: stargate-sdd report search|compare|hook …\n' +
          '  search   [--format json|md] [--workspace <path>] …\n' +
          '  compare  --before <json> --after <json> [--format json|md]\n' +
          '  hook     [--stdin] [--session-id] [--prompt-id] [--tool] [--ok|--fail] …',
      );
      process.exit(1);
      break;
    }
    default:
      console.log(`Usage: stargate-sdd [mcp|init|bootstrap|setup|use|activate|exclude|doctor|tools|discover|index|search|status|list|workspace|report] …
  mcp (default)  Start the stdio MCP server
  init           Write MCP config (Cursor project .cursor/mcp.json by default)
                   --yes  --force  --global  --client cursor|vscode
                   --source <toolRoot>  --local  --npx
                   --cwd|--target <dir>
                   --extra-roots <csv>  --workspace <file.code-workspace>
                   --code-profile <name>  --include-workspace-dir
                   --no-workspace-mcp  --also-target-mcp
  bootstrap      One-command Alora happy path (infers alora-plus target; vscode+claude-code;
                   --yes --quick --force; seed-defaults; ticket-only MCP; post-verify;
                   Alora product template sticky companions — ADR-0048)
                   --workspace <file.code-workspace>   (required)
                   [--target <alora-plus>]  --source|--local|--npx
                   --extra-roots <csv>  --code-profile <name>
                   --no-seed-defaults  --force-defaults
                   --no-gitignore-exclude
                   --no-workspace-mcp  --also-target-mcp
                   --include-db|--no-db  --index-now|--no-index-now
                   --mounts|--no-mounts  --classic-sticky
                   --enable-optional <csv>  --connect-repo <path>  [--connect-label <name>]
                   --alora-template|--no-alora-template  --no-watch
                   --purge-duplicate-mcp|--no-purge-duplicate-mcp
                   --hooks|--no-hooks  (Claude lifecycle hooks; off unless --hooks)
  setup          Interactive MCP onboarding (VS Code-first; Alora product template when
                   alora-plus detected — ADR-0048 Screens A–I; delegates to init)
                   --yes  --force  --quick  --global
                   --clients detected|all|cursor,vscode,claude-code
                   --auto-index off|ask|missing-text
                   --source <toolRoot>  --local  --npx
                   --cwd|--target <dir>
                   --extra-roots <csv>  --workspace <file.code-workspace>
                   --code-profile <name>  --include-workspace-dir
                   --no-workspace-mcp  --also-target-mcp
                   --seed-defaults|--no-seed-defaults  --force-defaults
                   --no-gitignore-exclude
                   --alora-template|--no-alora-template
                   --include-db|--no-db  --index-now|--no-index-now
                   --mounts|--no-mounts  --classic-sticky
                   --enable-optional <csv>  --connect-repo <path>  [--connect-label <name>]
                   --no-watch
                   --purge-duplicate-mcp|--no-purge-duplicate-mcp
                   --hooks|--no-hooks  (Claude Code lifecycle hooks → ~/.claude/settings.json;
                    interactive default Y when claude-code selected; --yes off unless --hooks)
                   --from-discovery-config  (require discovery.json; error if absent)
                   (default: seed known Alora text-exclude when workspace/extra-roots;
                    merge simple root .gitignore dirs into text-exclude.json;
                    with --workspace writes project MCP into the ticket folder only;
                    template remap never includes epic folder; db opt-in; no silent index;
                    Alora/--workspace setup purges duplicate stargate-sdd MCP by default)
  use|activate   Write/show machine-local active workspace context (ADR-0041)
                   --epic <path> --primary <path> [--extra-roots <csv>]
                   [--code-profile alora] [--source <label>]  |  --show
                   --coach [--cwd <path>] [--auto]  (ADR-0046 epic suggest / opt-in write)
  exclude        Manage per-repo text-exclude.json (list|add|remove) — not builtins
                   list [--repo <path>]
                   add <prefix> [--repo <path>]
                   remove <prefix> [--repo <path>]
  doctor         Check Node version, dist layout, better-sqlite3 load
  tools          List operator-facing MCP tools (+ descriptions)
                   --all  include unlisted/deferred  --json  machine-readable
  discover       List repository candidates
  index [path]   Index workspace or one repo (--full = all files; --repair-targets = edge target backfill;
                   --resume = interrupted jobs only; --specialistIds code,text,db = opt-in list, ADR-0035)
                   --concurrency N = cross-root pool (default 1, max 3; ADR-0050)
                   Progress / heartbeat on stderr (TTY spinner when concurrency=1).
  search         Lexical smoke search (JSON) — --query|--specialist|--repo|--limit|--mode
  status         Index / provider status (--brief = ≤500 char Claude SessionStart text;
                   --with-coach appends activate hint in the same process — ADR-0051)
  list [path]    List indexed content (default: file_state paths)
                   --kind files|artifacts|text  --limit N  --offset N  --prefix <path>  --json
  workspace plan List .code-workspace units + effective auto-index policy (no writes)
  workspace sync Apply policy: index missing lexical text (--yes confirms ask)
                   --yes|-y  <path-to.code-workspace|dir>
  workspace enable Persist auto-index policy (workspace .stargate-sdd.json or --user)
                   <off|ask|missing-text>  [--user]  [path]
  report search  Export retrieval telemetry (json|md)
                   --format json|md  --workspace <path>  --since <iso>
                   --mode <mode>  --specialist code|text|db  --run-label <label>
                   --limit <n>
  report compare Structured before/after dump from two report JSON files
                   --before <path>  --after <path>  --format json|md
  report hook    Record Claude Code PostToolUse correlation (ADR-0046; sanitized)`);
      process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
