# Configuration precedence

How StarGate decides **which units to index**. VS Code + Claude Code first (project `.mcp.json`). Cursor is secondary.

**SoT:** `src/domain/discovery-config.ts` and `src/domain/index-unit.ts`. This guide matches code.

## Lookup for `discovery.json` (first hit wins)

Default path: `<epic>/.StarGate-SDD/discovery.json` (gitignored, machine-local, absolute paths).

1. `STARGATE_DISCOVERY_CONFIG` — absolute file path (missing file → absent, no fallthrough)
2. `active-context.json` → `epicRoot` + `/.StarGate-SDD/discovery.json`
3. `cwd` and parents until that file is found **inside the same epic** (stop at filesystem root; do not walk into a sibling epic)

Malformed file → loud fail (`DiscoveryConfigError`). Do not silently infer.

## With a contract vs without

| Contract | Unit set |
|----------|----------|
| **`discovery.json` resolves** | The contract **is** the unit set. No Alora basename matching, no nested-`.git` expansion, no product table. MCP roots / tool args are extra candidates or validation — they must not add undeclared winners. Env (`STARGATE_WORKSPACE_ROOT` / `STARGATE_EXTRA_ROOTS`) is an **ops escape hatch**; `doctor` warns when `STARGATE_EXTRA_ROOTS` is used as a primary path on a **global** MCP registration. |
| **No contract** | Unchanged: MCP roots → tool args → env → active context → cwd, including today's sticky extra-roots merge. Alora CLI table remains the fallback. |

Apply derived artifacts from a contract:

```powershell
node dist/adapters/cli/main.js setup --yes --from-discovery-config --local --clients vscode,claude-code --workspace <ticket.code-workspace> --target <alora-plus>
```

`--from-discovery-config` errors if no contract resolves. Re-run with an unchanged `inputHash` is a no-op for MCP / mounts / exclude seeds.

## Topology vs merge (short)

| Artifact | Who decides units | Who may write |
|----------|-------------------|---------------|
| `discovery.json` | Product topology (Alora: template generator from `repos.json` + remaps) | Generator only; **not committed** |
| `.mcp.json` `stargate-sdd` | StarGate CLI from the contract (or Alora table when absent) | `setup` / `init`; template verify **wraps** CLI and **preserve-merges `atlassian`** |
| Global user-profile MCP | Machine wiring only | `command` / `args` / `STARGATE_WATCH`. **No** `STARGATE_EXTRA_ROOTS` / `STARGATE_WORKSPACE_ROOT` / `STARGATE_CODE_PROFILE` |
| `mounts.json` / exclude **seeds** | Contract `units[].mounts` / `excludePathPrefixes` | `setup --from-discovery-config`; absent contract → existing Alora writers |
| Auto-index policy | ADR-0019 | **Not** in `discovery.json` |

`inputHash` is `sha256:` + 64 hex of **generator inputs** (sorted keys, canonical `/` paths; no mtimes). `doctor` `discovery-hash` compares it to project MCP `STARGATE_DISCOVERY_HASH`.

## Operator clients

- **Primary:** VS Code host + Claude Code extension — project `.mcp.json` (`mcpServers`).
- **Secondary:** Cursor / Copilot.
- Claude Code has no global StarGate path; epic-root `.mcp.json` remains required for that host.

## Related

- Install: [`install-from-scratch.md`](./install-from-scratch.md)
- Session handoff: [`../CONTINUITY.md`](../CONTINUITY.md)
- Pending ADR: [`../adr/0053-discovery-configuration-single-source-of-truth.md`](../adr/0053-discovery-configuration-single-source-of-truth.md)
