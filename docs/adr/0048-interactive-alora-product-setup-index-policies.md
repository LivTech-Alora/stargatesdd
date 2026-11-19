# ADR-0048 — Interactive Alora product template setup menu

**Status:** Pending
**Amended by [ADR-0057](./0057-user-level-install-cwd-derived-roots.md) (2026-11-03):** the template flow runs under `stargate-sdd init` (repo / epic scope) and writes `discovery.json` with relative paths instead of MCP `STARGATE_*` env; `bootstrap` and project MCP writes are removed; machine `setup` only installs and registers.
**Amended by [ADR-0061](../Archive/adr/0061-remove-folder-mounts.md) (2026-11-16):** Screen E, `--mounts` / `--no-mounts` / `--classic-sticky`, and `mounts.json` are removed. Sign-off does not ask for classic mounts. `aloraclassic` stays an optional companion (sticky default N; the TTY can opt in). Do not archive this ADR from 0061.
**Amended by [ADR-0062](../Archive/adr/0062-ticket-init-localhost-page.md) (2026-11-17):** the "HTML mockup is design-only / HTML setup UI REJECT" rule is superseded only for the ticket `init` page. Interactive `init` reuses the existing one-shot localhost page. Machine `setup` stays as it is. The TTY checklist below is not a PASS. Do not archive this ADR from 0062.
**Date:** 2026-08-09
**Architect: NOW — operator-test gate for Alora product template setup (confirm/remap paths, specialist toggles, mounts, index-now); VS Code + Claude Code first; extend bootstrap/setup/alora-defaults — do not fork; REJECT dump-all org catalog, day-based watcher sleep, HTML UI in MCP, Cursor-first, new MCP tools. This setup step = CORE + default companions + optional connect — not epic path mapping. Sign-off here is also ADR-0053 Phase 3.**

## Objective

Ship an interactive **Alora product template setup menu** on `setup` (and thin `bootstrap` reuse) so operators:

1. See a **filled default config** matching the dogfood companion layout (plus + default companions + mounts recipe + clients)
2. **Remap** placeholder / wrong / missing local paths — not invent shape from an empty catalog
3. Confirm **specialist activation** (especially Include db on `aloradatabase`)
4. Confirm classic **BP/DL mounts** under plus
5. Optionally enable **extra API companions** or **Connect another repo…**
6. Choose **index now** / **index on attach** with explicit confirm (no silent dump-all)
7. Register **VS Code + Claude Code** first (project MCP)

…without silent cross-repo index, silent global `db`, or calendar watcher sleep.

**Runtime:** **CLI TTY** prompts on `setup` / `bootstrap` (plus `--yes` non-interactive flags). The HTML mockup is **design-only** — never ship HTML UI inside MCP or as the setup runtime.

**Superseded for ticket init by [ADR-0062](../Archive/adr/0062-ticket-init-localhost-page.md):** interactive `init` uses the existing one-shot localhost page. The mockup may be that page's design source. This rejection stays in force for any other HTML UI. Machine `setup` already has its page ([ADR-0057](./0057-user-level-install-cwd-derived-roots.md)). `--yes` stays the non-interactive path. The TTY checklist is not a PASS.

**This UI step does not map the epic/ticket folder.** Epic/ticket MCP home may still be set via `--workspace` / bootstrap elsewhere; Screens B–C here are **CORE + companions + optional connect** only.

## Context

- Today `setup` is interactive for MCP clients + scope; companions come from `--workspace` / `--extra-roots`; Alora text-exclude seeds exist (`alora-defaults.ts`). It does **not** present a product-shaped default summary, specialist activation, mounts, or index-now.
- Dogfood Environment reports already show plus + extras (ui, docs, classic, database) + mounts — operators remap machines, they do not rebuild the product map each time.
- Auto-index policy already: `off` | `ask` | `missing-text` (ADR-0019). FS watcher runs for MCP lifetime (ADR-0040); dies with process.
- `text` is always on when `specialistIds` omitted; operators **can** exclude `text` via explicit list (`docs/design/index-unit-roots.md`).
- `db` is opt-in (ADR-0035). Full db daily readiness (catalog export / goldens) is **Deferred** — [`ADR-0047`](./0047-database-specialist-alora-daily-readiness.md) → [`improvements-backlog.md`](../design/improvements-backlog.md). Menu always offers Include db; user decides. **0047 does not block this ADR.**
- **UX SoT (locked for implementation):**
  - Template: [`docs/design/alora-epic-default-template.md`](../design/alora-epic-default-template.md)
  - Mockup (design only): [`docs/design/mockups/alora-setup-menu-mockup.html`](../design/mockups/alora-setup-menu-mockup.html)
  - Screens A–I below (TTY contract)
