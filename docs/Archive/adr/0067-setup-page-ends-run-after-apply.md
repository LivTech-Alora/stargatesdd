# ADR-0067 - Setup page ends the run after Apply

**Status:** Superseded by [ADR-0068](./0068-headless-config-contract-and-cerebro-ui-delegation.md)
**Date:** 2026-12-04
**Superseded:** 2026-12-10, operator decision. ADR-0068 phase 3 removed the setup page this record fixes. Do not implement from this record.
**Related:** [ADR-0057](../../adr/0057-user-level-install-cwd-derived-roots.md) (user-level install, setup page), [ADR-0059](../../adr/0059-alora-method-installer-contract.md) (installer contract), [ADR-0066](./0066-text-exclusion-setup-picker.md) (one-screen setup page), alora-method ADR-082 (installer contract for in-house tools).
**Architect:** Apply on the setup page should end the `setup` run when a caller is waiting on it. An installer must never sit on a process that has already finished its work.

## Context

`npx alora-method` installs StarGate by running `setup` as a child process and waiting for it to exit (`bin/tool-setup.cjs`, `setupTool`). Exit code 0 means ok, 3 means a pending setting, and any other code means failed. In interactive mode the installer drops `--yes`, so `setup` opens the localhost setup page.

Reported 2026-12-04: the operator clicks Apply, the page shows every write as done (`Registered Claude Code...`, `Text exclusions...`, `Done. Restart your MCP clients.`), but the installer console stays on

```text
The page stays open for a few more minutes - configure other repos if needed, then close the tab or press Ctrl+C.
```

and the alora-method install does not continue.

Cause, in `src/adapters/cli/setup-page.ts` (`startOneShotPageServer`):

1. After `done` resolves, a 5-minute grace timer (`setTimeout(() => server.close(), 5 * 60_000)`) keeps the HTTP server listening. The listening server keeps Node alive, so `setup` does not exit and the installer waits.
2. Closing the tab does nothing. The page sends no signal on close, so the server never learns that the operator left.
3. `server.close()` only stops new connections. Keep-alive sockets from the browser can hold the process past the 5 minutes, because nothing calls `closeAllConnections()`.
4. Ctrl+C is the only fast way out. Under the installer it kills `setup` with a non-zero code, so alora-method records `setup failed` even though every write succeeded. In a shared console it can also stop the installer itself.

The grace window exists for a real case: the standalone operator who runs `stargate-sdd setup`, applies, and then edits exclusions for another repo and applies again (ADR-0066). That case stays supported.

## Decision

1. **New flag `--exit-after-apply`.** With the flag, the first successful Apply ends the run. The server sends the Apply response, closes, drops all open connections (`closeAllConnections()`), and `setup` exits 0. The page shows `Setup applied. You can close this tab.` and disables Apply. A failed Apply (validation or write error) does not end the run; the operator can fix it and apply again.
2. **alora-method passes the flag.** The interactive installer path adds `--exit-after-apply` instead of `--yes`. This is an addition to the ADR-0059 contract. `settings-schema` does not change.
3. **Standalone keeps the grace window, with a way out.** Without the flag, Apply keeps the page open for re-Apply as today. The page gets a **Finish** button (POST `/finish`, token-checked) that closes the server at once and ends `setup` with exit 0. After the first Apply the console says: `Applied. Re-apply in the page, or click Finish (or Ctrl+C) to end.`
4. **Every close drops the sockets.** The grace timer, Finish, the 15-minute no-Apply timeout, and `close()` all call `server.close()` followed by `server.closeAllConnections()`. Exit no longer depends on browser keep-alive.
5. **Exit codes.** Apply done, then Finish, flag exit, or grace timeout: 0. Timeout with no Apply, or the page closed with no Apply: non-zero, as today. Ctrl+C before any Apply: non-zero.

## Alternatives rejected

- **Tab-close detection** (`pagehide` + `sendBeacon`, or a heartbeat that ends the run when it stops). Browsers throttle background tabs and drop beacons, so a run could end while the operator is still editing. Explicit Finish is predictable.
- **Remove the grace window for everyone.** Breaks the ADR-0066 flow of applying several repos in one session.
- **Environment variable instead of a flag** (for example `ALORA_METHOD_INSTALL=1`). It avoids the unknown-flag error on older StarGate builds, but it is invisible in `--help` and in the installer's logged command. The flag is explicit, and the rollout order below handles old builds.
- **Shorter grace window only.** Still blocks the installer for no reason, and still depends on keep-alive.

## Rollout order

`parseSetupArgs` rejects unknown flags (`Unknown setup flag`). An alora-method that passes `--exit-after-apply` to an older StarGate fails setup. So StarGate ships the flag first, and alora-method passes it only once its `release.json` pins a StarGate ref that has the flag.

## Phases

Closed without further work. The boxes are removed because nothing here is pending.

- **Phase 0 - Decision.** Operator signs this ADR.
- **Phase 1 - StarGate.** `--exit-after-apply` in `parseSetupArgs` and `runSetup`; `/finish` route and Finish button; `closeAllConnections()` on every close path; console and page messages. Tests in `test/` for: flag exits 0 after Apply, failed Apply keeps the run, Finish exits 0, grace timeout exits 0 with an open keep-alive socket, no-Apply timeout exits non-zero. Update `docs/guides/install-from-scratch.md`.
- **Phase 2 - alora-method.** `setupTool` interactive path passes `--exit-after-apply`; bump the pinned StarGate ref in `release.json`. Tracked in alora-method, not here.
- **Phase 3 - Operator smoke.** Run `npx alora-method` full install on a clean profile: Apply returns control to the installer within seconds and alora-method reports `stargate ... ok`. Run `stargate-sdd setup` standalone: re-Apply works, Finish ends the run.

## Result

Superseded 2026-12-10, checked against the code.

- `--exit-after-apply` and `closeAllConnections()` shipped in commit 49d87b2 (2026-12-08). Commit ee22654 (2026-12-09) removed `setup-page.ts` under ADR-0068, so no page is left to wait on.
- `setup` still accepts `--exit-after-apply`. Keep it: alora-method passes the flag in interactive setup (`bin/tool-setup.cjs`, `exitAfterApply` in `release.json`), and `parseSetupArgs` rejects unknown flags.
- The `/finish` route and the Finish button were not built.

## Consequence

- The alora-method install continues as soon as the operator applies StarGate settings.
- Ctrl+C is no longer needed after a good Apply, so alora-method stops recording a false `setup failed`.
- Standalone setup keeps re-Apply and gains an explicit end.
- One more flag in the setup CLI and one more route on the page server.
