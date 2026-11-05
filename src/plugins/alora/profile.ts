import type { CodeProfile } from '../../specialists/code/profiles.js';

export const ALORA_PROFILE_ID = 'alora';

/** Languages + enricher for alora-plus style repos (ADR-0011, ADR-0026). */
export const ALORA_CODE_PROFILE: CodeProfile = {
  languages: ['javascript', 'typescript', 'tsx', 'csharp', 'vbnet', 'razor', 'xml'],
  enrichers: ['alora'],
};
