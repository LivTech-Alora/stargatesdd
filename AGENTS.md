# Agents — StarGate-SDD

Standalone indexing / hybrid retrieval package. **Code is SoT.**

1. Session handoff: [`docs/CONTINUITY.md`](docs/CONTINUITY.md)
2. Always-on rule: [`.cursor/rules/stargate-core.mdc`](.cursor/rules/stargate-core.mdc)
3. Milestone / ADR close: [`.cursor/rules/phase-closure.mdc`](.cursor/rules/phase-closure.mdc)
4. ADR intake and execution: [`.cursor/skills/adr-orchestrator/`](.cursor/skills/adr-orchestrator/)
5. Pre-commit doc hygiene: [`.cursor/skills/doc-keeper/`](.cursor/skills/doc-keeper/) (invoke **doc-keeper**)
6. Artifact language guard: [`.cursor/skills/english-only-code/`](.cursor/skills/english-only-code/)
7. Open clean: `StarGate-SDD.code-workspace` (this folder alone)
8. **VS Code first:** primary operator MCP client for defaults, setup, docs, and manual validation; Cursor and Claude Code are secondary ([ADR-0017](./docs/adr/0017-operator-distribution-npx-init.md), [ADR-0018](./docs/adr/0018-interactive-setup-multi-client-mcp.md)).

Do not read skills-graph docs or `docs/Archive/` by default. Prefer `stargate_*` MCP tools over Archive re-derivation.
|
