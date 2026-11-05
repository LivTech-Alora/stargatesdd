/** Alora product template wired into the generic `init` seam (ADR-0048, ADR-0058). */
import type { DiscoverySpecialist } from '../../../domain/discovery-config.js';
import type { GeneratedDiscoveryUnit } from '../../../adapters/cli/discovery-setup.js';
import type { InitTemplate } from '../../../adapters/cli/init-template.js';
import { seedAloraDefaultsForRoots } from './alora-defaults.js';
import {
  ALORA_PRIMARY_KEY,
  buildIndexNowUnits,
  runAloraProductTemplateFlow,
  shouldOfferAloraTemplate,
  writeAloraClassicMountsJson,
  type AloraTemplateSelection,
} from './alora-product-template.js';
import { ALORA_PROFILE_ID } from '../profile.js';

/** Discovery units for an Alora template selection. */
export function unitsFromTemplateSelection(selection: AloraTemplateSelection): GeneratedDiscoveryUnit[] {
  const units: GeneratedDiscoveryUnit[] = [
    {
      id: ALORA_PRIMARY_KEY,
      path: selection.primaryPath,
      specialists: ['code', 'text'],
      codeProfile: ALORA_PROFILE_ID,
    },
  ];
  for (const unit of buildIndexNowUnits(selection).slice(1)) {
    const specialists = (unit.specialistIds ?? ['code', 'text']) as DiscoverySpecialist[];
    units.push({ id: unit.key, path: unit.path, specialists });
  }
  return units;
}

function seededFiles(results: ReturnType<typeof seedAloraDefaultsForRoots>): string[] {
  return results.flatMap((r) => (r.file && (r.action === 'seeded' || r.action === 'overwritten') ? [r.file] : []));
}

export const aloraInitTemplate: InitTemplate = {
  id: 'alora',
  shouldOffer: ({ target, workspaceFile }) => shouldOfferAloraTemplate({ target, workspaceFile }),
  async run(opts) {
    opts.log('  Alora product template (ADR-0048)');
    const selection = await runAloraProductTemplateFlow({ ...opts, watchEnabled: true });
    if (!selection.usedTemplate) return undefined;
    return {
      primaryPath: selection.primaryPath,
      units: unitsFromTemplateSelection(selection),
      indexNowUnits: buildIndexNowUnits(selection),
      indexNow: selection.indexNow,
      autoIndex: selection.autoIndex,
      writeArtifacts({ roots, forceDefaults, log }) {
        const written = seededFiles(seedAloraDefaultsForRoots(roots, { force: forceDefaults, log }));
        if (selection.mounts.enabled) {
          const mountsFile = writeAloraClassicMountsJson(selection.primaryPath, selection.mounts);
          if (mountsFile) {
            log(`Wrote mounts: ${mountsFile.replace(/\\/g, '/')}`);
            written.push(mountsFile);
          }
        }
        return written;
      },
    };
  },
  seedDefaults: (roots, { force, log }) => seededFiles(seedAloraDefaultsForRoots(roots, { force, log })),
};
