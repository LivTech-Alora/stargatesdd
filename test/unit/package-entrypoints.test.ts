import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
  name: string;
  bin?: Record<string, string>;
  files?: string[];
};

describe('package entrypoints (ADR-0017)', () => {
  it('exposes MCP and CLI bins with a packable dist whitelist', () => {
    expect(pkg.name).toBe('stargate-sdd');
    expect(pkg.bin?.['stargate-sdd']).toBe('dist/adapters/cli/main.js');
    expect(pkg.bin?.['stargate-sdd-mcp']).toBe('dist/adapters/mcp/server.js');
    expect(pkg.files).toContain('dist');
    expect(pkg.files).toContain('README.md');
  });

  it('ships a shebang on built MCP and CLI entry files after build', () => {
    const mcp = path.join(root, 'dist/adapters/mcp/server.js');
    const cli = path.join(root, 'dist/adapters/cli/main.js');
    if (!fs.existsSync(mcp) || !fs.existsSync(cli)) {
      // Build artifacts may be absent in a clean checkout; skip rather than fail unit CI shape.
      return;
    }
    expect(fs.readFileSync(mcp, 'utf8').startsWith('#!/usr/bin/env node')).toBe(true);
    expect(fs.readFileSync(cli, 'utf8').startsWith('#!/usr/bin/env node')).toBe(true);
  });
});
