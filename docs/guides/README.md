# Operator guides

Guides for running and configuring StarGate-SDD.

**VS Code host + Claude Code extension first:** operator docs and smoke validation lead with VS Code + Claude Code (project `.mcp.json` / `mcpServers`). Cursor and Copilot are secondary ([ADR-0023](../Archive/adr/0023-operator-client-claude-code-docs-hygiene.md); [ADR-0017](../Archive/adr/0017-operator-distribution-npx-init.md)).

| Guide | Status |
|-------|--------|
| Zero-to-operator install + smoke (VS Code + Claude Code first) | [`zero-to-operator-test.md`](./zero-to-operator-test.md) |
| Post-install workspace plan/sync/enable (ADR-0019) | [`zero-to-operator-test.md#post-install-workspace-cli-adr-0019`](./zero-to-operator-test.md#post-install-workspace-cli-adr-0019) |
| Per-repo path exclusions (`text-exclude.json`, ADR-0022 / ADR-0029) | [`zero-to-operator-test.md#per-repo-text-exclusions-adr-0022`](./zero-to-operator-test.md#per-repo-text-exclusions-adr-0022) |
| Search quality manual lexical A/B (ADR-0021 Phase 0) | [`search-quality-manual-tests.md`](./search-quality-manual-tests.md) |
| Satellite mounts / `extraWalkRoots` (ADR-0032) | [`satellite-mounts.md`](./satellite-mounts.md) |
| Smoke: VS Code + Claude Code mounts (ADR-0032–0034) | [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md) |
| Alora-plus lexical golden starters (supplementary, not SoT) | [`alora-plus-lexical-query-reference.md`](./alora-plus-lexical-query-reference.md) |
| npm publish checklist (ADR-0017 Phase 2) | [`publish-npm.md`](./publish-npm.md) |
| Package README | See [`../../README.md`](../../README.md) |
| Code enrichers | [`code-enrichers.md`](./code-enrichers.md) |
| messIA HTTP contract | [`../messia-api-contract.md`](../messia-api-contract.md) |

Add new operator how-tos here as they appear; keep them English-only.
