## Source: grimoire, the dark factory videos (#175–#187) and the styled reels (#199, #202, #203, #204, #207)

These PRs shipped 0.75.0 and 0.78.0 to 0.83.0:

- **#175 to #185** are theme H's ten slices: the reel engine, video in and out, the prototype skill, the pick gate and the factory skill.
- **#186 and #187** are follow-ups.
- **#199 to #207** restyled the reels.

They were built in interactive sessions, so no `.grimoire/runs/` journal belongs to them (`render-logs summary`: 0 runs). The journal rows are skipped: pass rate, cost, `toolEvidence`, `learnedFacts` and config. No PR had a review thread. The signal is each body's one combined review (its majors fixed, its minors listed), its demo, and the later PRs that fixed or changed what it shipped.

## Skills: created none · patched 3

- **`tdd`, new section "A process, a lock, or a file written in steps".** It is a table of the failing tests to write first:
  - a deadline on every wait;
  - SIGINT and SIGTERM mid-run, leaving no child or process group;
  - a released lock and no `.part` left on an interrupt or a throw;
  - a symbolic link planted at an output path;
  - a limit enforced, not only observed;
  - a missing or `NaN` measurement that fails.

  The signal: five PRs each failed their review on one of these, as a major.
  - #176: no deadline on a DevTools call, no signal handling, the network observed but not blocked.
  - #181: a missing SSIM had to fail.
  - #182: a link planted at the `.part` name, and an fd leak on a cut request.
  - #183: no signal handler, so the lock stayed.
  - #184: a process group outlived its leader.

  The review caught each one, so the gap is on the implementer's side. Eval `tdd-9`.
- **`to-issues`: a slice's declared files include its wiring.** That means the module exporting what its tests import, the file that registers the new code, and the file that routes around an import-direction rule, with the rule named. The signal: #202, #204 and #207 each touched files outside their issue's list (`cli.ts` exports, `scenes.ts`, `timing.ts`, `types.ts`). In #204, a build rule forbids `stage.ts` from importing `look.ts`, so `scenes.ts` carried the wiring. In the loop, declared files set the lanes, so a missing one is a footprint miss. Eval `to-issues-6`.
- **`roast`, the reach sweep: two kinds of hit need more than "it still runs".**
  - A reader of data the design adds is `unaffected` only when it should not show the new part.
  - A producer whose output the design pairs with another's is read for the pairing.

  The signal:
  - #177's delta marked `render-logs.mjs` `unaffected`. The halts' causes stayed off the logs page until #187.
  - #207 built the wipe and the ring on "before and after are one screen". Video in's producer (`facts-in.ts`) emits two different screens, so that pairing is #207's open follow-up 1.

  Eval `roast-9`.

## Memory: harness +0/−0 · agents +0/−0
None. grimoire's `memory/` is the template projects copy, so facts about building grimoire would reach their sessions. This is the same reason as in the 2026-11-07 and 2026-12-03 reports.

## Docs synced
- **`docs/specs/2026-12-05-dark-factory-videos-design.md`, *A very long run*.**
  - **Before:** video out shows "at most eight per scene".
  - **Now:** a scene holds four rows, and a group of up to eight spans two scenes, then reads "N more on the review page" (`OUT_ROWS` and `OUT_SHOWN`, `src/reel/facts-out.ts:97`).
  - #179 changed the code. The spec kept the old line, so it now has a dated amendment.
- **D16's voiced scenes** (#181) took its amendment in its own PR.

## Checks
**timing → test, in grimoire's drift check (3 PRs, 3 flakes) · 7 left.** The full suite failed on a timing case under the machine's load in #176 (`arch-docs`), #203 (`run-durability-hardening`) and #207 (`data-record`, 1,537 ms against a 1,000 ms cap). 0.83.1 moved Sigma's checks to a growth test.

Issue, ready to file:

> **A complexity test times one input against a fixed budget.**
> - **The problem.** On a loaded machine, linear code misses a fixed budget.
> - **The fix.** Move `tools/sigma/tests/growth.mjs` to a shared test helper. Convert the 7 checks in `docs/phasing-out.md` to compare the time on an input and on one 4 times as large.
> - **The guard.** Add a drift-check rule that flags `ms < N` or `took < N` in a `*.test.mjs` unless its line names a deadline. Deadline tests keep a bound with wide headroom.

