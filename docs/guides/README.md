# Operator guides

Guides for running and configuring StarGate-SDD.

**Install once per machine:** `npx github:LivTech-Alora/stargatesdd setup` registers one user-level MCP entry for Claude Code, VS Code and Cursor; roots come from where you stand ([ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md)). VS Code host + Claude Code extension first; Cursor and Copilot secondary ([ADR-0023](../Archive/adr/0023-operator-client-claude-code-docs-hygiene.md)).

| Guide | Role |
|-------|------|
| **[`install-from-scratch.md`](./install-from-scratch.md)** | **Canonical** install, per-repo `init`, indexing, verification, uninstall |
| [`configuration-precedence.md`](./configuration-precedence.md) | Root tiers and the `discovery.json` contract (ADR-0057 / ADR-0053) |
| [`repo-config-commands.md`](./repo-config-commands.md) | Designer handoff: ticket `init`, root tiers, `repos`, and the failures that stall alora-method |
| [`zero-to-operator-test.md`](./zero-to-operator-test.md) | Smoke / human sign-off after install |
| [`satellite-mounts.md`](./satellite-mounts.md) | Folder mounts are not in this version (ADR-0061) |
| [`claude-code-hooks.md`](./claude-code-hooks.md) | Claude Code SessionStart briefing / PostToolUse telemetry (ADR-0046) |
| [`code-enrichers.md`](./code-enrichers.md) | Code enricher activation (per-repo code profile, `STARGATE_CODE_ENRICHERS`) |
| [`search-quality-manual-tests.md`](./search-quality-manual-tests.md) | Lexical A/B harness (ADR-0021) |

Package overview: [`../../README.md`](../../README.md). Dormant generic LLM port: [`../llm-provider-port.md`](../llm-provider-port.md). messIA is permanently deprecated: [`../messia-api-contract.md`](../messia-api-contract.md).

Add new operator how-tos here as they appear; keep them English-only. Prefer extending the install guide over duplicating setup steps.
