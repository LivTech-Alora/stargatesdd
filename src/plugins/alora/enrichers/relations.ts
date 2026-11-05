export const ALORA_RELATIONS = {
  callsAction: 'calls-action',
  callsSql: 'calls-sql',
  callsSqlStrong: 'calls-sql-strong',
  dependsOn: 'depends-on',
  exposesEndpoint: 'exposes-endpoint',
  interfaceBinding: 'interface-binding',
  referencesWeak: 'references-weak',
  tests: 'tests',
  /** EF entity → SQL table name (ADR-0036). */
  mapsToTable: 'maps-to-table',
  /** EF nav / FK → related entity class (ADR-0036). */
  referencesEntity: 'references-entity',
  /** DbContext DbSet<T> → entity (ADR-0036 Phase 4). */
  exposedByContext: 'exposed-by-context',
} as const;

export type AloraRelation = (typeof ALORA_RELATIONS)[keyof typeof ALORA_RELATIONS];
