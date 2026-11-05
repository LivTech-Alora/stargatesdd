# ADR-0059 — Installer contract for the alora-method orchestrator

**Status:** Accepted — implemented
**Date:** 2026-11-05
**Related:** [ADR-0057](./0057-user-level-install-cwd-derived-roots.md) (user-level install), alora-method ADR-081 (silent auto-update) and ADR-082 (installer contract for in-house tools).

## Context

StarGate ships to the team as a support tool of alora-method, not as a standalone product. alora-method installs it once and keeps it current in the background (alora-method ADR-081). A silent update re-runs `setup --yes`. Before this ADR, `--yes` applied detection defaults, so an update reset the developer's choices (clients, hooks, auto-index policy).

## Decision

1. **Saved choices.** Every applied setup writes `~/.stargate/setup-config.json` (`schemaVersion`, `config`). `setup --yes` uses the saved choices when they parse, else the detection defaults. `uninstall` deletes it with `~/.stargate`.
2. **Contract commands.** Each prints one JSON document on stdout and nothing else:
   - `stargate-sdd version --json` → `tool`, `version`, `installed`, `installedId`, `appDir`, `configured`.
   - `stargate-sdd doctor --json` → the doctor report (`ok`, `checks`). Exit 1 when not ok.
   - `stargate-sdd settings-schema` → `tool`, `schemaVersion`, and the settings with `default` and `required`.
3. **Updates are owned by alora-method.** StarGate has no self-update. alora-method re-runs `npx github:LivTech-Alora/stargatesdd#<tag> setup --yes` when the tag pinned in its `release.json` changes.
4. **New settings.** A new setting gets a default and `required: false`, so `--yes` can apply it silently. A setting that needs a human answer is `required: true`, bumps `schemaVersion`, and alora-method reports it as pending instead of applying it.

## Consequence

- A silent update keeps the developer's setup choices.
- alora-method can check and report StarGate without parsing human text.
