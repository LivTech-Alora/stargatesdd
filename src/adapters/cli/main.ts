#!/usr/bin/env node
import { loadConfig } from '../../domain/config.js';
import { locationHome, resolveRootsFromLocation } from '../../domain/index-unit.js';
import { loadRepoRegistry, repoRegistryPath } from '../../domain/repo-registry.js';
import { statusRootsFromResolution } from '../mcp/resolve-tool-roots.js';
import { createStarGateContext } from '../../infrastructure/composition.js';
import { clampIndexConcurrency } from '../../infrastructure/indexing/concurrency.js';
import { createIndexProgressUi } from '../../infrastructure/indexing/progress-log.js';
import { startMcpServer } from '../mcp/server.js';
import { runContractCommand } from './contract.js';
import { runDoctor } from './doctor.js';
import { InitError, runInit } from './init.js';
import { ReposError, runRepos } from './repos.js';
import { runReportCompare } from './report-compare.js';
import { runReportSearch } from './report-search.js';
import { ReportHookError, runReportHook } from './report-hook.js';
import { CliListError, runCliList } from './list.js';
import { CliSearchError, runCliSearch } from './search.js';
import { ExcludeError, runExclude } from './exclude.js';
import { PluginsCliError, runPlugins } from './plugins.js';
import { BaseCliError, runBase } from './base.js';
import { runSetup, SetupError } from './setup.js';
import { runUninstall, UninstallError } from './uninstall.js';
import { runTools } from './tools.js';
import { buildLeanBriefing } from '../../application/lean-briefing.js';

const [, , cmd, ...rest] = process.argv;

