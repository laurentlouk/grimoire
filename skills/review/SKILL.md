---
name: review
description: Review an implemented issue with an independent, diverse-lens panel. Use after implement to gate a PR on spec fidelity and production quality before it merges, routing fixes back to the implementer and re-reviewing until it passes.
---

# Review the implementation

Review the diff against its issue with an independent reviewer, never the implementer. The review runs in two gates, as strictly as the issue's **execution policy** says (`workflows/policies.md`, resolved as `implement` did).

## How strict: the profiles

- **`fast`** (a session's default when no floor or raise applies):
  - one review covering the spec and adversarial-QA lenses together;
  - one fix round carrying every finding, minors and nits included;
  - then no re-review: re-run the tests and check each finding is addressed in the fix's own diff (the guard's job);
  - anything still open, or a test weakened, escalates to `strict` on the same branch.
- **`balanced`**: the two gates below, with the lenses that fit the repository. A session has no terminal sweep, so its quality gate also runs the terminal lenses that fit the repo's tags: reliability, privacy, slop, and on a UI repo human interface, accessibility, store review.
- **`strict`**: the same, plus:
  - the lenses `policies.promote` names for the files the change touches: privacy for auth, session and secret paths; data-integrity for migrations and schemas; contract for API and event schemas;
  - data-integrity and contract when it depends on another repository's issue.

That is the only promotion rule by file. Input the code does not control (below) adds its own lenses in every profile.

A change whose diff adds, removes or changes an auth check is `strict` with privacy, whatever its files are named.

## Before the panel, a precheck

Confirm there is something to review:

- a commit range;
- a non-empty diff;
- no conflict or stub markers added;
- tests moved with the behaviour.

If any check fails, send it back before paying for reviewers. The loop does this with a cheap agent (`workflows/briefs/precheck.md`).

## The gates

### Spec gate

One reviewer, the spec hawk. It asks: does the diff do exactly what the issue says? Nothing missing, nothing smuggled in, the happy path working end to end?

The repository's own rules are part of the issue. The spec hawk reads its `AGENTS.md` and `CLAUDE.md` invariants and golden rules. A change that breaks one is a major.

The spec hawk lists each rule of the nearest `AGENTS.md` whose scope the diff touches (a new or changed UI component, an error path, a store), with a verdict and the `path:line` it checked. A rule it did not list is a rule it did not review.

### Quality gate

A panel of lenses, run in parallel. Each lens is applied only to the repositories it fits. It fails on a blocker or major, and every finding it returns is fixed.

- **Reliability and release readiness**: hot paths, query patterns, backpressure, backwards compatibility, deploy ordering.
- **Eventing and data integrity**: idempotency, ordering and replay, migration drift. Also every other writer of a record whose invariant the change tightens, and a retry or re-decide that does not recognise its own landed write. A path that can debit twice is at least a major, however narrow.
- **Adversarial QA**: races, offline, forged input, abuse vectors. Also a new limit or check that a retry, resend or second path skips, or that runs after what it guards, or on a different reading of the input than the use it guards (a text filter in front of an engine that splits statements differently). Also a new fail-closed check that a legitimate input fails (empty, deleted-only, binary-only, first run). Also state held across an async teardown or a multi-step flow: each request the flow sends, traced through the global response handlers, none of which may reset that state mid-flow (a major). Plus dead code the change left behind.
- **Cross-repo contracts**: both sides agree, release ordering stated.
- **Human interface craft.**
- **Accessibility.**
- **Privacy and hard authorization.**
- **Store or platform compliance**, where the product ships through one.
- **Runtime verification**, on a repo tagged `runnable`. Run the features the change touched the way a user would, on their normal case and their edge cases. The repo's `docs/features.json` says how; `scripts/features.mjs touched` lists them. Put what was run and seen in the PR as evidence.

In a session with the built-in browser or the simulator, a UI change also gets a screenshot of each screen it changed, taken by you, not by the implementer.

### Designed beside built

