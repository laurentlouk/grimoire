# Project branches — small PRs into one branch per project, one final PR to the base

A project with many issues in one repository can ship them as small pull requests without paying the full gate on each one. Each issue lands as a small PR into the project's branch, tested by a targeted gate. Only the project's final PR into the base runs the full gate.

It is read by:

- `/grimoire:implement` and `/grimoire:review` in a session;
- the people who revert, re-land and merge.

It is off by default. A repository opts in with `branchModel: "project"` in `grimoire.config.json`. Without it, every change goes straight to the base, as before.

## The model

```
main ────────────────────────────────●────────── deploys
   \                                ╱  final PR: the full gate + every local gate, merge commit
    project/shop-12 ──●────●────●──
                     ╱    ╱    ╱     issue PRs: CI + the targeted gate, merge commit
               issue  issue  issue
```

1. **One project branch per repository and per tracker project.** It is named `<prefix><key>`: the prefix is `project/` by default, the key is the project's tracker key, lower-cased, every other character a `-` (`SHOP-12` → `project/shop-12`). It is cut from the base when the project's first issue in that repository starts. The prefix lets rules and CI target project branches without catching ordinary feature branches.
2. **One small PR per issue, into the project branch.**
   - CI runs on it, as on any PR.
   - The repository's targeted gate runs before it opens: the tests the issue's changes reach (`gate.targeted`).
   - The full review panel reviews it. That is where review is easy: the diff is one issue.
   - It merges with a merge commit once its checks pass ("Who merges", below).
3. **One final PR per repository, from the project branch to the base.**
   - The base is merged into the project branch first.
   - Then the full gate and every local gate that applies to the cumulative diff.
   - A guard review covers the merged tree: each issue's tests proved only that issue's own premise.
   - It merges with a merge commit, so each issue's merge stays on the base and can be reverted on its own.
4. **Deploy stays at the base's merge.** A project reaches production as one merge. A host that builds a preview per branch builds one for each push to `project/**`, which is harmless: production still deploys from the base alone.

A head branch of an issue PR never starts with the project prefix: a rule on `project/**` would apply to it as well.

## Who merges

