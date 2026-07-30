#!/usr/bin/env node
/**
 * Disposable golden runner — invokes SearchUseCase (same path as MCP stargate_search).
 * Usage: node tools/search-quality/run-goldens.mjs --run-label before|after
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../dist/domain/config.js';
import { createStarGateContext } from '../../dist/infrastructure/composition.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kitDir = __dirname;
const repoRoot = path.resolve(kitDir, '../..');

function parseArgs(argv) {
  let runLabel = 'before';
  let goldensPath = path.join(kitDir, 'goldens.json');
  let repoOverride;
  let outPath;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--run-label') {
      runLabel = argv[++i];
      if (!runLabel) throw new Error('Missing value for --run-label');
    } else if (argv[i] === '--goldens') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --goldens');
      goldensPath = path.isAbsolute(value) ? value : path.resolve(process.cwd(), value);
    } else if (argv[i] === '--repo') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --repo');
      repoOverride = path.resolve(value).replace(/\\/g, '/');
    } else if (argv[i] === '--out') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --out');
      outPath = path.isAbsolute(value) ? value : path.resolve(process.cwd(), value);
    } else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log(`Usage: node tools/search-quality/run-goldens.mjs [options]

Options:
  --run-label before|after   Telemetry run label (default: before)
  --goldens <path>           Golden file path (default: goldens.json in kit dir)
  --repo <path>              Override contract.repo from the golden file
  --out <path>               Write lean fixture dump JSON (Phase 2)
  -h, --help                 Show this help`);
      process.exit(0);
    }
  }
  return { runLabel, goldensPath, repoOverride, outPath };
}

async function main() {
  const { runLabel, goldensPath, repoOverride, outPath } = parseArgs(process.argv.slice(2));
  const goldens = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
  const repoFromContract = goldens.contract.repo
    ? path.resolve(goldens.contract.repo).replace(/\\/g, '/')
    : undefined;
  const repo = repoOverride ?? repoFromContract ?? repoRoot.replace(/\\/g, '/');
  const workspaceRoot = repoOverride ?? repoFromContract ?? repoRoot;
  const limit = goldens.contract.limit ?? 10;
  const mode = goldens.contract.mode ?? 'lexical';

  process.env.STARGATE_WORKSPACE_ROOT = workspaceRoot;
  const config = loadConfig({ workspaceRoot, embeddings: { enabled: false } });
  const ctx = createStarGateContext(config);

  const items = [
    ...goldens.text.map((g) => ({ ...g, specialist: 'text' })),
    ...goldens.code.map((g) => ({ ...g, specialist: 'code' })),
  ];

  const results = [];
  for (const g of items) {
    const res = await ctx.search.execute({
      workspaceRoot,
      query: g.query,
      specialist: g.specialist,
      repo,
      mode,
      limit,
      runLabel,
      goldenId: g.goldenId,
      expectedPath: g.expectedPath,
      operatorNote: g.operatorNote,
    });
    const topPaths =
      res.ok && res.results.length
        ? res.results.slice(0, 5).map((h) => h.path)
        : [];
    const hit = res.ok && g.expectedPath
      ? res.results.some((h) => h.path.includes(g.expectedPath.replace(/\\/g, '/')))
      : false;
    results.push({
      goldenId: g.goldenId,
      specialist: g.specialist,
      expectedPath: g.expectedPath ?? null,
      ok: res.ok,
      hit,
      topPaths,
      resultCount: res.ok ? res.results.length : 0,
    });
    console.log(
      `${g.goldenId} [${g.specialist}] ${hit ? 'PASS' : 'MISS'} — top: ${topPaths.slice(0, 3).join(' | ') || '(empty)'}`,
    );
  }

  if (typeof ctx.telemetry.flush === 'function') {
    await ctx.telemetry.flush();
  }

  const passed = results.filter((r) => r.hit).length;
  if (outPath) {
    const fixture = {
      kind: 'search-quality-fixture',
      runLabel,
      workspaceRoot,
      repo,
      mode,
      limit,
      goldensPath,
      passed,
      total: results.length,
      expectedPathHitRate: results.length ? passed / results.length : null,
      results,
    };
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
    console.log(`Wrote fixture dump: ${outPath}`);
  }

  console.log(`\n${runLabel}: ${passed}/${results.length} expectedPath hits`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
