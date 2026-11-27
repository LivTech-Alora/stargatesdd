# StarGate-SDD documentation

Live documentation for the **StarGate-SDD** standalone package: per-repository indexing and **lexical** retrieval (+ code graph neighbors) for AI coding agents.

**New session?** Start with [`CONTINUITY.md`](./CONTINUITY.md) (handoff, MCP contract, backlog, constraints).

**Code is the source of truth.** Docs explain intent and contracts; when they disagree with `src/`, trust the code.

## Layout

| Path | Role |
|------|------|
| [`guides/`](./guides/) | Operator guides — start with [`guides/install-from-scratch.md`](./guides/install-from-scratch.md) |
| [`design/`](./design/) | Living design notes (roots, durable jobs, job map) |
| [`llm-provider-port.md`](./llm-provider-port.md) | Dormant generic LLM port (version 2, [ADR-0060](./adr/0060-deprecate-messia-generic-llm-port.md); not an install requirement) |
| [`messia-api-contract.md`](./messia-api-contract.md) | messIA deprecation pointer (not a future contract) |
| [`adr/`](./adr/) | **Pending** Architecture Decision Records only |
| [`Archive/`](./Archive/) | **Historical** — implemented ADRs, superseded plans |

### Archive policy

`docs/Archive/` holds decisions and plans that are **already implemented or superseded**. Do **not** treat Archive as SoT for runtime behavior. Agents must **not** read/list/search it unless the user asks for historical review; exclude `docs/Archive/**` from repo-wide searches. Prefer:

1. Current code under `src/`
2. Active docs at docs root / `guides/` / `design/` / pending `adr/` / `CONTINUITY.md`
3. Archive only when explicitly reviewing history

Pre-commit / milestone hygiene: project skill **doc-keeper** (`.cursor/skills/doc-keeper`).

## Quick links

- Session handoff: [`CONTINUITY.md`](./CONTINUITY.md)
- Package overview: [`../README.md`](../README.md)
- **Install from scratch:** [`guides/install-from-scratch.md`](./guides/install-from-scratch.md)
- Smoke / sign-off: [`guides/zero-to-operator-test.md`](./guides/zero-to-operator-test.md)
- Folder mounts are not in this version: [`guides/satellite-mounts.md`](./guides/satellite-mounts.md)
- Code enrichers: [`guides/code-enrichers.md`](./guides/code-enrichers.md)
- Install is `npx github:LivTech-Alora/stargatesdd setup` (no npm publish; [ADR-0057](./adr/0057-user-level-install-cwd-derived-roots.md))

```powershell
npx github:LivTech-Alora/stargatesdd setup
npx github:LivTech-Alora/stargatesdd setup --yes
stargate-sdd init --workspace <ticket>.code-workspace
```

`stargate-sdd init` without `--yes` opens the localhost page. `--yes` stays on the CLI and does not open a browser. Full steps: [`guides/install-from-scratch.md`](./guides/install-from-scratch.md).
- Dormant generic LLM port: [`llm-provider-port.md`](./llm-provider-port.md). messIA deprecation pointer: [`messia-api-contract.md`](./messia-api-contract.md)
- Implemented ADRs: [`Archive/adr/`](./Archive/adr/) (closed through **0036**)
- Pending ADRs: [`adr/`](./adr/) (**0048** operator test; **0053** blocked on that sign-off; **0049** VSIX smoke; **0054**/**0055** independent EXECUTE; 0047 Deferred → [`design/improvements-backlog.md`](./design/improvements-backlog.md); see [`adr/README.md`](./adr/README.md))
- Design / improvements: [`design/`](./design/) (incl. [`improvements-backlog.md`](./design/improvements-backlog.md))
