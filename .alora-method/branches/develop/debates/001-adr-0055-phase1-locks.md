# Debate 001 — ADR-0055 Phase 1 locks

**Date:** 2026-11-15
**Branch:** develop
**Question:** May this plan lock the ADR-0055 Phase 1 numbers and `pathString` grammar (file threshold 32 KiB vs 16 KiB, body threshold, child-name cap 8 vs 12, grammar beyond the written example), or do they stay unresolved?
**Level reached:** L4
**Status:** resolved as deferred-to-user. Numbers still unset. No file-size threshold, body threshold, child cap, or `pathString` grammar is chosen.
**User choice:** `defer-numbers` (2026-11-15). Decided by the user. See the L4 ruling at the end of this file.

The named debate agents (`alora-method-agent-debate-position`, `alora-method-agent-debate-qa`, `alora-method-agent-debate-moderator`) are not installed under the alora-method skills directory. Positions below are taken from the parent skills and the ADR text. No substitute subagent was given this conversation.

## Facts settled before the debate

`check-debate-facts.ps1` on 2026-11-15, repo root `c:\Repo\stargatesdd`. All cited ADR and source paths exist (10). These facts do not enter the debate:

- `DEFAULT_SNIPPET_CAP` is 240 in `src/adapters/mcp/lean-response.ts`. The lean cap stays. ADR-0055 does not reopen it.
- `pathString` occurs in `docs/adr/0055-retrieval-payload-fat-files-graph-paths.md` only. It is not a field on `NeighborHit` in `src/domain/types.ts`.
- `BODY_MAX` is 8000 in the parsers the ADR cites. ADR-0055 non-goals say not to raise it.
- ADR-0055 decision 3 already writes: optional `pathString`, maximum 160 characters, omitted on hop 1, example `A.M -calls-> B.N`. The example is not a full grammar. Phase 1 is still `[ ]`.
- ADR-0054 already locks `stargate_index` `openWorldHint` true for its own Phase 1. That lock is not part of this debate.
- Phase 4 of ADR-0054 and ADR-0055 is parked. The proposed 2s stdin timeout is out of this sequence.

## Checklist

1. Evidence of a locked number or a locked grammar? No. ADR-0055 decision 1 says "propose" and "lock in Phase 1 tests". Core pending: "Exact byte threshold (32 KiB vs 16 KiB) — lock in Phase 1." Nice-to-have: child cap 8 vs 12. Phase 1 is unchecked. **Fail.**
2. Reversible inside this plan? Yes. This session writes no threshold into code or tests. **Pass.**
3. One surface? No. The open lock covers the search lean snippet and the neighbor `pathString`. **Fail.**
4. Business rule missing? Yes. The byte threshold, the body threshold, the child cap, and the grammar production are unnamed as a final rule. **Fail.**

Three failed answers, and `checklistEscalateAt` is 1. A missing rule goes to L4 whatever the score. The topic crosses parents, so L3 is convened and then stops at L4. No level may invent the rule.

## Convened

Domains that touch the open lock: architect (contracts), business analyst (open questions; a missing rule goes to the user), AI architect (which step stays with the human), product owner (acceptance criteria; must not specify a schema), project manager (the agreed plan), integration architect (response shape and backward compatibility).

Not convened: security, designer, database administrator. Their domains do not touch this lock.

QA is the adversary and does not rule.

Priority order (resolved team config, not invented): Patient data security and tenant isolation > Data integrity > Published contracts, including satellite products > Agreed behavior (acceptance criteria) > User experience > Performance > Simplicity > Delivery time.

## Rounds

### Round 1

**Position A — business analyst** (AI architect, product owner, project manager, and integration architect merge here):

The core pending still lists 32 KiB vs 16 KiB, and Phase 1 is unchecked. Decision 1 marks the file size, the body size, and the child cap as proposals. The `pathString` grammar is an example plus a 160-character cap, and Phase 1 is what was supposed to lock it. A missing rule goes to the user. The human keeps this step; a test this session does not write is not the proving artifact. The product owner does not set a byte schema. The project manager does not drop ADR-0055 from the accepted sequence and does not reorder it against ADR-0054. The integration architect does not approve an unwritten grammar; hop-1 omission and the 160-character cap stay as already written.

