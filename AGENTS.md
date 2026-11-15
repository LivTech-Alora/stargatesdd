# Agents — StarGate-SDD

Standalone indexing / **lexical** retrieval + code graph package. **Code is SoT.**

1. North star (always on): [`.cursor/rules/north-star.mdc`](.cursor/rules/north-star.mdc) enforces [`.agents/skills/north-star/SKILL.md`](.agents/skills/north-star/SKILL.md) (**stargate-north-star**) at session start and before non-trivial work — before other project skills. **Product cut NOW:** lexical + graph (ADR-0025 / ADR-0026 Implemented). messIA is permanently deprecated ([ADR-0060](./docs/adr/0060-deprecate-messia-generic-llm-port.md)); the generic LLM API port and answer/embeddings stay DEFER. Semantic/hybrid stay closed.
2. Session handoff: [`docs/CONTINUITY.md`](docs/CONTINUITY.md)
3. Core governance (always on): [`.cursor/rules/stargate-core.mdc`](.cursor/rules/stargate-core.mdc)
4. Milestone / ADR close: [`.cursor/rules/phase-closure.mdc`](.cursor/rules/phase-closure.mdc)
5. ADR intake and execution: [`.cursor/skills/adr-orchestrator/`](.cursor/skills/adr-orchestrator/)
6. Pre-commit doc hygiene: [`.cursor/skills/doc-keeper/`](.cursor/skills/doc-keeper/) (invoke **doc-keeper**)
7. Artifact language guard: [`.cursor/skills/english-only-code/`](.cursor/skills/english-only-code/)
8. Open clean: `StarGate-SDD.code-workspace` (this folder alone)
9. **VS Code host + Claude Code extension first:** primary operator path (user-level `mcpServers` in `~/.claude.json`, installed once per machine by `npx github:LivTech-Alora/stargatesdd setup`; roots derived from location — [ADR-0057](./docs/adr/0057-user-level-install-cwd-derived-roots.md)); Cursor and Copilot secondary ([ADR-0023](./docs/Archive/adr/0023-operator-client-claude-code-docs-hygiene.md); [ADR-0017](./docs/Archive/adr/0017-operator-distribution-npx-init.md), [ADR-0018](./docs/Archive/adr/0018-interactive-setup-multi-client-mcp.md)).

Do not read skills-graph docs or `docs/Archive/` by default. Prefer `stargate_*` MCP tools over Archive re-derivation. Do not add Codegraph aliases or deprecate StarGate names for template compatibility.

