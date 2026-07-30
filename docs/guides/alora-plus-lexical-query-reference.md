# Alora-plus lexical query reference (supplementary)

> **NOT SoT.** This guide is supplementary context for designing lexical goldens and manual A/B queries against `alora-plus`. Authoritative behavior lives in the `alora-plus` repo (code, `docs/`, and indexed artifacts). Workspace governance rules under `ALORAPLUS-MVC5-Template-Claude-SG-1/.claude/rules/` are **deprecated for architecture truth** — use them only to seed realistic query vocabulary and cross-layer themes.

**Related:** [ADR-0015](../Archive/adr/0015-alora-plus-code-manual-validation.md) (code index validation) · [ADR-0021](../Archive/adr/0021-search-telemetry-reports.md) (lexical A/B telemetry) · [search-quality-manual-tests.md](./search-quality-manual-tests.md) · [`tools/search-quality/`](../../tools/search-quality/)

---

## Objective assessment: value vs noise

| Source | Lexical search value | Noise / low signal |
|--------|---------------------|-------------------|
| `rule-alora-programming-style-guard.md` | **High** — layer names, DI rules, JSON contract fields (`Message`, `ErrorList`), service/repo constraints, folder conventions | Agent process tables, "intelligent change policy" prose |
| `rule-support-library-first-kiss.md` | **High** — concrete file paths (`alora-common.js`, `ViewModelsHelpers`, `EVVUtilsFactory`) | Mandatory pre-implementation flow, epic-workspace routing process |
| `rule-session.md` | **High** — `AloraContext`, suffixed Session keys (`IsViewSkilledNursing`), reference controllers (`OasisEController`, `SkilledNursingActionFilter`) | Hardstop / AskQuestion gates, PR micro-checklist |
| `rule-stack.md` | **Medium** — stack tokens (Ninject, EF DB First, FluentValidation, SignalR), layer flow string | "Do NOT introduce replacements" governance |
| `rule-csharp-style.md` | **Low–medium** — naming patterns (`I*Repository`, `_unitOfWork`) useful for symbol queries | Member ordering, `var` policy — rarely appear in search queries |
| `rule-brownfield-csharp-editing.md` | **Low** for goldens — confirms minimal-diff culture, not searchable vocabulary | Entire file is process/safety |
| `brownfield-core.md` | **Low** — English-only, KISS spirit | Eight non-negotiables are agent guardrails, not code tokens |
| `docs/COMMANDS.md` (epic workspace) | **Low for StarGate index** — pipeline / slash-command names are epic orchestration, not `alora-plus` symbols | Out of scope for StarGate goldens unless the epic workspace is intentionally indexed |

**Bottom line:** Rules that name **real paths, types, methods, Session keys, and layer boundaries** help craft queries that mirror how developers actually search brownfield MVC5 code. Rules about **confirm-first, minimal diff, pipeline gates, and git workflow** do not improve lexical benchmarking — they add false positives if indexed as text in the epic workspace.

---

## Governance concepts → query themes

| Governance concept | Where it appears | Lexical golden theme | Specialist |
|--------------------|------------------|----------------------|------------|
| Layer flow `Controller → Services.Abstract → DataServices → DataLayer` | style-guard, stack | Trace save/query path; find service bypass | code |
| No `IQueryable<T>` from services/repos | style-guard, csharp-style | Materialization boundary; `ToList()` inside repo | code |
| Service ctor: repos only, no `I*Service` | style-guard | Circular DI risk; constructor injection patterns | code |
| Support library catalog | support-library-first | Shared UI/Ajax (`aloraCommon`, `aloraLookup`), ViewModel helpers | code + text |
| JSON response contract | style-guard | `Message`, `Details`, `ErrorList`, `fail` shape | code |
| Complex grid → SP / `SummaryRepository` | style-guard checklist | Grid data path vs LINQ in controller | code |
| `AloraContext` vs raw `Session["UM"]` | session rule | Tenant/UM access; `StoreUMInSession` | code |
| Suffixed flow flags `{Flag}{Feature}{id}` | session rule | ViewOnly / QA Center / CareConnect patterns | code |
| Reference flows A/B/C | session rule | `SkilledNursingController.ViewOnly`, `VerbalOrderController.TabVerbalOrder` | code |
| MVC5 + Ninject + EF DB First | stack | Binding artifacts, `WebUI` vs `DataLayer` projects | code |
| Epic pipeline / slash commands | epic workspace only | **Out of scope** for StarGate `alora-plus` goldens — not indexed app symbols | — |

---

## Example complex query prompts (for goldens)

Use with `"mode": "lexical"`, explicit `"repo": "C:/Repo/alora-plus"`, and tags from [ADR-0021](../Archive/adr/0021-search-telemetry-reports.md). Adjust `expectedPath` after a baseline run — these are **design starters**, not verified goldens.

### Architecture / layers

| ID | Query prompt | Expected signal (operator note) |
|----|--------------|--------------------------------|
| A1 | `Services.DataServices constructor inject repository not IService` | Service layer DI pattern; no service-in-service ctor |
| A2 | `controller bypass service save business data` | Thin controller; `Services.Abstract` call sites |
| A3 | `DataLayer repository materialize IEnumerable not IQueryable` | Repo return-type boundary |
| A4 | `Ninject interface binding WebUI` | DI binding / `interface-binding` enricher edges |

### Support library / frontend shared code

