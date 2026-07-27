#!/usr/bin/env node
import { loadConfig } from '../../domain/config.js';
import { createStarGateContext } from '../../infrastructure/composition.js';
import { startMcpServer } from '../mcp/server.js';
import { runDoctor } from './doctor.js';
import { InitError, runInit } from './init.js';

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

  if (cmd === 'doctor') {
    const report = runDoctor();
    process.exit(report.ok ? 0 : 1);
    return;
  }

  const config = loadConfig();
  const ctx = createStarGateContext(config);
  const ws = config.workspaceRoot ?? process.cwd();

  switch (cmd) {
    case 'discover': {
      console.log(JSON.stringify(ctx.discover.execute(ws), null, 2));
      break;
    }
    case 'index': {
      const repo = rest[0];
      const results = await ctx.index.execute(ws, repo ? { repos: [repo] } : {});
      console.log(JSON.stringify(results, null, 2));
      break;
    }
    case 'status': {
      console.log(JSON.stringify(await ctx.status.execute(ws), null, 2));
      break;
    }
    default:
      console.log(`Usage: stargate-sdd [mcp|init|doctor|discover|index|status] …
  mcp (default)  Start the stdio MCP server
  init           Write MCP config (Cursor project .cursor/mcp.json by default)
                   --yes  --force  --global  --client cursor|vscode
                   --source <toolRoot>  --cwd|--target <dir>
  doctor         Check Node version, dist layout, better-sqlite3 load
  discover       List repository candidates
  index [path]   Index workspace or one repo
  status         Index / provider status`);
      process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
