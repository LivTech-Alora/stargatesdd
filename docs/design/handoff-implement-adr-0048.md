# Handoff — Implement ADR-0048 (adr-orchestrator)

> Superseded in part by ADR-0057 (user-level install, cwd-derived roots): the template flow lives in `stargate-sdd init`; `bootstrap` was removed. See [ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md).

**Repo:** `<repos>\StarGate-SDD`  
**Purpose:** Copy the Spanish “Prompt para pegar” block (or the English body) into a **new chat** to implement ADR-0048.  
**This file is English SoT for the handoff;** the Spanish block is the user-facing paste text.

---

## Prompt para pegar

```
Implementá ADR-0048 en StarGate-SDD (<repos>\StarGate-SDD).

1) Aplicá primero stargate-north-star (.agents/skills/north-star/SKILL.md).
2) Invocá / seguí adr-orchestrator (.cursor/skills/adr-orchestrator/SKILL.md) en modo EXECUTE — solo ADR-0048.
3) SoT UX: docs/adr/0048-interactive-alora-product-setup-index-policies.md + docs/design/alora-epic-default-template.md + docs/design/mockups/alora-setup-menu-mockup.html (mockup = design-only).
4) Implementá el flujo CLI init template: TTY + --yes. NO HTML UI en MCP. NO carpeta epic en este paso. CORE alora-plus; companions default; Optional APIs (webservice2, gateway, orchestrator, oasiscalculator); Connect another repo; mounts; index-now; db opt-in por prompt.
5) VS Code + Claude Code first; no Cursor-first; no new MCP tools; extend init/alora-defaults (no fork).
6) NO implementes ADR-0047 Deferred ni improvements-backlog salvo un slice mínimo exigido por un exit criterion de 0048.
7) Tests + CONTINUITY closeout según phase-closure / adr-orchestrator. Empezá por Phase 1.
```

---

## English instructions (agent must follow)

### Preconditions

- Open **StarGate-SDD alone** (`StarGate-SDD.code-workspace` / folder).
- Read [`docs/CONTINUITY.md`](../CONTINUITY.md) next-session block.
- Do **not** read `docs/Archive/` unless closeout requires targeted archive moves.

### Mandatory skills / order

1. **Apply stargate-north-star first** — [`.agents/skills/north-star/SKILL.md`](../../.agents/skills/north-star/SKILL.md). Product cut = lexical + graph; messIA is permanently deprecated; no embeddings / answer / LLM-client investment; no new MCP tools without ADR; VS Code + Claude Code first.
2. **Invoke / follow adr-orchestrator** — [`.cursor/skills/adr-orchestrator/SKILL.md`](../../.cursor/skills/adr-orchestrator/SKILL.md) **EXECUTE** mode for **ADR-0048 only**:
   - `node .cursor/skills/adr-orchestrator/scripts/validate-adr.js 0048`
   - Implement one phase at a time; mark `[~]` then `[x]` only after verification.
   - On full ADR close: `doc-keeper` + [`.cursor/rules/phase-closure.mdc`](../../.cursor/rules/phase-closure.mdc).

### UX / design SoT (read before coding)

| Doc | Role |
|-----|------|
| [`docs/adr/0048-interactive-alora-product-setup-index-policies.md`](../adr/0048-interactive-alora-product-setup-index-policies.md) | Living ADR — phases, exit criteria, TTY Screens A–I |
| [`docs/design/alora-epic-default-template.md`](./alora-epic-default-template.md) | Product template shape (CORE + companions + optionals) |
| [`docs/design/mockups/alora-setup-menu-mockup.html`](./mockups/alora-setup-menu-mockup.html) | **Design-only** visual reference — **not** runtime |

### What to implement

- **CLI `init` template flow** — interactive **TTY** prompts + **`--yes`** non-interactive equivalents.
- Shape: **CORE** `alora-plus` (required) → **default companions** (database, ui, docs; classic prefer-mounts) → **Optional APIs** unchecked (`webservice2`, `alora-gateway`, `alora-ai-orchestrator-api`, `oasiscalculator`) → **Connect another repo…** → mounts (AloraBP/AloraDL under plus) → **index-now** confirm → attach policy / watcher hygiene per phases.
- **Include db?** remains an explicit prompt (never silent global `db`).
- **No epic / ticket folder** row or remap in this UI step (epic folder via `init --workspace`, which holds `discovery.json`).
- Extend existing **`init` / `alora-defaults`** — do not fork a parallel writer.
- Client priority: **VS Code + Claude Code first**; Cursor/Copilot secondary only.

### Explicit non-goals for this session

- Do **not** implement HTML UI inside MCP or ship the mockup as runtime.
- Do **not** make Cursor the primary operator path.
- Do **not** add MCP tools or Codegraph aliases.
- Do **not** implement Deferred **ADR-0047** or [`improvements-backlog.md`](./improvements-backlog.md) items unless ADR-0048 exit criteria truly require a **tiny** slice (state that clearly if you do).
- Do **not** dump all org products into extras; do **not** day-based watcher sleep.
- Do **not** implement the generic LLM port, embeddings, or `stargate_answer`. messIA is permanently deprecated (ADR-0060).

### Suggested phase start

- Phase 0 is **locked** (`[x]`).
- Start **Phase 1 — Template load + path remap**, then Phase 2+ as exit criteria allow.
- Prefer sequential phases over big-bang.

### Verification / closeout

- Focused tests for the phase + `npm test` when claiming phase complete.
- Refresh ADR next-session prompt and [`docs/CONTINUITY.md`](../CONTINUITY.md) after each phase (adr-orchestrator EXECUTE).
- On full ADR exit: phase-closure — Status Implemented, move to `docs/Archive/adr/`, refresh `docs/adr/README.md` + CONTINUITY, re-run `inspect-adrs.js`.
- Commit / push **only** if the user explicitly authorizes.

### Quick reject list (push back if requested mid-session)

| Ask | Response |
|-----|----------|
| HTML setup in MCP | REJECT — mockup design-only; CLI TTY |
| Epic folder in Screens B–C | REJECT — out of this UI step |
| Silent `db` for all repos | REJECT |
| New MCP tool for setup | REJECT — extend CLI |
| Implement 0047 catalog/goldens first | DEFER — not a 0048 blocker |