| ID | Query prompt | Expected signal (operator note) |
|----|--------------|--------------------------------|
| S1 | `alora-common.js Ajax modal toastr` | `Scripts/alora-common.js` shared UI wrappers |
| S2 | `aloraLookup select2 remote options` | `Scripts/alora-lookup.js` lookup pattern |
| S3 | `ViewModelsHelpers PatAdmViewModelHelper mapping` | `Infrastructure/ViewModelsHelpers` orchestration |
| S4 | `EVVUtilsFactory AloraWebApp.WebUI Utils Evv` | EVV helper factory layer |

### Session / flow flags

| ID | Query prompt | Expected signal (operator note) |
|----|--------------|--------------------------------|
| SE1 | `AloraContext StoreUMInSession UM` | `Utils/AloraContext.cs` — not raw `Session["UM"]` |
| SE2 | `IsViewSkilledNursing suffixed Session key` | ViewOnly flow; suffixed per-document flag |
| SE3 | `OasisEActionFilter default init IsView` | ActionFilter Session default-in pattern |
| SE4 | `VerbalOrderController TabVerbalOrder QaSession POST re-check` | QA Center flow; POST Session re-read |

### DB boundary / SQL (code specialist only; no `db` specialist)

| ID | Query prompt | Expected signal (operator note) |
|----|--------------|--------------------------------|
| D1 | `PRC_GET_OASIS CommandSolver calls-sql-strong` | Stored proc call site (ADR-0015 spot-check) |
| D2 | `SummaryRepository complex grid stored procedure` | Grid SP path vs controller LINQ |
| D3 | `SqlCommand IDbCommand DataLayer` | Persistence boundary types |

### UI / MVC surface

| ID | Query prompt | Expected signal (operator note) |
|----|--------------|--------------------------------|
| U1 | `GetRuleViolations ViewModel validation fail JSON` | Server-side validation + `fail` response |
| U2 | `Scripts views js feature folder per-screen` | `Scripts/views/js/<Feature>/` convention |
| U3 | `exposes-endpoint Account Login route` | MVC route / controller action enrichment |

### Epic workspace process (not golden material)

Do **not** add goldens from epic slash-commands, wiring TODOs, or pipeline gate names. Those tokens live outside the `alora-plus` index and are out of scope for StarGate lexical benchmarks. Keep goldens on **paths, types, Session keys, and layer boundaries** above.

---

## What does NOT help lexical search

Do **not** derive goldens from:

- **Brownfield safety prose** — "confirm before delete", "minimal diff", "read-only database" (agent policy, not searchable implementation).
- **Epic pipeline / process gates** — mandatory planning steps, plan vs build mode, Jira sync workflow (orchestration, not `alora-plus` symbols).
- **Cross-tool parity** — Cursor vs Claude slash-command mapping.
- **External graph / neighbor ops** — third-party regression checklists and neighbor tools outside StarGate `stargate_neighbors` / `alora-plus` symbols.
- **Style ordering rules** — modifier order, one-declaration-per-line (rarely distinguish retrieval).
- **Duplicate content** — style-guard, stack, and csharp-style repeat layer/DI rules; one golden per **distinct token cluster** is enough.

Indexing the epic workspace **alongside** `alora-plus` can pollute multi-repo runs unless `repo` is always explicit ([Beta exit item 2](../../docs/CONTINUITY.md)).

---

## Recommended golden file layout

Copy [`tools/search-quality/goldens.json`](../../tools/search-quality/goldens.json) contract:

```json
{
  "contract": {
    "mode": "lexical",
    "limit": 10,
    "repo": "C:/Repo/alora-plus"
  }
}
```

Run baseline (requires `tools/search-quality/goldens-alora.json` and an indexed `alora-plus`):

```powershell
cd C:\Repo\StarGate-SDD
$env:STARGATE_CODE_PROFILE = "alora"
$env:STARGATE_WORKSPACE_ROOT = "C:\Repo\alora-plus"
node tools/search-quality/run-goldens.mjs --run-label before --goldens tools/search-quality/goldens-alora.json --repo C:/Repo/alora-plus
stargate-sdd report search --format json --workspace C:\Repo\alora-plus --mode lexical --run-label before
```

Prerequisites: `STARGATE_CODE_PROFILE=alora`, embeddings disabled, `lexicalReady: true` per [ADR-0015](../Archive/adr/0015-alora-plus-code-manual-validation.md). Optional per-repo path exclusions (`text-exclude.json`): [ADR-0022](../Archive/adr/0022-per-repo-text-exclude-paths.md) + code hard-skip [ADR-0029](../Archive/adr/0029-code-path-exclude-hard-skip.md) (Grunt bundles: `Scripts/site.js`, etc.).

---

## Maintenance stance

| Keep | Refresh when | Drop |
|------|--------------|------|
| Path/symbol tables in this doc | Major Alora folder moves or renames | Process-only rule summaries |
| Example query IDs A1–U3 | After first baseline run replaces expected paths | Duplicate of ADR-0015 validation log |
| Links to ADR-0015 / 0021 / goldens kit | ADR closeout or harness contract change | Workspace rule files as SoT |

**Validate in code:** After drafting goldens from this doc, confirm top hits against a real index run — governance vocabulary may lag renamed controllers or retired Session keys.

---

## See also

- [ADR-0015 — Alora-plus code manual validation](../Archive/adr/0015-alora-plus-code-manual-validation.md)
- [ADR-0021 — Search telemetry reports](../Archive/adr/0021-search-telemetry-reports.md)
- [Search quality manual tests](./search-quality-manual-tests.md)
- [`tools/search-quality/README.md`](../../tools/search-quality/README.md)