- Research + critique: [`docs/design/alora-db-and-interactive-setup-research.md`](../design/alora-db-and-interactive-setup-research.md) (grayed-only-plus+db framing **superseded** by this ADR’s template-default approach).
- **Operator-test gate (NOW).** Phases 0–5 are coded. Do not archive until manual checklist PASS. ADR-0053 Phase 3 is this same sign-off.

## Decision

### 1. Default shown config = Alora product template (not empty wizard)

Interactive = **confirm / adjust defaults**, not pick products from zero.

Canonical roles, basename keys, specialist defaults, mounts, and clients live in [`alora-epic-default-template.md`](../design/alora-epic-default-template.md). Summary:

| Role | Basename key | Sticky companion? | Default specialist stance |
|------|--------------|-------------------|---------------------------|
| **CORE** Primary | `alora-plus` | Primary root | `code` + `text`, profile `alora` |
| Companion (default checked) | `aloradatabase` | **Yes** | `text` (+ code on default path); **prompt Include db** |
| Companion (default checked) | `alora-plus-ui` | **Yes** | `code` + `text` |
| Companion (default checked) | `alora-central-documentation` | **Yes** | `text` (+ weak code) |
| Companion (default prefer-mounts) | `aloraclassic` | Prefer **mounts**, optional sticky | If sticky: `code` + `text` |
| Optional companion (unchecked) | `webservice2` | Only if enabled | `code` + `text` |
| Optional companion (unchecked) | `alora-gateway` | Only if enabled | `code` + `text` |
| Optional companion (unchecked) | `alora-ai-orchestrator-api` | Only if enabled | `code` + `text` |
| Optional companion (unchecked) | `oasiscalculator` | Only if enabled | `code` + `text` |
| Ad-hoc | Connect another… | Sticky extra when connected | `code` + `text` (unknown .NET/code); text if docs-like later |
| Mounts on plus | `AloraBP`, `AloraDL` | via `mounts.json` | Indexed under plus unit |

**Not in this setup UI:** epic / ticket folder path. Bootstrap / `--workspace` may still set MCP home on the epic; do **not** show `Epic: <repos>\workspaces\ALORAMVC-NNNN` as a row or step here.

**Path placeholders** in the menu (examples): `<repos>\alora-plus`, `<repos>\aloradatabase`, … or `<map local path>` when unknown. Prefer fill-from `--workspace` / existing extras when present.

**REJECT:** dumping all remote Alora org products into every epic `STARGATE_EXTRA_ROOTS`. Template = **known default companions** + optional opt-in extras — not the whole catalog.

### 2. Supersedes earlier “grayed = only plus+db” framing

Earlier Phase 0 copy treated ui / classic / docs as **grayed** (path optional; no sticky / no index-now). That conflicts with the dogfood layout the user runs.

| Prior framing | This decision |
|---------------|---------------|
| Active NOW = plus + db only; others grayed/hidden | **Template includes** ui, docs, classic (and database) as default companions |
| Grayed = not sticky / not index-now | Default companions are **shown sticky by default**; operator may **exclude** a row |
| Specialist activate NOW = plus + db only | **Product presence ≠ specialist activation**; db still prompted; ui/docs get code+text or text as in template |

“Grayed” language is retired for default companion presence. Optional APIs (webservice2, gateway, AI API, oasiscalculator) and **Connect another…** are unchecked by default — opt-in append, not the primary sticky set.

### 3. Specialists

