# ADR-0062 — Ticket init on the one-shot localhost page

**Status:** Implemented
**Date:** 2026-11-17
**Architect: NOW — operator-requested install UX. It does not improve lexical retrieval; the retrieval product cut stays unchanged. Alora-method integration is DEFER.**

## Objective

Make ticket `stargate-sdd init` installable and configurable on its own. The interactive path opens the same one-shot localhost page machine `setup` already uses. StarGate does not depend on alora-method to install or configure a ticket.

## Context

### Evidence

- Machine `setup` already serves a one-shot page from `src/adapters/cli/setup-page.ts` ([ADR-0057](../../adr/0057-user-level-install-cwd-derived-roots.md) §6): bind `127.0.0.1`, random port, random token, one POST, then shut the server down. That page configures clients, hooks, auto-index policy, and project-entry cleanup. It does not configure a ticket.
- Ticket `init` is the other scope ([ADR-0057](../../adr/0057-user-level-install-cwd-derived-roots.md) §4). Interactive `init` opens the one-shot page. Non-interactive flags live in `src/adapters/cli/init.ts` (`--yes`, `--workspace`, `--template` / `--no-template`, `--include-db` / `--no-db`, `--index-now` / `--no-index-now`, `--auto-index`, `--enable-optional`, `--connect-repo`, `--connect-label`, and the other flags already parsed there).
- [ADR-0048](../../adr/0048-interactive-alora-product-setup-index-policies.md) locks the Alora product-template contract (confirm or remap paths, exclude a row, optional APIs, connect-another, Include db, index-now, auto-index policy). Its earlier rule that the HTML mockup is design-only and that an HTML setup UI is rejected is the interactive runtime this ADR replaces for ticket init only. Phases 0–5 are coded. The manual TTY checklist is not a PASS. This ADR does not archive 0048.
- [ADR-0061](./0061-remove-folder-mounts.md) removed `mounts.json` and `--classic-sticky`. `aloraclassic` stays an optional companion. Sticky default is N. The page can still opt in. `init` writes `discovery.json` and does not write MCP config.
- [ADR-0059](../../adr/0059-alora-method-installer-contract.md) is the installer contract alora-method calls (`setup --yes` reuses saved machine choices; `version --json`, `doctor --json`, `settings-schema`). It does not own the ticket init screen.
- The in-repo Alora plugin ([ADR-0058](../../adr/0058-optional-alora-plugin.md)) already owns the product template. That plugin is not the alora-method package.

### Assumptions

- [`docs/design/mockups/alora-setup-menu-mockup.html`](../../design/mockups/alora-setup-menu-mockup.html) is the design source for the ticket page. The served page extends the existing server. It is not a second UI.
- Apply uses the write path `init` already has. Outcomes stay `discovery.json` (relative paths when companions exist), text-exclude seeds, the workspace auto-index policy, and optional index-now.

### Decision drivers

- The operator confirmed this on 2026-11-17. StarGate-SDD must be installable and configurable on its own. alora-method was only a reference for how a page opens (npx, then localhost, then save). Putting this flow inside the alora-method installer is a later step.
- A new HTTP server, a second UI stack, or a continued TTY checklist would fork ticket init away from the page `setup` already ships.
- This page does not improve lexical retrieval or code-graph neighbors. The operator explicitly asked for the install UX. Answer, embeddings, and the generic LLM port stay deferred.

## Decision

1. **Standalone.** Ticket `init` and machine `setup` run without the alora-method package installed. The Alora product template that already lives in this repo stays the ticket contract. No runtime, install, or UI dependency on alora-method.
2. **Reuse the setup page server.** Interactive `init` (no `--yes`) starts the existing one-shot server: `127.0.0.1`, random port, random token, one POST, then shutdown. Print the URL the same way `setup` does. Do not add a second server or a second UI stack.
3. **Ticket contract on that page.** The page configures the same choices interactive `init` already collects:
   - Alora product template (filled defaults, not an empty catalog)
   - Path remap and exclude
   - Classic sticky for `aloraclassic` (default N)
   - Optional APIs
   - Connect another repo
   - Include db
   - Index now
   - Auto-index policy (`off` | `ask` | `missing-text`)
4. **Same writes.** Apply persists what `init` already writes: `discovery.json`, text-exclude seeds, auto-index policy, and index-now only when the operator confirms it. No `mounts.json`. No MCP config. No client, hook, or user-level registration on this page.
5. **`--yes` stays CLI.** Non-interactive `init --yes` and the existing flags stay the CI and script path. They do not open the page. Do not restore `--classic-sticky` or `--mounts` ([ADR-0061](./0061-remove-folder-mounts.md)). Classic sticky opt-in is a page control, default N, matching today's TTY default.
6. **TTY is not the interactive runtime.** Ticket init no longer uses the manual TTY checklist as its interactive path. Do not add a `--terminal` fallback that brings those prompts back. If the browser does not open, the operator uses the printed localhost URL.
7. **Supersede ADR-0048 only for this page.** ADR-0048's "HTML mockup is design-only / HTML setup UI REJECT" is superseded only for the ticket-init page. The mockup file may be the design source. Do not ship a second unrelated UI. ADR-0048 stays Pending. Its TTY checklist is not a PASS. This ADR does not close ADR-0048 or ADR-0053 Phase 3.
8. **Machine `setup` stays.** Clients, hooks, MCP registration, saved `setup-config.json`, and the copy-prompt fallback stay on `stargate-sdd setup` ([ADR-0057](../../adr/0057-user-level-install-cwd-derived-roots.md) §6, [ADR-0059](../../adr/0059-alora-method-installer-contract.md)). The init page does not take those controls.
9. **KISS.** The smallest change is to extend `src/adapters/cli/setup-page.ts` (and the `init` caller) so ticket init is another page on that server. Not a new subsystem.

