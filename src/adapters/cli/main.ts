#!/usr/bin/env node
import { loadConfig } from '../../domain/config.js';
import { createStarGateContext } from '../../infrastructure/composition.js';

const [, , cmd, ...rest] = process.argv;

async function main(): Promise<void> {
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
      console.log(`Usage: stargate-sdd <discover|index|status> [repoPath]`);
      process.exit(cmd ? 1 : 0);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