- **`alora-plus`:** code (alora profile) + text (default omit path).
- **`aloradatabase`:** always offer **Include db specialist?** — default **Yes** when `.sqlproj` / dbo layout detected; else ask with default **N** for unknown trees. Never silent-default `db` globally.
- **`alora-plus-ui`:** code + text (no html/css/UI specialist — parked).
- **`alora-central-documentation`:** text (+ weak code on default path).
- **`aloraclassic`:** prefer mounts under plus; if sticky companion opted, code + text.
- **Optional APIs** (`webservice2`, `alora-gateway`, `alora-ai-orchestrator-api`, `oasiscalculator`): when enabled → sticky + `code` + `text`.
- **Connect another…:** path + optional label → sticky `STARGATE_EXTRA_ROOTS`; default `code` + `text` (keep simple; docs-like → text later if needed).
- **`text`:** on default path (omit `specialistIds`); advanced omit only via explicit flags — no heavy per-language multi-checkbox.
- Never silent-default `db` for unknown repos.

### 4. Index policies

- **Index now:** after successful setup write, TTY confirm listing units + specialist stance; run only on **Yes**. No silent dump-all.
- Default index-now set = primary + sticky companions with resolved paths (+ db on database only if confirmed). Classic sticky only if opted. Optional APIs / Connect another only when enabled. Epic folder never part of this UI’s index-now list.
- **Index on attach:** extend ADR-0019 carefully — prefer `ask` or new `missing-index`; align with `use` / verify activate. Never silent full index of unscoped roots.

### 5. Watcher idle

- **REJECT** “sleep after X days without modifications.”
- **NOW:** watch only resolved index-unit roots; when a unit leaves roots/active-context, drop its watcher; keep `STARGATE_WATCH=0`.
- Idle-after-N-minutes = improvements P3 only.

### 6. Mounts

- Default recipe: classic **AloraBP** / **AloraDL** under plus → write `alora-plus/.StarGate-SDD/mounts.json`.
- Present suggested paths when classic root is known; allow remap / skip.
- Never invent dbo / `aloradatabase` mounts under plus. File remains SoT.

### 7. Clients

- **VS Code + Claude Code first** (project `.mcp.json` / global + active-context per ADR-0023/0041). Epic MCP home remains a bootstrap/`--workspace` concern — not a path row in this menu.
- Cursor / Copilot remain secondary picks in the same client screen (existing ADR-0018 behavior). **No Cursor-first** docs or defaults.

### 8. Extend existing surfaces (no fork)

| Surface | Menu relationship |
|---------|-------------------|
| `bootstrap --workspace` | Prefer path inference from workspace folders; keep verify contract (plus target, profile alora, ticket not in extras) |
| `setup` | Interactive **TTY** path becomes template summary → remap → specialists → mounts → index; `--yes` keeps non-interactive flags |
| `alora-defaults` / `ALORA_UNIT_DEFAULTS` | Basename recognition + text-exclude seeds; keep keys in sync with template (incl. optional API keys when recognized) |
| verify-stargate / `verifyBootstrap` | Same post-write checks; menu must not invent a second MCP contract |

### 9. Ownership

- This ADR **owns** the product-template contract (what `init` confirms and writes). [ADR-0062](../Archive/adr/0062-ticket-init-localhost-page.md) owns the ticket-init page runtime.
- ADR-0047 content is improvements — **not** a dependency gate for any phase.
- `--yes` stays non-interactive. The TTY is no longer the interactive runtime for ticket init ([ADR-0062](../Archive/adr/0062-ticket-init-localhost-page.md)). The HTML rejection in this ADR remains for any UI other than that page.

## Non-goals

- Showing or remapping the epic/ticket folder in **this** setup UI step (**REJECT** for Screens B–C)
- Dump-all Alora org products into epic MCP (**REJECT**)
- Day-based watcher sleep / always-on OS service (**REJECT**)
- Silent `db` default for all repos (**REJECT**)
- Empty multi-screen “build catalog from scratch” as the default UX (**REJECT** — template first)
- HTML setup UI in MCP, or a second browser UI besides the ticket-init page in [ADR-0062](../Archive/adr/0062-ticket-init-localhost-page.md) (**REJECT** — that page reuses the existing setup server; the mockup is its design source)
- Cursor-first operator path (**REJECT** — VS Code + Claude Code first)
- New MCP tools; Codegraph aliases; a live LLM client / embeddings / answer (messIA is permanently deprecated, ADR-0060)
- Handlebars custom parser, UI specialist, html/css activation, plus graph dogfood, catalog export/goldens (**improvements / parked** — do not absorb unless a tiny slice is required by an exit criterion)
- Implementing Deferred ADR-0047 / improvements backlog as part of this ADR

