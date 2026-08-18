# Operator guides

Guides for running and configuring StarGate-SDD.

**VS Code host + Claude Code extension first:** project `.mcp.json` (`mcpServers`). Cursor and Copilot are secondary ([ADR-0023](../Archive/adr/0023-operator-client-claude-code-docs-hygiene.md)).

| Guide | Role |
|-------|------|
| **[`install-from-scratch.md`](./install-from-scratch.md)** | **Canonical** from-scratch install, MCP wiring, indexing, verification |
| [`configuration-precedence.md`](./configuration-precedence.md) | `discovery.json` contract vs Alora-table fallback (ADR-0053) |
| [`zero-to-operator-test.md`](./zero-to-operator-test.md) | Smoke / human sign-off after install |
| [`satellite-mounts.md`](./satellite-mounts.md) | Parent `mounts.json` / `extraWalkRoots` (ADR-0032) |
| [`smoke-vscode-claude-code-mounts.md`](./smoke-vscode-claude-code-mounts.md) | Mounts + neighbors smoke (ADR-0032–0034) |
| [`claude-code-hooks.md`](./claude-code-hooks.md) | Claude Code SessionStart / cwd coach / PostToolUse telemetry (ADR-0046) |
| [`code-enrichers.md`](./code-enrichers.md) | Code enricher activation (`STARGATE_CODE_PROFILE`, etc.) |
| [`search-quality-manual-tests.md`](./search-quality-manual-tests.md) | Lexical A/B harness (ADR-0021) |
| [`publish-npm.md`](./publish-npm.md) | npm publish checklist (Phase 2 **DEFER** until auth) |
| [`uninstall-clean-slate.ps1`](./uninstall-clean-slate.ps1) | Windows clean-slate uninstall helper |

Package overview: [`../../README.md`](../../README.md). Deferred messIA boundary stub: [`../messia-api-contract.md`](../messia-api-contract.md).

Add new operator how-tos here as they appear; keep them English-only. Prefer extending the install guide over duplicating setup steps.