- **An issue PR** merges by `gh pr merge <url> --auto --merge` once its review has passed. GitHub merges it when the project branch's required checks pass. Turning on `branchModel: "project"` is the opt-in for these merges: they go into the project branch, never the base, and nothing deploys from it.
- **The final PR** into the base merges as any PR does. A person merges it, unless the repository opts into auto-merge (`autoMerge: "all"`, `review`'s "Auto-merge, opt-in per repository").
- **Both merge with a merge commit,** whatever `mergeMethod` says. A squash would erase the issue merges a revert needs.
- **The merge command says `--merge` itself.** The loop passes it for every PR into `project/**` and for every final PR, never the repository's default, and `land` hands the person a merge command with it. An account that bypasses the rules (an organization admin) can merge with a method the forge's allowed merge methods forbid, so the forge alone does not hold it.

## Before a final PR merges: no PR into the project branch is open

**A final PR merges only while no PR into its project branch is open.** Merge or close each one first, then check again right before the merge:

```bash
gh pr list --base <project branch> --state open
```

It must print nothing. The reason:

- A repository with `delete_branch_on_merge` deletes the project branch when its final PR merges.
- GitHub then moves every PR still open into that branch onto the base.
- An issue PR whose merge was queued would merge into the base on its own, without the full gate.

Two more rules follow from it:

- **An issue PR left open never keeps a queued merge.** Whoever gives up waiting on one cancels its merge: `gh pr merge <url> --disable-auto`.
- **A final PR merges at once, or not at all.** A merge left queued runs later, with no one to check the project branch again. Queue `--auto` only when GitHub merges it on the spot, every required check passed, and cancel it otherwise. A base that merges through a merge queue never merges at once: merge its final PR by hand, after the check. The loop refuses a ruleset's merge queue up front, and reports a PR it finds in any merge queue.

## When to use it, and when to go straight to the base

| The change | Where it goes |
| --- | --- |
| a project of several issues, in a repository whose full gate is slow or machine-bound | project branch |
| a hotfix | straight to the base, with the full gate |
| a single ticket, or a small fix outside any project | straight to the base, with the full gate |
| a repository with no slow gate, or one applied only from the base after the merge (infrastructure) | straight to the base: set no `branchModel` for it |

The choice is per repository. One project can use a project branch in its backend and go straight to the base in its infrastructure.

## A big project: one final PR per milestone

When the project has milestones, give each milestone its own project branch and its own final PR. That bounds the drift, the conflicts and what a revert takes back.

1. Name the branch after the milestone: `project/<key>-<milestone>`, the milestone's name lower-cased the same way as the key.
2. Build the milestone's issues into it, and open its final PR.
3. Delete the branch once its final PR has merged. Recut the next milestone's branch from the base.

## Configuration

Per repository, in `grimoire.config.json`:

| Key | Meaning |
| --- | --- |
| `branchModel` | `"project"`: issues land as PRs into the project branch. Absent: straight to the base, as before |
| `runBranchPrefix` | the project branch's prefix; `project/` by default |
| `gate.targeted` | `{ run, stamp?, note?, when? }`: the gate before each issue PR, shaped like `gate` itself. `run` picks the tests the issue's changes reach. `when.pathsMatching` limits it to issues that touch a match |
| `gate.revertExempt` | `{ until: "YYYY-MM-DD" }`: a pure revert PR into the base may skip the full gate until that day (below) |
| `mergeMethod` | not read for either kind of PR: both merge with a merge commit |

`implement`, `review` and the build loop read these keys. The loop also reads `mergeWaitMin` (30 by default): how long an issue PR's step waits for its checks and its merge.

A targeted gate picks its tests from the files that changed, never from a share chosen by hand:

- A table maps source paths to the tests that cover them.
- A path no rule names runs the full suite. A new directory is fully tested until someone maps it.
- Shared code, schemas, migrations and the test harness itself always run the full suite.
- Its diff is `merge-base(<project branch>, HEAD)..HEAD`, on the committed tree. A dirty tree is refused.

```json
{
  "name": "api",
  "branchModel": "project",
  "gate": {
    "kind": "command",
    "run": "make e2e",
    "stamp": "tests/e2e/.green",
    "targeted": { "run": "make test-affected", "stamp": "tests/e2e/.affected-green" },
    "revertExempt": { "until": "2027-03-31" }
  }
}
```

## What the forge needs

Check each before the first project runs. A missing one fails at the first issue PR, not before.

- **CI on PRs into the project branch.** Every workflow that runs on PRs into the base also runs on PRs into `project/**`.
- **Required checks on `project/**`.** The same ones as the base. Without them, auto-merge has nothing to wait for and merges at once.
- **Merge commits allowed,** and auto-merge allowed in the repository's settings: `gh pr merge --auto` fails without it.
- **`delete_branch_on_merge`, either way.** On, a final PR's merge deletes the project branch, which is why no PR into it may be open then ("Before a final PR merges"). Off, delete the branch by hand once its final PR has merged.
- **Branches need not be up to date before merging,** on `project/**`. Otherwise every issue PR waits for a rebase onto the one merged before it.
- **The identity that builds may push the project branch directly.** It does so three times: when it cuts the branch, when it merges the base in before the final gate, and for the final review's own fixes. A rule that requires checks on every push needs a bypass for that identity.

## Tracker states

An issue is **Done only once its code is on the base.**

| Event | The issue's state |
| --- | --- |
| its implementer starts | in progress |
| its issue PR opens | in review |
| its issue PR merges into the project branch | still in review (a started state, never done) |
| the project's final PR merges into the base | Done |

- **The issue PR never closes its issue.** Its description says `Part of <KEY>`, a linking word that closes nothing.
- **The final PR closes every issue it carries.** One closing line per issue, with the closing keyword (`Closes SHOP-31`), whatever the tracker.
- **Check the tracker's own GitHub automation, per target branch,** before relying on it. Most trackers move an issue to done when a PR that names it merges, whatever branch it merged into:

| Tracker | What to check |
| --- | --- |
| Linear | a branch-specific rule for target branches `^project/`: a started state, or no action. The default rule then applies to the base alone |
| GitHub Issues | nothing: a closing keyword closes an issue only when its PR merges into the default branch |
| Jira, or any other | the automation rules a merged PR triggers, and whether they test the target branch |

## Revert and re-land

**Production breaks after a final PR.** Revert its merge commit on the base, which deploys the old version:

```bash
git revert -m 1 <the final PR's merge commit>
```

**The culprit issue is known.** Revert only that issue's merge commit, from the project branch's history now on the base:

```bash
git revert -m 1 <the issue PR's merge commit>
```

Either revert goes to the base as a PR of its own.

**The Git trap.** Once a merge is reverted, merging the same branch again brings nothing back. Git considers those commits already on the base. To re-land:

1. Start a new branch from the base.
2. Revert the revert: `git revert <the revert commit>`.
3. Add the fix on top.
4. Run the full gate, and open a PR to the base.

Or recut the project branch from the base and replay the fix there.

## A revert PR and the full gate

A pure revert PR into the base may skip the repository's full local gate when all three hold:

1. **It is the exact inverse of one merge.** The branch's tree is exactly that merge undone: what `git revert -m 1` writes, and nothing else.
2. **CI stays required.** The base's required checks run on it, as on any PR.
3. **The project's exemption has not expired.** `gate.revertExempt.until` sets the last day: set it to the last day the project wants the shortcut. The day is the machine's local date, so a laptop and a CI runner in another time zone can disagree for a few hours.

`scripts/revert-check.mjs` checks the first and the third. It needs git 2.40 or later. It also checks that the one commit the branch reverts is a merge the base holds, and not one that merged the base into a branch: reverting that would undo the base's own commits. It recomputes the revert and compares trees, so a whitespace change or a line put back elsewhere fails it. A revert branch the base was merged into since is judged from that merge on.

```bash
node <plugin root>/scripts/revert-check.mjs --repo <checkout> --base origin/main --head <the PR's head> \
  --config grimoire.config.json --name <repo>
```

Its first line is the verdict:

| Line | Meaning |
| --- | --- |
| `REVERT ok merge=<sha> until=<date>` | exit 0: the full gate may be skipped. CI still runs |
| `REVERT no <check>: <why>` | exit 1: run the full gate, as for any other change |

A gate hook that holds the PR until the full gate has passed can call it first.

## In the build loop

A repository with `branchModel: "project"` builds this way under `/grimoire:orchestrate` (`workflows/README.md`, "Project branches"):

1. Every task runs in its own lane, cut from the project branch.
2. Once its review passes, its issue PR step runs the targeted gate, opens its PR, waits for its checks and its merge, and brings the checkout's project branch to origin's.
3. Once every task has landed, the base is merged into the project branch. Then come the final review with the merged-tree guard, the full gate, and the final PR into the base.

## In a session

- **`implement`** branches an issue from its project branch and opens the PR against it. It cuts the branch from the base when the project has none yet.
- **`review`** gives an issue PR the full panel on its small diff. A final PR gets the merged-tree guard review.

## Trade-offs

- **The final PR is still big for deploy.** Small PRs help review and pinpoint the culprit issue. A bad project still reaches production as one merge, so a revert takes back all of it unless the culprit is known.
- **A long-lived project branch drifts from the base.** Merge the base in before the final gate, and whenever the base lands something that touches the same files.
- **A red final gate is between issues.** Each issue passed its targeted gate, so a failure is an interaction between issues, or with the base. The guard review and the issue merge commits narrow it down.