## Phase 0 — UX contract (menu flow) — LOCKED SoT

**Status:** `[x]` — UX SoT locked for implementation (TTY Screens A–I + template + mockup). Coding starts at Phase 1.

Exact TTY screens / prompts. Copy is English (repo artifacts). Implementation may use numbered lists or simple select.

**Primary flow order:** default config summary → remap missing/wrong paths (+ optional companions) → optional specialist toggles (esp. db) → mounts confirm → index-now confirm → write MCP / active-context / mounts.

### Screen A — Clients (keep ADR-0018, VS Code + Claude Code first)

```
StarGate setup — MCP clients
  [x] VS Code (Claude Code extension)   ← default recommended
  [ ] Cursor
  [ ] Copilot / other
Scope: project | global  (prefer project pin, or global+active-context per docs)
```

### Screen B — Default product template summary (filled first)

```
Alora product template — review defaults (edit paths on next screen)

  Primary:  <repos>\alora-plus                   code+text, profile=alora
  Extras:   aloradatabase, alora-plus-ui,
            alora-central-documentation
            aloraclassic (prefer mounts; sticky optional)
  Optional: (none checked) webservice2, alora-gateway,
            alora-ai-orchestrator-api, oasiscalculator
            + Connect another repo…
  Mounts:   AloraBP + AloraDL under alora-plus
  Clients:  VS Code + Claude Code

  Paths may be placeholders — remap what differs on this machine.
  Continue? [Y/n]
```

Rules:

- Prefer pre-fill from `--workspace` folder list / existing env when available.
- Escape hatch: “Custom / non-Alora setup” skips template and keeps generic ADR-0018 setup.
- **Do not** list epic/ticket path on this screen.

### Screen C — Remap paths (companions visible, not grayed)

```
Remap local paths (Enter = keep; "-" = exclude from sticky extras)

  CORE
  1. alora-plus                      [<repos>\alora-plus]              required

  DEFAULT COMPANIONS
  2. aloradatabase                   [<repos>\aloradatabase]
  3. alora-plus-ui                   [<repos>\alora-plus-ui]
  4. alora-central-documentation     [<repos>\alora-central-documentation]
  5. aloraclassic                    [<repos>\aloraclassic]            (sticky? [n/Y] if path set — default N, prefer mounts)

  OPTIONAL / MORE APIs (unchecked by default)
  6. webservice2                     [.NET Web Services API]           [ ] enable → code+text
  7. alora-gateway                   [Gateway / Integration]           [ ] enable → code+text
  8. alora-ai-orchestrator-api       [AI API]                          [ ] enable → code+text
  9. oasiscalculator                 [OASIS calculations]              [ ] enable → code+text
 10. Connect another repo…           [path] [optional label]           → sticky STARGATE_EXTRA_ROOTS
```

Rules:

- Require path for `alora-plus` in Alora template mode.
- Validate path exists; warn if basename does not match expected key (allow override).
- Exclude removes unit from sticky extras / index-now proposal — does not hide the template row.
- Optional rows: enable + path → sticky; leave unchecked → not in extras / not index-now.
- Connect another: path required when used; optional label for display; specialist default code+text.
- Sync basename keys with `ALORA_UNIT_DEFAULTS` when seeding text-exclude.
- **No epic folder row** on this screen.

### Screen D — Specialist confirms

```
Specialists

  alora-plus
    code profile = alora (auto)
    text = ON (default path). Omit only with advanced --specialistIds.

  aloradatabase
    Include db specialist? [Y/n]     ← user decides; default Y if .sqlproj/dbo detected, else default N
    (text/code remain on default path regardless)

  alora-plus-ui / docs / classic (if sticky) / enabled optional APIs / Connect another
    code+text or text per template — no per-language multi-checkbox
```

Advanced escape: document CLI flags only.

### Screen E — Mounts (under plus; default recipe offered)