Evidence: `docs/adr/0055-retrieval-payload-fat-files-graph-paths.md` (decision 1, decision 3, core pending, nice-to-have, Phase 1).

**Position B — architect** (second option required from L2 up; not a recommendation to adopt a number):

The ADR next-session prompt says a future Phase 1 should lock 32 KiB / body ≥ 2 KiB / 8 children unless tests force a smaller gate. That sentence is a proposal for execution, not a closed decision: decision 1 says "propose" and "lock in Phase 1 tests", and the core pending still lists 16 KiB. Adopting it in this plan gives up the 16 KiB alternative and child cap 12, with no test evidence. Refusing it gives up embedding a number in Phase 1 tests until the user picks. This plan must not record either number, or a grammar beyond the example, as decided.

Evidence: `docs/adr/0055-retrieval-payload-fat-files-graph-paths.md` (decision 1, core pending, next-session prompt item 3).

### Round 2 — QA (does not rule)

- Position A fails when a later session treats the open number as a reason to remove ADR-0055 Phases 1–3 from the accepted sequence. The sequence still includes those phases. The written exit criteria name a skeleton snippet, an unchanged small file, no `pathString` on hop 1, and a hop-2 `pathString` of at most 160 characters. They name no byte threshold. Type: **TRADE-OFF** (delivery of Phase 1 waits). Not a BLOCKER.
- Position B fails when the next-session sentence is treated as already locked. The core pending still offers 16 KiB, and Phase 1 is `[ ]`. Type: **BLOCKER** (it would close a pending ADR decision the ADR left open). Evidence: same ADR, core pending versus next-session item 3.
- Phase 4's proposed 2s timeout is **OUT_OF_SCOPE**. That phase is outside the accepted sequence.

### Round 3 — Reply

Reply is on (`rounds` 3). New evidence only.

- Business analyst: No new evidence. Exit criteria in the same ADR still name no byte threshold and no grammar production.
- Architect: No new evidence. The next-session sentence does not withdraw the 16 KiB alternative in the core pending.

## Ruling

**Moderator:** debate-360 (neutral). No number and no grammar is selected.

Position B is rejected as a lock for this plan. The ADR core pending is still open, so the next-session proposal is not agreed behavior yet. Decided by priority item **Agreed behavior (acceptance criteria)**. Published contracts also stay unset for the grammar production; hop-1 compatibility already written is not reopened.

Confidence on 32 vs 16, on 8 vs 12, and on a full `pathString` grammar: **low**. A missing rule goes to the user even if the refusal to invent one is certain.

**Missing rule:** file-size threshold (32 KiB vs 16 KiB), body threshold, child-name cap (8 vs 12), and `pathString` grammar → User decides (L4).

## User decides (L4) — ADR-0055 Phase 1 locks

Resolved 2026-11-15 as deferred-to-user (`defer-numbers`). Numbers still unset. The ruling is at the end of this file. Options that were offered:

1. **Lock the written proposal.** Skeleton when the file is at least 32 KiB or the artifact body is at least 2 KiB; child cap 8; `pathString` follows the example `A.M -calls-> B.N`, chained when hops ≥ 2, at most 160 characters, omitted on hop 1.
   - Pros: this is the only proposal the ADR next-session prompt and the example already write.
   - Cons: it closes the 16 KiB and cap-12 alternatives with no test run. Decision 1's "or" is read as "either condition triggers".
   - Example: a 40 KiB C# file returns a signature line plus at most 8 child names, not the FTS window.
2. **Lock the other file size named in the core pending.** Skeleton when the file is at least 16 KiB or the artifact body is at least 2 KiB; child cap 8; same example grammar, 160-character cap, and hop-1 omission.
   - Pros: uses the alternative the core pending still names.
   - Cons: the next-session prompt says to lock 32 KiB unless tests force a smaller gate, and no such test exists. Cap 12 stays unchosen.
   - Example: a 20 KiB file is fat under this option and is not fat under option 1.