## Consequences

- An operator configures a ticket in the browser. CI and scripts keep `init --yes` and the existing flags.
- ADR-0048 remains the template contract. Only its HTML-rejection rule for ticket init moves here. The unsigned TTY checklist is not evidence of closeout.
- Machine install (npx `setup`, user-level MCP, hooks) is unchanged.
- Lexical search, grep, and graph neighbors are unchanged. Six MCP tools stay unlisted-answer / lexical-only.
- alora-method can later call this flow. This ADR does not add that integration.
- A terminal without `--yes` opens the page. No TTY and no `--yes` stays the flag path and does not open a browser.
- Flags prefill the page. The POST is what is written. Classic sticky stays page-only, default off.
- When `discovery.json` already exists, or no product template is offered, the page sets auto-index and index-now only and does not rewrite the contract.
- The file watcher stays enabled. It is not a page control. The init page has no copy-prompt and no `--terminal` fallback.
- A missing core path, an enabled optional with no path, or connect-another with a missing path fails that POST and leaves the server open. A companion path that does not exist is left out.

## Non-goals

- Embedding this page inside the alora-method installer (later; **DEFER**)
- A dependency on the alora-method package for install or ticket configuration
- Removing or rewriting the in-repo Alora plugin ([ADR-0058](../../adr/0058-optional-alora-plugin.md))
- A second HTTP server, UI framework, or page that does not reuse `setup-page.ts`
- Changing machine `setup` (clients, hooks, MCP registration, copy-prompt, `setup --yes`)
- Restoring `mounts.json`, Screen E, `--mounts`, or `--classic-sticky`
- Continuing the ADR-0048 TTY checklist, or marking that checklist PASS
- Archiving ADR-0048 or closing ADR-0053 Phase 3 from this intake
- Lexical ranking, graph neighbors, new MCP tools, or Codegraph aliases
- LLM, `stargate_answer`, embeddings, QueryNormalizer, or the generic LLM port ([ADR-0060](../../adr/0060-deprecate-messia-generic-llm-port.md))
- npm publish

## Phases

- [x] Phase 1 — Extend the existing setup page server so interactive `stargate-sdd init` (no `--yes`) opens the one-shot localhost page for the ticket contract in Decision §3 and applies it through the current `init` write path (Decision §4). Remove the TTY prompts as the interactive runtime. Keep `--yes` and the existing flags. Leave machine `setup` behavior in place. Verify with focused unit tests: page model covers the ticket fields; apply writes `discovery.json` and does not write `mounts.json` or MCP config; `--yes` does not open a port; machine `setup` still serves its own page. Do not mark the ADR-0048 TTY checklist PASS.

## Exit criteria

1. Interactive `init` without `--yes` opens `http://127.0.0.1:<random>/?t=<token>` from the existing setup page server, accepts one POST, then shuts down.
2. The page collects the ticket contract in Decision §3. The mockup is the design source. There is no second UI stack.
3. Apply writes the same `init` outcomes as today, including `discovery.json` and no `mounts.json` and no MCP config.
4. `init --yes` and the existing flags stay non-interactive and do not open the page.
5. Ticket init does not prompt on the TTY. Machine `setup` (clients, hooks, MCP registration) is unchanged.
6. `init` and `setup` run with no alora-method package installed.
7. ADR-0048 stays Pending. Its TTY checklist is not marked PASS. ADR-0053 Phase 3 is not closed by this ADR.
8. Six MCP tools unchanged. No lexical, graph, answer, or embeddings work in the diff.

## Pending decisions and gaps

### Core pending

- None in this ADR. Phase 1 is implemented. ADR-0048's operator checklist stays unsigned. Do not mark it PASS. Do not continue it as the interactive runtime.

### Open questions

- None that change this decision. Classic sticky stays a page opt-in with default N. `--yes` keeps today's default (not sticky) and does not regain `--classic-sticky`.

### Nice-to-have

- None. The machine-setup copy-prompt fallback is not a ticket-init requirement.

## Next-session prompt

1. **Starting state** — ADR-0062 is Implemented. Interactive `init` opens the one-shot localhost page. `--yes` stays CLI. ADR-0048 and ADR-0053 are not closed. The ADR-0048 TTY checklist is not a PASS.
2. **Session objective** — Do not re-open this page. Do not continue the ADR-0048 TTY checklist and do not mark it PASS. An operator record of the write outcomes can close ADR-0048 later. Alora-method integration stays DEFER.
3. **Core pending** / **Open questions** / **Nice-to-have** — None here. Retrieval product cut unchanged. Alora-method integration stays DEFER.
4. **Exit criteria** — Met for this ADR. ADR-0048 still Pending and unsigned.