```
Classic mounts on alora-plus? [Y/n]   ← default Y when classic path known

  AloraBP path: [<map from aloraclassic or placeholder>]
  AloraDL path: [<map from aloraclassic or placeholder>]

  Writes: <alora-plus>/.StarGate-SDD/mounts.json
  Prefer mounts over sticky-indexing whole aloraclassic.
  Never mounts aloradatabase / dbo under plus.
```

### Screen F — Index now (explicit confirm)

```
Index now?

  Units to index:
    - alora-plus        specialistIds: (default = code+text via omit)  profile=alora
                        mounts: AloraBP, AloraDL (if configured)
    - aloradatabase     + db only if Include db = Yes; else warn “db search will be empty”
    - alora-plus-ui     default code+text
    - alora-central-documentation   text (+ weak code)
    - aloraclassic      only if sticky opted; else skip (covered by mounts)
    - <optional APIs / Connect another>  only if enabled — code+text

  Proceed? [y/N]
```

On **No**: print pasteable `stargate-sdd index …` commands. On **Yes**: run sequential index; surface failures per unit; do not abort MCP write if index fails (config already saved).

### Screen G — Index on attach (policy)

```
When a unit is attached / activated later:

  ( ) off
  (•) ask          ← default recommended
  ( ) missing-text
  ( ) missing-index  ← only if Phase 3 implements new enum; else omit from menu
```

Never silent full index of unknown large trees. Align with ADR-0019 + activate/`use`.

### Screen H — Watcher (informational + opt-out)

```
File watcher: ON for resolved index-unit roots while MCP runs.
  - Not day-based sleep
  - Unit dropped from roots/active-context → watcher removed
  Disable: STARGATE_WATCH=0

  Continue with watcher enabled? [Y/n]
```

### Screen I — Summary

Print: clients written, paths → extras/active-context, mounts path if any, specialist choices, index-now result, next steps (doctor, smoke guide). Link satellite-mounts + install guide + product template note.

### `--yes` / non-interactive

Flag equivalents (Phase 1+): catalog paths via env/flags / workspace inference; `--include-db` / `--no-db`; `--index-now` / `--no-index-now`; mounts paths optional; optional API extras via flags/env. Defaults must not silent-index or silent-enable db for unknown repos. Prefer extending bootstrap’s forced setup argv rather than a parallel writer.

### Phase 0 verification

- UX SoT locked: Screens A–I + [`alora-epic-default-template.md`](../design/alora-epic-default-template.md) + mockup (design only).
- No further UX redesign required before Phase 1 coding.
- Mockup: [`docs/design/mockups/alora-setup-menu-mockup.html`](../design/mockups/alora-setup-menu-mockup.html) — design source for the ticket-init page in [ADR-0062](../Archive/adr/0062-ticket-init-localhost-page.md). Not a second UI, and not an MCP UI.

## Phases

- [x] **Phase 0 — UX contract** — Screens A–I + [`alora-epic-default-template.md`](../design/alora-epic-default-template.md) + mockup (design only). Verify: UX SoT locked; TTY contract + template table ready for coding.
- [x] **Phase 1 — Template load + path remap** — Interactive TTY (and `--yes` equivalents) load product template, resolve/remap paths into `EXTRA_ROOTS` / active-context / workspace sticky env; seed via `alora-defaults`. Verify: unit tests with injected `ask`; bootstrap still ticket-MCP-home outside this UI; exclude row drops sticky companion; optional enable adds sticky; **no epic row**; CORE `alora-plus` required.
- [x] **Phase 2 — Specialist + index-now** — Persist or pass-through specialistIds for db unit; optional immediate index of **confirmed sticky** units. Verify: aloradatabase index includes `db` when answered yes; plus uses alora profile; companions index per template; `npm test`.
- [x] **Phase 3 — Attach policy** — Spec + implement smallest extension of ADR-0019 (`ask` default; omit new `missing-index` enum). Verify: no silent full index of unscoped roots; docs updated (`index-unit-roots.md`).
- [x] **Phase 4 — Watcher roots hygiene** — Ensure watcher setRoots drops removed units; document REJECT of day-sleep; optional status stderr clarity. Verify: unit tests for setRoots; design note update.
- [x] **Phase 5 — Mounts prompts** — Superseded by [ADR-0061](../Archive/adr/0061-remove-folder-mounts.md). Do not verify Screen E or a written `mounts.json` on sign-off.

