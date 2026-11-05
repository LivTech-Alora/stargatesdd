import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CodeSpecialist } from '../../src/specialists/code/code-specialist.js';
import { tempDir } from '../helpers.js';

describe('in-repo enricher registry', () => {
  it('attaches the C# attribute example through CodeSpecialist', async () => {
    const repo = tempDir('stargate-csharp-enricher-');
    fs.writeFileSync(
      path.join(repo, 'LegacyService.cs'),
      '[Obsolete("Use CurrentService")]\npublic class LegacyService {}\n',
    );
    const specialist = new CodeSpecialist({
      ignoreDirs: [],
      languages: ['csharp'],
      enrichers: ['csharp-attributes'],
    });

    const result = await specialist.collect(repo);

    expect(result.artifacts.some((artifact) => artifact.name === 'LegacyService')).toBe(true);
    expect(result.edges).toContainEqual({
      sourcePath: 'LegacyService.cs',
      sourceName: 'LegacyService',
      targetName: 'System.ObsoleteAttribute',
      relation: 'annotated-with',
    });
  });
});
