---
name: land
description: Take an open pull request to its merge - make it easy to review, turn every review thread into an action, fix failing CI at its cause, resolve merge conflicts, and watch it until a person merges it or it closes. Use when the user says "land this PR", "get this merged", "babysit the PR", "fix CI on my PR", "the PR has conflicts", "go through the review comments", "make this PR easier to review", or "/grimoire:land". Never merges by itself, except under the repository's opt-in auto-merge (review's rules), and shows every reply it would post before posting it. Not for reviewing the change (review), building it (implement), or learning from it after the merge (crystallize).
---

# Land

Take an open pull request from "opened" to "merged" with nothing left hanging. A person merges. This skill makes that merge a quick yes.

Work in this order. Every `gh` call names its repository (`-R <owner>/<repo>`).

1. **Read where the PR stands.** `gh pr view <number> -R <owner>/<repo> --json state,isDraft,mergeable,reviewDecision,statusCheckRollup,headRefName,baseRefName,url`. A merged or closed PR: say so and stop. A PR from a project branch into the base: "A project branch's final PR" below applies before its merge.
2. **Make it easy to review.**
   - The description says what changed and why, how it was tested (with `verify`'s evidence when there is some), and where a reviewer should start. It links the issue, the spec and the plan.
   - A PR over about 400 changed lines, or one that holds two unrelated changes, is hard to review. Propose a split along the plan's slices. Split only when the user says yes.
   - Remove noise the diff does not need: debug output, commented-out code, formatting of lines the change did not touch. One commit for the cleanup.
3. **Turn every review thread into an action.** List each unresolved thread, from bots and people alike, with one action:

   | The thread | Action |
   | --- | --- |
   | Right, and in scope | Fix it with a commit, and reply with the commit |
   | Right, but out of scope | Open a ticket, and reply with its link |
   | Wrong, or already handled | Decline with a reason |
   | A decision only the owner holds | Ask the user |

   A finding from the review panel, at any severity, goes back through `review`'s fix rounds, not around them. Only one outside the change gets a ticket. Show the list and the replies to the user, and post the replies only once they approve.
4. **Make CI green at its cause.** For each failing check:
   - read its log (`gh run view <run id> -R <owner>/<repo> --log-failed`);
   - run the same command locally and watch it fail;
   - fix the cause, with `debug` when the cause is not obvious;
   - push, and read the new run.

   A check that fails now and then is a bug to find with `debug`, not a run to retry until it passes.
5. **Resolve the conflicts.** Bring the base into the branch the way the repository does it (merge or rebase: its contributing guide and its history say which). Resolve each conflict by reading what both sides meant. A conflict that needs a product decision goes to the user. Run the repository's gate (its tests, lint and build) before you push.
6. **Watch it until it lands.** After each push, read the checks, the new threads and the mergeable state again. Look again when the checks would have finished, not sooner.
   - When the host already watches the PR (an auto-fix or steward feature), leave the CI fixes and conflicts to it. Do the parts it does not: the description and the thread list.
   - Stop when the PR is merged or closed, or when the user says stop.
7. **Before the merge, offer to commit the app's canvas.** Only in a Sigma hub whose apps `sigma init` wrote (`sigma/design/<app>/sigma.json`). Do it while you watch, as soon as the PR is ready (green, mergeable, no open thread), and before the person merges.
   1. With the app repo at the PR's head, run `node <plugin root>/tools/sigma/sigma.mjs canvas --hub <hub> --pr <head branch>`. The plugin root is the directory two levels above this `SKILL.md`.
   2. Ask only when a line says `the canvas changes on …`. Take the number from that line: never estimate it. On `no gate capture`, `does not change` or `skipped`, do not ask. Report the line.
   3. Ask with AskUserQuestion, this way:

      | Field | Value |
      | --- | --- |
      | `header` | `Canvas` |
      | `question` | `The app's canvas changes on <N screens>. Commit it to the hub now?`, with Sigma's own count (screens, components). |
      | `options` | `Commit it`: Sigma writes them from the gate's capture and makes one local hub commit. `Not now`: nothing is written. |
      | `multiSelect` | `false` |

   4. **Commit it:** run the same command with `--write --commit`, and report its commit line. Pushing the hub is the owner's: never push it.
   5. **Not now:** write nothing. The refresh after the merge draws the canvas from main.
   6. With the merge command, name the safety net in one line: `sigma baseline --hub <hub> --refresh` on main after the merge. The owner runs it when they want. Never start it yourself, and never pass a Sigma command `--full`: only a person asks for a full capture.
8. **After the merge,** the next step is `crystallize`, while the review threads are fresh.

## A project branch's final PR

A PR from a project branch into the base (`workflows/project-branches.md`) merges only while no PR into that project branch is open. At the merge, the base deletes the branch, and GitHub moves every PR still open into it onto the base, a queued merge with it.

1. **List them:** `gh pr list -R <owner>/<repo> --base <project branch> --state open`.
2. **Land or close each one first.** An issue PR that will not land: cancel its queued merge (`gh pr merge <number> -R <owner>/<repo> --disable-auto`), then close it, with the user's yes.
3. **Check again right before the merge.** The list prints nothing, or the merge waits.
4. **Hand the person the merge command** with `--merge`, never a squash. Under the repository's auto-merge, queue it only when it merges at once.

## A stack of pull requests

A stack is PRs that each target the branch of the one below: #3 into #2's branch, #2 into #1's branch, #1 into `main`. Land it as one piece.

1. **Read every PR of the stack** (step 1 for each). Each must be green, mergeable, and free of open threads.
2. **Check that the top PR's tested tree is what lands.** The base must be an ancestor of the top PR's head: `git merge-base --is-ancestor origin/<base> <top head>`. Then the top PR's green checks cover the whole stack. The reruns each merge starts below it need no wait, as long as nothing else lands on those branches.
3. **Give the person one merge command per PR, from the top down.** Each PR merges into its parent's branch, and the bottom one into the base. Use the repository's merge method: its history shows which. A merge commit or a squash lands the same tree.
4. **Delete no branch until the whole stack is merged.** An open PR closes unmerged when its head branch is deleted, and can close when its base branch is.
5. **After the last merge, confirm the base holds the tested tree.** When nothing else landed on the base meanwhile, `git diff <top head> origin/<base>` prints nothing.

## Guardrails

- **Never merge.** A person merges every PR, even when they tell you to merge: give them the exact command (`gh pr merge <number> -R <owner>/<repo>` with the repository's method), one per PR, in order. The host may refuse an agent's merge anyway. The one exception is `review`'s "Auto-merge, opt-in per repository": `gh pr merge <url> --auto` with the repo's `mergeMethod`, only under the rules that section sets, and never for a `crystallize` PR. The build loop queues it the same way for a repo with `"all"`. That section's opt-in covers a project-branch repository's issue PRs into its project branch too, with `--merge`. Cancelling a queued merge (`gh pr merge <number> --disable-auto`) merges nothing; closing a PR needs the user's yes.
- **Push only to the PR's own branch.** Never to its base. Never force-push a branch someone else works on, unless the user says so.
- **Never hide a failure.** No skipped, disabled or loosened check, no weakened test, no retry-until-green.
- **Show before you post.** A reply, a description rewrite, a comment or a label is shown to the user first, unless they asked for that exact post in their own words.
- **Explore before asking; don't guess.** Read the PR, its checks, its threads and the repository's conventions before you ask anything.

## When it is not this skill

| The situation | Use |
| --- | --- |
| The change has not been reviewed yet | `review` |
| Prove the change on the real app first | `verify` |
| The PR is merged, and the threads taught something | `crystallize` |

## What you report

```
PR:          <url> · <state> · mergeable: <yes | no | unknown> · review: <decision>
Done:        <commits pushed, threads resolved, checks fixed, conflicts resolved>
Canvas:      <committed <sha7> in the hub | not now | not offered: <Sigma's line>>
Waiting on:  <a person's review | a check | a decision from you>
Next:        <a person merges | crystallize once it is merged>
```