**Status note:** Implementation of the template contract is complete. Do **not** archive / mark Implemented until an operator records the write outcomes. Do **not** continue the TTY checklist and do **not** mark it PASS. Interactive runtime is [ADR-0062](../Archive/adr/0062-ticket-init-localhost-page.md).

## Exit criteria

1. Greenfield operator sees **filled product template** first (CORE `alora-plus` + default companions) and can remap paths without hand-editing MCP JSON for companions.
2. Choosing db for `aloradatabase` results in index with `db` without making `db` a global default.
3. Default companions (ui, docs, database; classic per opt) are sticky/indexable by default policy — not hidden behind grayed-only-plus+db.
4. Optional APIs / Connect another are unchecked by default and only sticky when enabled.
5. This setup UI does **not** present epic folder path mapping.
6. Index-now is explicit (confirm); attach policy never silently indexes unknown large trees.
7. Watcher behavior documented as roots/MCP-lifetime bound — no day-based sleep shipped.
8. VS Code + Claude Code remain first-class client path; bootstrap/setup/alora-defaults extended, not forked.
9. `--yes` stays the non-interactive path. Interactive ticket init is the localhost page in [ADR-0062](../Archive/adr/0062-ticket-init-localhost-page.md), not the TTY checklist. Six MCP tools unchanged; `npm test` green; CONTINUITY + install guide updated on closeout. Do not mark the TTY checklist PASS.

## Pending decisions and gaps

### Core pending

- ~~Whether bootstrap gains the full interactive menu or stays thin wrapper calling setup after workspace inference.~~ **Resolved:** bootstrap stays thin wrapper → forced `setup --yes --quick` which runs the Alora template non-interactively; TTY menu lives on `setup` without `--yes`.
- ~~Default for `aloraclassic` sticky: **N** (mounts-first) vs **Y** when path resolves.~~ **Superseded by ADR-0061:** sticky default stays **N**. `--classic-sticky` is removed. The TTY can still opt classic in as its own companion unit.

### Open questions

- Persist per-repo specialist preference under `.StarGate-SDD/` vs only pass-through on index-now? **Current:** pass-through on index-now only (`--include-db` / Screen D); no per-repo specialist file yet.
- ~~Is `missing-index` worth a new policy enum value vs teaching `ask` + activate hooks?~~ **Resolved (Phase 3):** omit `missing-index`; default **`ask`**.
- Exact basename detection heuristics for “Alora template mode” vs generic setup (workspace has `alora-plus` folder?). **Current:** target basename `alora-plus` OR workspace lists it OR `--alora-template`; escape `--no-alora-template` / Screen B “n”.
- Weak-code on docs: omit `specialistIds` (code+text) vs explicit text-only for that unit? **Current:** omit (default code+text path).
- Placeholder paths for optional API repos when not on disk? **Current:** require path when enabling; skip if missing.

### Nice-to-have

- Idle pause after N minutes (improvements P3)
- Non-interactive JSON profile `~/.stargate/alora-products.json` (improvements P3)
- Doctor/discover sqlproj hint (improvements P1 — not blocking)

## Next-session prompt

1. **Starting state** — ADR-0048 still **Pending** (not archived). Phases 0–5 implemented. The TTY checklist is **not** a PASS. [ADR-0062](../Archive/adr/0062-ticket-init-localhost-page.md) supersedes only the HTML-rejection rule for the ticket `init` page. ADR-0053 code is in-tree. Do **not** close/archive from this note.
2. **Session objective** — Do not continue the manual TTY checklist. Interactive ticket init is the ADR-0062 page (Implemented). `--yes` stays the non-interactive path. An operator record of the write outcomes can close this ADR. That record is not here. Do not mark the TTY checklist PASS.
3. **Core pending** / **Open questions** / **Nice-to-have** — template decisions stay. Interactive runtime moved to ADR-0062. Do not mark the TTY checklist PASS. Optional specialist persistence file stays nice-to-have.
4. **Exit criteria** — Operator record of the template outcomes (`discovery.json`, no `mounts.json`, no MCP write) after the ADR-0062 page exists. The old TTY checklist is not that record. Six MCP tools unchanged. No epic row in the template contract.