When the change has a design (`<date>-<topic>.design/` beside the spec), the design is the spec of each screen. The recap pairs each artboard with the picture of its state after the build (`change-review.mjs recap --sigma <hub>`, its `design` and its page's Screens).

The build must be the drawing. First measure it, on the same capture:

```
node <plugin root>/scripts/design.mjs match <folder> <scratch>/match --hub <hub>
```

It compares each artboard with the app's picture, pixel by pixel. It leaves out what two text engines draw differently. Each screen gets a verdict, and `<Name>.match.png` shows the parts that differ.

| Verdict | What it is | Finding |
| --- | --- | --- |
| `match` | The screen is the one drawn. | none |
| `differs` | Parts of it are not. | A major for each part, below. |
| `size` | The artboard is drawn for another screen size. | A minor on the design: draw it at the captured device's size. |
| `not-captured` | The state was not captured, or the design names none. | A major until it is captured, or the design is corrected. |
| `broken` | The app has the state, and its capture failed with the error it names. | A major: the state crashes, or shows nothing. |
| `not-drawn` | The artboard cannot be drawn offline. | Read it from its markup, never skip it. |

For each screen that differs, the spec hawk looks at the three pictures and names what is wrong in the app's terms:

- an element the design has and the build lacks, or one the build adds;
- a wrong order, size, spacing, weight, colour, radius or icon;
- a copy change: a word, a label or a number that differs;
- a story that shows other data than the artboard. The fix is the story's fixture.

What the app does not control (a map, a photo, a live number) goes in `design.json` as an `ignore` box with its reason. Only a design change adds one. Never add one to make a screen match.

Every finding names its class and the check that would have caught it (`workflows/briefs/review.md`).

The lenses live in `workflows/personas/`; reuse them here.

## Input the code does not control

This is not a promotion by file. It is a property of the change.

A change that reads or runs what someone else wrote (a repository's files, an upload, a payload) gets adversarial QA with a security review, and the reliability lens, whatever its profile. The reviewer:

- times the hostile shapes `tdd` lists;
- follows a planted secret to every output;
- checks code that models another tool's output against that tool, run on inputs the reviewer chose rather than only the implementer's fixtures.

A review with only the reliability lens once missed that repository SQL could make a migration replay write a file. A security review outside the panel found it.

## Changes to stored data outside the plan

A change the design's delta does not plan is never a finding by itself. The implementer kept it with a reason or reverted it, the PR lists it, and the user acknowledges it in the Data tab.

Judge it on its merits, like any other change. These are findings at their severity:

- one that drops a column, an index or a table another repository still reads;
- one that loses data;
- one whose kept reason does not hold.

## Every finding is fixed

Blocker, major, minor and nit all go back to the implementer. A review that returns only minors and nits still gets a fix round, carrying all of them. A finding is never parked in the PR description as a follow-up.

Severity decides how the fix is checked, not whether it is made:

| The round carried | It ends on |
| --- | --- |
| a blocker or a major | a re-review of the lens that failed |
| only minors and nits | the guard: the tests re-run, each finding addressed in the fix's own diff, no test weakened. No re-review. |

- A blocker or major still open fails the change.
- Minors and nits normally ride in the round a major already bought. With no major, they take one round of their own.
- A FAIL names at least one finding with `path:line`.

Calibrate honestly. Do not inflate a nit into a major, and do not soften a blocker. The severity picks the check, so a wrong one buys the wrong check.

A finding is dropped only in two cases:

- **Overturned.** The verifier or the implementer cites a counter-fact at `path:line` (below). It is reported, never silently dropped.
- **Outside the change.** It is on code the diff does not touch. File it as a tracker issue and name it in the PR. A blocker or major there still goes back to the implementer.

Harness findings keep their routing to `crystallize`.

## Verify a finding before it buys a fix

Check each finding against the code, minors and nits included.

Overturn a finding only with a cited counter-fact (the check it says is missing is at `path:line`). Report the overturned ones rather than dropping them.

The loop does this with a verifier (`workflows/briefs/verify.md`). A reviewer whose findings keep being overturned is a lens for `crystallize` to recalibrate.

## Fix rounds

Route every finding back to the implementer, then check the fix as its severity says. Bounded: three fix rounds per change. This holds in the unattended loop (per stage, with a cheap guard deciding whether the whole panel must re-run) and in a session alike.

In a session, count every source of findings on the PR against the same three: a re-review, a bot, a PR review, a later panel. At the cap, stop and hand the remaining findings to the user with what each would cost, rather than starting a fourth round. A minor or nit left at the cap goes to the user the same way; it does not fail the change.

- Re-review only the lens that failed, not the whole panel again, unless the fix touched what another lens judged.
- Always end on a check: a review, or the guard after a round of only minors and nits.
- Never start the repo's gate on a head that is still under review: gate the head that passed.

### A second counterexample buys an invariant

A re-review can find another legitimate input that the same check gets wrong, after a fix patched the first one. Two counterexamples to one check show that its rule is a heuristic. A patch for the newest one only buys the next.

So the next fix round asks for the invariant, not a patch:

- **The invariant the check must keep**, in one sentence. For a check that mirrors another system's rule: it never refuses an input that system accepts, on the strictest reading of its rule.
- **A test of that invariant over the whole input domain** when the domain is finite (every character, every code, every state). When it is not, a property test (`tdd`, *Invariants and state machines*).
- **The rule rewritten to keep it**, with every counterexample so far kept as an example test.

The reviewer who finds the second counterexample writes the finding this way (`workflows/briefs/review.md`). That round still counts against the three.

## A fix must not weaken a test

On every re-review, read the fix's own diff (the head before the fix to the head after it), not only the whole change. A test the change added and a fix then loosened looks, in the whole diff, like one weak test that was always there.

A test that existed before the fix and proves less after it is a blocker. Proving less means:

- an assertion removed or loosened;
- an expected value changed to match what the code now does;
- a test skipped, focused or deleted.

The one exception: a finding said that test was wrong, or asked for the behaviour its new expectation encodes.

The loop does this with a fact sheet of the fix diff (`workflows/briefs/guard.md`).

The same holds for the first build: a test that was there before the change and proves less after it is a blocker, unless the issue or the spec asks for the new behaviour.

## Do the changed tests fail without the change?

A test that passes with and without the change proves nothing about it. On the first review, check it once:

```bash
node <plugin root>/scripts/red-proof.mjs --repo <checkout> --from <base sha> --head <head sha> \
  --worktree .worktrees/review-red --test '<the command that runs only the changed tests>'
```

It works in a worktree of its own, which it removes. Add `--setup '<command>'` when a fresh worktree needs its dependencies first. Its first line is the state:

- `red`: they fail without the change. Read the printed failure: a wrong value is proof. A missing name or file says only that the code is new.
- `green`: they also pass without it. Read the changed tests, and raise the one that would pass whatever the code does. When the `skips:` line is there, check first that they ran at all.
- Anything else: no proof either way. Say so in the review.

It is evidence, never a failed review by itself. The loop does the same and counts it (`redProof` in its result).

## Project branches

A repository with `branchModel: "project"` lands a project's issues as small PRs into the project branch, then one final PR into the base (`workflows/project-branches.md`). Tell them apart by the PR's base: `project/<key>` (the repo's `runBranchPrefix`), or the base itself.

**An issue PR** (into the project branch):

- It gets the gates above, the full panel included, on its own diff: `merge-base(<project branch>, HEAD)..HEAD`. That diff is one issue, which is what makes it easy to review.
- Its local gate is the repo's `gate.targeted`. Never ask for the full gate on it: the final PR runs that.
- On PASS, with every thread resolved, queue its merge: `gh pr merge <url> --auto --merge`. `branchModel: "project"` is the opt-in for these merges (below). The checks of the auto-merge section apply, on `project/**`.
- Once it merges, its issue stays in review. If the tracker's automation moved it to done, whoever lands it (the orchestrator, or `land`) moves it back to in review: that tracker needs a rule per target branch (`workflows/project-branches.md`, "Tracker states").

**The final PR** (the project branch into the base):

1. **The base is merged in first.** Check that the base is an ancestor of the PR's head (`git merge-base --is-ancestor origin/<base> <head>`). If not, merge it into the project branch before anything is reviewed.
2. **The merged-tree guard.** One reviewer through the `merged-tree` lens (`workflows/personas/merged-tree.md`), on the whole merged tree against the base. Give it the list of the issue PRs merged into the branch, with each one's merge commit.
3. **The terminal lenses that fit the repo** (reliability, privacy, slop, and on a UI repo human interface, accessibility, store review), on the same tree.
4. **Never review each issue again.** Each passed its own panel.
5. **The full gate runs on the merged tree,** after the last fix.

Every finding is fixed, on the project branch, as for any change. Whoever merges it uses `--merge`, never a squash.

**A revert PR into the base** may skip the full gate under the project's exemption:

```bash
node <plugin root>/scripts/revert-check.mjs --repo <checkout> --base origin/<base> --head <the PR's head> \
  --config grimoire.config.json --name <repo>
```

- `REVERT ok …`: the full gate may be skipped. Its required CI checks still run and must pass. Put the `REVERT ok` line in the PR description.
- `REVERT no …`: it is reviewed and gated like any other change.

## On PASS

The PR is ready once every review thread on it, from bots and humans alike, has an explicit resolution:

- fixed with a commit, whatever its severity;
- tracked with a ticket, only when it is outside the change;
- or declined with a reason, the counter-fact at `path:line`.

Then merge per your merge policy. `land` takes it there (CI, conflicts, open threads) without merging it itself.

A missing Sigma stamp is never a finding: Sigma runs only when the person who steers the work said yes (the sigma skill, "Ask first"). The PR body says which.

**Next:** `crystallize`, so the harness learns from the PR and its threads, then ship.

## Auto-merge, opt-in per repository

By default a person merges every PR. The opt-ins below are the exceptions.

A repository may opt in with `autoMerge` on its `repos[]` entry in `grimoire.config.json`:

- `"explore"`: only the fix PRs of issues the `explore` skill filed, labelled `explore`;
- `"all"`.

It is off when absent or `false`. `setup` asks the user, and never turns it on by itself.

A project-branch repository (`branchModel: "project"`) is opted in for one more kind of PR: its issue PRs into the project branch. They never reach the base. Its final PR into the base follows `autoMerge` like any PR.

Under it, queue the merge with `gh pr merge <url> --auto --<method>`, the repo's `mergeMethod` (`squash` by default). A project-branch repository's PRs always take `--merge`: a squash would erase the issue merges a revert needs. A project branch's final PR also needs no PR into its project branch open, checked right before. It is queued only once every required check has passed, so GitHub merges it on the spot, and a queue GitHub keeps is cancelled (`workflows/project-branches.md`, "Before a final PR merges"). Queue it only when all of these hold:

- the review passed with no blocker or major left;
- every thread is resolved;
- the PR is not a `crystallize` PR (a person merges those, always);
- the repository's branch protection requires its CI checks.

GitHub then merges once those checks pass, and never before.

- Never merge without `--auto`.
- Never queue it when `gh pr view <url> --json mergeStateStatus` reads `CLEAN`, `HAS_HOOKS` or `UNSTABLE` while a required check has not passed (`gh pr checks <url> --required`). `--auto` then merges at once: your account can bypass the rules. Leave it for a person.
- Never merge on a forge or repository without required checks. Say so instead, and leave it for a person.
- Report in the PR and to the user that the merge was queued.

The build loop does the same at the end of a run for a repository with `"all"`, on its ready PR (orchestrate's `autoMerge` result). Under `"explore"` it queues nothing.
