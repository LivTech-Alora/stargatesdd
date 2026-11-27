# Next-session prompt — Alora manual retrieval checks

Paste into a new Claude Code (or Cursor) chat on the Alora multi-root workspace.

```text
## Context
StarGate-SDD is installed per machine (stargate-sdd setup; one user-level MCP entry, no env).
Workspace: <repos>\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace
Index units come from <repos>\workspaces\ALORAMVC-37165\.StarGate-SDD\discovery.json (written by stargate-sdd init --workspace):
alora-plus (primary, codeProfile alora), aloradatabase, alora-central-documentation, alora-plus-ui, aloraclassic (text).
Product cut: lexical + neighbors. Do NOT list stargate_answer or implement embeddings. messIA is permanently deprecated (ADR-0060). Do not implement the generic LLM client.

## Required reading (StarGate-SDD repo)
1. docs/guides/install-from-scratch.md
2. docs/CONTINUITY.md
3. docs/guides/zero-to-operator-test.md

## Goal of this session
Guide / run hands-on manual checks (CLI and/or MCP in the IDE). Do not reinstall from scratch unless something is broken.

## Checks (in order)
1. If the install is behind: re-run npx github:LivTech-Alora/stargatesdd setup (developer checkout: git pull + npm ci + npm run build, linked with setup --link)
2. CLI from the ticket folder (roots resolve from location, no env):
   - stargate-sdd doctor
   - stargate-sdd status --brief  → expect roots=discovery_config
   - stargate-sdd tools
   - stargate-sdd discover  → expect ~5 units with hasIndex
3. Search db: RPT_VISIT_NOTE_STATUS (specialist db, repo=aloradatabase)
4. Search code: ReportRepository (specialist code, repo=alora-plus)
5. Search text: oasis (specialist text, repo=alora-central-documentation)
6. neighbors on a hit id (direction in or out)
7. list --limit 20 on plus (shows file_state)
8. In the IDE (VS Code + Claude Code / Cursor): probe stargate_discover + one search; confirm 6 tools (no answer)
9. If MCP is missing: stargate-sdd doctor, Reload Window + new chat

## Constraints
- Pass the exact repo from discover — never invent nested paths
- Do not mount dbo under alora-plus
- Do not call stargate_answer or embeddings. messIA is permanently deprecated.
- Document gaps if a probe fails; do not expand scope to LLM
```
