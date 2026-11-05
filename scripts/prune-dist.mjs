// Remove dist outputs whose source file no longer exists (moved or deleted
// modules), so packs and user installs never ship orphaned code. Keeps dist in
// place otherwise: a linked install may be running from it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const src = path.join(root, 'src');
const OUTPUT = /(\.d\.ts\.map|\.d\.ts|\.js\.map|\.js)$/;
let removed = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(abs);
      if (fs.readdirSync(abs).length === 0) fs.rmdirSync(abs);
      continue;
    }
    if (!OUTPUT.test(entry.name)) continue; // copied assets (.scm, .sql) are owned by copy-queries
    const rel = path.relative(dist, abs).replace(OUTPUT, '');
    if (!fs.existsSync(path.join(src, `${rel}.ts`))) {
      fs.rmSync(abs);
      removed++;
    }
  }
}

if (fs.existsSync(dist)) walk(dist);
console.log(`Pruned ${removed} orphaned dist file(s)`);
