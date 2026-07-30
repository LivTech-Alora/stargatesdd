import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { createTestContext, tempDir } from '../helpers.js';
import { workspaceConfigPath } from '../../src/domain/auto-index-policy.js';

describe('workspace plan (ADR-0019 Phase 3)', () => {
  it('lists code-workspace folders with policy and index flags', () => {
    const root = tempDir('ws-plan-');
    const repoA = path.join(root, 'repo-a');
    const repoB = path.join(root, 'repo-b');
    fs.mkdirSync(repoA, { recursive: true });
    fs.mkdirSync(repoB, { recursive: true });
    fs.writeFileSync(path.join(repoA, 'package.json'), JSON.stringify({ name: 'a' }), 'utf8');
    fs.writeFileSync(path.join(repoB, 'package.json'), JSON.stringify({ name: 'b' }), 'utf8');
    fs.writeFileSync(path.join(repoA, 'README.md'), '# A\n', 'utf8');

    const wsFile = path.join(root, 'demo.code-workspace');
    fs.writeFileSync(
      wsFile,
      `{
  // plan fixture
  "folders": [
    { "path": "repo-a" },
    { "path": "repo-b" }
  ]
}
`,
      'utf8',
    );
    fs.writeFileSync(workspaceConfigPath(root), JSON.stringify({ autoIndex: 'ask' }), 'utf8');

    const ctx = createTestContext({ workspaceRoot: root, embeddingsEnabled: false });
    const plan = ctx.workspacePlan.execute(wsFile);

    expect(plan.workspaceFile).toBe(path.resolve(wsFile));
    expect(plan.policy.policy).toBe('ask');
    expect(plan.policy.source).toBe('workspace');
    expect(plan.units).toHaveLength(2);
    expect(plan.units.every((u) => u.hasIndex === false)).toBe(true);
    expect(plan.units.every((u) => u.missingText === true)).toBe(true);
    expect(plan.units.map((u) => path.basename(u.path)).sort()).toEqual(['repo-a', 'repo-b']);
  });
});
