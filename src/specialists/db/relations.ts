/** Graph relations owned by the `db` specialist (ADR-0035). */
export const DB_RELATIONS = {
  /** FK: child table → parent table. */
  referencesTable: 'references-table',
} as const;

export type DbRelation = (typeof DB_RELATIONS)[keyof typeof DB_RELATIONS];
