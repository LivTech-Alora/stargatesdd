/** Alora plugin (ADR-0058): domain enricher, `alora` code profile, product `init` template. */
import type { StarGatePlugin } from '../types.js';
import { aloraInitTemplate } from './cli/init-template.js';
import { createAloraEnricher } from './enrichers/index.js';
import { ALORA_CODE_PROFILE, ALORA_PROFILE_ID } from './profile.js';

export const aloraPlugin: StarGatePlugin = {
  id: 'alora',
  description: 'alora-plus MVC5 / SQL / Ninject / EF graph edges, `alora` code profile, product init template',
  enrichers: { alora: createAloraEnricher },
  profiles: { [ALORA_PROFILE_ID]: ALORA_CODE_PROFILE },
  folderProfiles: { 'alora-plus': ALORA_PROFILE_ID },
  init: aloraInitTemplate,
};
