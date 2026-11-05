/**
 * Local-only VSIX pack. Version SoT: package.json "version".
 * Output: artifacts/stargate-status-<version>.vsix
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const pkg = require(path.join(root, 'package.json'));
const version = pkg.version;
if (!version || typeof version !== 'string') {
  console.error('package.json version missing');
  process.exit(1);
}

const artifactsDir = path.join(root, 'artifacts');
fs.mkdirSync(artifactsDir, { recursive: true });

const outFile = path.join(artifactsDir, `stargate-status-${version}.vsix`);
const vsceBin = path.join(root, 'node_modules', '@vscode', 'vsce', 'vsce');

const args = [
  vsceBin,
  'package',
  '--no-dependencies',
  '--allow-missing-repository',
  '--out',
  outFile,
];

const result = spawnSync(process.execPath, args, {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(`Packed: ${outFile}`);
console.log(`Install: code --install-extension "${outFile}"`);
console.log(`(Cursor: cursor --install-extension "${outFile}")`);
