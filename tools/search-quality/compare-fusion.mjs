#!/usr/bin/env node
/**
 * ADR-0039 Phase 3 — compare dual-specialist baselines vs RRF fuse.
 * Exit non-zero on metric regressions (see ADR “better” table).
 *
 * Usage:
 *   node tools/search-quality/compare-fusion.mjs
 *   node tools/search-quality/compare-fusion.mjs --goldens tools/search-quality/goldens-fusion.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../dist/domain/config.js';
import { createStarGateContext } from '../../dist/infrastructure/composition.js';
import { registerArtifact, resolveOutputPath } from './agent-output.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kitDir = __dirname;
const repoRoot = path.resolve(kitDir, '../..');

function parseArgs(argv) {
  let goldensPath = path.join(kitDir, 'goldens-fusion.json');
  let outPath = null;
  const repos = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--goldens') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --goldens');
      goldensPath = path.isAbsolute(value) ? value : path.resolve(process.cwd(), value);
    } else if (argv[i] === '--out') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --out');
      outPath = path.isAbsolute(value) ? value : path.resolve(process.cwd(), value);
    } else if (argv[i] === '--repo') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --repo');
      repos.push(path.resolve(value).replace(/\\/g, '/'));
    } else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log(`Usage: node tools/search-quality/compare-fusion.mjs [--goldens path] [--repo path]... [--out path]`);
      process.exit(0);
    }
  }
  return { goldensPath, outPath, repos };
}

function leanHits(results) {
  return (results ?? []).map((h) => ({
    id: String(h.id),
    path: h.path,
    name: h.name,
    specialist: h.specialist,
    score: h.score,
    rankChannel: h.rankChannel,
  }));
}

function pathMatch(hitPath, expectedPath) {
  if (!expectedPath) return false;
  const a = String(hitPath ?? '').replace(/\\/g, '/').toLowerCase();
  const b = String(expectedPath).replace(/\\/g, '/').toLowerCase();
  return a.includes(b);
}

function topNPaths(hits, n) {
  return (hits ?? []).slice(0, n).map((h) => String(h.path ?? '').replace(/\\/g, '/').toLowerCase());
}

function stability(a, b) {
  if (!a.length) return 1;
  const setB = new Set(b);
  let hit = 0;
  for (const p of a) if (setB.has(p)) hit++;
  return hit / a.length;
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  const { goldensPath, repos: repoFilter } = parsed;
  const outPath = parsed.outPath ?? path.join(
    resolveOutputPath({ kind: 'artifacts', tool: 'search-quality', id: 'fusion-compare', cwd: repoRoot }),
    'adr-0039-fusion-compare.json',
  );
  const goldens = JSON.parse(fs.readFileSync(goldensPath, 'utf8'));
  const limit = goldens.contract?.limit ?? 10;
  const mode = goldens.contract?.mode ?? 'lexical';
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  let queries = goldens.queries ?? [];
  if (repoFilter.length) {
    const set = new Set(repoFilter.map((r) => r.toLowerCase()));
    queries = queries.filter((q) => set.has(path.resolve(q.repo).replace(/\\/g, '/').toLowerCase()));
  }

  const report = {
    generatedAt: new Date().toISOString(),
    goldensPath: goldensPath.replace(/\\/g, '/'),
    limit,
    criteria: {
      determinism: true,
      specialistBalance: true,
      expectedPathUtility: true,
      noSilentCrossRepo: true,
    },
    queries: [],
    summary: { pass: true, failures: [] },
  };

  const byRepo = new Map();
  for (const q of queries) {
    const repo = path.resolve(q.repo).replace(/\\/g, '/');
    if (!byRepo.has(repo)) byRepo.set(repo, []);
    byRepo.get(repo).push({ ...q, repo });
  }

  for (const [repo, repoQueries] of byRepo) {
    // ADR-0057: code profile resolves per repo (alora-plus → alora); no env.
    const config = loadConfig({ embeddings: { enabled: false } });
    const ctx = createStarGateContext(config, { home: repo });

    for (const q of repoQueries) {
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
        baselines[specialist] = res.ok === true ? leanHits(res.results) : [];
      }

      const fusedArgs = {
        workspaceRoot: repo,
        query: q.query,
        fuseSpecialists: specialists,
        repo,
        mode: 'lexical',
        limit,
        goldenId: q.id,
        runLabel: 'adr-0039-fused',
      };
      const fused1 = await ctx.search.execute(fusedArgs);
      const fused2 = await ctx.search.execute(fusedArgs);
      if (!fused1.ok || !fused2.ok) {
        report.summary.pass = false;
        report.summary.failures.push(`${q.id}: fuse call failed`);
        report.queries.push({ id: q.id, ok: false, error: 'fuse_failed' });
        continue;
      }

      const hits1 = leanHits(fused1.results);
      const hits2 = leanHits(fused2.results);
      const ids1 = hits1.map((h) => h.id).join(',');
      const ids2 = hits2.map((h) => h.id).join(',');
      const determinism = ids1 === ids2;
      const top5Stability = stability(topNPaths(hits1, 5), topNPaths(hits2, 5));

      const specialistCounts = {};
      for (const h of hits1.slice(0, 10)) {
        specialistCounts[h.specialist] = (specialistCounts[h.specialist] ?? 0) + 1;
      }

      let balanceOk = true;
      if (q.expectsBoth) {
        const codeTop = (baselines.code ?? []).slice(0, 10);
        const textTop = (baselines.text ?? []).slice(0, 10);
        const codeHad = codeTop.length > 0;
        const textHad = textTop.length > 0;
        if (codeHad && textHad) {
          balanceOk = (specialistCounts.code ?? 0) >= 1 && (specialistCounts.text ?? 0) >= 1;
        }
      }

      const bestOfEither = specialists.some((s) =>
        (baselines[s] ?? []).slice(0, 10).some((h) => pathMatch(h.path, q.expectedPath) || pathMatch(h.name, q.expectedPath)),
      );
      const fusedHit = hits1
        .slice(0, 10)
        .some((h) => pathMatch(h.path, q.expectedPath) || pathMatch(h.name, q.expectedPath));
      const expectedPathUtility = !q.expectedPath || !bestOfEither || fusedHit;

      const rowOk = determinism && top5Stability >= 0.8 && balanceOk && expectedPathUtility;
      if (!rowOk) {
        report.summary.pass = false;
        const reasons = [];
        if (!determinism) reasons.push('determinism');
        if (top5Stability < 0.8) reasons.push(`top5Stability=${top5Stability.toFixed(2)}`);
        if (!balanceOk) reasons.push('specialistBalance');
        if (!expectedPathUtility) reasons.push('expectedPathUtility');
        report.summary.failures.push(`${q.id}: ${reasons.join(',')}`);
      }

      // Rejected baselines for notes: concat code-then-text; score-sort across specialists
      const concatBaseline = specialists.flatMap((s) => baselines[s] ?? []).slice(0, limit);
      const scoreSortBaseline = specialists
        .flatMap((s) => baselines[s] ?? [])
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .slice(0, limit);

      report.queries.push({
        id: q.id,
        query: q.query,
        repo,
        fuseSpecialists: specialists,
        ok: rowOk,
        determinism,
        top5Stability,
        specialistCounts,
        balanceOk,
        expectedPathUtility,
        bestOfEither,
        fusedHit,
        fused: { fused: fused1.fused === true, hits: hits1 },
        rejectedBaselines: {
          concatCodeThenOthers: leanHits(concatBaseline),
          scoreSortAcrossSpecialists: leanHits(scoreSortBaseline),
        },
      });

      console.log(
        `[compare] ${q.id} ${rowOk ? 'PASS' : 'FAIL'} det=${determinism} bal=${balanceOk} util=${expectedPathUtility}`,
      );
    }

    // No silent cross-repo: multi-unit without repo → repo_required
    const multiWs = path.resolve(path.join(repo, '..')).replace(/\\/g, '/');
    const sibling = path.resolve(repo === 'C:/Repo/StarGate-SDD' ? 'C:/Repo/alora-plus' : 'C:/Repo/StarGate-SDD').replace(
      /\\/g,
      '/',
    );
    if (fs.existsSync(path.join(sibling, '.StarGate-SDD', 'index.sqlite'))) {
      const multiCfg = loadConfig({ workspaceRoot: multiWs, embeddings: { enabled: false } });
      // Use explicit extraRoots so discovery sees two units
      const multiCtx = createStarGateContext(multiCfg);
      const cross = await multiCtx.search.execute({
        workspaceRoot: multiWs,
        extraRoots: [repo, sibling],
        query: 'fusion cross-repo probe',
        fuse: true,
        mode: 'lexical',
        limit: 5,
      });
      const crossOk = cross.ok === false && cross.error === 'repo_required';
      report.criteria.noSilentCrossRepo = report.criteria.noSilentCrossRepo && crossOk;
      if (!crossOk) {
        report.summary.pass = false;
        report.summary.failures.push(`cross-repo:${repo}: expected repo_required`);
      }
    }
  }

  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  if (path.resolve(outPath).startsWith(path.join(repoRoot, 'agent-output', 'artifacts') + path.sep)) {
    registerArtifact({ tool: 'search-quality', id: 'fusion-compare', path: outPath, promoteTo: 'none', cwd: repoRoot });
  }
  console.log(`Wrote ${outPath}`);
  console.log(report.summary.pass ? 'ADR-0039 fusion compare PASS' : 'ADR-0039 fusion compare FAIL');
  if (!report.summary.pass) {
    for (const f of report.summary.failures) console.error(` - ${f}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
