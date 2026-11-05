import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPluginRegistry } from '../../src/plugins/registry.js';
import type { StarGatePlugin } from '../../src/plugins/types.js';
import { CodeSpecialist } from '../../src/specialists/code/code-specialist.js';
import { tempDir } from '../helpers.js';

const demoPlugin: StarGatePlugin = {
  id: 'demo',
  description: 'test plugin',
  enrichers: {
    demo: () => ({
      id: 'demo',
      enrich: (ctx) => ({
        ...ctx,
        edges: [...ctx.edges, { sourcePath: ctx.filePath, sourceName: 'x', targetName: 'DemoTarget', relation: 'demo' }],
      }),
    }),
  },
  profiles: { demo: { languages: ['csharp'], enrichers: ['demo'] } },
  folderProfiles: { 'demo-repo': 'demo' },
};

describe('plugin registry (ADR-0058)', () => {
  it('resolves enrichers, profiles and folder hints from enabled plugins only', () => {
    const on = createPluginRegistry(['demo'], { catalog: { demo: () => demoPlugin } });
    expect(on.code.profile('demo')).toEqual({ languages: ['csharp'], enrichers: ['demo'] });
    expect(on.code.createEnricher('demo')?.id).toBe('demo');
    expect(on.code.createEnricher('csharp-attributes')?.id).toBe('csharp-attributes');
    expect(on.folderProfile('C:/Repo/Demo-Repo')).toBe('demo');

    const off = createPluginRegistry([], { catalog: { demo: () => demoPlugin } });
    expect(off.code.profile('demo')).toBeUndefined();
    expect(off.code.createEnricher('demo')).toBeUndefined();
    expect(off.folderProfile('C:/Repo/demo-repo')).toBeUndefined();
    expect(off.code.createEnricher('csharp-attributes')?.id).toBe('csharp-attributes');
  });

  it('reports unknown and failing plugins without throwing', () => {
    const warnings: string[] = [];
    const registry = createPluginRegistry(['missing', 'broken', 'demo'], {
      catalog: {
        demo: () => demoPlugin,
        broken: () => {
          throw new Error('boom');
        },
      },
      warn: (m) => warnings.push(m),
    });
    expect(registry.enabled.map((p) => p.id)).toEqual(['demo']);
    expect(registry.issues.map((i) => i.id)).toEqual(['missing', 'broken']);
    expect(warnings).toHaveLength(2);
    expect(warnings[1]).toMatch(/broken.*failed to load: boom/);
  });

  it('ships the alora plugin in the builtin catalog', () => {
    const registry = createPluginRegistry(['alora'], { warn: () => undefined });
    expect(registry.issues).toEqual([]);
    expect(registry.enabled.map((p) => p.id)).toEqual(['alora']);
  });
});

describe('CodeSpecialist with a plugin catalog', () => {
  it('warns once for unknown enrichers and profiles instead of dropping them silently', async () => {
    const warnings: string[] = [];
    const repo = tempDir('stargate-unknown-enricher-');
    fs.writeFileSync(path.join(repo, 'a.ts'), 'export function a() { return 1; }\n');
    const specialist = new CodeSpecialist({
      ignoreDirs: [],
      enrichers: ['nope', 'nope'],
      warn: (m) => warnings.push(m),
    });
    await specialist.collect(repo);
    expect(warnings).toEqual([expect.stringMatching(/code enricher 'nope' \(config\) is not available/)]);

    const perRepo: string[] = [];
    const byProfile = new CodeSpecialist({
      ignoreDirs: [],
      resolveRepoProfile: () => 'alora',
      warn: (m) => perRepo.push(m),
    });
    await byProfile.collect(repo);
    expect(perRepo).toHaveLength(1);
    expect(perRepo[0]).toMatch(/code profile 'alora' .* is not provided by any enabled plugin/);
  });

  it('applies a plugin profile and changes the parse fingerprint with the enricher set', async () => {
    const repo = tempDir('stargate-demo-profile-');
    fs.writeFileSync(path.join(repo, 'A.cs'), 'public class A {}\n');
    const on = createPluginRegistry(['demo'], { catalog: { demo: () => demoPlugin } });
    const off = createPluginRegistry([], { catalog: { demo: () => demoPlugin } });
    const withDemo = new CodeSpecialist({ ignoreDirs: [], profile: 'demo', catalog: on.code });
    const without = new CodeSpecialist({ ignoreDirs: [], profile: 'demo', catalog: off.code, warn: () => undefined });

    const result = await withDemo.collect(repo);
    expect(result.edges.some((e) => e.targetName === 'DemoTarget')).toBe(true);
    expect(withDemo.parseFingerprint(repo)).toBe('languages=csharp;enrichers=demo');
    expect(without.parseFingerprint(repo)).toBe('languages=javascript,tsx,typescript;enrichers=');
  });
});
