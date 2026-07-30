import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src/specialists/code/parsers/queries');
const dest = path.join(root, 'dist/specialists/code/parsers/queries');
const sqliteSrc = path.join(root, 'src/infrastructure/sqlite');
const sqliteDest = path.join(root, 'dist/infrastructure/sqlite');

fs.mkdirSync(dest, { recursive: true });
for (const name of fs.readdirSync(src)) {
  if (!name.endsWith('.scm')) continue;
  fs.copyFileSync(path.join(src, name), path.join(dest, name));
}
fs.mkdirSync(sqliteDest, { recursive: true });
for (const name of fs.readdirSync(sqliteSrc)) {
  if (!name.endsWith('.sql')) continue;
  fs.copyFileSync(path.join(sqliteSrc, name), path.join(sqliteDest, name));
}
console.log(`Copied parser queries → ${path.relative(root, dest)}`);
console.log(`Copied SQLite schemas → ${path.relative(root, sqliteDest)}`);
