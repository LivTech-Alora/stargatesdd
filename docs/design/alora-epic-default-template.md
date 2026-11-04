# Alora product default template (setup menu)

> Superseded in part by ADR-0057 (user-level install, cwd-derived roots): [ADR-0057](../adr/0057-user-level-install-cwd-derived-roots.md). The template now runs in `stargate-sdd init`; "sticky" companions are units in `<epic>/.StarGate-SDD/discovery.json` (relative paths), not MCP env.

**Status:** Living design note for [ADR-0048](../adr/0048-interactive-alora-product-setup-index-policies.md) Phase 0 (**locked UX SoT**).  
**Not runtime SoT** — trust `src/` when implemented; this defines the **default shape** the interactive **CLI TTY** menu presents first. Mockup: [`mockups/alora-setup-menu-mockup.html`](./mockups/alora-setup-menu-mockup.html) (design only). Implementation handoff: [`handoff-implement-adr-0048.md`](./handoff-implement-adr-0048.md).

**UX principle:** Interactive setup **confirms and remaps** a filled Alora product template — it does **not** invent product shape from an empty catalog each time.

**This setup UI step** = **core + default companions + optional connect**. It does **not** show or remap the epic/ticket folder. The epic folder comes from `init --workspace` (directory of the `.code-workspace`) and holds `discovery.json`.

## Shape (matches dogfood companions)

### Core + default companions

| Role | Basename key | Placeholder path (edit/remap) | Sticky companion? | Default specialist stance | Notes |
|------|--------------|-------------------------------|-------------------|---------------------------|-------|
| Primary | `alora-plus` | `C:\Repo\alora-plus` | Primary (first `discovery.json` unit) | `code` + `text`; `codeProfile: alora` | Mounts host for BP/DL · **required** |
| Companion | `aloradatabase` | `C:\Repo\aloradatabase` | **Yes** (checked) | `text` (+ `code` weak/default path); **prompt Include db** | Menu always offers db; never silent-default db for unknown trees |
| Companion | `alora-plus-ui` | `C:\Repo\alora-plus-ui` | **Yes** (checked) | `code` + `text` | No dedicated UI/html/css specialist (parked) |
| Companion | `alora-central-documentation` | `C:\Repo\alora-central-documentation` | **Yes** (checked) | `text` (+ weak `code` on default path) | Docs-oriented |
| Companion | `aloraclassic` | `C:\Repo\aloraclassic` | **Optional sticky** (unchecked sticky; prefer mounts) | Prefer **not** sticky index; use **mounts** | If sticky: `code` + `text`; document mounts-first |
| Mount (under plus) | `AloraBP` | `<map from aloraclassic>/…/AloraBP` | Via `mounts.json` | Indexed under plus unit | Never mount dbo / aloradatabase under plus |
| Mount (under plus) | `AloraDL` | `<map from aloraclassic>/…/AloraDL` | Via `mounts.json` | Indexed under plus unit | Same |

### Optional companions (unchecked by default)

User can enable under **Optional / More APIs**. When enabled → `discovery.json` unit + specialist default below.

| Basename key | Role | Sticky when enabled? | Default specialist when enabled |
|--------------|------|----------------------|---------------------------------|
| `webservice2` | .NET Web Services API (.NET 8) | Yes | `code` + `text` |
| `alora-gateway` | Gateway / Integration (.NET 8) | Yes | `code` + `text` |
| `alora-ai-orchestrator-api` | AI API (.NET 8) | Yes | `code` + `text` |
| `oasiscalculator` | OASIS calculations (.NET 8) | Yes | `code` + `text` |

### Connect another repo…

Generic control: operator picks **path** + optional **label**. When connected → `discovery.json` unit. Specialist default: **code + text** (unknown .NET/code). Docs-like → text-only may be offered later; keep Phase 0 simple (code+text).

### Out of this UI step

| Concern | Where it lives |
|---------|----------------|
| Epic / ticket folder (`ALORAMVC-*`) holding `discovery.json` | `init --workspace` — **not** a row in Screens B–C |
| Epic folder as a unit / `--include-workspace-dir` | `init` flag — not this template remap screen |

**Clients:** chosen once per machine by `stargate-sdd setup` (user-level MCP), not by the template.

