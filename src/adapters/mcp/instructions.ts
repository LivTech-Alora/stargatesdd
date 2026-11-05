/**
 * Lean MCP `initialize` instructions (token-light lexical playbook).
 * Returned to clients that surface server instructions after handshake.
 */
export const MCP_SERVER_INSTRUCTIONS = [
  'StarGate: lexical local retrieval + code-graph neighbors (no LLM).',
  'Playbook: stargate_discover → stargate_index (if needed) → stargate_search (specialist code|text|db; or fuse:true / fuseSpecialists when both docs and symbols matter; pass repo when multi-unit; db is opt-in index) → stargate_neighbors (optional hops 1–3) for symbol edges.',
  'repo must be an exact path from stargate_discover — never invent or nest companion roots under another unit.',
  'Never invent file paths — use paths from tool hits only. Do not use answer, semantic, or hybrid. Fused hits use rankChannel fused / RRF scores — do not re-sort by leftover BM25.',
  'stargate_grep is raw FTS (no translate). Prefer discover before search when unsure of units.',
].join(' ');
