#!/usr/bin/env node
/**
 * ADR-0039 Phase 0 — dump single-specialist baselines for fusion fixtures (no fuse).
 * Writes gitignored JSON under tools/search-quality/runs/.
 *
 * Usage:
 *   node tools/search-quality/dump-fusion-baseline.mjs
 *   node tools/search-quality/dump-fusion-baseline.mjs --goldens tools/search-quality/goldens-fusion.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../dist/domain/config.js';
import { createStarGateContext } from '../../dist/infrastructure/composition.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kitDir = __dirname;
const runsDir = path.join(kitDir, 'runs');

function parseArgs(argv) {
  let goldensPath = path.join(kitDir, 'goldens-fusion.json');
  let outPath = path.join(runsDir, 'adr-0039-fusion-baseline.json');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--goldens') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --goldens');
      goldensPath = path.isAbsolute(value) ? value : path.resolve(process.cwd(), value);
    } else if (argv[i] === '--out') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --out');
      outPath = path.isAbsolute(value) ? value : path.resolve(process.cwd(), value);
    } else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log(`Usage: node tools/search-quality/dump-fusion-baseline.mjs [--goldens path] [--out path]`);
      process.exit(0);
    }
  }
  return { goldensPath, outPath };
}

function leanHits(results) {
  return (results ?? []).map((h) => ({
    id: h.id,
    path: h.path,
    name: h.name,
    specialist: h.specialist,
    score: h.score,
    rankChannel: h.rankChannel,
  }));
}

async function main() {
  const { goldensPath, outPath } = parseArgs(process.argv.slice(2));
  const goldens = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
  const limit = goldens.contract?.limit ?? 10;
  const mode = goldens.contract?.mode ?? 'lexical';

  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const byRepo = new Map();
  for (const q of goldens.queries ?? []) {
    const repo = path.resolve(q.repo).replace(/\\/g, '/');
    if (!byRepo.has(repo)) byRepo.set(repo, []);
    byRepo.get(repo).push({ ...q, repo });
  }

  const dump = {
    generatedAt: new Date().toISOString(),
    goldensPath: goldensPath.replace(/\\/g, '/'),
    limit,
    mode,
    queries: [],
  };

  for (const [repo, queries] of byRepo) {
    process.env.STARGATE_WORKSPACE_ROOT = repo;
    if (repo.toLowerCase().includes('alora-plus')) {
      process.env.STARGATE_CODE_PROFILE = 'alora';
    }
    const config = loadConfig({ workspaceRoot: repo, embeddings: { enabled: false } });
    const ctx = createStarGateContext(config);

    for (const q of queries) {
      const specialists = q.fuseSpecialists ?? ['code', 'text'];
      const baselines = {};
      for (const specialist of specialists) {
        const res = await ctx.search.execute({
          workspaceRoot: repo,
          query: q.query,
          specialist,
          repo,
          mode,
          limit,
          goldenId: q.id,
          runLabel: 'adr-0039-baseline',
        });
        baselines[specialist] = {
          ok: res.ok === true,
          error: res.ok === true ? undefined : res.error,
          hits: res.ok === true ? leanHits(res.results) : [],
        };
      }
      dump.queries.push({
        id: q.id,
        query: q.query,
        repo,
        fuseSpecialists: specialists,
        expectsBoth: Boolean(q.expectsBoth),
        expectedPath: q.expectedPath,
        expectedSpecialist: q.expectedSpecialist,
        baselines,
      });
      console.log(`[baseline] ${q.id} ${repo} specialists=${specialists.join(',')}`);
    }
  }

  fs.writeFileSync(outPath, JSON.stringify(dump, null, 2));
  console.log(`Wrote ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
