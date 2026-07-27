# Publish StarGate-SDD to npm (ADR-0017 Phase 2)

Operator checklist for the first (and later) registry releases. Package name: **`stargate-sdd`** (unscoped). Registry: `https://registry.npmjs.org/` with `publishConfig.access: public`.

**Client priority:** VS Code is the primary smoke client ([ADR-0017](../adr/0017-operator-distribution-npx-init.md)). Validate MCP connect via `.vscode/mcp.json` (`servers` key) before and after publish.

## Blockers (as of last prep)

| Item | Status |
|------|--------|
| Package name available on npm | Confirmed (`npm view stargate-sdd` → 404) |
| `npm pack` / `npm run pack:smoke` | Verified locally |
| VS Code-first doc pivot (Phase 2b) | Applied in README + zero-to-operator |
| npm login / publish token on this machine | **Blocked** — `npm whoami` → `ENEEDAUTH` |
| Org/user ownership of the name on first publish | **Blocked** until an authorized publisher logs in |

Do **not** invent credentials. First publish must use a real npm account (or automation token) that owns the name.

## Versioning

- Work from `develop` (or a release branch cut from it).
- Bump `package.json` `version` before publish (semver). Prefer git tags matching the version (`v1.0.0`).
- Do not republish the same version; bump and tag again.

## Pre-publish (every release)

```powershell
cd C:\Repo\StarGate-SDD   # or the release checkout
git status
git branch --show-current
node --version            # Node 20+
npm ci
npm run build
npm test
npm pack --dry-run
npm run pack:smoke
```

Confirm tarball contents are only `dist/` + `README.md` + `package.json` (no secrets, no local `.StarGate-SDD` indexes).

### VS Code smoke (pre-publish, local tarball)

Before `npm publish`, verify the packed artifact end-to-end in **VS Code**:

1. In a **separate target repo** (not the tool checkout): `npm install -g ./stargate-sdd-*.tgz` from the pack output, or point MCP at the unpacked tarball via `init --source`.
2. Register MCP: `npx -y stargate-sdd init --yes --client vscode --target C:\Repos\MyRepo` (or hand-edit `.vscode/mcp.json` with `servers`).
3. Open the target repo alone in VS Code → reload window → confirm `stargate-sdd` shows seven tools.
4. Lexical smoke: discover → index (`resumeEmbeddings: false`) → search.

This gate catches bin/path issues before they hit the registry.

## Authenticate (once per machine / CI)

```powershell
npm login
# or set NPM_TOKEN / use `npm config set //registry.npmjs.org/:_authToken=…`
npm whoami
```

## Publish

```powershell
npm publish --access public
# verify
npm view stargate-sdd name version
npx -y stargate-sdd doctor
```

Optional private trial first: `npm publish --access restricted` (scoped packages) or a Verdaccio/local registry — not required once dry-run + pack:smoke pass for this unscoped public name.

## Post-publish operator verify

1. On a clean machine (or clean npm cache): in a **separate target repo**, run `npx -y stargate-sdd init --yes --client vscode` (or hand-edit `.vscode/mcp.json` with `servers`).
2. Open the target in **VS Code** → reload window → confirm seven MCP tools.
3. Lexical smoke: discover → index (`resumeEmbeddings: false`) → search.
4. **Secondary (optional):** repeat with Cursor (`init --yes` → `.cursor/mcp.json` / `mcpServers`) to confirm cross-client compatibility.

## Cursor Marketplace (deferred)

Listing StarGate-SDD in the Cursor Marketplace is **out of scope** for npm publish and needs third-party approval. Owner: package maintainers when product wants a one-click listing.

Checklist when pursuing it later:

1. Confirm Marketplace MCP listing requirements (manifest, icons, privacy).
2. Reuse the same `npx -y stargate-sdd` entry; do not add install-time config mutation.
3. File the listing under LivTech / product ownership; keep this guide’s npm path as the primary distribution.