**REJECT (unchanged):** dumping *every* remote Alora product into every epic. The template is **known default companions** + optional opt-in extras — not the whole org catalog.

## Illustrative JSON (implementation seed)

Paths are placeholders; resolver fills from `--workspace` folders, `alora-defaults` basename match, or user remap.

```json
{
  "templateId": "alora-product-v1",
  "clients": ["vscode", "claude-code"],
  "primary": {
    "key": "alora-plus",
    "pathPlaceholder": "C:\\Repo\\alora-plus",
    "codeProfile": "alora",
    "specialists": { "code": true, "text": true, "db": false }
  },
  "companions": [
    {
      "key": "aloradatabase",
      "pathPlaceholder": "C:\\Repo\\aloradatabase",
      "sticky": true,
      "defaultChecked": true,
      "specialists": { "code": true, "text": true, "db": "prompt" }
    },
    {
      "key": "alora-plus-ui",
      "pathPlaceholder": "C:\\Repo\\alora-plus-ui",
      "sticky": true,
      "defaultChecked": true,
      "specialists": { "code": true, "text": true, "db": false }
    },
    {
      "key": "alora-central-documentation",
      "pathPlaceholder": "C:\\Repo\\alora-central-documentation",
      "sticky": true,
      "defaultChecked": true,
      "specialists": { "code": "weak", "text": true, "db": false }
    },
    {
      "key": "aloraclassic",
      "pathPlaceholder": "C:\\Repo\\aloraclassic",
      "sticky": false,
      "defaultChecked": false,
      "preferMounts": true,
      "specialists": { "code": true, "text": true, "db": false }
    }
  ],
  "optionalCompanions": [
    {
      "key": "webservice2",
      "role": ".NET Web Services API (.NET 8)",
      "defaultChecked": false,
      "specialistsWhenEnabled": { "code": true, "text": true }
    },
    {
      "key": "alora-gateway",
      "role": "Gateway / Integration (.NET 8)",
      "defaultChecked": false,
      "specialistsWhenEnabled": { "code": true, "text": true }
    },
    {
      "key": "alora-ai-orchestrator-api",
      "role": "AI API (.NET 8)",
      "defaultChecked": false,
      "specialistsWhenEnabled": { "code": true, "text": true }
    },
    {
      "key": "oasiscalculator",
      "role": "OASIS calculations (.NET 8)",
      "defaultChecked": false,
      "specialistsWhenEnabled": { "code": true, "text": true }
    }
  ],
  "connectAnother": {
    "enabled": false,
    "path": null,
    "label": null,
    "specialistsWhenConnected": { "code": true, "text": true }
  },
  "mountsOnPrimary": [
    { "name": "AloraBP", "pathPlaceholder": "<map local path under aloraclassic>" },
    { "name": "AloraDL", "pathPlaceholder": "<map local path under aloraclassic>" }
  ]
}
```

## Alignment with existing CLI

| Existing surface | How the menu extends it |
|------------------|-------------------------|
| `init --workspace` / `--extra-roots` | Infer primary + companion paths from `.code-workspace` folders; write `discovery.json` units from **confirmed template companions** (+ enabled optionals / Connect another) |
| `alora-defaults` (`ALORA_UNIT_DEFAULTS`) | Reuse basename table for recognition + text-exclude seeds; template keys must stay in sync |
| Template verify | Calls `stargate-sdd init`; primary = plus, `codeProfile: alora`, ticket not a unit unless opted |
| `mounts.json` on plus | Screen confirms BP/DL paths; never invent dbo mounts |

## Specialist activation vs product presence

- **Presence:** default companions in the first table are **shown and sticky by default** (except classic prefer-mounts).
- **Optional:** API companions and Connect another are **unchecked**; enable → sticky.
- **Activation:** per-row specialist defaults above; only **db** requires an explicit Include prompt.
- Removing a companion from sticky extras is an **opt-out** remap (“exclude this unit”), not a grayed-hidden catalog row.

## Index-now default set

When operator confirms Index now, propose indexing:

1. `alora-plus` (default specialists / omit list → code+text; profile alora) **including mounts** if configured  
2. Sticky default companions with resolved paths (ui, docs, database; classic only if sticky opted)  
3. Enabled optional APIs / Connect another (code+text)  
4. `db` on `aloradatabase` **only** if Include db = Yes  

Epic folder is never proposed by **this** UI step.
