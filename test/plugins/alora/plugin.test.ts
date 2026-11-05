import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runInit } from '../../../src/adapters/cli/init.js';
import { indexDbPath } from '../../../src/domain/config.js';
import { discoveryConfigPath } from '../../../src/domain/discovery-config.js';
import { createPluginRegistry } from '../../../src/plugins/registry.js';
import { createTestContext, tempDir } from '../../helpers.js';

const CSHARP = `
public class Bootstrapper
{
    public void Configure()
    {
        kernel.Bind<IOrderService>().To<OrderService>();
    }
}
`;

function edgeRelations(repo: string): string[] {
  const db = new Database(indexDbPath(repo), { readonly: true });
  try {
    return (db.prepare('SELECT DISTINCT relation FROM edges ORDER BY relation').all() as Array<{ relation: string }>).map(
      (r) => r.relation,
    );
  } finally {
    db.close();
  }
}

function codePaths(repo: string): string[] {
  const db = new Database(indexDbPath(repo), { readonly: true });
  try {
    return (
      db.prepare("SELECT DISTINCT path FROM artifacts WHERE source = 'code' ORDER BY path").all() as Array<{
        path: string;
      }>
    ).map((r) => r.path);
  } finally {
    db.close();
  }
}

afterEach(() => vi.restoreAllMocks());

describe('alora plugin wiring (ADR-0058)', () => {
  it('provides the alora profile, enricher and alora-plus folder hint', () => {
    const registry = createPluginRegistry(['alora']);
    const profile = registry.code.profile('alora');
    expect(profile?.languages).toEqual(expect.arrayContaining(['csharp', 'razor', 'vbnet']));
    expect(profile?.enrichers).toEqual(['alora']);
    expect(registry.code.createEnricher('alora')?.id).toBe('alora');
    expect(registry.folderProfile('C:/Repo/alora-plus')).toBe('alora');
    expect(registry.initTemplates().map((t) => t.id)).toEqual(['alora']);
  });

  it('disabling the plugin re-parses the next index and drops alora-only rows', async () => {
    const repo = path.join(tempDir('stargate-alora-toggle-'), 'alora-plus');
    fs.mkdirSync(repo, { recursive: true });
    fs.writeFileSync(path.join(repo, 'Bootstrapper.cs'), CSHARP);
    fs.writeFileSync(path.join(repo, 'app.ts'), 'export function app() { return 1; }\n');
    const run = (plugins: string[]) =>
      createTestContext({ workspaceRoot: repo, embeddingsEnabled: false, plugins }).index.execute(repo, {
        repos: [repo],
        specialistIds: ['code'],
        resumeEmbeddings: false,
      });

    await run(['alora']);
    expect(edgeRelations(repo)).toContain('interface-binding');
    expect(codePaths(repo)).toContain('Bootstrapper.cs');

    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await run([]);
    expect(stderr.mock.calls.flat().join('\n')).toMatch(/code parse settings changed .* re-parsing all files/);
    expect(edgeRelations(repo)).not.toContain('interface-binding');
    expect(codePaths(repo)).toEqual(['app.ts']);
  });

  it('init offers the alora template on alora-plus and skips it with --no-template', async () => {
    const epic = tempDir('stargate-alora-init-');
    const plus = path.join(epic, 'alora-plus');
    fs.mkdirSync(plus, { recursive: true });
    const deps = { isTTY: () => false, log: () => undefined, persistAutoIndex: () => 'policy.json' };

    await runInit(['--yes', '--target', plus, '--no-template'], deps);
    expect(fs.existsSync(discoveryConfigPath(plus))).toBe(false);

    const logs: string[] = [];
    await runInit(['--yes', '--target', plus], { ...deps, log: (m: string) => logs.push(m) });
    expect(logs).toContain('  Alora product template (ADR-0048)');
  });
});
