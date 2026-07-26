export const ALORA_RELATIONS = {
  callsAction: 'calls-action',
  callsSql: 'calls-sql',
  callsSqlStrong: 'calls-sql-strong',
  dependsOn: 'depends-on',
  exposesEndpoint: 'exposes-endpoint',
  interfaceBinding: 'interface-binding',
  referencesWeak: 'references-weak',
  tests: 'tests',
} as const;

export type AloraRelation = (typeof ALORA_RELATIONS)[keyof typeof ALORA_RELATIONS];