3. **Do not lock any of these now.** ADR-0055 Phases 1–3 stay in the accepted sequence. Phase 1 does not start until you state the file threshold, the body threshold, the child cap, and the `pathString` grammar.
   - Pros: does not invent a threshold or a grammar.
   - Cons: the retrieval-quality implementation waits. ADR-0054 does not depend on these numbers and may still run in parallel with ADR-0055 after the ADR-0048 operator result, per the accepted sequence.
   - Example: after the operator checklist, a coding session can execute ADR-0054 Phases 1–3 and leave ADR-0055 Phase 1 unstarted.

## Separate stop — ADR-0048 operator checklist (not a parent collision)

This is not a second debate. The ADR already assigns the signer.

- ADR-0048 status note: implementation is complete pending operator manual testing; do not archive or mark Implemented until the user signs off.
- ADR-0048 next-session prompt: do not close or archive until the user signs off. Session objective is an operator manual test.
- ADR-0048 context: operator-test gate; do not archive until the manual checklist passes. That sign-off is ADR-0053 Phase 3.
- QA: do not mark a check passed without running it and without the evidence.
- AI architect: the operator test stays with the human. The proving artifact is the signed checklist. It does not exist. A missing artifact is not a finished result.

No agent PASS is recorded.

### User decides (L4) — ADR-0048 checklist result

Waiting. The checklist to run is the one already in `docs/CONTINUITY.md` (TTY init, `--yes`, location check, optional APIs, escape hatch, negative). Options:

1. **You ran the six checks and they passed.** A later session may CLOSEOUT ADR-0048 and ADR-0053 Phase 3. Bring the evidence (what you ran and what you saw).
   - Pros: unblocks the accepted sequence.
   - Cons: valid only after a real ticket workspace run, not after an agent reading the ADR.
   - Example: `discovery.json` has relative paths, a second clone has its own units and database, and `stargate-sdd tools` still lists six tools.
2. **You ran the checks and at least one failed.** Leave both ADRs pending and name the failed check.
   - Pros: keeps a false PASS out of the record.
   - Cons: closeout waits. This plan does not invent the fix.
   - Example: Screen B still shows an epic row, or `stargate_status` does not report `roots.tier = discovery_config`.
3. **You have not run the checklist.** Leave ADR-0048 and ADR-0053 Phase 3 open.
   - Pros: matches the ADR. The signer is the user.
   - Cons: ADR-0055 and ADR-0054 do not start.
   - Example: the next session still begins at this checklist.

Current state for the ADR-0048 checklist, until you choose: option 3. That is not a recorded user choice. The number ruling below does not sign this checklist.

## L4 ruling — 2026-11-15

**Status:** resolved as deferred-to-user. Numbers still unset. No threshold is chosen.

The user selected option id `defer-numbers`. Quoted choice:

> No fijar números ahora. ADR-0054 puede avanzar; la fase 1 de ADR-0055 espera tu umbral, tope de hijos y gramática

English record of that choice:

- Do not lock the file-size threshold (32 KiB vs 16 KiB), the body threshold, the child cap (8 vs 12), or the `pathString` grammar.
- ADR-0055 Phases 1–3 stay in the accepted sequence. Phase 1 does not start until the user states the file threshold, the body threshold, the child cap, and the `pathString` grammar.
- ADR-0054 Phases 1–3 are not blocked by those numbers. They stay in the accepted sequence: after the ADR-0048 operator checklist, and in parallel with ADR-0055 only once ADR-0055 is unblocked. This ruling does not start ADR-0054.
- The ADR-0048 operator checklist stays unsigned. No PASS.
- ADR-0049 smoke stays blocked: no remote VS Code session, and no `stargate-status-0.4.0.vsix`.
- ADR-0056 and ADR-0060 Phase 3 stay untouched.

This ruling does not select 32 KiB, 16 KiB, a body threshold, a child cap, or a grammar.

## Follow-up (2026-12-11)

The user named the deferred numbers directly, via `AskUserQuestion` in a later session (alora-method-tutorials backlog cleanup plan, W5.2): file-size threshold **32 KiB**, body threshold **>= 2 KiB**, child-name cap **8** — all three the ADR's own proposal — and the `pathString` grammar stays the written example plus the existing 160-character cap, no further formal grammar. See `../decisions/decision-log.md` (2026-12-11 entry). This status line is updated for that reason; the ruling above is the historical record of the 2026-11-15 session and is left as written.

**Status:** resolved — numbers locked 2026-12-11 by direct user decision (see follow-up above).