## Config
None (no loop run).

## Upstream
None: this repository is the plugin.

## Roast misses
- **Readers and pairings:** #177 and #207 (patched in `roast`, above).
- **Claims only a render could settle:**
  - eight rows a scene did not fit at 1080p (#179);
  - voiced scenes are not byte-stable across voice updates (#181);
  - a card seeked to the dip to black between scenes (#185; it now seeks to its scene's settled moment, `tools/reel/site/review.js:12`).

  Each was caught in its slice's demo, and the spec was amended. That is the flow working, so no patch.
- **An owner-run step had no issue of its own.** D9's hook probe was part of slice 7. #171 closed with the probe still owed, so the pick fixtures stay provisional. Its kit is ready, waiting for the owner.

## Review gaps
None found. Every later fix was a minor its review had listed (#186, #187, #197), or a flaky test (#200, #201, 0.83.1). One rating to watch: #207's follow-up 1 (video in's wipe and ring are wrong) was rated minor. It breaks a shipped feature's output.

## Declined, and why
- **A `land` patch for stacks.** "Delete no branch until the whole stack is merged" has been in `land` since 0.62.1. #189 still closed when #188's branch was deleted. The owner runs merges in a terminal, where no hook sees them, so neither a second copy of the rule nor a check would have stopped it.
- **A "read the frames" rule for `verify`.** Every PR already did it.
- **"Typecheck before the review" (#180), and "the CHANGELOG names dropped behaviour" (#199).** One PR each.
- **Pinned ratios in `render.test.mjs`** (`CAPTURED_SHARE` 0.7 → 0.75 → 0.8, #202 and #207). This is an open follow-up, not a lesson.

## Open follow-ups (review minors, not filed)
Status comes from `origin/main`'s log and a grep. Only `facts-in.ts:670`, `timing.ts:265` and `render-logs.mjs:845` were read in the code.

| PR | Still open |
| --- | --- |
| #207 | 1 video in's before and after are different screens, so the wipe and ring are wrong (fix first) · 2 the first clip plays in another screen's frame · 3 a tall page pans about 1 s · 4 a beat waits 1.3 s for a ring not drawn · 6 `postersOf` decodes each clip twice, with no base64 cap · 7 `CAPTURED_SHARE` headroom about 0.04 |
| #204 | the muted ink is under 4.5:1 where lit (3.73 light fixture; 4.38 grimoire's set) · the contrast model omits the glass blur · no light/dark boundary test · the set's byte-identity is only partly pinned |
| #203 | a sentence with no end stays lit · a repeated chapter link does not re-seek · the `typing` comment in `review.js` · following the transcript scrolls the window · short chapters' marks truncate |
| #202 | no cap on the prompt (`facts-in.ts:670`) · a long prompt re-wraps while it types · a dead term at `timing.ts:265` · a lone `*` accents every later word |
| #199 | html scenes' CSS is scoped, and clips' `notes` go unshown, neither in the CHANGELOG · `@scope` needs Chrome 118, with no preflight · the field grows about 2,300 px a beat, uncapped · two missing tests |
| #185 | D9's probe (owner) · the guard misses an interpreter's own write, a variable holding a folder, and a dangling link (documented in `hooks/README.md`) · no full factory run demoed |
| #183 | the stale-lock race in Sigma's `gate/lock.ts` · live recapture not run (needs Chromium, about 250 MB) |
| #181 | a `tools.json.<pid>.part` stays if its write throws · `reel check` prints an extra "wrote" line |
| #176–#179, #187 | a `../` clip path can leave the storyboard's folder (#176) · the concat list's quoting (#176) · the Linux CI render untested (#176) · gate and terminal events carry no cause (#177) · `check` accepts a contradictory `stoppedBy` (#178) · "under the cost cap" counts as going well for a halted run (#179) · `applies: false` prints "(not applicable)" (#187, `render-logs.mjs:845`) |

## Evals
- `roast`, `tdd`, `to-issues`: `npm run evals:build` wrote the three new cases (184 in all), and `npm run evals:check` passes.
- `GRIMOIRE_VERSION_BASE=origin/main npm run check`: no drift. The style check passes.
- The behavioural evals (`claude plugin eval`) were not run. The new cases are reviewed by hand.