async function main(): Promise<void> {
  // Default / explicit: stdio MCP server (user-level client entry, ADR-0057).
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

  if (cmd === 'repos') {
    try {
      await runRepos(rest);
    } catch (e) {
      if (e instanceof ReposError) {
        if (e.message) console.error(e.message);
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

  if (cmd === 'uninstall') {
    try {
      runUninstall(rest);
    } catch (e) {
      if (e instanceof UninstallError) {
        console.error(e.message);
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

  if (cmd === 'version' || cmd === 'settings-schema' || (cmd === 'doctor' && rest.includes('--json'))) {
    process.exit(runContractCommand(cmd, rest));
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

  if (cmd === 'plugins') {
    try {
      runPlugins(rest);
    } catch (e) {
      if (e instanceof PluginsCliError) {
        console.error(e.message);
        process.exit(1);
      }
      throw e;
    }
    return;
  }

  if (cmd === 'base') {
    try {
      await runBase(rest);
    } catch (e) {
      if (e instanceof BaseCliError) {
        console.error(e.message);
        process.exit(1);
      }
      throw e;
    }
    return;
  }

  const config = loadConfig();
  const ctx = createStarGateContext(config);
  // ADR-0057: discovery.json walked up from cwd → git toplevel → cwd.
  // The user repo list is read only when those tiers are empty.
  const resolution = resolveRootsFromLocation({
    cwd: process.cwd(),
    loadRepoRegistryPaths: () => loadRepoRegistry(repoRegistryPath()).map((entry) => entry.path),
  });
  const unitPaths = resolution.units.map((u) => u.path);
  const ws = unitPaths[0] ?? process.cwd();
  const extraRoots = unitPaths.slice(1);
  const skipNestedGit =
    Boolean(resolution.discoveryResolved) || resolution.resolutionTier === 'repo_registry';
  const roots = statusRootsFromResolution(resolution);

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
      const status = await ctx.status.execute(ws, extraRoots, { skipNestedGit, roots });
      if (brief) {
        let doctorOk: boolean | null = null;
        try {
          doctorOk = runDoctor({ log: () => {} }).ok;
        } catch {
          doctorOk = null;
        }
        process.stdout.write(buildLeanBriefing({ status, doctorOk }));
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
        if (!policyArg || !['off', 'ask', 'missing-text', 'missing-code'].includes(policyArg)) {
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
          await runReportSearch(rest.slice(1), ctx, locationHome());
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
      console.log(`Usage: stargate-sdd [mcp|setup|init|repos|uninstall|exclude|doctor|plugins|base|tools|discover|index|search|status|list|workspace|report] …
  mcp (default)  Start the stdio MCP server. Roots come from location (ADR-0057):
                   discovery.json walked up from the first MCP root / cwd → MCP roots →
                   tool args → git repo of the cwd → ~/.stargate-sdd/repos.json
                   when those are empty (does not replace discovery.json).
  setup          One install per machine (ADR-0057): copies the app to ~/.stargate/app,
                   registers user-level MCP for Claude Code / VS Code / Cursor (no env),
                   Claude Code hooks, user auto-index policy, removes legacy project entries.
                   Without --yes: redirects to Alora MrFusion when it is running, else
                   asks in the terminal (clients, hooks, auto-index policy, repos.json).
                   npx github:LivTech-Alora/stargatesdd setup
                   --yes  (apply defaults)   --config <json|file>   --terminal  (ask here)
                   --no-open  (print the MrFusion URL)   --link  (current → this checkout)
  init           Per repo / epic artifacts with --yes (no MCP config):
                   discovery.json with relative paths when there are companions,
                   text-exclude seeds, workspace auto-index policy, index-now.
                   Interactive (TTY, no --yes): redirects to Alora MrFusion when it is
                   running, else falls back to \`repos\` below (no --workspace).
                   --yes stays non-interactive and does not redirect.
                   --yes  --target <dir>  --workspace <file.code-workspace>
                   --extra-roots <csv>  --include-workspace-dir
                   --auto-index off|ask|missing-text
                   --seed-defaults|--no-seed-defaults  --force-defaults  --no-gitignore-exclude
                   --template <id>|--no-template  (plugin product template, e.g. alora)
                   --include-db|--no-db  --index-now|--no-index-now
                   --enable-optional <csv>  --connect-repo <path>  [--connect-label <name>]
  repos          Machine registry of clones to index (~/.stargate-sdd/repos.json).
                   Absolute paths. Not discovery.json. No MCP config. No mounts.json.
                   (no args, TTY) redirects to Alora MrFusion when it is running, else
                   prints this usage and the registry file path. No page of its own.
                   Does not replace discovery.json or folders the client has open.
                   list
                   add --kind <kind> --path <path>   (repeat the pair; same kind allowed)
                   remove --path <path>             (repeatable; registry row only)
                   kinds: alora-plus, aloradatabase, alora-plus-ui, other-code, plain-text
  uninstall      Remove the user install: client entries, hooks, legacy project entries,
                   ~/.stargate  --yes (required)  --user-config  --indexes (cwd roots)
  exclude        Manage per-repo text-exclude.json (list|add|remove) — not builtins
                   list [--repo <path>]
                   add <prefix> [--repo <path>]
                   remove <prefix> [--repo <path>]
  doctor         Check Node, user install, better-sqlite3, MCP registrations, legacy
                   project entries, plugins, and how roots resolve in the cwd
  plugins        Optional domain plugins (ADR-0058), stored in ~/.stargate/plugins.json
                   list | enable <id> | disable <id>   (STARGATE_PLUGINS overrides; none = off)
  base           Release-base index cache (ADR-0063), ~/.stargate/base-index/<repo>/<sha>/
                   build <repoPath> --sha <sha> [--repo-name <name>]  (repoPath must be indexed)
                   list <repoName>  |  remove <repoName> <sha>
                   A fresh clone's first \`index\` seeds from a usable base automatically
                   when its merge base matches a cached SHA; \`index --full\` never seeds.
  tools          List operator-facing MCP tools (+ descriptions)
                   --all  include unlisted/deferred  --json  machine-readable
  discover       List repository candidates
  index [path]   Index workspace or one repo (--full = all files; --repair-targets = edge target backfill;
                   --resume = interrupted jobs only; --specialistIds code,text,db = opt-in list, ADR-0035)
                   --concurrency N = cross-root pool (default 1, max 3; ADR-0050)
                   Progress / heartbeat on stderr (TTY spinner when concurrency=1).
  search         Lexical smoke search (JSON) — --query|--specialist|--repo|--limit|--mode
  status         Index status + chosen roots (--brief = ≤500 char Claude SessionStart text)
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
