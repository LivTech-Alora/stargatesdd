import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';
import { indexDbPath, indexDirForRepo } from '../../src/domain/config.js';
import { clearMountsCache } from '../../src/domain/mounts-config.js';
import { createTestContext, tempDir } from '../helpers.js';

describe('cross-mount target backfill (ADR-0033)', () => {
  beforeEach(() => {
    clearMountsCache();
  });

  it('resolves unambiguous calls from parent method to mounted class', async () => {
    const parent = tempDir('sg-xmount-parent-');
    const sat = tempDir('sg-xmount-sat-');
    fs.mkdirSync(path.join(parent, 'Services'), { recursive: true });
    fs.writeFileSync(
      path.join(parent, 'Services', 'ClassicBridge.cs'),
      `
public class ClassicBridge
{
  public void GenerateClaimForDS()
  {
    var generateClaim = new AloraBP.GenerateClaim_AloraPlus("a", "b");
    generateClaim.GenerateClaimForDS();
  }
}
`,
    );
    fs.writeFileSync(
      path.join(sat, 'ClaimGeneration_AloraPlus.vb'),
      `
Public Class GenerateClaim_AloraPlus
  Public Function GenerateClaimForDS() As Boolean
    Return True
  End Function
End Class
`,
    );
    const dir = indexDirForRepo(parent);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'mounts.json'),
      JSON.stringify({ walkRoots: [{ id: 'AloraBP', path: sat }] }),
    );

    const prev = process.env.STARGATE_CODE_PROFILE;
    process.env.STARGATE_CODE_PROFILE = 'alora';
    try {
      const ctx = createTestContext({ workspaceRoot: parent, embeddingsEnabled: false });
      await ctx.index.execute(parent, {
        repos: [parent],
        specialistIds: ['code'],
        resumeEmbeddings: false,
        full: true,
      });

      const db = new Database(indexDbPath(parent), { readonly: true });
      try {
        const vbClass = db
          .prepare(
            "SELECT id FROM artifacts WHERE name = 'GenerateClaim_AloraPlus' AND path LIKE 'mount/%'",
          )
          .get() as { id: number };
        expect(vbClass?.id).toBeTruthy();

        const edge = db
          .prepare(
            `SELECT e.target_id, e.target_name, t.path AS target_path
             FROM edges e
             JOIN artifacts s ON s.id = e.source_id
             LEFT JOIN artifacts t ON t.id = e.target_id
             WHERE s.name = 'GenerateClaimForDS'
               AND s.path LIKE '%ClassicBridge.cs'
               AND e.target_name = 'GenerateClaim_AloraPlus'`,
          )
          .get() as { target_id: number; target_name: string; target_path: string };
        expect(edge?.target_id).toBe(vbClass.id);
        expect(edge?.target_path).toContain('mount/AloraBP/ClaimGeneration_AloraPlus.vb');
      } finally {
        db.close();
      }
    } finally {
      if (prev === undefined) delete process.env.STARGATE_CODE_PROFILE;
      else process.env.STARGATE_CODE_PROFILE = prev;
    }
  });
});
