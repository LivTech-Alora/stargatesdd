# Next-session prompt — Alora manual retrieval checks

Paste into a new Cursor / Claude Code chat on the Alora multi-root workspace.

```text
## Contexto
Instalación StarGate-SDD ya validada en NBJAVIGALAXY (ticket ALORAMVC-37165).
Workspace: C:\Repo\workspaces\ALORAMVC-37165\ALORAMVC-37165.code-workspace
Target: alora-plus. Companions indexados: alora-plus, aloradatabase, alora-central-documentation, alora-plus-ui, aloraclassic (text).
MCP vive SOLO en la carpeta del ticket (.vscode/mcp.json + .mcp.json) — no dual-write bajo alora-plus.
Product cut: lexical + neighbors. NO reabrir messIA / stargate_answer / embeddings.

## Lectura obligatoria (repo StarGate-SDD)
1. docs/guides/install-from-scratch.md
2. docs/CONTINUITY.md
3. docs/guides/zero-to-operator-test.md

## Objetivo de esta sesión
Guía / ejecuta checks manuales hands-on (CLI y/o MCP en el IDE). No instalar desde cero salvo que algo esté roto.

## Checks (en orden)
1. Si el checkout StarGate está atrasado: git pull + npm ci + npm run build en C:\Repo\StarGate-SDD
2. CLI (misma shell con env): STARGATE_WORKSPACE_ROOT=C:\Repo\alora-plus, EXTRA_ROOTS=companions, CODE_PROFILE=alora
   - npm run cli -- tools
   - npm run cli -- discover  → esperar ~5 units con hasIndex
3. Search db: RPT_VISIT_NOTE_STATUS (specialist db, repo=aloradatabase)
4. Search code: ReportRepository (specialist code, repo=alora-plus)
5. Search text: oasis (specialist text, repo=docs / alora-central-documentation)
6. neighbors sobre un hit id (direction in o out)
7. list --limit 20 en plus (muestra file_state)
8. En el IDE (VS Code + Claude Code / Cursor): probe stargate_discover + una search; confirmar 6 tools (sin answer)
9. Si falta MCP: Reload Window + chat nuevo; confirmar .mcp.json (con punto) en la carpeta del ticket

## Restricciones
- Pasar repo exacto desde discover — no inventar paths anidados
- No montar dbo bajo alora-plus
- No llamar stargate_answer / messIA / embeddings
- Documentar gaps si algún probe falla; no expandir scope a LLM
```
