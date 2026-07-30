/** ADR-0028: hop budget for stargate_neighbors (default 1 = single edge). */
export const NEIGHBORS_HOPS_DEFAULT = 1;
export const NEIGHBORS_HOPS_MAX = 3;

/** Clamp optional hops to [1, NEIGHBORS_HOPS_MAX]; undefined → default 1. */
export function clampNeighborsHops(hops?: number): number {
  if (hops == null || Number.isNaN(hops)) return NEIGHBORS_HOPS_DEFAULT;
  return Math.min(NEIGHBORS_HOPS_MAX, Math.max(1, Math.floor(hops)));
}
