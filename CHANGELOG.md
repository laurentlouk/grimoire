# Changelog

## 0.138.1 — Correct text is no longer called different on Linux

The factory compares each built screen with its drawing. When that comparison calls a correct screen different, the factory "fixes" what is right. Pages with one detail each were tried by hand, on a Mac, and that check was in no test. Now it is one, and on Linux it found a false alarm.

- **On Linux, Chrome drew text with coloured edges,** which no phone has. Text drawn right differed by up to 52 pixels in one place, past the limit of 32. Chrome is now started without them (`--disable-lcd-text`), and the same text differs by 18 at most. The wrong letter tried, "reclined" for "declined", differs by 402. The false alarm did not happen on a Mac.
- **Sigma captures web apps without those edges too,** so neither a web app's drawing nor its capture has them. One taken on Linux before this version keeps them until it is captured again. Videos are drawn by the Chrome that draws the designs, so on Linux they lose them too.
- **`scripts/design-match-render.test.mjs`, new.** Chrome draws 19 pages at one pixel per point, then rounded to the pixels of a phone at 2, 2.625, 2.75 and 3. They hold thin lines, outlines, shadows, gradients, rounded corners, photos, text, and a button at a fraction of a point. Every pair must match.
- **Ten pages built wrong on purpose must be reported:** a button one point lower, a missing line, another word, another photo. So a comparison that lets everything through fails too.
- The test draws its pages and its photo itself. It needs Chrome, and is skipped without it. The pictures a real phone took are compared in `scripts/design-match.test.mjs`.

## 0.138.0 — The conductor runs the machine: as many conversations at once as it can take

Many conversations share one machine, and `conduct` knew little of it. It ran two heavy commands at a time, whatever they were, and trusted the load average. With three simulators asleep, the load read 300 on a machine that was 65 % idle, and work waited for nothing.

- **A heavy command starts when there is room for it.** `conduct.mjs heavy` reads the idle processor, the memory and the disk, and counts what the others take. What a command needs is what it used the last time. A small one passes a big one that does not fit yet, for ten minutes.
- **What only one can use has a name and a holder:** `--uses e2e:api`, `device:<its id>`, `port:8080`, `account:test-a`. Two that use the same thing never overlap. A project whose stack can run twice says so, in `machine.shares`.
- **`conduct.mjs take` and `give`** hold something outside of a command, such as a simulator someone taps in. A hold runs out by itself, and goes back when the piece is reported.
- **`conduct.mjs machine --apply`** shows who runs what, who waits and for whom, which simulators nobody holds, and what would make room. It sets how many tasks run at once: up to eight on ten cores, no more than the memory takes, and none stopped. It never goes over what the owner set with `lanes <n>`.
- **`conduct.mjs first <task>`** puts a piece's commands before the others.
- **Conversations watch each other.** Each brief says who works beside it, how to write to them, and what they share: the repository, or a thing in `uses`. `start` prints whom to tell when a new one comes. They say it before they change what another one uses, and ask to be woken when what they need is free.
- **The owner may write in any conversation.** What they say there that changes the plan comes back in the report, in `ownerSaid`. The conductor reads their message in that conversation, then `conduct.mjs heard <task>` puts it in the briefs that follow.
- **A big issue goes out in several small pull requests.** The conversation opens the first one, and lists what is left in `parts`. Each part is a piece of its own, `SHOP-12.2` and on, with its own review. What waits for the issue waits for the last part. A report only adds parts, and never changes one in the plan. One that is not needed any more is named by its id, and the conductor settles it. A part outside the issue's files needs the owner's yes again, but in `factory` mode.
- **A task's id holds only letters, digits and `# . / : @ _ -`,** since it goes into commands. Every path in a brief's commands is quoted.
- **`room.mjs`** no longer judges by the load. It says when a high one is only sleeping simulators.

It replaces the two fixed turns of `conduct.mjs heavy`. `--slots <n>` still asks to be one of at most n.

Tests: `scripts/turns.test.mjs`, 78 checks, new. `scripts/conduct-run.test.mjs`, 269 checks. `scripts/conduct-play.test.mjs`, new, plays whole projects at random, in one repository or two: whatever fails, is split, listed again, renamed, put aside, planned another way or left out, a run is never stuck, never early, and no part is ever lost, changed or listed twice.

## 0.137.0 — The factory ends when the whole prototype is built, with both videos

A build said that it was finished once its tickets had landed. Nobody asked whether the prototype was built: a ticket added on the way, a page of the spec with no ticket, a note left by a review, a screen that is not the one drawn. The owner then finished the feature by hand.

- **Done is a script's answer** (`scripts/done.mjs`). It reads the tracker's issues, every line of the spec and of its delta, every designed screen, and what each piece left: concerns, follow-ups. An agent that did not build the feature judges the spec, line by line (`skills/factory/judge.md`). Each of its answers cites a `path:line`, and the script opens it. One open point and it is not done.
- **`conduct` waits for that answer.** In a run on a picked prototype, `next` says `check` once every ticket has landed. No final pull request starts, and the run does not end, before the script says yes. Every repository of such a run has a branch of the project, so nothing reaches the base before all of it is built.
- **What is open gets built.** The factory files an issue for each gap, edge cases the judge found included, and adds it to the same run. It asks nothing between batches. It asks only about points that two batches could not close. From the fourth batch on, a new minor note is reported and holds nothing.
- **Two videos, every time.**
  - A narrator that failed twice stopped the video. Now `reel narrated --plain` writes the words from the files, and the video is rendered.
  - `reel facts out` refuses a run that is not done, or whose work, spec or design changed since, and one whose final pull requests are not in. `--unfinished` is for an owner who asks to see it as it stands.
- **Where a factory stands is read from its files:** `scripts/factory.mjs next` names the next step. It says that the factory is over only when everything is built and both videos are whole.
- **The build gets the drawn screens.** Each brief names the design folder and the artboards the piece builds. The builder is told to build them exactly, and the reviewer judges against them. The loop does the same, with `designPath`.
- **Each built screen is compared with its drawing, pixel by pixel** (`design.mjs match`). It leaves out what two text engines draw differently, and catches a radius, a point of spacing, a missing icon, a dot of 5 points, or a pale card on a paler page. What the app does not control is named in `design.json` as an `ignore` box, with its reason.
- **A step only a person can do blocks nothing.** The rest is built, and the step comes back in `humanChecks`. `to-issues` puts every such step in one last issue, labelled `grimoire:human-test`. No build takes it, and nothing waits for it.
- **The owner may take it as it is:** `conduct.mjs approve unfinished`, on their own words. The video then says that it is not finished.
- **A ready pull request no longer hides later work,** in the loop: a repository is gated again for what landed after it.
- **A prototype with no drawn screens is refused** by `prototype.mjs check`, unless `noScreens` in `decisions.json` says why nothing a user sees changes.
- **Sigma's preview takes every state a design names,** past its cap. A designed screen left out could never be compared.

Tests: `npm run test:factory` runs the seven files behind these rules, in a CI job of its own. `scripts/factory.test.mjs`, 105 checks, walks a factory from its prototypes to its last video, with the real scripts. New too are `scripts/done.test.mjs`, `scripts/design-match.test.mjs` and `workflows/tests/factory-done.test.mjs`. The new cases in the skills' evals have not been run against a model.

## 0.136.0 — A project built by conversations, a workflow for what the tests can judge, and Opus for code

The build loop is one closed run. Nobody can talk to a task while it goes, a change of plan means a halt, and it picks small models. A project led by one conversation, with one conversation per piece of work, is faster and can be steered. `orchestrate` is unchanged, so the two can be compared.

- **`/grimoire:conduct`, new.** This conversation leads. Each issue goes to a conversation of its own, with a full brief and its own worktree, and comes back as a reviewed pull request. The owner can open any of them, talk to it, and change the plan on the way.
  - **Three modes:** `step` (a yes for each start and each merge), `checkpoint` (the plan, then each slice; the default) and `factory` (nothing, unless only the owner can decide, or a task failed for good).
  - **The plan is a file,** `conduct.json` in the run's folder, written by `scripts/conduct.mjs` alone. It gives out a task only once its blockers landed and no other task holds its files, and a new conversation goes on from it.
  - **A report is a claim.** The pull request is read on the forge when it is reported: its repository, its head, its branch, the files it changes. Those files can raise the review policy. A task lands when the forge says it is merged, at the head that was reviewed, into the right branch.
  - **A repository's work lands in a branch of the project,** then one final pull request goes into the base, after those of the repositories it was built on. The base keeps its rules. A single task tied to nothing else goes straight to it.
  - **A conversation is used again,** up to five tasks. Where none can be started, a background agent takes the task under the same brief.
  - **It checks the machine before it starts,** with the loop's own checks: a signed commit, the remote, a push, `gh`, the required hook, the project's `environmentChecks`. When one fails, nothing starts, and the fix is given while someone is there. `conduct.mjs check --stall` looks again when several conversations stop.
  - **It claims each issue** when its task starts, holds one that someone else has, and hands back what did not land.
  - **It shows what the plan changes, and how long it should take,** before the first yes. The time is the plan played forward with the run's own lanes and order, from the tasks landed on this machine.
  - **In `factory` mode, a task that failed three times is planned another way, once,** by the `planner`, within the design. Then it is the owner's.
  - **The builder gets the loop's own rules** (`workflows/briefs/implement.md`), and a run with something to teach launches `crystallize` at its end.
  - **It has no spending cap yet:** nothing can read what such a run costs.
  - **Heavy commands take turns** on the machine: `conduct.mjs heavy -- <command>`, two at a time.
  - The run folder is the loop's, so `logs`, the live view, the manager briefing and video out read it.
- **The factory builds the pick with `conduct`,** in `factory` mode. Its second question, on the preview's estimate, is gone with the preview.
- **`/grimoire:port`, new:** a dynamic workflow launched on the fly, with no spec, plan or tracker, for a change its tests can judge alone. Another language, another library, a new API everywhere. The baseline must be green, and what judges is frozen. Batches run in parallel, in worktrees of their own. Each one is merged, checked and repaired, or taken out. It ends on the full proof, in a fresh worktree.
- **`conduct` is the default,** for a request to build a project, the factory and the manager's launch (in `checkpoint` mode). `orchestrate` runs only when it is named, or to resume a run it started. A briefing written before this version is refused by the panel's Launch: run a fresh one.
- **`/grimoire:parallel`, new:** what can run side by side, and what has to wait. `scripts/room.mjs` says whether the machine has room (`free`, `busy`, `full`), and heavy work takes turns. `conduct.mjs lanes <n>` runs more or fewer tasks at once.
- **`/grimoire:tidy`, new:** removes the worktrees, branches and build folders of finished work, and says what stays and why. What cannot be proved, stays. `scripts/tidy.mjs` asks origin what landed, reads each worktree again right before it goes, and never uses force. It keeps one that is uncommitted, half merged, in use, on a project's branch, or that holds a file nobody else has. `conduct` runs it after each landing.
- **Opus for code, never low effort.** The roster's agents that write, review or judge code run on Opus at `high` or `xhigh`. The others run on Sonnet at `medium`. No definition names Haiku, and none names a version, so a new one is used the day it is out. The drift check holds it. `models` in `grimoire.config.json` changes `conduct`'s table. The loop still picks its own tiers per dispatch.
- **A project already set up** keeps its own team agents: re-run `/grimoire:setup` to take the template's model and effort.
- **`conduct` sizes itself to the work:** one issue is built in the conversation you are in, a few get one each, and a whole project gets its plan and its branch.
- **The public map** shows the new skills, and how `conduct` works in two drawings. "Walk it yourself" is now part of "Lead it in conversations". "Inside orchestrate" is now "Inside a build": each step says who does it in conversations, and lights up on that path and on the factory's.

Tests: `scripts/conduct.test.mjs`, 192 checks, `scripts/conduct-run.test.mjs`, 169 checks, `scripts/tidy.test.mjs`, 122 checks, and `workflows/tests/port.test.mjs`, 101 checks. The last one runs the workflow's own commands on scratch repositories, in bash and zsh.

## 0.135.2 — The loop's timing tests, fixed at the cause: a fake clock and injected limits, no wall-clock race

Three tests of the loop's scripts failed when the machine ran many test files at once, and passed alone. Each raced the wall clock against a budget the setup could spend. Each is fixed at its cause; no bound was raised.

- **A fetch killed without perl or timeout lived past its limit on a loaded machine** (#315). The reconcile's background timer counted its 1-second naps. Under load each nap takes longer, so the limit stretched, and the watchdog stopped the repo's job before it printed its `BRANCH` line. The limit is now read from the clock, plus one second, since the clock counts whole seconds: the limit is never cut short. A 1-s limit, which a nearly spent deadline gives, gets no second more, so the deadline stays well under the watchdog. With no clock at the start, or a read that gives none, the naps are still counted. This is a fix to the script itself, not only to its test.
- **A hung pre-push hook's test spent its 4-s deadline before the push** (#316). The setup used it up, so the remote check read "not run" instead of the push being cut. The push's own limit can now be set (`GRIMOIRE_SHIP_PUSH`, 480 s by default), so the test cuts the push at 2 s and keeps the 540-s deadline.
- **A hung `gh` call's test spent its 3-s deadline on the fetches before it** (#317), and `gh` never ran. Each fetch and `gh` call's limit can now be set too (`GRIMOIRE_RECONCILE_STEP`, 30 s by default), so the test cuts `gh` at 2 s with a 60-s deadline.

Both new variables are read like the two deadlines beside them: by the scripts, for the tests. A run that sets none of them is unchanged: the same limits, the same lines.

Tests:

- `workflows/tests/run-durability-hardening.test.mjs`, 121 checks.
  - H-8 kills the hung fetch at its 2-s limit, under a 60-s deadline. No time is checked: a fetch never killed would miss its `BRANCH` line.
  - The new H-8b runs the background timer on the test's own clock, which moves only when a nap is taken. It counts the naps, so nothing there waits on the wall clock. Its cases: each nap 3 s, each nap 1 s, a 1-s limit, no clock, a clock that stops answering, and a clock that only starts later. The old timer fails it, and so does a first clock version without the fallbacks. A timer that never kills fails at its 8th nap, without spinning.
  - The new H-8c gives the limit each fetch and `gh` call gets, on a fixed clock, with perl, with timeout and in the background: the step limit, the deadline's remainder, and never under 1 s.
- `workflows/tests/run-durability-delivery-fix.test.mjs`, 185 checks. L4 cuts the push at its own limit and checks that the hook died with it. The new L4b gives the script a spent deadline: nothing that waits on the remote runs, and nothing is pushed.
- `workflows/tests/run-durability-resume.test.mjs`, 168 checks: RC-6 cuts the hung `gh` at its own limit. It checks the cut (exit 142), no longer a time; H-8c checks the limit.

## 0.135.1 — Project branches, after the live run: GitHub issue refs keep their #, and the final PR carries the project's key

A live run of 0.135.0 on the loop sandbox built a three-issue project with GitHub Issues as the tracker:

- three issue PRs merged into `project/<key>`, each after its targeted gate and its CI;
- one final PR into the run's base, after the base merge, the final review with the merged-tree guard, and the full gate;
- the run killed right after its first issue PR merged, before any checkpoint or draft PR recorded it, then resumed by state. That issue landed once, from its merged PR: no second PR, no second merge.

It showed two defects:

- **A GitHub issue ref lost its `#`.** Hydration gave the ticket bare (`96` for the task `#96`). The issue PR was titled `[96]` and said `Part of 96`, and the draft final PR's lines read `Closes 96`. None of them link or close anything. In a project-branch repository, the ref now takes its `#` back from the task id: `[#96]`, `Part of #96`, `Closes #96`. A repository without `branchModel` is unchanged.
- **The final PR was tagged with its last task's ticket** (`[97] …`). A project branch's final PR is the project's, so its title tag is now the project's key.

And one rule, from the forge's side: **an account that bypasses the rules can merge with a method the forge forbids.** An organization admin's `gh pr merge --auto --squash` was accepted against a ruleset's allowed merge methods. So the merge commit rests on the loop's own `--merge`, which it already passes for every PR into `project/**` and every final PR: `workflows/project-branches.md` says so now.

The project's key in the title tag is kept to one line of at most 64 characters: a project text with no key is its whole wording. The push-failure note and the gate's list of landed tasks show the same refs as the closing lines.

Tests: `workflows/tests/project-branches.test.mjs`, 89 checks. They cover:

- a GitHub issue whose ticket came back bare;
- an `owner/repo#N` issue with a bare ticket;
- a tracker key, left as it is;
- digits beside an id that is no issue number, left alone;
- the same task in a repository that is not a project branch;
- the final PR's tag for a key, an `owner/repo#N` project, and a project with no key.

## 0.135.0 — The build loop's project-branch mode: one issue PR per task, the full gate once

0.134.0 shipped the project-branch model and taught `implement` and `review` to follow it. The build loop still landed every task on its run branch with a local merge, and opened one PR per repository at the end. Now a repository with `branchModel: "project"` builds the project as the model says, under `/grimoire:orchestrate`.

- **The run branch is the project branch,** `project/<key>`, with no repository suffix. `runBranchPrefix` changes the prefix, and `runBranch` names it outright, a milestone's for instance.
- **Every task runs in its own lane,** on a branch `issue/<key>/<task>` that never starts with the project prefix. The lane is cut from the run branch, created from origin's or the base when missing.
- **An issue PR replaces the integrate step.** Once a lane's review passes, `issue-pr:<task>` (`workflows/briefs/issue-pr.md`), serialized per repository:
  1. cuts the project branch on origin when it is missing;
  2. finds an issue already merged, so nothing lands twice after a restart;
  3. runs the repository's `gate.targeted` in the lane (its `when.pathsMatching` against the task's own files);
  4. pushes the lane and opens its PR into the run branch, `Part of <KEY>`, never a closing keyword;
  5. waits for its checks, queues `gh pr merge --auto --merge` pinned to the reviewed head, and waits for the merge, within `mergeWaitMin` (30 minutes by default). A lane with no reviewed head SHA opens no PR;
  6. fast-forwards the checkout's run branch to origin's. The landed head is the merge commit.
- **A failed issue PR:** a targeted gate or a check that failed is `ISSUE_PR_FAILED`, a code failure the replanner sees with the PR. One not merged in time, or conflicting, is `MERGE_CONFLICT`, as before. The lane, its branch and the PR stay, and a retry resumes them. Once a merge is queued, any return but merged cancels it first (`gh pr merge --disable-auto`), so a PR left open never merges by itself.
- **The final wave:** `base-merge:<repo>` (`workflows/briefs/base-merge.md`) first merges the base into the project branch and pushes it. A merge it cannot make ends the slot `SHIP_FAILED`, for a person. Then come the sweep, with the merged-tree guard beside the repository's lenses, the full gate and the final PR, as before.
- **The final PR closes every issue** with the closing keyword (`Closes <KEY>`), whatever the tracker, and names each issue PR. It merges with a merge commit: `mergeMethod` is read as `merge`, with a warning for any other.
- **A final PR merges only while no PR into its project branch is open** (`workflows/project-branches.md`, "Before a final PR merges"). With `delete_branch_on_merge`, its merge deletes the project branch, and GitHub moves every PR still open into it onto the base, a queued merge with it. So under `autoMerge: "all"`, the end-of-run merge of a project branch's final PR:
  1. stops while any PR into the project branch is open, or when it cannot list them (`step=open-prs`, the PRs named);
  2. waits for the required checks within its deadline, then lists the open PRs again, right before the merge;
  3. merges at once or not at all. A merge GitHub would only queue is cancelled (`step=pending`), since nothing would check the branch again before it ran. Every exit of the step cancels a merge GitHub may have queued, and reads the PR again. "Nothing queued" needs positive evidence: no auto-merge, and not in a merge queue (GraphQL `isInMergeQueue`). Anything else is said (`step=queued`). A base that merges through a ruleset's merge queue is refused up front, before any wait (`step=merge-queue`); one set in classic branch protection is caught by the positive-evidence check.

  `land` and `review` state the same precondition, and `land` checks it before it hands over a final PR's merge.
- **Tracker states:** an issue moves to in review when its issue PR merges into the project branch, never to done. Done comes with the final PR's merge. The status brief puts back in review an issue the tracker's own automation moved to done.
- **`orchestrate`** checks a project-branch repository's forge before an execute run: required checks on the project branch, auto-merge and merge commits allowed, and pushes for the run's identity. It says each task lands as its own issue PR, and the repository gets one final PR.
- **The logs and the cost report** know the two new steps: `/grimoire:logs` shows a lane's issue PR and the base merge, and the cost report books `issue-pr` and `base-merge` as engine steps, never as review lenses.

**How to turn it on**, per repository in `grimoire.config.json`:

```json
{ "name": "api", "branchModel": "project", "gate": { "run": "make e2e", "targeted": { "run": "make test-affected" } } }
```

Optional: `runBranchPrefix` and `mergeWaitMin`. `/grimoire:orchestrate` checks the forge before an execute run, beside signing and push, and launches once it is ready.

What the project around it has to match (`workflows/project-branches.md`):

- **The forge (rulesets, CI):**
  - CI on every PR into `project/**`, and the base's required checks required on `project/**` too;
  - merge commits and auto-merge allowed, and no "up to date before merging" rule on `project/**`;
  - `delete_branch_on_merge` either way: on, a final PR's merge deletes the project branch (hence the rule above); off, delete it by hand after the final merge;
  - a bypass for the identity the loop runs as. It pushes the project branch directly three times: when it cuts it, when it merges the base in before the final review, and for the final review's fixes.
  - Issue PR heads are `issue/<key>/<task>`. They never start with `project/`, so a rule on `refs/heads/project/**` does not catch them.
- **Gate hooks:** the targeted gate runs in the lane's worktree. Then `gh pr create --base project/<key> --head issue/<key>/<task>` runs from that same worktree, so a hook that reads the PR's base sees the project branch and the lane's stamp. The full gate runs once, in the final slot, before the final PR is marked ready.
- **The tracker:** an issue PR's title is `[<KEY>] <title>`, and its body says `Part of <KEY>`. A tracker that closes issues when a linked PR merges needs a rule per target branch: on Linear, a branch-specific rule for `^project/`, set to a started state or no action. The final PR closes every issue with `Closes <KEY>`.
- **Deploys:** nothing changes. A host that builds a preview per branch builds one for each push to `project/**`; production still deploys from the base alone.
- **Merging a final PR by hand:** only while `gh pr list --base <project branch> --state open` prints nothing, checked right before the merge, with `--merge`.

**Off by default.** A repository without `branchModel` runs exactly as before. Four runs without it (a lone task, two parallel lanes under a gate, a chain over two repositories with the tracker on, a merge conflict and its replan) give the same prompts, schemas and results on this engine and on 0.134.0's, dispatch for dispatch.

Tests: `workflows/tests/project-branches.test.mjs`, 79 checks:

- off by default, and a project repository beside one that is not;
- a two-task project end to end: lanes, issue PRs, the base merge, the guard, the full gate, the final PR's closing lines, the tracker moves;
- a failing check, replanned in the same lane and PR; a failed targeted gate, a conflict, an error, a PR not merged in time;
- a merge reported without its head, asked once;
- a base merge that conflicts, errs, returns nothing or no head;
- `deliver: 'end'`;
- a targeted gate's `when`, and one with nothing known of what the task touched;
- the time limit of a step that waits on purpose;
- a tracker title kept to one line of data, and quoted whole in its `gh pr create`: a shell prints it and runs none of it;
- no reviewed head SHA: no issue PR is opened;
- the prefix (without its slash, unusable, one that would hold the lane), an explicit branch, a squash refused, an unknown model, a task with no ticket;
- the two briefs.

`scripts/economy/economy.test.mjs` books both new steps as engine steps. `workflows/tests/auto-merge-0960.test.mjs` runs the final PR's merge script for real, in bash, zsh and dash, against a fake gh: PRs still open into the project branch, a list it cannot read, checks still pending after the wait, a merge GitHub would only queue (cancelled), a merge at once with the open PRs checked twice, a cancel that fails, a PR unreadable after the merge, a `gh pr merge` that failed after GitHub queued it, no time left to wait, a bypassing account refused, a PR in a merge queue or one whose place in it cannot be read, and a base with a merge queue.

Evals: `orchestrate` 20, `land` 8.

## 0.134.0 — Project branches: small PRs per issue, one final PR with the full gate

A project with many issues in a repository whose full gate is slow paid that gate on every PR. Smaller PRs would have multiplied the full runs. Project branches split the two: each issue lands as a small PR into the project's branch, tested by a targeted gate, and only the project's final PR into the base runs the full gate.

This release ships the model, and teaches `implement` and `review` to follow it in a session. The build loop's own project-branch mode follows in the next release.

- **The model:** `workflows/project-branches.md`.
  - One branch per repository and per tracker project, `project/<key>`, cut from the base when the project's first issue there starts.
  - One small PR per issue into it: CI, the repository's targeted gate, the full review panel on one issue's diff, merged with a merge commit once its checks pass.
  - One final PR per repository into the base: the base merged in first, then the full gate and a guard review of the merged tree, merged with a merge commit.
  - When to go straight to the base instead: a hotfix, a single ticket, a fix outside any project, a repository with no slow gate.
  - A big project with milestones: one project branch and one final PR per milestone.
  - Who merges: an issue PR by `gh pr merge --auto --merge` once its review passed, `branchModel: "project"` being the opt-in for these merges into the project branch. The final PR follows `autoMerge`, like any PR: a person merges it otherwise. Both merge with a merge commit, whatever `mergeMethod` says.
  - What the forge needs (CI and required checks on `project/**`, merge commits and auto-merge allowed, no up-to-date rule, a push bypass for the identity that builds), and how the tracker's states follow: in review once an issue PR opens, still in review once it merges into the project branch, done only once the final PR merges into the base. The tracker's own GitHub automation must be checked per target branch.
  - Revert and re-land: `git revert -m 1`, and the Git trap. A reverted merge cannot be merged again; re-land from a new branch off the base that reverts the revert.
- **Turning it on**, per repository in `grimoire.config.json`: `branchModel: "project"`, with `runBranchPrefix` (`project/` by default), `gate.targeted` (`{ run, stamp?, note?, when? }`, shaped like `gate`) and `gate.revertExempt` (`{ until }`). A repository without `branchModel` works exactly as before. The loop does not read these keys yet.
- **`implement`:** in a project-branch repository, an issue branches from its project branch (cut from the base when there is none yet; one per milestone when the project builds by milestone), is gated with `gate.targeted` instead of the full gate, and opens its PR against the project branch with `Part of <KEY>`, never a closing keyword. Its issue stays in review once the PR merges, never done.
- **`review`:** an issue PR gets the full panel on its small diff, then its merge is queued with `--auto --merge`, and an issue the tracker moved to done is moved back to in review. A final PR is checked for the base merged in, then gets the merged-tree guard and the terminal lenses that fit, and merges with `--merge`.
- **`land`:** review's auto-merge exception covers a project-branch repository's issue PRs into its project branch, with `--merge`.
- **The merged-tree guard**, a new review lens (`workflows/personas/merged-tree.md`): interactions between issues, interactions with what the base landed meanwhile, and paths no targeted gate covered. No repository draws it by tag; the final review of a project branch does.
- **The revert exemption:** `scripts/revert-check.mjs` says whether a PR into the base is the exact inverse of one merge, within the project's `gate.revertExempt.until`. It recomputes the revert with `git merge-tree` (git 2.40 or later) and compares trees, and refuses a merge that brought the base into a branch, whose revert would undo the base's own commits. A pure revert may then skip the full local gate; its required CI checks still run.

Tests: `scripts/revert-check.test.mjs`, 35 checks on real git repositories: an exact revert, the base moved next to the reverted lines, a revert with a line of its own, a whitespace change, a line put back elsewhere, a partial revert, a revert that resolved a conflict, a commit that changes nothing, a second commit, a revert of a plain commit, a merge off the base, a binary file, an octopus merge, one issue's merge inside a project branch (accepted) and the merge of the base into it (refused), a branch the base was merged into since, two reverted commits, the exemption's dates and config, a bad command line. The persona checks of `workflows/tests/workflow-gates.test.mjs` count 13 lenses. Evals: `implement` 12, `review` 18 and 19, `land` 7.

## 0.133.1 — The change review's diagrams fill the pane, zoom, and open on their model

The "grimoire changes" pane drew each diagram in a box of 300 by 150 pixels. A table or an architecture was too small to read, and nothing zoomed in or opened it.

The cause: the desktop app draws an interactive SVG in a frame sized only by a `width` and a `height` in pixels. Without them, the frame keeps the browser's default size. A pane cannot know its own width in pixels.

grimoire-live 0.4.0:

- **Each diagram is a picture as wide as the pane** at most (the app's own sizing of an image). A wide architecture fills the pane, and the tables show at their own size, where both were shrunk into 300 by 150 pixels.
- **The per-change tooltips are on the page now.** A picture shows no tooltip, and the page's first tab draws the same diagrams with them.
- **Zoom in, Zoom out and Fit.** Zoomed in, the pane draws the part that shows across its whole width: the SVG's `viewBox` set to that part, sharp at any zoom (`hooks/view.ts`: `svgBox`, `stepView`, `zoomedSvg`).
- **←, →, ↑ and ↓** move what shows by half of it, while the diagram has more that way.
- **Open the data model, the architecture or the user flows** opens the review's page on that tab, where the wheel zooms and a drag pans over the whole model with the plan drawn on it.
- The terminal shows each diagram's description, as before, and its Open button.

`change-review.mjs open --root <project> --id <id> [--kind before|recap] [--tab data|architecture|flows]` opens a review's page in the browser. macOS's opener drops the anchor from a `file:` URL, so a tab goes through `<kind>.<tab>.html` beside the report, a page of one line that moves the browser to the anchor. Both Open buttons run it. A grimoire older than this command gets the page itself.

Tests: 2 new mod tests (zoom and pan, open on a tab with the older grimoire's fallback), 1 of plain functions, and the review pane's test updated. `scripts/change-review.test.mjs` section 6: 12 checks of `open`.

## 0.133.0 — Sigma's gate checks the screens on the device views a project marks

An owner wants each UI PR checked on a foldable iPhone, closed and open, as well as on the pinned iPhone. The canvas drew those views, but the gate captured the pinned device alone, so a PR that broke a screen only on one of them passed.

- **A view joins the gate with `"gate": true`** in the capture config's `views`. A view without it is the canvas's alone, as before.
- **It checks the screens the iPhone checks:** the own states of the changed code and the ones the AI picked, when main's canvas draws them as screens. With `--full`, every screen of main's canvas, and a stop that asks for `--full` says so.
- **The before is main's canvas:** the view's frame, drawn beside the screen as that canvas has it. No baseline is recorded for a view. A state with no such frame is captured, and a note says it has no before.
- **The views are captured first,** before the iPhone, the view the device shows first. When no view left is shown, the gate stops with no stamp. Its message names each view, its size, and what its device shows. Whoever runs it sets the posture (the simulator tool's `set_posture`, or by hand) and runs the same command again: what the views took is kept.
- **A view's state is judged as the iPhone's are,** before the AI is asked to pick. One that ends failed, or that the view never took or took with no tree, fails the gate. `--allow-failed <state>--<view>` lets a known flake through.
- **What it found:** a note per view names each screen that changed, and `gate.json` in the view's folder keeps the commit and each state's before and after. The stamp gets a `view:` line per view. `view.json` records the PR's screen beside each state, so `sigma canvas --pr` draws the PR's view frames.
- **`sigma views --capture` and the gate share one way of making a view's folder ready** (`clearOnView`, `src/sigma/canvas/view-folder.ts`).

The sigma skill has a new section, "The device views in the gate". Spec: `docs/specs/2026-12-19-sigma-views-in-the-gate-design.md`.

Tests: `tools/sigma/tests/gate-views.test.mjs` is new, with 13 tests: the config, the stop for a fold and the run again, two devices with no stop, a device that is off, a view's state that fails, one never taken or with no tree, a failure before the AI picks, no before, a view not marked, no canvas, a picked screen and an earlier record deleted, `--full`, and the stop that asks for it. One eval case, not run against a model.

## 0.132.0 — Sigma is asked for, never required, and captures an app on the platforms its config pins

An owner decided two things. First, one app's gate runs on iOS alone, but the capture config needed both devices, and the gate asked for every platform main's board held. Second, the PreToolUse hook blocked every UI PR without a stamp, whatever the person had decided. The owner's rule: Sigma is recommended, never required. Whoever steers the work is asked once, at the start, and the answer is final.

- **The hook is gone.** Grimoire no longer ships `tools/sigma/hooks/require-sigma-gate.mjs`. A hub that copied it removes it, and its entry in `.claude/settings.json`. In its place, the sigma skill gives a rule a hub writes in its project instructions ("Ask first"):
  - When a change will touch an app's UI paths, ask once, before the work's commands start, whether to run the gate on the app's platforms.
  - Yes: the gate runs on the final commit. No: nothing runs, and the PR body says `Sigma: not run (<who>, <date>)`.
  - `implement` asks it, and `review` never counts a missing stamp as a finding.
- **An app is captured on the platforms its capture config pins a device for.** `devices` may pin one alone. The capture takes that one by default, and refuses a `--platform` with no device before anything starts. The gate, the refresh, a full capture and its count, a preview and `sigma init` take it alone too.
- **A board is read on the app's platforms alone:** main's baseline and the capture folder. What main's board holds of the other platform leaves the board at the next gate or refresh. A baseline recorded then holds the app's platforms alone, with no whole capture.

## 0.131.0 — Sigma checks what changed first, then what the AI picks

The gate captured every story whose imports reach a changed file. One button's edit reached 270 of an app's 891 states, and 73 of those did not show it. The more a piece of code is used, the more the gate captured, whether or not it looked any different. The owner's rule: check what changed, then the screens that use it only if it did, with the AI in control and not a script.

- **The changed code's own states come first** (`src/sigma/gate/steps.ts`), for any kind of change: a component's variants, a screen's states, a story file's stories, one page per look of a web component. The change is read by name, as `sigma update` reads it: a comment or a type captures nothing.
- **None of them changed: the gate stops there.** What uses the code is not captured.
- **One changed, or the code has no state of its own** (a hook, a helper, a token file): the states that use it are at risk. The gate lists them, the nearest first, with what changed value by value, and gives no stamp. The list, the trees and the pictures are in `gate-check.json`.
- **The AI picks:** `sigma gate --check <state>,<state> --why "<one line>"`, or `--check none --why "<one line>"`, at most `sigma.preview.max` states (12 by default). Only those are captured: the own states are not taken again. A choice is of one commit.
- **What was not checked is said,** in the stamp, a note and the record of before and after.
- **`sigma baseline --refresh` takes only the own states** of what main changed. Those that use them keep their capture, and the baseline marks each as not checked (`not-checked.json`). `--check <state>,…` takes some again, at any time. A later PR is told when its before is older than the baseline.
- **The canvas is honest about it:** while a state is marked, or a PR's gate left some at risk, it keeps standing for the commit it did, so `sigma update` still finds them.
- **A token file or Storybook's preview no longer asks for a full capture:** the AI picks among what shows it.

The sigma skill says how to pick: read what changed, read the code that uses it, choose the few that would show a break.

Tests: `tools/sigma/tests/steps.test.mjs` is new: the gate and the refresh through their steps, and the split for each kind of file. Two eval cases, not run against a model.

## 0.130.0 — Sigma never captures every story by itself

On a React Native app of 1,086 stories, a full capture takes about an hour per platform. The gate started one for a PR that reached 518 stories, because 27 changed files were tied to none. Then a baseline refresh an agent had started as a follow-up ran for hours. Each time it was resumed, it opened the same 61 animated stories again. The owner's rule: a full capture runs only when a person asks for it, in those words.

- **`--full` is the one way to a full capture** (`src/sigma/full.ts`): `sigma capture`, `init`, `gate`, `baseline --refresh`, `recapture` and `views --capture` take it. Without it, each stops before it captures anything, exits 1, and says how many stories, about how long, and the command to type.
  - **Breaking:** `sigma capture` with neither `--only` nor `--full`, and `sigma init` with neither, capture nothing now. An `--only` that matches or names every story needs `--full` too. So does the first `sigma views --capture` of a view, which takes every screen. To hold a list against the app's stories, Sigma reads its code, and installs its own dependencies first when they are missing.
- **The gate never falls back to everything.** It gives no stamp and captures nothing when it cannot tie a changed file to a story, when the PR reaches every story, when git cannot compare, or when there is no baseline. It names the files and gives the command for each way on: with `--accept` once they are read, or with `--full`. Every app of the hub is read before the first one is captured.
- **The refresh does the same,** and leaves the baseline where it is. It still takes again only what main changed, and reuses the rest. With `--full` it captures the app whole, even when its baseline is already at main's HEAD.
- **`sigma update` stops** when every story shows the change.
- **A small board is not asked about:** a change that reaches every story of a board of at most `sigma.preview.max` stories (12 by default) is captured.
- **No agent asks for it.** The sigma skill says never to pass `--full` on its own, and to say a stale baseline in one line. `land` no longer reads as if the agent runs the refresh. The factory captures only the changed stories when there is no baseline, where it captured an app whole on one platform.
- **A resumed capture opens no story twice** (#305). A story that quarantined itself is kept like a captured one; `--again` still takes it again. The log says once how many were kept. The device of a platform with nothing left to take is not touched. Stories kept in between no longer hide that the app stopped answering.

Tests: `tools/sigma/tests/full.test.mjs` is new. It calls each command without `--full`, and resumes a capture over a fake Metro whose `xcrun` and `adb` must never be called. There are new cases in the tests of the gate, the baseline, the update and the capture loop. Three eval cases, not run against a model.

## 0.129.0 — The factory says up front whether its build will merge by itself

The loop can merge a run's PR with no one there (`autoMerge: "all"`, once the required CI checks pass). It is off by default, and it refuses a branch that requires no check. The factory never said so: a build could run to its end and stop at a PR its owner thought would merge.

- **At the pick, one line per repository** (`skills/factory/SKILL.md`): it is set to merge by itself, or it will stop at its PR, with what to set. The check is the one the loop makes at the run's end. The owner is there then, and the build has not started.
  - It is a report. It asks nothing more, holds nothing, and changes no setting by itself.
- **The factory's final report says what became of each PR:** merged, queued, refused or held with why, or waiting for a person.

Tests: a new case in `skills/factory/evals/evals.json`. It has not been run against a model.

## 0.128.0 — The review checks that a change's tests fail without the change

An implementer is told to write its test first and watch it fail. Nothing checked that it did, and a test that passes with and without the change proves nothing about it. The review now runs the changed tests with the old source put back, and counts what it finds. It gates nothing yet: the counts will say whether it should.

- **`scripts/red-proof.mjs`** runs one command twice in a worktree of its own: at the head, where it must pass, then with every other file of the change put back, where it should fail. It prints a state, what it rests on and the last lines of the output. It stops at 240 s with whatever the command started, and removes its worktree. It never touches a folder it did not make.
  - It tells a proof from what only looks like one: a command that fails at the head too, a change with no test or no source, and tests that skipped themselves.
- **In the loop,** the implementer returns `focusedTest`, the one command that runs the tests it changed. One reviewer of the first quality round runs the proof and returns `redProof` (`workflows/briefs/review.md`). The run's result, its ledger and its journal hold the counts, and each task whose tests proved nothing with why. No agent is added. `{redProof: false}` turns it off.
  - A failure on a name or file that did not exist yet is counted apart (`newCode`): it says the code is new, not that the test is good.
  - A repository whose proof timed out is not asked again in that run.
- **A first build that weakened a test is caught.** The list of removed assertions, deleted test files and added skips was made for a fix's diff only. The same reviewer now gets it for the whole change.
- **In a session,** the `review` skill runs the same script.

Tests: `scripts/red-proof.test.mjs` (real repositories: red, green, skipped, deleted and renamed files, a hang, a stop half-way, a run from a git hook, a worktree path that holds someone's work) and `workflows/tests/red-proof.test.mjs`, red on 0.127.3's code.

## 0.127.3 — A discrepancy hydration can build in spite of no longer halts the run

A hydrator found that an issue named a delta change the delta file did not hold. It said so, and said the task could proceed. Its only field for saying it was `inputProblems`, and any entry there stops the run: 2 tasks were done and 12 never ran. The halt had no kind either, so the logs listed it as `unclassified`, with no resume step (#299).

- **Hydration has two channels.** `inputProblems` still stops the run, and is for what cannot be built before a person decides: an issue that contradicts the plan or spec, or one that cannot be fetched. The new `inputNotes` is for a discrepancy that leaves what to build clear (`workflows/orchestrate-loop.js`, `workflows/briefs/hydrate.md`).
  - The brief gives one question to choose by: can the task be built before a person decides something? A change the delta does not hold is a note, and is never invented in `deltaChanges`.
  - Each note is logged, journaled once (`hydrate-note`) and returned in `hydrationNotes`. The orchestrate skill reports them, so the artifact gets corrected.
- **A halt on input problems has a kind, `input`,** in the result, the journal, `run.json` and the live snapshot (`scripts/live.mjs`). The PR's status comment says what to settle first, and the orchestrate skill how to resume.

Tests: `workflows/tests/hydration-input.test.mjs` (a note, a problem, both, a note from a prefetch and from the early hydration, malformed notes) and a case in `scripts/live.test.mjs`, red on 0.127.2's code.

## 0.127.2 — Sigma's gate takes `--accept` for a file someone read and found to draw nothing

The gate captures an app whole when a PR changes a file no state reaches that may still change what renders. On a React Native app, a PR added a mobile-data popup to its voice assistant. It also changed the assistant's route, which no state captures (the screen is kept on its stories), a hook and a context only that route imports, and the speech module's Swift, Kotlin and Rust. So the gate captured 1,030 states on each platform, an hour each, where the PR reached a few dozen. A one-line fix to that route, in another PR, did the same.

- **`sigma gate --accept <file>[,<file>…]`,** as `sigma update --accept` already does: a file someone read and found to draw nothing captures nothing, and the gate notes each one (`src/sigma/gate/against.ts`, `gate.ts`). It may be given more than once. An `--accept` that no app needed is noted too.
- **`sigma baseline --refresh --accept`** takes the same files once merged, so the refresh after the merge does not capture the app whole either (`src/sigma/gate/refresh.ts`).
- **Nothing is decided by file kind.** A root layout wraps every story without any story importing it, and a native view draws. So the gate never skips a route or a native file alone: the skill says which files may be accepted, and which never.

Tests: four new or changed cases in `tools/sigma/tests/gate.test.mjs` and `gate-baseline.test.mjs` (the gate with a Babel config accepted, an `--accept` no change needed, the refresh, the command lines), red on 0.127.1's code.

## 0.127.1 — Sigma's gate captures what the PR changes, not what main changed since its baseline

The gate read a PR's change from the commit main's baseline was recorded at. When main had moved on since, every file main changed counted as the PR's. On a React Native app, main had merged a new `package.json` script: reach cannot say what that renders, so a PR touching 17 files, which reach 163 states, was captured whole, 1,031 states on each platform.

- **The PR's change is read from where its branch last left main:** the merge base of HEAD with main, on the remote or here, the newer (`src/sigma/gate/against.ts` `prSince`). The baseline's commit is used only when git cannot say.
  - A branch kept up to date by merging main counts only its own files.
  - So does a branch that left main before the baseline was recorded.
- **What main changed in between keeps main's capture,** and a note names the two commits, with what to do: refresh the baseline on main, or merge main into the branch (`prSinceNote`).
- **The other open PRs** are compared with the PR's own files too: a file only main changed no longer counts as shared with them (`src/sigma/gate/gate.ts`).
- The record of before and after stays against the baseline, as before. The refresh and `sigma update` read main's change from the baseline's commit, as before.

Tests: two new cases in `tools/sigma/tests/gate.test.mjs` (main moved past the baseline, before the branch left it and merged into it; a branch that left main before the baseline), red on 0.127.0's code.

## 0.127.0 — grimoire-voice's first `/talk` installs both engines; the licences in the README

grimoire-voice 0.6.0. The first time voice turned on, it offered the natural voice (Kitten) alone, and the ears (Parakeet) waited for `/talk setup parakeet`, which few found. Both are now grimoire's default install.

- **One question for both, the first time.** It names each model, its licence, its size and its folder. A yes installs Kitten, then Parakeet, one after the other, so the status line shows one progress and the voice is ready first. Parakeet is installed even when Kitten's install fails. A no is kept for every session, as before (`mods/grimoire-voice/hooks/register.tsx`, `hooks/voice.ts`).
  - With Parakeet on disk already, or being installed, the question is Kitten's alone.
  - Parakeet installed meanwhile, by another session, is not downloaded again.
  - `/talk setup` and `/talk setup parakeet` still offer each one alone.
- **The licences, in grimoire-voice's README.** It names each model and its source with its licence and pinned commit: KittenTTS 2 Mini (Apache 2.0), and Parakeet TDT 0.6B v3 (NVIDIA, CC BY 4.0), with the attribution and the changes made to it (an 8-bit ONNX conversion by istupakov). It also lists the pinned Python packages with their licences, num2words (LGPL-2.1) among them. None of it ships with grimoire. The root README's License section points to it.

Tests: five new or changed cases in `hooks/register.test.tsx` (the question, a yes's order, Kitten failing, Parakeet appearing meanwhile, the roast's path), red on 0.126.0's code.

## 0.126.0 — Sigma update: only what changed, corrected in place

`sigma init` writes an app's design once. Every change of the code after it had a model draw each changed state again, whole, even for one colour. The states were found by file, so a comment in a button's file captured 270 of them. The chain also never ended: after a merge it named `recapture` as the next step, and named it again once that had run. `sigma update` now brings the design to main's code by capturing only the states whose code shows the change, and by writing only what changed into each drawing, with no model. The spec is `docs/specs/2026-12-12-sigma-atomic-update-design.md`.

- **`sigma update`** starts from the commit the canvas stands for, captures the states that changed and the new ones, takes out the deleted ones, and records the new commit, changed or not (`src/sigma/canvas/update.ts`).
  - It never captures an app whole by itself. A changed file tied to no state that may still change what renders stops it before any capture, until `--accept <file>`. A version bump alone is noted and stops nothing.
  - A capture that stops leaves the canvas as it was, and the next update goes on from the states taken.
- **A changed drawing is corrected in place.** The old tree and the new one are walked side by side, and each difference is written where the drawing states it: a colour (as a token when the system has one), a text, an image, a gradient's stop, an icon's colour, a size, a place, a renamed component. Every other byte stays (`src/sigma/canvas/patch.ts`).
  - A shorthand changes on the sides that changed alone: `padding: 16px` with its sides at 8 becomes `16px 8px`.
  - Each correction is drawn in a browser and checked against the new tree and the new screenshot before it is kept. One that cannot be made, or does not pass, goes to the model pass with why, starting from the correction (`src/sigma/canvas/atomic.ts`).
  - `recapture`, `canvas --write` and `baseline --refresh` correct the same way.
- **The canvas keeps the trees it was drawn from,** in git: `trees/<state>.json`, one element a line, and `trees.json`. An update needs no capture folder, so any machine can run it. `recapture` starts from them too when it has none (`src/sigma/canvas/trees.ts`).
- **An update follows names, not files.** Only the declarations that changed count, then what mentions them, through imports and indexes. On the app measured, a button's colour takes 197 states where it took 270, and a comment takes none (`src/sigma/reach-names.ts`).
- **Trees say what an icon draws:** each svg element's `fill`, `stroke` and a digest of its outline, on React Native and on the web. An icon whose colour changed was not seen before. Hashes of trees captured earlier stay valid (`tools/sigma/app/paint.ts`, `src/sigma/canvas/tree-hash.ts`).
- **A token that is renamed or takes another value** leaves each kept drawing its colour, where a kept `var(--old)` drew nothing.
- **`sigma init --status`** names `update` where it named `recapture`, and says when a canvas keeps no trees yet.
- **`sigma recapture` runs right after `sigma init`:** it reads the catalog from the code, where it refused because no board was built.
- **The Design System holds the tokens of the canvas's platform alone.** An app captured on iOS and Android had Android's rounded sizes among its iOS tokens, and their order by use mixed both. The next update writes its token files once (`src/sigma/build.ts`).
- **A Vite app goes through the whole chain.** Setup drafted its config, then no page was found, the server started on another port, and the capture said React had drawn nothing.
  - Its pages are its html entries, each with the module its script loads. The paths a client router draws are named in the capture config's `paths` (`src/sigma/setup/discover.ts`, `src/sigma/config.ts`).
  - Setup drafts the server's command with the port, since Vite ignores `PORT` (`src/sigma/setup/setup.ts`).
  - A React root mounted in an element of the page (`#root`) is captured, with the page's own elements around it, several roots included (`src/sigma/drivers/web/collector.ts`).
- **A web tree says more of what a page paints** (`src/sigma/drivers/web/tree.ts`). A change of one of these alone was not seen:
  - a radius that is a share of its box (`border-radius: 50%`), and an ellipse's: a circle was captured as a square;
  - a rotation, a scale, a filter, a blend, a clip, an image's fit, a border that is not solid;
  - a text's underline, case, alignment and shadow;
  - an icon's gradient stops, and a stroke's width given by a class.
- **The compare is exact on colours and no longer misses a web button's fill.**
  - A web button holds its own words, and the words' box hid the whole button: drawn with no fill, it passed. Only the words are set aside now (`checkDrawing` in `src/sigma/canvas/artboard-compare.ts`).
  - A fill or a text drawn in another colour than the tree's is named, read as a value. The pixels alone let 16 of 255 pass, so `#ffffff` for `#f9fafb` was not seen. On the app measured, 1,096 drawings, every text and all but 3 of 10,314 fills were exact.
- **A web component's brief gives the colour behind it** (`backdrop`), which its own tree does not hold (`src/sigma/canvas/writer.ts`).
- **A dot file in the design folder** (the Finder's `.DS_Store`) is never published, counted or deleted.
- **The sigma skill** has an Update section, and says how to go on when a published document's live version is newer than the recorded one.

**Migration:** a canvas written before 0.126.0 keeps no trees. Its first `sigma update` writes them when the capture folder still holds those it was drawn from. Otherwise run `sigma init` once: every drawing whose tree did not change is kept.

**Tests** (`tools/sigma/tests/update.test.mjs`, new): a colour changed, its states captured and corrected in a real browser with every other file byte for byte; the same with no capture folder; no browser; a comment; a story added, then deleted; a file tied to no state, accepted; a version bump; a capture that stops and goes on; a canvas with no kept trees; a dry run; a branch, a dirty tree and no canvas.

**Tests** (`tools/sigma/tests/canvas-atomic.test.mjs`, new): a kept tree read back as it was; each kind of correction and each refusal; a shorthand side by side; an image named in an attribute or a style; a token renamed; a correction the screenshot does not show sent to a model.

**Tests** (`tools/sigma/tests/reach-names.test.mjs`, new): a component and its neighbour, through indexes; comments and types; constants; a `require`, a deleted file, a renamed export; stylesheets and effects; a file that does not parse.

**Tests**, also: an icon's colours and outline in `collector-paint.test.tsx`, `web-collector.test.mjs` and `web-tree.test.mjs`; a recapture right after init; dot files left out of a publish; the Design System of one platform of two. For Vite: the html entries and a client router's paths (`discover.test.mjs`, `web-states.test.mjs`, `web-config.test.mjs`), the drafted port (`setup.test.mjs`), roots mounted in elements with a portal (`web-collector.test.mjs`), a circle's radius, and what else a page paints (`web-tree.test.mjs`). For the compare: a web button with no fill, a fill a shade off (`model-canvas.test.mjs`), the colour behind a component (`init-web.test.mjs`).

## 0.125.0 — Sigma device views: a foldable's two screens on the canvas

A canvas drew each screen at one size: the window of the one iPhone simulator the capture config pins. A foldable iPhone has two screens, closed and open, and an app lays out differently on each. Nothing in Sigma captured or showed them, and `simctl` refused to take a screenshot of such a device. A project can now name **device views**, and each of its screens is also captured and drawn at each of them, beside its own frame. The spec is `docs/specs/2026-12-12-sigma-device-views-design.md`.

- **`views` in the capture config:** each a name, a label, a simulator and its window in points, with the box where the device draws its status when that is not a band at the top. A project with no view captures, writes and gates as before, byte for byte (`src/sigma/views.ts`, `src/sigma/config.ts`).
- **`sigma capture --view <name>`** captures on the view's simulator, as stills, in its own folder. No command folds a simulator, so its posture is set first. Sigma reads which screen is lit: another posture is refused before Metro starts, with both sizes, and a state shown in another window fails (`src/sigma/drivers/rn/view.ts`).
- **`sigma views`** says what each view still has to capture and to write. `--capture <view>` captures only that, under the gate's lock, and goes on where it stopped. `--write` writes the captured ones into the canvas, and refuses when the app's own screens would change too (`src/sigma/canvas/views.ts`).
- **On the canvas, a screen and its views share a row,** in the config's order. A view's state is `<state>--<view>`, with its own references and its own brief. The brief starts from the screen's drawing, so the sizes stay one design (`src/sigma/canvas/writer.ts`, `screens.ts`, `brief.ts`).
- **A view follows its screen:** it is stale once its screen's tree changed or its window did, and it leaves the canvas with its screen or its config entry. With no capture of it at hand, every write keeps its frame and its images as they are (`src/sigma/canvas/view-folder.ts`, `input.ts`, `rewrite.ts`).
  - A slip takes no drawing away: a view that is not valid in the config refuses every write of the canvas, and a capture that fails keeps the frame there is.
- **The chain has one more step, `views`,** after `twins`. `sigma init --status` counts each view's states, and `--cleanup` deletes the views' pictures too, once the canvas is written with them.
- **`compare-artboard`, `sigma_resolve` and `sigma_find`** read a view's state in its own capture. The compare leaves out the view's status box.
- **The compare no longer gives an invisible copy another box's words.** Where boxes side by side hold the same text, each with the faded copy that sizes it (a loading row), a copy took the next box's text, and the texts between counted as missing. It now leaves them (`checkTexts` in `src/sigma/canvas/artboard-compare.ts`).
- **A rewrite keeps both drawings of a twin,** a story that is a screen's and a component's. `sigma.json` lists it twice, and every rewrite (a recapture, a baseline refresh, a second init) read the screen's file for both. Before `sigma twins` it wrote the component's frame back to draw; after it, it put the screen's copy in the component's preview, its links into the system broken. On the app measured, 7 previews (`drawnStatesOf` in `src/sigma/canvas/rewrite.ts`, `keptFrame` in `writer.ts`).

**Tests** (`tools/sigma/tests/rn-views.test.mjs`, new): the config's views and each problem in them; the lit screen read from `devicectl` in both postures; the other posture refused; the screenshot of one display; a state in another window failed.

**Tests** (`tools/sigma/tests/views.test.mjs`, new): two views captured, written beside their screen and seeded by its drawing; frames kept with no capture at hand; a stale screen; a failed one; a drawn frame kept when its capture fails again, when the config's views are not valid or not readable, and when a view is given another window; a view named as a story is; a stopped capture; the commit and the clean tree asked for; a reference resolved; the cleanup; the status box left out of the compare; no view, the same bytes.

## 0.124.0 — Sigma init runs to the end: drawn, published and cleaned

`sigma init` left each screen and each component story as an empty box "to draw", and the model pass, the publish and the cleanup were left to the session. An owner who opened the published canvas saw only empty boxes, with no Design System. Init is now one chain that the sigma skill runs to the end: capture and write, draw, copy, publish, clean. Each step reads what is on disk and is skipped when done, so a stopped run resumes where it stopped, and nothing captured is captured again. The spec is `docs/specs/2026-12-11-sigma-init-to-the-end-design.md`.

- **`sigma init --status [--json]`** says where each app stands, from the files alone, and names its next step: `init`, `recapture`, `draw`, `twins`, `publish`, `cleanup` or `done`. It counts the frames to draw, the agents the draw takes and their estimated tokens (210 k an agent, the mean of the first five drawings), the copies, each document's publish state and the pictures kept. It writes nothing (`src/sigma/canvas/status.ts`).
  - An app whose code moved on since its capture is sent to `recapture --since <captured commit>`: only what changed is captured again, never the whole app.
- **A workflow draws every frame,** `workflows/sigma-draw.js`. It takes the per-file counts `sigma to-draw --by-file --json` prints, one agent per file, at most 6 frames an agent, `sigma.draw.concurrency` files at once (4 by default, at most 8). Two agents never hold one file at once. Each agent lists its own file's frames with `sigma to-draw --file`, reads `skills/sigma/draw.md`, and returns each frame's status.
  - The counts stay small whatever the canvas's size: 15 KB for 1,008 frames, where the frames themselves are 434 KB, too much to pass to a workflow.
  - A drawn frame leaves the list, so a file's next agent takes the next ones. A frame an agent could not draw is left to no other agent of the run. An agent that dies leaves its frames to draw, for the next agent of its file or the next run, and is named.
  - Every name the workflow puts in an agent's command is checked and quoted: a canvas file's path, an app's name, the plugin root and the hub. A state id an agent returns is passed to the next agent only when it is one. `to-draw --by-file` refuses a frame whose file is not a canvas file, and `--file` refuses a path out of the canvas.
- **A tree is drawn once.** A state that is both a screen and a component's story, with one tree, is listed once by `sigma to-draw`: its component while that is to draw, then its screen as a copy (`copyOf`). **`sigma twins`** writes that copy: the component's frame in its screen, its links into the system made the canvas's (`ds/<folder>/`). A component drawn in a box that is not its window is placed in the window by its brief. It never writes over a drawn screen (`src/sigma/canvas/twins.ts`). On the app measured, 62 states are twins.
- **`sigma publish`** plans what to send of each app's Design System and screens canvas: the type by its title, the slug recorded, the files whose bytes changed in batches of at most 255 paths and 15 MiB, the index last, and the paths to remove. The screens' index is staged to name the published Design System. A document past its type's cap (4,080 files, 512) is refused before anything is sent (`src/sigma/canvas/publish.ts`).
  - **`sigma publish --record`** writes each publish in `<design>/<app>/published.json`: its slug, url, version, time, and each file's hash. The next plan sends only what changed. Without `--plan`, it adopts a document published by hand.
  - Init's whole write and every rewrite keep `published.json` byte for byte.
  - A component no captured story draws is left out of the Design System sent, and counted (`undrawn`): its card would hold no drawing. The cover is always sent. On the app measured, 332 of 543 components are left out.
- **`sigma compare-artboard` no longer looks for a text the app hides.** A text the tree fades out, its own opacity times each ancestor's at 0.05 or less (the back of a card that flips, an invisible copy that sizes a box), counted as missing however it was drawn, so its frame always failed. It is now looked for only when the screenshot shows it: over 2% of its box differs from the drawing, or its box cannot be measured. The compare names each one it did not look for (`texts.unseen` in JSON). On the two apps measured, 16 of 136 web frames and 29 of 77 React Native frames with such a text failed for that alone.
- **The sigma skill's Init section is the chain:** read the status, show the owner the estimate, run the next step, until `done`. The draw workflow is copied into the hub's `.grimoire/` and run with the Workflow tool. The publish sends the Design System first, then the canvas that names it, with pictures and fonts as files.
- **Each draw agent keeps its own files in a folder named after its state** (`skills/sigma/draw.md`). Agents share one scratch folder, and some ran a script another had written over theirs.
- **`sigma to-draw --by-file`** counts, per app and file, the frames a model draws there, then the copies and the frames with no brief. **`--app <name> --file <artboard>`** lists one file's frames. The listing moved into `src/sigma/canvas/to-draw.ts`, shared by the CLI and the status.
- **`sigma init --cleanup` deletes the screenshots of a capture folder reached through a link.** A second worktree that links to the folder another one captured in had its briefs deleted, its screenshots kept without a word, and the list naming them lost. A file outside the folder's `images/` is still never deleted.

**Tests** (`tools/sigma/tests/twins.test.mjs`, new): a twin listed once, in its component, then its screen as a copy; the copy written with its links made the canvas's, a sheet placed in its window by its brief; a drawn screen kept; a twin with no brief whose sizes differ named, not copied.

**Tests** (`tools/sigma/tests/publish.test.mjs`, new): the first plan lists every file, the index last; a record, then a plan with nothing to send; a document adopted without a plan; batches and caps; `published.json` carried through a rewrite and init; a component with no captured story left out, and listed to remove when it was sent before.

**Tests** (`tools/sigma/tests/init-status.test.mjs`, new): an app walked through draw, twins, publish, cleanup and done, from the files alone; a change once published sends it back to publish; no canvas, a frame with no brief, and a moved HEAD.

**Tests** (`tools/sigma/tests/init.test.mjs`), new: `published.json` survives a recapture and a second init, byte for byte.

**Tests** (`tools/sigma/tests/model-canvas.test.mjs`), new: a text faded out by its own opacity or an ancestor's marked so; one the screenshot does not show not looked for, one it shows missing when left out, one that cannot be measured still looked for; the cleanup through a linked capture folder.

**Tests** (`workflows/tests/sigma-draw.test.mjs`, new): one agent per file, told to list its file's frames and draw the first few; a file of many frames drawn by agents in turn, a blocked frame left to no other, never past the concurrency, never one file twice at once; a dead agent named with its file; bad arguments refused.

**Tests** (`tools/sigma/tests/twins.test.mjs`), new: `to-draw --by-file` counts per file, apart from the copies and the frames with no brief; `--file` lists one file's frames.

## 0.123.1 — A web page's fonts drawn at their weights, and smoothed as the page smooths them

The model pass drew a Next site's first pages and components, and each one had to work around the system's fonts. Every frame passed in the end, but only with an inline `font-variation-settings` on each medium text and an `-webkit-font-smoothing` the brief never named.

- **Each weight a page loads is its own face, a variable font's too.** Next's `next/font` serves Montserrat as one variable file with an `@font-face` per weight. Sigma kept one face per file, the first weight it met, so `tokens.css` declared the file at weight 400 alone and Chromium drew 500 and 600 at 400: a 2.3% share and every medium text in magenta (`webFontsOf`, `src/sigma/canvas/hash.ts`). Now each face the page loaded is a token, and the system declares an `@font-face` per weight, each naming the one file it copies once (`src/sigma/canvas/writer.ts`, `src/sigma/canvas/system.ts`).
- **A text keeps the page's font smoothing.** The collector reads `-webkit-font-smoothing`, and a text whose page sets it carries `fontSmoothing` (`antialiased`) in its style; the browser's default `auto` is left out (`src/sigma/drivers/web/collector.ts`, `tree.ts`). Without it Chromium on a Mac draws every stroke heavier: a heading drawn right otherwise was 4.4% off. `skills/sigma/draw.md` tells the model to set it.
- A web page's tree now names its smoothing, so its hash changes: the next `sigma init` or recapture draws each web frame again from its seed.

**Tests:** `tools/sigma/tests/init-web.test.mjs`, new: a variable font loaded at 400 and 600 is one file in the system, with an `@font-face` per weight naming it, and the brief lists both faces. `tools/sigma/tests/web-tree.test.mjs`, new: a text keeps `antialiased`, and neither the default nor a box without text carries it.

## 0.123.0 — Sigma init on one platform; a relaunched app waited for, a failed screenshot tried again

Since 0.114.0, a React Native capture of more than `restartEvery` stories (100 by default) stopped at the first restart: "The app rendered no story after 3 relaunches: each probe story timed out". On an app of 952 stories, `sigma init` stopped twice at story 100, and a capture with `restartEvery: 3` stopped at story 3.

- **The cause.** Once the app had shown a story, the launcher took a time-out (408) on the probe story as a hung app and relaunched it at once. A relaunched app is cold: it loads its bundle again, and the control server answers a cold app with the same 408. So each relaunch was killed before it could connect, three times, and the run ended. The capture loop's relaunch of a hung app went the same way.
- **Now every launch waits for a cold app,** the first one as each relaunch: 12 time-outs, 5 s apart, then the app is launched again and asked the next probe story, up to 3 times (`createLauncher`, `src/sigma/drivers/rn/run.ts`). A probe that really hangs the app now costs 60 s per relaunch, where it cost nothing.
- **The two waits are counted apart.** The answers that are not a time-out (no app connected yet, the server down) keep their 30 tries, and the time-outs their 12. Before, the time-outs counted against the 30 tries as well.
- **The error says how long each launch waited:** "The app rendered no story after 3 relaunches, each waited 60 s".
- Checked on an iPhone simulator: 8 stories with `restartEvery: 3` are all captured, the relaunched app showing its probe in 5 to 10 s.
- **`sigma init --platform ios|android`** captures a React Native app on that platform alone. The canvas is drawn from one platform, iOS before Android: capturing the other only cost time. For an app whose platforms draw the same design, it halves init's capture. A web app is captured in Chromium whatever it says.
- **A capture on one platform is checked on that platform alone.** Its manifest also holds the journal's results of the other platform, and the check for an app stuck on one screen read them too: a `--platform ios` run failed on 15 Android stories an earlier run had left stuck (`repeatedImageRuns`, `src/sigma/capture/manifest.ts`).
- **A screenshot command the device fails is tried again,** up to 3 times in a row, before the capture stops. On a loaded machine an emulator's `adb exec-out screencap` took up to 15 s, and one went past its 60 s limit: the whole capture stopped, its resume stopped the same way 50 stories later, and `sigma init` of a 952-story app failed. A call settle gave up on (its signal aborted) is not tried again. On the simulator, each try takes a new scratch file, and the failed one is removed (`src/sigma/drivers/rn/devices.ts`).

**Tests** (`tools/sigma/tests/rn-run.test.mjs`):
- new: a relaunch of an app that showed stories waits through its bundle's time-outs, then sends the project values, with no extra relaunch;
- the probe that does not render after the app showed stories is asked 12 times before the next probe;
- giving up takes 4 launches of 12 probes each, the probes rotating, and its message says each waited 60 s;
- a relaunched app gets its 30 tries to connect and its 12 time-outs, counted apart.

**Tests** (`tools/sigma/tests/capture-manifest.test.mjs`), new: the stuck check lists only the runs on the platforms a capture took.

**Tests** (`tools/sigma/tests/init.test.mjs`), new: `--platform ios` asks the capture for iOS alone and draws from it; `--dry-run` says so; another platform is refused.

**Tests** (`tools/sigma/tests/rn-devices.test.mjs`), new: a failed screencap is tried again; 3 failures in a row fail with the last; a call settle stopped is not tried again; on the simulator each try takes a new scratch file.

## 0.122.0 — Sigma init draws web apps

`sigma init` no longer skips a web app. It writes a web app's Design System and screens canvas in `sigma/design/<app>/` from its Chromium capture. The model pass then draws each page and each component variant from its code and its screenshot. The spec is `docs/specs/2026-12-11-sigma-web-canvas-design.md`.

- **Each captured page is a frame to draw.** It is the viewport wide and the whole page tall, at most 8,000 pt, on one canvas page per route folder. A web app needs Chromium: init refuses it without one, naming `sigma install-browser`, and the hub's other apps go on.
- **The web capture keeps the fonts and images each page drew, by content.** They go in the capture folder's `fonts/` and `assets/` while the dev server runs, and the tree names them. The tree hash reads their bytes, and the Design System installs them.
- **A web app's components are found on its pages.** Each look is a variant, told apart by its tree alone. Words and pixels are left out, so one look is one variant in every locale. The code that cut pixels (`pixelsAround`, the catalog's `imageOf`) is gone.
- **Each variant is its own canvas state**, `<page state>--<component>[-n]`, drawn at its first instance:
  - its frame is the instance's box;
  - its brief holds the instance's elements, named by their references in the page, with the page's screenshot;
  - its tree hash is the instance's, in its own points, so a component that only moves on the page keeps its drawing.
  The catalog keeps the page's id, which reach and the recapture capture.
- **`sigma compare-artboard` compares a web page whole.** There is no status bar or home indicator, and no `--insets` hint. A variant is compared with its page's screenshot, cut to its instance's box.
- **On the web, each element's own text is a text,** a link inside a paragraph too. A bug that glued Chromium's text runs together ("Read theterms") is fixed. The look-alike report takes an element with words of its own as a text, and still walks the elements inside it.
- **`sigma init --only` on a web app** carries the other pages from the journal, with the variants drawn from them.

**Tests:**
- `tools/sigma/tests/init-web.test.mjs`, new:
  - init writes the pages as frames to draw, with the fonts and images they drew;
  - a page is compared whole, a paragraph and its link two texts;
  - each component look is a variant: its frame, tree, hash and brief;
  - a variant is compared at its instance's box;
  - `--only` one page leaves every design file as it was;
  - a recapture keeps a moved component's drawing, and draws the one whose look changed again.
- `web-catalog.test.mjs`: one variant per look, words and pixels aside, with its first instance's element paths.
- `improve.test.mjs`: on the web, an element with words of its own is a text.
- `web-capture.test.mjs`: fonts and images kept by content.

## 0.121.0 — Sigma keeps only the checked-out branch's pictures

A capture folder keeps the pictures and clips of the app's checked-out branch, and no other's. The canvas, committed in the hub, keeps the design across branches, so the old per-branch store is gone (the owner's call, canvas spec D1).

- **A capture on another branch deletes the last branch's pictures.** Before, they were set aside under `features/<branch>/` and put back when you switched back. Now going back to a branch means capturing it again.
- **`sigma baseline --refresh` asks nobody.** It runs on main's HEAD, so every feature branch's pictures are another branch's: it deletes them first, before its own capture would, and its report names them. It reads each app again once it holds the gate lock, and an app whose repo left main meanwhile keeps its pictures. Before, it asked `gh` whether each branch's pull request had merged. Without `gh`, a merged branch still here kept its pictures, with a note.
- **Older capture folders are cleaned on the next capture or refresh.** What earlier versions set aside under `features/` is deleted. Pictures no `pictures.json` names are the checked-out branch's. Slice 2's mark keeps them only when it names that branch's safe name. A `pictures.json` that cannot be read names nobody, so its pictures are deleted. The mark is now written through a temp renamed into place.
- **Switch branch once the model pass is done.** The screenshots a recapture keeps for the frames to draw go with their branch. When one is gone, `sigma compare-artboard` now says that a capture on another branch may have deleted it.
- **`capture/pictures.ts`** goes from 342 lines to 136. `featureDone`, `deleteDonePictures` and `featureFolder` are gone, with the refresh's `gh` option.
- **The Sigma user flows map** keeps its rule "no picture past its feature", reworded to the decision. It no longer breaks: all four maps pass, every rule holding.

**Tests:**
- `tools/sigma/tests/pictures.test.mjs`, rewritten:
  - a capture on another branch deletes the last one's pictures and clips, and going back does not bring them back;
  - unmarked and slice 2 pictures;
  - `features/` deleted whole;
  - a deletion that stopped part way;
  - a `pictures.json` that cannot be read;
  - the refresh on main, deleting a merged branch's pictures and keeping main's;
  - a detached HEAD;
  - outside git.
- `canvas-commit.test.mjs`:
  - a merged branch kept here loses its pictures in the refresh, with no `gh`, and the refresh reports them;
  - an app whose repo leaves main while the refresh waits for the gate lock keeps its pictures.
- `init.test.mjs` and `gate.test.mjs` expect the deletion where they expected the set-aside.

## 0.120.0 — Grimoire's own user flows

Grimoire maps what a person goes through when they use it. There are four user flows maps: the graph page draws them in its User flows tab, and `graph.mjs flows check` checks them against the code.

- **`docs/architecture/build.flows.json`**: from an idea to a merged pull request. It covers setup, roast, plan, issues, implement, review, land and crystallize, and the unattended loop. 7 rules, all holding.
- **`docs/architecture/factory.flows.json`**: the dark factory. It covers A and B, video in, the pick, the build, video out and the review page. 4 rules, all holding.
- **`docs/architecture/graph.flows.json`**: the graph page (a note edited, a delta acknowledged) and the manager briefing. 7 rules, all holding.
- **`docs/architecture/sigma.flows.json`**: Sigma, from setup to the canvas committed before a merge. 5 rules: 4 hold, and 1 breaks on the map. It is kept as written for the owner to settle:
  - No picture past its feature: when `gh` cannot say whether a branch merged, its pictures are kept with a note.
  - One writer per design folder holds since 0.119.0: the map draws the run that finds the folder busy, which leaves that app and names the other run.
- **Docs drift fixed**: the graph skill said `serve` writes only `.md` notes. It also writes a delta's acknowledgements beside its spec.

## 0.119.0 — Sigma: one writer at a time in an app's design folder

Sigma's own runs never write one app's design files at once. Before, only `sigma init`'s swap took the folder's lock. A recapture's canvas rewrite, `sigma canvas --pr --write` and the canvas rewrite of `sigma baseline --refresh` took none. So two of them could write one app's files at the same time, or write while init swapped the folder. Grimoire's own Sigma user flows map found it: its rule "two runs never write one design folder at once" broke.

- **Every writer takes the lock** (`src/sigma/canvas/rewrite.ts`): the same folder lock init's swap takes (`src/sigma/gate/run-lock.ts`). It is held while the rewrite reads the folder, draws and writes.
  - `sigma canvas --pr --write` and the refresh hold each app's lock through their hub commit, so a commit never takes another run's half-written file.
  - A live holder is waited for up to 60 s, then the run is refused. The refusal names the holder's pid and the lock, and says to run it again once that run is done.
  - A stopped holder's lock is broken, as for init. What stopped runs left of it is cleared first, so a hub that only recaptures does not pile them up.
  - Saying what it would write (`sigma canvas --pr` without `--write`) takes no lock.
  - The model pass that draws frames edits artboards with the agent's own tools: it is outside the lock.
- **What the user sees when it is refused:**
  - The refused app's canvas is left as it is, saying why, and nothing is committed for it. The other apps go on.
  - A recapture and the refresh already reported a canvas that could not be drawn again this way. `sigma canvas --pr --write` now does too. Any other error still stops the command, as before.
- **Init's refusal names any Sigma run**: "another Sigma run is writing <folder>", since the holder may now be a recapture, the PR's canvas or the refresh.

**Tests:**
- `tools/sigma/tests/init.test.mjs`, for a recapture:
  - Another live run holds the folder: refused with the full message, every design file byte for byte as it was.
  - The holder stops during the default wait: it is waited for, its lock is set aside, the recapture writes, and no lock of its own is left.
  - A stopped run's lock is broken, and the recapture writes.
- `tools/sigma/tests/canvas-commit.test.mjs`:
  - `sigma canvas --pr` and the refresh after a merge, while the folder is held. The lock lives in the hub's git folder. A dry run still reports. Nothing is written or committed. Once it is released, the refresh writes and commits.
  - `sigma canvas --pr --write` over two apps, one of them held: that one is left with the full refusal, and the other is written and committed alone.

Each fails on 0.118.0.

## 0.118.0 — Seeing a change 6: the offline renderer, and designed beside built

Grimoire draws a design's artboards itself, offline, and checks the build against them: each designed screen beside the picture of its state after the build (spec `docs/specs/2026-12-09-seeing-a-change-design.md`, D5 and D9; issue #236).

- **Grimoire's own runtime for the design format** (`src/design/runtime.ts`), written from the format's documented syntax. The canvas's runtime is never loaded.
  - Holes, attributes (a whole hole passes its raw value; `class` and `for`), `<sc-if>`, `<sc-for>` with `$index`, and `<dc-import>` of a sibling with the props its importer passes.
  - `DCLogic`: `props` at their `data-props` defaults, `state` at its initial value, `renderVals()`. Handlers are bound and never fired; no lifecycle method runs.
  - `<x-import>` of a design system's bundle component, through a small `React` stand-in, since a `today` artboard copied from the app canvas uses one.
  - `<sc-if>` reads as false a falsy value, an empty array, and the strings `"false"`, `"0"` and `""`, so a literal `value="false"` hides its children.
  - An unknown tag or a script error is its verdict, never a half-drawn page.
- **`design.mjs render <folder> <out>`** (`src/design/render.ts`): one PNG per artboard at its frame's size, a page at its width and its height there, in the reel's offline Chrome (`src/reel/chrome.ts`). `render.json` names each artboard drawn or not, and why. These give their cause and no PNG:
  - an unknown tag; a script error, or an `<x-import>` whose component is not on the page; an error after the artboard is drawn (a timer that throws, a promise no one catches), read after a short quiet window;
  - a network font, any other network request, a file outside the design folder, or a link in it that leads outside, nowhere, or to a folder (never copied to the staging folder);
  - a `/_blob/` address `design.json` does not map;
  - a page taller than 8000 px at its width (`too-tall`);
  - an artboard that does not load `./support.js`; no Chrome on the machine.
  - The earlier `render.json` and PNGs are deleted before any work, and each PNG and `render.json` is written whole (a temp file, then a rename): a stale picture is never shown, even when the render then fails.
  - Exit 0 when all are drawn, 1 when one is not (and only then), 2 when it could not render at all: a usage error, not a design folder, or a crash, said in one line on stderr.
- **`design.mjs pair <folder> [--hub <hub>] [--render <out>]`** (`src/design/pair.ts`): each artboard beside its render, the `today` artboard of its state, and the picture of its state in the hub's last capture. A route-only screen is found through the catalog's routes. A state the capture lacks is missing, with the reason. `states` lists what the design names, per app and platform, for `sigma recapture --preview --states`.
- **Designed beside built in the reports** (`scripts/change-review.mjs`):
  - `before` and `recap` take the design beside the delta (`<x>.design/` for `<x>.delta.json`), or `--design <folder>`, and draw it into the report's `design/`;
  - the plan page's Screens show each new or changed artboard beside today's;
  - the recap, with `--sigma <hub>`, pairs each one with the build's picture, copied beside the report. Its page opens on the pairs, and `recap.md` has a "Designed beside built" section;
  - a designed state the capture lacks is drift, `design-missing`, with what it means and what to do;
  - a side with no picture is a card saying why, and a designed side not drawn names its artboard and its canvas.
  - The page admits inline `data:` pictures only when a review has screens, and inlines at most 8 MB of them: past that, a side is a card, "too large to inline", with its path.
  - A `--design` that names no design folder is refused before the report's folder is made. A render that could not run says its own reason.
- **The videos:**
  - video out's "What changed on screen" opens on each designed screen beside what was built, as `stills` scenes (`src/reel/designed.ts`). A state the capture lacks shows "Built: missing", its reason a row. With `--sigma`, facts out pairs them again after its own recapture;
  - the preview recapture names the design's states with `--states` (`src/reel/sigma-screens.ts`);
  - video in's A and B chapters open on each variant's own designed screens (`<prototype>/<a|b>.design/`), two to a stills scene.
  - An earlier run's `designed/`, `designed-a/` and `designed-b/` never outlive it, whether this run has a design or not.
- **`sigma compare-artboard` serves grimoire's runtime as `./support.js`,** as `design.mjs render` does. A frame may use holes, `<sc-if>`, `<sc-for>` and `<dc-import>`. An `<x-import>` is still refused there, and a runtime verdict that fails stops the compare: a custom tag the format does not name is refused, and named.
- **The skills:**
  - `implement` carries the design folder in the brief, recaptures the design's states after the build, and runs the recap with `--sigma`;
  - `review`'s spec hawk looks at each pair and lists what differs, a missing element, a wrong order, a copy change, never a pixel diff;
  - `roast` renders the design once it checks.
  - New evals for implement and review.
- **The architecture:** `reel → design` (renders artboards to stills) and `page → design` (designed screens on the plan page), A6 and A7. `skills → design` also renders and pairs, and `sigma → design` serves the runtime to `compare-artboard` (recorded as unplanned in the delta, with the other unplanned reach).
- **Tests:**
  - `scripts/design-render.test.mjs` (in `SERIAL`: it drives Chrome): one fixture artboard per syntax feature, each PNG at its frame's size with a known pixel's colour (`<sc-if>`'s false values among them); each refusal's cause and no PNG, a late error, a link out of the folder and a page too tall among them; a crash's exit 2 with nothing stale left; `pair`; video in's designed stills;
  - `scripts/change-review.test.mjs`: before and recap with a design, one state missing; a bad `--design`; a render that could not run; the inline cap;
  - `tools/reel/tests/facts-out.test.mjs` and `facts-in.test.mjs`: the pairs and the variant designs as scenes and rows; no stale designed folder;
  - `tools/sigma/tests/model-canvas.test.mjs`: an unknown custom tag refused by the compare, by name.

## 0.117.0 — The changes canvas at the end of the factory: video out shows each changed screen as main's drawing and the branch's, what changed outlined, and keeps no picture

Video out showed each changed state as two pictures copied beside the reel. Now it writes a changes canvas at video out, into the feature's design folder, and the video's frames are drawn from it. Since 0.114.0 a model draws every frame, so both sides are the model's drawings (spec `docs/specs/2026-12-10-sigma-canvas-design.md`, D5 as amended; issue #254, slice 5 of #249).

- **`reel facts out --sigma <hub> --design <folder>`** (`src/reel/sigma-screens.ts`, `src/reel/changes-canvas.ts`). After the preview recapture, each changed screen gets:
  - **before:** main's frame, read from the app canvas in git (`git ls-tree` and `git cat-file --batch`) at the hub's main: `origin/HEAD`, else `origin/main`, else `main`. Never the hub's checkout, which may be a feature branch or hold a canvas commit not merged yet. The page's note names the ref and its commit (`Before: origin/main at 1a2b3c4`). With none of those refs, no before, and the note says why. A frame main never drew, or one main's canvas cannot give, is no before either: the note says why, and the video's label too (`Before: main never drew it`);
  - **after:** the branch's frame, as the recapture left the hub's canvas. A changed frame is left "to draw" with its brief: it is shown as Sigma's dashed box, never outlined, and the note names its brief (from `sigma to-draw --json`);
  - **what changed, outlined,** once both frames are drawn: the two drawings' elements compared by tag, style and own text, their `sigma://` references left aside, since a sibling added before them shifts them. A style is read as CSS reads it: properties in any order and case, a property declared twice by its last declaration (an `!important` one kept over a later plain one), `!important` however spaced, `#FFF`, `#ffffff` and `rgb(255, 255, 255)` as one colour, and spaces collapsed, in `calc()` too. Quoted strings and `url()` keep their spaces. Text is compared with its spaces collapsed. So a second model pass's noise is no change. A shorthand against its longhands still is one: they are compared as written. Elements are paired when equal all through and in order, then when moved (a move outlines nothing), then by shape, then by tag. One that differs is `changed`, one with no pair `new`, and a removal marks its parent. A sibling list past 250,000 pairs (`CV_PAIR_CAP`) is compared whole, and the note says so;
  - a frame that shares its artboard with others, on a page past the file cap, is taken out alone, sized from its own tag.
- **The design folder** the sigma block names is resolved from the hub as Sigma resolves it (`./art`, `sigma/../art` or an absolute path), and read in that one folder from git and from the hub. One outside the hub is refused, and the chapter says why. Git reads it literally (`--literal-pathspecs`).
- **The frames to draw** are printed, one `reel: to draw: <app>/<state> (<platform>): brief <file>; artboard <file>` line each, with what to run next. The session groups the frames by artboard. Each is a row in the chapter, not a scene. What the recapture found is kept beside the reel (`sigma-pass.json`), with the hub's HEAD. An older one is removed as facts out starts, even when it then reads no hub or no valid sigma block.
- **`reel facts out … --drawn`**, once the session's model pass drew those frames: it writes the canvas and the facts again from the frames as drawn. It captures nothing and takes no gate lock: a second recapture would find no tree changed. It reads only its own recapture: none recorded, one for another hub or design folder, a hub whose HEAD moved since, or one a later recapture replaced (its record's time) is refused, and the chapter says why. It reads main again at the commit the first run read, so a fetch since changes neither the before nor its label. It needs `--sigma` and `--design`. Sigma's list of frames to draw is asked only while some are; when it fails, each row says the brief is not known, and why.
- **`<folder>/changes/`** is a design folder of its own: `canvas.json` (one page per app, a row per screen), `design.json` (before `today` with its source, after `changed`, or `new`), the artboards, and the app's design system. When main's system differs, it is installed beside the branch's as `ds/<folder>-main/`, and the before links it. A failed capture or a component's own story is a "Left off" note.
  - It is written whole: built in a dot folder, the old folder renamed aside, the new one renamed in, then the old one deleted, or put back when the rename fails. A restore that fails too keeps the first error and names the second. An old copy that cannot be deleted is a warning.
  - Before each write, a killed run's leftovers are put right (`cvRecover`). A leftover's name holds its run's pid and when that process started, hashed: `/proc/<pid>/stat`'s `starttime` on Linux, `ps -o lstart=` elsewhere and on a Linux with no `/proc`. One whose run still runs, the same pid started at the same time, is another write in progress, and is left alone. A pid the system gave to a later process is a stopped run's. A start `ps` cannot read is taken as live. With no `changes/`, the newest old copy comes back, by its name's stamp, then its mtime, then its name.
  - Two writers never swap at once. Each takes the folder's lock, kept out of the working tree so git never sees it: under the repo's git dir (`<git common dir>/grimoire/locks/<hash of the folder's path>.lock`), else in the user's state folder (`$XDG_STATE_HOME`, `~/Library/Application Support` on macOS, `~/.local/state` elsewhere). It is made aside with its owner inside, then renamed into place, which fails while another holds it. A live holder is waited for. Past the wait, the refusal names the lock and how to remove it safely.
  - The folder's path is its real path as `realpath(3)` gives it, so a symlink to the folder and the folder, or two cases of it on a case-insensitive filesystem, share one lock. The repo is found with git's `GIT_DIR`, `GIT_COMMON_DIR`, `GIT_WORK_TREE` and `GIT_INDEX_FILE` dropped, so a hook's or a `submodule foreach`'s repo is never taken for the folder's. A git dir where the locks folder cannot be made or written (a read-only `.git`) sends the lock to the state folder; when neither can hold it, the take says so, naming the folder and both. `folderLockOf` names the lock the take will use, its folders made or not, and makes nothing.
  - A stopped holder's lock, or a reused pid's, is broken by renaming it to a name its owner's token decides, `<hash>.lock.gone-<token>`, beside the lock. Two breakers of one stopped run aim at that one name, so only the first rename moves it. A breaker that paused after its read can never move the lock taken since: that aside stands in its way.
  - A released lock leaves the same way, renamed to its own aside. Every aside is kept an hour, then the next run's recovery removes it, with the folders a stopped run made aside. So a breaker whose read went stale fails to move anything for that hour, even one that judged a live run stopped.
  - A breaker reads the lock again after it finds the run stopped. The recovery never throws: what it cannot read or remove is left, with a warning. A locks folder is shared, so the recovery also removes other folders' stopped runs' leftovers and asides past the hour there, never a lock that stands.
  - A run whose start cannot be read is named `<pid>-nostart` in a leftover's name. On Linux a zombie counts as stopped.
  - Sigma init's recovery (`initRecover`) and its write of an app's design folder use the same code, `src/sigma/gate/run-lock.ts`, which reel imports too: the design folder's lock guards the swap (`swapWait`). So the gate never finds a run's own lock uncommitted.
  - It keeps the canvas an earlier publish recorded. A later video out that shows nothing rewrites it as one note, keeping that record.
- **`--design`** must lie inside `--root`, and needs `--sigma`. Without it, nothing is captured again and the chapter says where the canvas goes.
- **The render** (`src/reel/cli.ts`, `scenes.ts`): a stills side may name an artboard (`canvas`, a `.dc.html` in the storyboard's project) in place of a PNG. As the render starts, each is drawn in Chrome, offline (`ARTBOARD_SCRIPT`: the helmet's styles to the head, the frame measured, nothing mounted or run), into the work folder. It is drawn at twice its size, less past 16,000 px (`artboardScale`). One that cannot be drawn is an empty frame that says why, and a fallback. One that reaches the network fails the render.
- **Deleted:** the picture copy of video out (the pictures under `screens/` and their 16 MB check). Clips are still copied. Video in is unchanged.
- **`design.mjs check`** checks `changes/` as its own canvas, its faults named `changes/…`, and `pack` leaves it out of the outer folder's publish (`src/design/changes-dir.ts`).
- **Skills:** orchestrate's video out gives `--design` with `--sigma`. When facts out prints frames to draw, the session runs the sigma skill's model pass on them, one subagent per frame (frames that share an artboard to one subagent, in turn), then facts out with `--drawn`, before the narrator. The factory passes the picked variant's `docs/prototypes/<id>/<variant>.design`, and publishes `changes/` only when the owner asks ("show me the changes"). Orchestrate's per-task chain is unchanged.

**Tests:** `tools/reel/tests/sigma-screens.test.mjs` runs facts out against a hub in git holding main's model-drawn canvas, and a fake Sigma that leaves the branch's changed frames to draw and lists them (`to-draw`). It checks the frames printed with their briefs, their boxes on the canvas and their rows; then, after the fixture's drawings, `--drawn`: the exact files of `changes/`, `canvas.json` and `design.json`, the before relinked to main's system, the after with three elements outlined, `design.mjs check` passing, the scenes and their `canvas` sides, and Sigma never recapturing. It also covers `--drawn` with no recapture before it, for another design folder, after a later recapture, after the hub's HEAD moved, after a fetch moved main, with Sigma's list failing and with a clip gone; a design folder given with `./`, through `..`, absolute, or outside the hub; an older pass removed before each early return; a main frame never drawn; the preview's order, a component's own story, no main, no app canvas, no `--design`, and a killed run's canvas put back. `changes-canvas.test.mjs` checks moves, a removal, a reference left aside, an after still to draw, a before never drawn or unreadable, why each screen has no before, a sheet, a frame missing, the write's failures, a killed run's and a live run's leftovers, a reused pid's, two writers and the lock, two breakers of a stopped run's lock interleaved through hooks (one paused between its read and its rename), a breaker that judged a live run stopped while it released, `git status` empty after a run, two folders with two locks, the state folder outside a repo, a read-only `.git` and then no home at all, `GIT_DIR` and its kin pointing at another repo, a symlink and two cases sharing one lock, `folderLockOf` before the folders are made, an aside in the way, an owner that cannot be written, a lock the recovery cannot read, a lock folder with no owner, the lock's leftovers and asides cleared, `/proc/<pid>/stat` lines whose command holds spaces and brackets, `<pid>-nostart` names, a second model pass's noise against a real change (`!important`, a property twice, `rgb()`, `calc()`, quotes and `url()`), a frame Sigma's own `toDrawFrame` writes, a folder git would read as pathspec magic, and the pairing cap. `init.test.mjs` covers Sigma's side of the reused pid and the lock. `render.test.mjs` draws a model's artboard, a tall one, one that cannot be drawn and one that reaches the network. `video-out-render.test.mjs` renders the chapter after the model pass. `init.test.mjs`, `storyboard.test.mjs` and `scripts/design.test.mjs` cover the rest.

## 0.116.0 — Sigma: the web capture lists quarantined states in the same order on every platform

The test "without the owner's yes in the hub, nothing is replayed…" failed wherever Chromium runs, not only on macOS. Release 0.84.3 renamed the fixture page `orbit` to `guild` in place, so the expectation stayed news, then guild. That order was right for news before orbit and is wrong for guild before news. The pages are listed by route, and `guild` sorts before `news` on every platform.

- `web-data-capture.test.mjs` expects guild, then news. `web-states.test.mjs` pins the route order of `discoverPages` without Chromium.
- Hardening: sorts whose output is persisted or compared moved from `localeCompare` to `byCodePoint`, so their order never depends on the platform's ICU data: `discoverPages` (routes, files), the manifest and loop story order (`manifest.ts`, `loop.ts`), the catalog entries, `usedBy` and unmatched stories (`build-catalog.ts`, `web-catalog.ts`), the creative map of `setup.ts`, the layouts of a router (file paths), the two sorted entry lists in `discover.ts`, the asset folders (`assets.ts`) and the bucket's keys (`asset-snapshot.ts`).
- A hub written before may see a one-time reorder of those lists on its next run, in the files they feed: `manifest.json`, the catalog (`catalog.json`), and the sigma block `setup` writes in `grimoire.config.json`. The content is the same; only ids or names that differ by case, punctuation or non-ASCII letters move.
- Left as they are: the asset names in `assets.ts` (a fixed `en` locale, numeric on purpose: `step2` before `step10`) and the simulator list in `discover.ts` (display only).

## 0.115.0 — Prototypes' designs and measured deltas: video in draws what each variant changed

A prototype's variants were shown by their screens and their decisions alone. Now each variant's branch is measured into a delta, and video in draws it (spec `docs/specs/2026-12-09-seeing-a-change-design.md`, D11; issue #237, slice 7 of #230).

- **`graph changes --base <ref> --json [--spec <file>]`** (`tools/graph/lib/commands.mjs`, new `lib/measured.mjs`). A branch's data, architecture and user flows changes against a base, with no delta, as a delta: every change has `origin: "measured"`.
  - A table carries its whole shape: fields, keys, indexes and foreign keys. A diagram's change names its file in `why`.
  - A `measured` block names the base, each repository's revisions, the repositories skipped, and what the delta's words cannot state (`left`). With `--repo`, the diagrams and maps are left out, and `left` says so.
  - It refuses `--delta`. The text answer is unchanged.
  - It is never read from a stale index. A base that does not resolve, a refresh that fails, an index another run holds, or a base with no merge base (an orphan branch, a shallow clone) prints nothing on stdout, says why on stderr and exits 1.
- **The delta format** (`tools/graph/lib/data/delta.mjs`) accepts the `measured` origin and the `measured` block, and holds them together:
  - a measured change is never acknowledged, and sits only in a measured delta, which holds nothing else;
  - `graph changes --delta` refuses a measured delta, since it is no design;
  - `delta-append.mjs` appends no measured change, and nothing into a measured delta.
- **The prototype skill** (`skills/prototype/SKILL.md`) measures each variant that built a slice, in its worktree, against `prototype.json`'s `base`, into `docs/prototypes/<id>/<a|b>.delta.json`. Designs go to both variants or neither.
- **`scripts/prototype.mjs check`** validates the deltas and the designs. Once a variant built a slice, its delta must be there, hold as a measured delta, and be measured against the base for its own spec. A design folder must pass `design.mjs check` and name its variant's spec. A missing delta or design is named, with how to make it. A B's delta or design with no B is refused.
- **Video in** (`src/reel/facts-in.ts`, new `src/reel/drawings-in.ts`) draws each delta as the change review does, under `drawings/`, in 0.113.0's shapes: each drawing's today form, then the change.
  - what both deltas change alike, in what A and B share;
  - what only one changes, in that variant's chapter;
  - side by side, A's drawing of each table set, diagram and map beside B's of the same, in one scene; one only a variant has is shown alone and says so.
  - A table the shared chapter drew is drawn whole in a variant's chapter, with what both change to it, so a card is never a part of its table.
  - A design's planned delta in a variant's place is refused: it is a plan, not a measure.
  - Each variant lists its designed screens from its design folder, and side by side names the artboards the two design differently. A delta that is missing or invalid is said, never guessed.
- **Docs:** the graph's README documents the measured delta; the factory skill and the narrator's brief say what the drawings show.

**Tests:** `tools/graph/tests/changes-json.test.mjs` builds a git repository whose branch adds a table, a column, a component and a user flow, and checks the whole JSON, `--repo`, `--delta` refused (and a measured delta given to it), a bad base, a base with no merge base, a refresh that fails, a busy index and an empty branch. It also checks the measured invariants in `validateDelta` and `appendChanges`. `scripts/prototype.test.mjs` checks the deltas and the designs: missing, invalid, measured elsewhere, planned or acknowledged, and a B's with no B. `tools/reel/tests/facts-in.test.mjs` checks each chapter's drawings in full, side by side paired by diagram, a shared table drawn whole, the storyboard's stills, and a delta missing, invalid, planned or empty. The prototype skill's evals gain the measuring step.

## 0.114.0 — Sigma writes the canvas with a model: each screen and each component story drawn from the code and the screenshot, measured against it

`sigma init` no longer draws a screen or a component from its tree alone: the result was far from the device. It keeps the structure, and a model draws each frame (spec `docs/specs/2026-12-10-sigma-canvas-design.md`, D2 amended; issue #283).

- **Each frame is written "to draw"** (`src/sigma/canvas/frames.ts`, `screens.ts`, `system.ts`): a dashed box, a valid artboard that needs no model and is safe to commit. A screen's frame is the window, in its artboard. A component's preview holds a frame per story, the size of the box the story shows it in. `data-sigma-draw="to draw"` marks it.
- **A brief per frame to draw,** in the capture folder's `draw/<state>/` (`src/sigma/canvas/brief.ts`). It is split to be read a page at a time:
  - `index.json`: the artboard, the screenshot, the frame's box, the rows left out, the seed, and `read`, the files to read with their line counts;
  - `system.json`: the tokens, fonts and images, each as the artboard links it;
  - `tree.json`: one element a line, with its `sigma://` reference, its `file:line`, its box, style and text;
  - `sources.json`: each excerpt, from the declaration to its end, the returned JSX kept past 160 lines. A line that looks like a secret is redacted: a key or a token by its shape, a PEM block, an `Authorization: Bearer …` header, a URL with a password, or a long literal given to a name holding a secret word (secret(s), password, pw, passphrase, token, API key, private, signing or master key, auth, authorization, credential) as a word (`JWT_SECRET`, `dbPassword`). It may follow a type, be a `??`/`||` default, sit in a list or be a destructured state's first value; a key and value inside one string count, an `Authorization` value on the next line, and any `"Bearer …"`, `"Basic …"` or `"Token …"` literal. The patterns read a line in linear time;
  - `seed.html`: the last drawing, when the state's tree changed since a model drew it.
- **The fonts and images are the app's own:** the app config's font list as literals or mapped to paths, the fonts the root layout or a module it imports loads, and each image the code loads by `require` or `import`, anywhere in the app (`src/sigma/catalog/declared-tokens.ts`, `texture-size.ts`).
  - The module search reads each module once, up to 2,000, and says so when it stops there. It reads the tsconfig's options only, never its file globs.
  - A file is the app's by where its links lead. A source file that cannot be read is skipped. The code is scanned once a run, and again when a source file changed.
  - Two images of one name: the one the code loads by its exact path. When that does not settle it, the canvas notes the files it could be.
- **The model pass is the session's,** never `claude -p`: one subagent per frame, in parallel, each with `skills/sigma/draw.md`. It pages through each brief file, writes real elements and live text keeping every reference, then compares, looks at the overlay and fixes, 4 rounds at most.
- **`sigma compare-artboard --hub --app --state [--insets] [--json]`** (`src/sigma/canvas/artboard-compare.ts`) draws the frame offline in Sigma's Chromium (else the machine's Chrome) at the device's size and density, the network blocked. A screen is compared with its screenshot less the status bar and the home indicator; a component, cut to its box.
  - A frame passes when under 1.5% of its pixels differ, each text of its tree is live text within its box grown by 8 points, and no region holds more than 2,000 square points of difference.
  - And no element that paints (a fill, an image, an asset, a gradient, over 16 pt²) has more than 25% of its own box differing: an icon left out is caught by its reference. A pixel counts only when the drawing holds its colour nowhere within 1 pt, so a hairline or a divider a point off passes, and left out fails.
  - A pixel is explained only by the element itself or its background, never a neighbour or a child: a hairline left out on a divider of its grey is caught.
  - A text in place in another colour than the tree's is named by its reference, with both colours, and fails the frame.
  - When only the share fails, it says so, as a hedge: probably glyph drift, unless a text's colour, weight or size or a border is wrong. The model checks those, then stops and returns `DONE_WITH_CONCERNS` with the share. The frame still fails.
  - A text no one sees (transparent, hidden, an opacity near 0) is missing. Runs with no space between them are one word. The glyphs of each text in place, and the image slots left grey, grow no region.
  - It writes an overlay in `draw/<state>/`, replaced on the next run.
  - It refuses an artboard that reaches the network (a socket or an event stream too), reads a file outside the app's design folder by where its links lead, or holds an `<x-import>`. It provides `./support.js`, as the viewer does.
  - Exit `0` passes, `1` fails (a frame still to draw always does), `2` on a bad call.
- **Measured on a new fixture** (`tools/sigma/tests/fixtures/model-canvas/`), an invented sign-in screen whose screenshot CoreText drew:
  - the model pass's drawing: 0.62%, its largest region 161 pt²;
  - a line left out: 0.77%, a word: 0.79%. Under the share: the text check fails them;
  - a button left out: 6.51%, a region of 17,450 pt², 98% of its box;
  - five 24 × 24 icons left out: under 0.9%, 576 pt² each, over 90% of each box;
  - a hairline (1 pt) and a divider (2 pt) drawn 0.5 or 1 pt off pass; left out, each fails on its own box, over 90%;
  - the element check's largest share on a faithful or nudged drawing: 0.37% (CoreText), 0.33% (Chromium);
  - a dense paragraph (14 lines of 15 pt type, 18 pt apart) drawn as captured: every text in place, no region, but 2.33%. Chromium's glyph advances drift from the device's along a long line; no spacing setting fixed it. Not fixed: the share keeps counting glyph pixels, so a wrong colour is still caught.
- **`sigma to-draw --hub [--app] [--json]`** lists the frames still to draw, each with its brief. **`sigma init --cleanup [--force]`** deletes the screenshots `draw/pictures.json` lists, the briefs and the overlays. While a frame is still to draw it refuses and names it, unless `--force`.
- **`sigma init --only <state>[,<state>…]`** captures just those states, for a demo or one redraw. Every other state of the canvas is carried through as drawn, from the journal's tree of it, on any code. One the journal holds no tree of is named, and init refuses before it captures. A capture on another platform than the canvas's is refused too.
- **`design.mjs today` copies the model's drawing** (`src/design/today.ts`): a screen's frame is real elements and live text once the model pass drew it. A frame still to draw is refused by name, and nothing is written. The roast skill says to run the model pass first.
- **A rewrite keeps what a model drew** (`src/sigma/canvas/rewrite.ts`, `writer.ts`): a frame whose state's tree did not change keeps its drawing, and so does each sibling in a file another frame changes. A frame whose tree changed is to draw again, with a new brief, a seed and the recapture's screenshot; the recapture, `sigma canvas --pr` and `baseline --refresh` name it.
- **An addition, not asked for in #283:** a tree that comes back to one the hub's last 20 commits of the design folder drew gets that drawing back. A PR closed unmerged returns to main's drawing. The history is read once a run.
- **The capture, from a real app's run:**
  - until the app shows its first story, each launch waits 60 s, then relaunches it and asks another probe story, up to 3 times: a cold app's bundle has time to build, and an app hung on its first story is relaunched (`src/sigma/drivers/rn/run.ts`). Any other answer is waited for 30 tries, then ends the launch as it came;
  - the left-out top inset is the safe area view's own, less its children's margins and its padding;
  - the capture config's `devices.ios` takes a UDID as well as a name.
- **Deleted:** Sigma's own drawing of elements: the tree drawn as markup (`nodes.ts`, `markup.ts`), each component's drawing code in the bundle, a state's `notes`, and the screen notes in `writer.ts`. The bundle's components render only the children they are given.
- **`skills/sigma/SKILL.md`** says how the session runs the model pass, what is kept until cleanup, `--only`, and two capture notes: a fresh simulator's "Open in" prompt, and the `.storybook/storybook.requires.ts` a non-default `STORYBOOK_WS_PORT` rewrites.

**Tests:** `tools/sigma/tests/model-canvas.test.mjs`:
- `to-draw` as text and JSON, and none once drawn; `init --cleanup` refuses while a frame is to draw, `--force` deletes, and only what init kept;
- `compare-artboard`'s bad calls, a frame still to draw (exit 1), a component story cut to its box, and a missing screenshot;
- with Chromium (Linux too): an artboard against a screenshot of itself, a block of 200 × 100 pt painted over it, a block in the left-out rows, a two-point nudge, a line, a word and a button left out, five icons left out, the network, a socket, a file outside the folder or linked out of it, and an `<x-import>` refused, `support.js` provided;
- texts transparent, hidden or at opacity 0 counted missing, a `color()` with no alpha kept, and runs with no space between them read as one word;
- a hairline and a divider drawn 0.5 and 1 pt off passing, and left out failing by reference, beside a neighbour of their grey too;
- a text in another colour named, with both colours;
- on macOS, the CoreText fixture's drawing passing with every reference of its brief, its line, word and button removals failing, and a dense paragraph's texts all in place with no region, its share alone said to fail;
- a large tree's brief paged by its index, an excerpt with a secret redacted and its JSX kept, fifteen forms of a secret redacted and eight look-alikes kept, then 21 more (typed, defaults, in a string, URLs, more words, headers of any scheme or on the next line) and 12 more kept, then 7 more (a destructured state, lists, scheme literals) and 3 more kept, and a line of 5,000 spaces read in under 50 ms, a safe area view's insets with a margin.

`init.test.mjs`: the preview frames and the bundle, sheet siblings keeping their drawings, `--only`, on code no capture took too, and its refusals (a state with no tree, another platform), an image imported from a component folder, the recapture's seed and screenshot. `rn-run.test.mjs`: a cold app waited for, an app hung on its first story relaunched. `declared-tokens.test.mjs`: fonts mapped from a list in another module, each module read once, the cap said, an app reached through a link. `scripts/design.test.mjs`: `today` refuses a frame still to draw and copies the drawn one. `texture-size.test.mjs`: an image the code loads, an unreadable source skipped, a link out of the app, two images of one name, a scan redone when the code changed. `rn-discover.test.mjs`: a simulator by UDID. `canvas-commit.test.mjs`: the refresh writes a changed screen to draw again, and a PR closed unmerged gets main's drawing back from the hub's history.

## 0.113.0 — The videos show the drawings, today then the change, and the review page shows each card's picture

The data, flow and architecture drawings of a change review reached the plan page and the recap only. The videos now show them as two still beats each, and the review page shows each card's picture (spec `docs/specs/2026-12-09-seeing-a-change-design.md`, D8 and D10; issue #234, slice 4 of #230).

- **Each drawing has a today form** (`scripts/change-review.mjs`). Beside each drawing, the report writes the same drawing with no change marked (`<kind>.<name>.today.svg`) and names it in `diagrams[].today`. A drawing the change adds whole has nothing today: its `today` is null.
- **Video out's "How it's built"** (`src/reel/facts-out.ts`) opens on the recap's drawings, at most four. Each is two `html` scenes: before the run, then as built against the plan. The drawing is inline, as an image of its SVG, so its own styles stay its own. A drawing with nothing before the run says so in words. A run with no delta has none.
  - **Each SVG is kept in its light form** under the reel's `drawings/`: the dark block of its style is dropped, and it sits on a white card.
  - **A drawing it cannot show is a row that says why:** a file missing, empty, no SVG, badly named, or outside the recap's folder. A recap older than the today forms, or a today form it cannot read, shows the change alone and says why. Only an explicit `today: null` means nothing was there. An SVG may open with an XML prolog, comments and a plain doctype.
- **Video in's "What A and B share"** (`src/reel/facts-in.ts`) opens the same way on the spec's change review: `.grimoire/changes/<id>/before.json`, or the one `--review` names. A `--review` that is not there exits 2.
- **`reel narrated` holds the brief's word limits** (`src/reel/narrated.ts`): `say` at most 35 words, `heading` at most 8, `label` at most 3. Over the limit exits 1, with the path and the count. A dash between words parts them (a hyphen does not), and each character of an unspaced script (Han, kana, Hangul, Thai) is a word.
- **The review page shows each card's picture** (`src/reel/serve.ts`, `tools/reel/site/review.js`). A card's `pictures` come from its screen (before and after), its pair (A and B) or its drawing (today and with the change), always the server's own: a `pictures` field typed into cards.json is replaced. The cards with a picture come first in their chapter.
  - **`GET /api/reels/<id>/pictures/<file…>`** serves a reel's PNGs, JPEGs and SVGs, from its own folder only. Anything else, or a file that leaves it, is a 404; a `..` is refused (403) as on every route. An SVG goes out under a policy that runs nothing and loads nothing.
- **Docs:** both narrator briefs say an `html` scene is a drawing whose only slot is `say`, and to copy the skeleton with `cp`. The factory's and orchestrate's skills name the drawings and the word limits.

**Tests:** `facts-out.test.mjs` runs a fixture run with a delta (`fixtures/runs/20261211-090000-ledger-drawn`): its pairs, their light forms, the cap of four, a run with no delta, and each drawing it cannot show. `facts-in.test.mjs` checks the shared drawings, `--review`, and no review. `narrated.test.mjs` checks 35, 8 and 3 kept, and 36, 9 and 4 refused. `serve.test.mjs` checks each card's pictures, the picture route (200, its type and policy; 404 outside the reel, through a link, for another reel or no picture; 403 on `..`), and the page's markup. `scripts/change-review.test.mjs` checks the today forms.

## 0.112.0 — The factory and video out take Sigma's preview: a one-component change costs minutes on the devices, not an hour

The factory captured each prototype whole, A then B, on both platforms, and video out recaptured every state the run reached. Both now take the preview 0.87.0 added (spec `docs/specs/2026-12-09-seeing-a-change-design.md`, D13; issue #232, slice 2 of #230).

- **The factory's step 2** (`skills/factory/SKILL.md`) recaptures each variant in its worktree with `sigma recapture --preview --baseline <workspace> --since <prototype base>`. With main's baseline recorded, it never captures an app whole. It reports each variant's Sigma minutes from the record's `timing`.
  - **With no baseline,** the recapture says so. The factory then captures the app on the preview platform only, and tells the owner that a baseline recorded once makes the next run take minutes and gives video in a before. A preview needs a board to start from, so it cannot be taken before a first capture (the spec's `capture --only <preview ids>` needs one).
- **`sigma recapture --baseline <hub>` and `sigma states --baseline <hub>`** (`runRecapture`, `src/sigma/recapture.ts`). Each app's board starts from main's baseline as that hub recorded it (`restoreBaseline`). A prototype's worktree has an empty capture folder; this way its before is main's, and the record names the baseline. `states` and `--dry-run` read the baseline where it is and write nothing. With no baseline there, the app is skipped, with why.
  - The restore takes away an earlier run's `recaptures/latest.json`, so no old record stands beside the restored board. The restored board is built even when nothing is captured again, or when the capture fails: a failed capture puts the baseline back once more and still reports its exit code.
- **Video out** (`src/reel/sigma-screens.ts`) passes `--preview` to `sigma states` and `sigma recapture`. Its scenes follow the preview's order: what shows the change first is the first scene. What the preview reached and did not capture (the record's `left` and `stale`) is one row, `preview-left`: the gate captures it before merge.
- **Video in** (`src/reel/facts-in.ts`) asks each worktree for the preview too. A whole reach would name every state the preview left off the board, each without a picture.
- **Docs:** `skills/orchestrate/SKILL.md` says video out's recapture is a preview; `skills/sigma/SKILL.md` documents `--baseline`. The architecture diagram draws the skills' and the reel's calls to Sigma.

**Tests:** `tools/reel/tests/sigma-screens.test.mjs` checks that the fake `sigma` receives `--preview` on both calls, that the scenes follow the preview's order, and the row of what was left (named up to six, the rest counted). `facts-in.test.mjs` checks video in's `--preview`. `tools/sigma/tests/recapture.test.mjs` checks a recapture from another hub's baseline (the capture's arguments, before from the baseline, the record's `baseline`, the board built, the baseline untouched), its dry run that writes nothing, a hub with no baseline, and the usage. Two more check that the restore takes away an earlier record, and that a failed capture still builds the restored board. Each fails on 0.87.0. The factory's and orchestrate's evals gain the preview with and without a baseline, and video out's preview.

## 0.111.0 — Metro's cache is cleared only when what it depends on changed, so a capture after a code change no longer waits on a cold Metro

Every capture started Metro with `--clear`, which cost a cold start of about a minute on each run, a preview included (spec `docs/specs/2026-12-09-seeing-a-change-design.md`, D14; issue #238, slice 8 of #230).

- **`startMetro` passes `--clear` only when one of its inputs changed since the last start** (`src/sigma/drivers/rn/metro.ts`). The inputs:
  - Sigma's generated Metro config (it names the runtime's folder, so a new plugin version clears);
  - the app's lockfile, in the first folder up from the app that holds one, to its repository's root (a workspace's root lockfile counts);
  - the app's `metro.config.js`, with the local files it requires or imports, followed from file to file (a package is not: the lockfile stands for it);
  - the app's Babel config (`babel.config.js`, `.babelrc` and their variants), with the local files it requires;
  - the environment the bundle inlines: the capture config's `metro.env` (and a route run's data seams), and every `EXPO_PUBLIC_` variable.
- **Their hashes are kept beside the generated config** (`metro-inputs.json` in Sigma's cache, one per run kind), written only once Metro reported ready: a start that failed clears again next time. With no record, or one that cannot be read, the cache is cleared.
- **The run says which.** It logs "Metro's cache kept" or "cleared", with the inputs that changed. `SIGMA_METRO_CLEAR=1` clears it whatever changed.
- **The story capture and the route capture follow the same rule** (`run.ts`, `route-run.ts`).
- **A route run's fixture server takes the port it had last time** (`startFixtureServer`'s `portFile`, `src/sigma/data/fixture-server.ts`; kept in `<cache>/metro-routes/fixture-port`). The seams' URLs the bundle inlines stay the same, so a route run that replays data keeps Metro's cache too. A port taken since gives a free one, remembered for next time.
- **`startMetro` takes its options as one object**, computes Metro's environment itself, and names a spawn failure instead of leaving the error unhandled.
- **D16 (skip a state whose tree did not change) is not built.** It waits on the figures the manifest's `timing` gives for two previews in a row.
- **Docs:** `skills/sigma/SKILL.md` says when the cache is cleared, and how to force it.

**Tests:** `tools/sigma/tests/metro.test.mjs` starts a fake `npx` on PATH (no Metro) through `startMetro` and checks its full arguments and the line logged: the first start clears; nothing changed keeps; each input changed clears once, two at once are both named; a caller's `EXPO_PUBLIC_` variable counts and another does not; a workspace's root lockfile, and a lockfile appearing; a file the Metro config requires, two levels down, and a package not followed; a require cycle; the Babel config and a file it requires, and one appearing; a failed start records nothing; a record that cannot be written is said, and the next start clears; `SIGMA_METRO_CLEAR=1` and an unreadable record clear; the record holds only hashes. `data-replay.test.mjs` checks the fixture server's remembered port: the same port twice, a taken port moved and remembered, a port file holding no port. Each fails on 0.87.0.

## 0.110.0 — Sigma: a state the gate captured that ends failed or missing fails the gate; the refresh notes each failed one

A state the gate selects could end its capture `failed` (it timed out, rendered blank, or threw), and the gate still stamped the PR: nobody reviewed that screen (issue #226). The capture exits 1 only when the app looks stuck, so one story's failure never reached the gate.

- **`sigma gate` fails on a failed state.** After the capture's end-of-run retry, each state the gate captured that ends `failed` is named, one line each, with its class and reason, and no stamp is written. Against the baseline, those are the states the PR reaches; captured whole, every state.
- **A state the PR reaches that the capture does not find fails the gate the same way,** named `missing`: a state main's board held, and a new story the capture does not take. The board shows it missing, as before. A story is named "not in the capture's story index or not taken"; a state the code declares as a route's or a page, "not taken", whatever its id. The failure's first line says "failed", "missing" or "failed or missing", by the states it names.
- **A platform the gate asked the capture for that it took no state on fails the gate,** even when the capture exits 0, captured whole or not, and whether or not a selected state is on it. The gate asks for the one native platform it passes with `--platform`, else every platform of the capture config (`BOTH_NATIVE` for a native app, shared with `sigma capture`). The failure says "the capture took no state on <platform>, which the gate asked for", then why: "it was not run there, or none of its selected stories is in the capture's story index" in recapture, and "it was not run there, or the capture's story index has no story for it" captured whole. Each reached state on it is `missing`, and `--allow-failed` never lets the platform through.
- **A capture config the gate cannot read fails the gate, naming it:** "cannot read the capture config at <path>: …". It is not taken for a native app, and the gate still gives a verdict.
- **`--allow-failed <id>`** (repeatable) lets a state known to be flaky end failed or missing. The gate notes it, and the board shows it so. An id that did not fail is noted too.
- **A state the PR reaches that main's baseline holds failed is noted:** the PR's capture of it has no before to compare with. Captured whole, only the states the PR's files reach are noted, and a state that blocks the gate is named in the failure alone.
- **`sigma baseline --refresh` notes each state it captured that ends failed.** The baseline records it failed, with no tree, so the next gate has no before for it.
- **The app canvas never keeps a stale artboard for a failed state.** The refresh draws the canvas from the baseline, where the state is failed: its artboard is removed, and its page notes "Not captured, so not drawn" with the failure. This was already so; a test now holds it.
- `failedStates` (`src/sigma/capture/manifest.ts`) lists a manifest's failed states, for the gate and the refresh.

**Tests:**

- `gate.test.mjs`:
  - a reached state that ends failed fails the gate with its reason, and two are named one line each;
  - `--allow-failed` stamps with notes;
  - a whole capture fails on a failed state;
  - a state failed on main the PR does not reach does not fail it;
  - a reached state main's baseline holds failed is noted, and one that fails again is named in the failure alone, also captured whole;
  - a reached state the capture does not find fails as missing, a new story too; `--allow-failed` lets one through, and an unreached one passes;
  - a failed and a missing state are named together;
  - a platform the gate asked for that the capture took no state on fails the gate, in recapture, captured whole with no selection, and when `--only` matched no story; `checkSelected` names it though no selected state is on it;
  - a state declared as a route's is named "not taken", and a story whose id starts as a route state's is still a story;
  - a web app's gate asks for web: a capture that took a page on it is stamped, one that took none fails;
  - a capture config the gate cannot read fails the gate, named in its reason;
  - the CLI takes `--allow-failed` repeated and refuses it without a value.
- `gate-baseline.test.mjs`: the refresh notes a failed state against the baseline and captured whole.
- The fake captures (`gate-support.mjs`) take the platforms `--platform` names, else iOS and Android, as `sigma capture` does; whole-capture tests check both platforms.
- `canvas-commit.test.mjs`: a refresh whose capture fails a screen removes its artboard and notes the failure; the PR it gates whose capture fails the fixture's known failed story again now passes `--allow-failed`.
- `capture-manifest.test.mjs`: `failedStates`.

## 0.109.0 — Reviews fix every finding, minors and nits included

A review's minor and nit findings were recorded for a person and never fixed, so they piled up in PR descriptions and advisory notes. Now every finding goes back to the implementer, in sessions and in the loop alike. Severity no longer decides whether a finding is fixed. It decides how the fix is checked.

- **The contract** (`skills/review/SKILL.md`, "Every finding is fixed"):
  - a round that carried a blocker or major ends on a re-review of the lens that failed, as before;
  - a round that carried only minors and nits ends on the guard: the tests re-run, each finding addressed in the fix's own diff, no test weakened. No re-review;
  - minors and nits ride in the round a major already bought; with no major, they take one round of their own;
  - a finding is dropped only when it is overturned with a cited counter-fact (reported), or when it lies outside the change (filed as a tracker issue and named in the PR). A blocker or major outside the change is still fixed. Harness findings keep their routing;
  - the three-round cap stays. A minor left at the cap goes to the user with its cost, and never fails reviewed code;
  - calibration stays honest: the text that justified leaving minors unfixed on cost grounds is gone.
- **The loop** (`workflows/orchestrate-loop.js`):
  - `runReviewStage` and FAST send every verified finding, blocking first, to the fix. The verifier checks minors and nits too.
  - A minor/nit-only round always ends on the guard, in every stage, even a one-reviewer one, with the repo's `check` command. A guard RE_REVIEW re-runs the lens.
  - A minor/nit-only fix the implementer could not make (BLOCKED, NEEDS_CONTEXT, died) leaves the task passing, the findings left for a person.
  - The reviewer's finding schema gains `outsideChange`. A minor/nit marked so goes to the new result field `followUps` (and the ledger), for the orchestrate skill to file as tracker issues and name in the PR.
  - `advisoryNotes` now holds only what a person still has to look at: polish left at the cap or unfixable, a repeated footprint precheck, harness findings. An empty list is the normal outcome. The end summary says "left for a person" and "follow-ups to file", no longer "advisory (not reworked)".
  - `reviewStats`: `advisoryFindings` becomes `polishFindings`, plus `polishRounds`, `leftAtCap` and `followUps`. The journal's `review` event carries `polish` instead of `advisory`; `render-logs` reads either.
- **Briefs and roles:** `briefs/review.md`, `briefs/guard.md`, `briefs/verify.md`, `agents/reviewer.md`, `workflows/policies.md` (`fast` in a session), the personas' closing lines, `skills/unslop`, `skills/land`, `skills/orchestrate`, `workflows/README.md`.
- **Tests:** `workflow-gates` A–A7 (a nit-only terminal FAIL fixed and guard-checked; a minor in a one-reviewer core and in the spec stage; a major and a nit in one fix; a minor left at the cap; a minor outside the change; a polish fix that could not be made), `execution-policies` 9b (FAST with only a minor and a nit), `harness-v06` V4 (a minor verified and overturned). Each failed on 0.102.0. `run-records-redaction` R6 now finds its minor masked where its fix round records it; `render-logs` prints `minor/nit` for the journal's count.
- **Evals:** `review` evals 1, 3 and 6 now expect minors fixed; eval 15 is a passing review with three minors and a nit outside the change.
- **From the PR's review:**
  - A FAST round that carried only minors and nits never fails reviewed code. A guard RE_REVIEW buys one re-review of the reviewers that raised them, never STRICT. A blocker it finds gates as usual. A dead guard leaves the polish for the user, as a fix that could not be made does.
  - A task that ends `SPEC_FAILED` or `QUALITY_FAILED` keeps the follow-ups its review found, so they still reach the result and the ledger. So does a FAST round that escalated.
  - Polish left for a person is named in the draft PR body and the final one, under "Left for a person" (`briefs/gate.md`).
  - "N minor/nit fixed" counts a finding once a guard passes its fix or a later round no longer returns it, not when the fix is sent. The end summary says the findings were "raised".
  - The terminal sweep routes a finding on a harness file to crystallize whatever its severity. A minor there was left alone before; now that minors are fixed, it would have bought a fix on the product branch.
  - `orchestrate` files the follow-ups right after the run, with no approval step, then comments on each repo's open PR naming them (orchestrate eval 17).
  - `reel facts out` reads the journal's `polish` count when there is no `result.json`, and says which of those findings were left is not on disk.
  - Tests: `execution-policies` 9c (six FAST cases) and 12b; `workflow-gates` A2, A5 and A6 assert `reviewStats` and A5 the guard count, A6b–A6d are new; `run-efficiency-v081` 5b2; `run-durability-delivery` D1b; a `facts-out` test on a new 0.109.0 journal fixture.
- **From the PR's re-review:**
  - FAST gives minors and nits the same three fix rounds as the other policies. A re-review that still finds polish buys the next fix and its guard (`fix:<id>:fast#n`, `guard:<id>:fast#n`). Only what is open at the cap is left for a person (`workflows/policies.md`).
  - A dead guard on a FAST minor/nit fix runs the repo's `check` alone (`check:<id>:fast#n`, a `check` event). Green ends it; red, or no check, falls back to the re-review. Nothing lands unchecked.
  - A FAST re-review no reviewer answers lands the task, its polish left for a person, logged as a harness failure. `REVIEWERS_UNAVAILABLE` results keep their follow-ups.
  - One matcher, `sameFinding`, decides when two findings are one: the same file, then the same non-zero line with shared words, or the same words. The "fixed" count, the follow-up dedupe and the FAST rounds use it.
  - A harness finding crystallize did not fix (its new `harnessFixed` names the ones it did) goes to `result.followUps`, tagged `harness`. That covers crystallize `'off'`, `'after'` and skipped. `briefs/crystallize.md` and the learning step's header say so, and any severity.
  - `orchestrate` looks for each follow-up in the tracker and the PR's comments before filing it, and names the existing issue instead (orchestrate eval 17).
  - The journal names each minor/nit: `review.found`, `verify.overturnedAt`, and a new `left` event. `reel facts out` counts distinct findings from them, apart from follow-ups, harness and overturned ones. A journal that only counts says "up to N". `render-logs` prints `left` and `check`.
  - Tests: `execution-policies` 9c (now ten cases: three rounds, the cap, the check green and red, no check, an unavailable re-review); `workflow-gates` A6e–A6f (the matcher); `run-efficiency-v081` 5b3–5b6 (harness follow-ups); `run-durability-reviews` P-9 (the journal); `render-logs`; a `facts-out` test on a journal that names its findings.

## 0.108.0 — The code-improvement report: Sigma's Design System flags layer breaks, look-alikes and unused components, and changes no code

The Design System `sigma init` writes now says what the code's arrangement could improve, on each component it concerns (spec `docs/specs/2026-12-10-sigma-canvas-design.md`, D9; issue #257, slice 8 of #249).

- **Three flags, from the catalog and the canvas** (`src/sigma/canvas/improve.ts`):
  - **Layer:** a component whose file imports one of a higher level. The build config's level order is the rank, low to high: atoms first. `other`, route pages and a level the config does not name are never flagged.
  - **Look-alike:** components whose reference story renders the same tree: the same boxes and styles, with the same components and hosts in them, text and the story's placement of the component aside (a native control's size is kept). The reference story is the one named Default, else the first that draws it; it also gives the component's default drawing. One flag names them all. A bare wrapper, a component that draws no box of its own, and one with no captured story are compared with nothing.
  - **Unused:** nothing imports it, stories and tests aside, the issue's rule (recorded under D9 in the spec). A component that only unused components import is unused too, a cycle of them included. A route page is never unused. The flag says that a component only stories, config or native code reach counts as unused.
- **What counts as an import** (`src/sigma/catalog/usage.ts`): a namespace import now counts each member read through it (`<Ui.Button />`). `import('<literal>')` and `require('<literal>')` count, resolved as a static import is, for what is read of the module: a destructuring, a member, a `.then` reader, and React.lazy's default export; any other use counts every value it exports. A `require` the file declares itself loads nothing. A file whose only read of an import is `export { X }` or `export default X` (wrapped in parentheses, `as`, `satisfies` or `!` too) no longer counts as a use; a read inside a larger default export (`export default memo(X)`) still does. A computed path and `export { X } from` do not count, as `skills/sigma/SKILL.md` says.
- **Where they show:** a "Code improvements" section on the README of each component a flag names, and every flag listed in the system's README. A component with none has no section.
- **A report only.** Sigma changes no code: each fix is a change the owner chooses.
- **`skills/sigma/SKILL.md`** says what the Design System flags.

**Tests:** `tools/sigma/tests/improve.test.mjs`, on the fixture app rewritten to hold one of each (an atom importing a molecule, two atoms drawing the same tree, an atom nothing imports): exactly those three flags, on exactly those four components and in the system's README, and the app's code unchanged. Three look-alikes are one flag, one of them placed apart and one whose first story, Disabled, differs from its Default; a component that draws no box of its own, two bare wrappers, and two wrappers around different components are none. A barrel, the alias, a namespace import, `import()` and `require()` of a literal (and what the loaded component imports), and reads inside `export default () => <X />` and `export default memo(X)` mark a use; a file that only re-exports, by `export { X }` or `export default X`, does not; a component only an unused one imports is flagged. A dynamic import of a six-component barrel uses only what is read of it (a destructuring after `await`, a member, a `.then` reader by member or by destructuring, a destructured `require`), so the sixth is flagged; a `require` the file declares itself loads nothing. `export default` of an import in parentheses, `as`, `satisfies` or `!` passes it on. Tag's default drawing comes from its Default story, not its first. On `renderedLookOf` directly: a box's placement is aside, a native control's size is not. The levels' rank, `other`, an unnamed level and route pages, and a cycle of unused components, are checked on `codeImprovements` directly. `sigma init`'s fixture output gains the flags of the fixture app's three unused components.

## 0.107.0 — Sigma's board retires its picture pages: every canvas element carries its `sigma://` reference, and `sigma_resolve` resolves it

The board drew screens, a Changed view and component crops from pictures that `sigma init` no longer keeps. Now the canvas is where an element is pointed at: each one carries its reference, and the board keeps only what reads the code (spec `docs/specs/2026-12-10-sigma-canvas-design.md`, D10; issue #255, slice 6 of #249).

- **Each canvas element carries its reference** in `data-sigma-ref`: an artboard's host elements and each instance's wrapper, and a component's own boxes, drawn by `bundle.js` from its frame's `r`. Each reference is on one element: where an instance starts, its wrapper carries it and the box or text it starts with does not. A component's variants in the Design System carry their story's references. Its default drawing, with no frame, carries none.
- **`sigma_resolve` resolves a reference copied from the canvas** to the component and its file:line, as it did a board link, and names where the canvas draws it (`canvas`: the artboard, or the component's preview and variant). The canvas is extra: with none, one drawn from another platform, or a `sigma.json` that cannot be read, `canvas` is null and `canvasNote` says why, and the rest of the answer stands. The crop of the screenshot stays, only while the feature's capture keeps the picture.
- **Retired:** the board's Screens view (`tools/sigma/site/screens.js`), its Changed view (`changed.js`, `data/changed.js`), and the component crops (`src/sigma/catalog/crop.ts`, `site/crops/`, the catalog's `crop` and `cropImage`). `sigma build` prints only the page it wrote, and removes those files from a site an older Sigma built. The board of all apps has no `changed` or `pr` per app, and opens on the first app's design system. An old `#/screens` or `#/changed` address lands there.
- **Kept:** the story inspect view with Copy for Claude, the Design System and Assets views, the other open PRs' badges, `site/data/catalog.json` (the gate, the baseline, `design.mjs` and the videos read it), and `recaptures/latest.json` (the videos read it).
- **The Design System view** links each captured variant to its inspect view, and plays a clip over its whole window.
- **The web catalog** still tells two looks apart by the pixels each component paints: the rectangle is computed where the look is deduplicated, and no file is cut.
- **`skills/sigma/SKILL.md`** says where references come from, what the board still shows, and that the record of before and after is the changes canvas's and the videos', not the board's. **`skills/roast/SKILL.md`** says a design's `today` copy keeps its references, which still resolve to the main capture.

**Tests:** a reference copied from each element of the fixture's home artboard and Pill preview resolves to its component and file:line, with where the canvas draws it; `bundle.js` holds no reference. `sigma init`'s fixture output carries the references. Each reference is on one element. `sigma_resolve` answers with no canvas, and says why, when `sigma.json` is of another platform or not JSON. The board and the app's board show two views, an old address lands on the design system, and no build writes `screens.js`, `changed.js` or `crops/`; a build over an old site removes them. The rectangle a web look's pixels are read from is pinned: the margin, the whole story area, and the clamp at the area's edge and the screenshot's. The crop tests and the Screens view's tests are deleted.

## 0.106.0 — Sigma: a still screen on a slow device settles by the screenshots it takes, not by the clock alone

On a loaded emulator, still screens failed with `did not settle: N screenshots in 10000 ms`, N from 1 to 7: each screenshot took seconds, too few in the timeout to see three identical ones (issue #228).

- **The settle timeout waits for enough screenshots** (`src/sigma/capture/settle.ts`). It fails a state once `timeoutMs` has passed and it has taken `identical` + 2 screenshots. A fast device takes those long before the timeout, so it fails as before. A screen that keeps changing still fails, with every screenshot different.
- **A hard limit:** at 6 times `timeoutMs`, it fails however few it took. Each screenshot call is raced against the time left, so a call that hangs fails there too, with the same message; the call is left to settle in the background.
- **A screenshot command that hangs is killed** (`commandRunner`, `src/sigma/drivers/rn/run.ts`). `simctl` and `adb` run with a time limit of 6 times `timeoutMs`, and are stopped as soon as settle gives up on them. A screenshot's scratch folder is removed when its command fails or is stopped, and any left are removed when the process exits.
- **The message names the elapsed time,** the time since settling began, not `timeoutMs`: `did not settle: 5 screenshots in 30600 ms without 3 identical in a row`. Before, it named the timeout (`in 10000 ms`) whatever time had passed.

**Tests:** `capture-settle.test.mjs`: on a device that takes 6 s a screenshot, a still screen settles with 3, one that changes once with 4, and one that keeps changing fails after 5; at 25 s a screenshot it stops at 6 times the timeout, cutting the third screenshot short; a screenshot call that never returns fails at 6 times the timeout with the same message, and is told to stop; one that fails after the limit is no unhandled rejection; a screenshot that returns in time leaves no wait behind; `rn-devices.test.mjs`: `simctl` and `adb` run bounded by the limit and stopped with settle's signal, a stopped `simctl` discards its scratch folder, a command past its limit or told to stop is killed, and a scratch folder left behind is removed at exit; a fast device fails on the clock as before, the message naming the time taken.

## 0.105.0 — change-review: read a repository's branch from the checkout it lives in

A slice built in a worktree beside the hub's configured checkout could not get its `change-review recap`: `--root` takes the hub, and the hub's config names one path per repository, which held another branch (issue #223).

- **`scripts/change-review.mjs before|recap --checkout <repo>=<dir>`** (repeatable) reads that repository from the checkout its branch lives in. An unknown repository, a directory that is not there, a value without `<repo>=`, or a repository given twice is a usage error: exit 2, checked before any work.
- **Every report names the checkouts it read**: each repository's path, branch and head, and whether `--checkout` gave it. The command prints a `checkout:` line per repository, `recap.md` and `before.md` a "Checkouts read" line, and the report JSON a `checkouts` list. Its page, which may be shared, carries the repository, branch and head, never the local path.
- **The graph under it:** `loadProject(root, { checkouts })` (`tools/graph/lib/project.mjs`) reads a moved repository from its directory, with an index of its own at `<graph dir>/checkouts/<key>/graph.db`, so the hub's index stays the configured checkouts'. `seed()` starts that index from the hub's, so only the moved repository's differing files are parsed again. `call()`, `runIndex()` and the indexing worker pass the checkouts through. When the hub has no index, `seed()` falls back to `baseOf()`.
- **`graph.mjs changes --checkout <repo>=<dir>`** (repeatable) and **the `graph_changes` tool's `checkout` list** read a repository the same way; the answer opens with each checkout read, its branch and head. `parseCheckouts()` (`project.mjs`) parses the values for every caller; a bad one throws a usage error (`EBADCHECKOUT`), exit 2 from the commands.
- **Each index is probed on its own** (`call()`, `tools/graph/lib/commands.mjs`): the last staleness probe is kept per index path, and a set's new index is always probed, so a hub call never spares a checkout its refresh in one process, nor the reverse. The checkout lines survive a refresh, and are computed once, when printed (`checkoutState()`, `project.mjs`, which `change-review` uses too). A checkout given both by the caller and as the argument, or to a tool or command without `checkout` (`graph.mjs status --checkout`), is refused; a trailing `--checkout` says it needs `<repo>=<dir>`.
- **Old checkout indexes are pruned** (`pruneCheckouts()`, `tools/graph/lib/freshness.mjs`): `call()` marks the index it reads as used, and writing a new one removes those under `checkouts/` neither used nor indexed for 14 days, unless an indexer holds one. A set's age is its latest sign of life: its folder, `used`, `graph.db` and any `.tmp` being written, so a set being seeded is never taken; the lock is checked again just before removing. A set removed while a call reads it is seeded and indexed against its checkouts again before it is read (`openIndex()`, which `change-review` also opens its index with). It waits for another process indexing it, up to 45 s, a dead holder's lock counting as released. It does not index again what that holder left fresh, and otherwise says why. A set nothing seeds leaves no folder behind, and a removed set is forgotten by the probe times. Anything else in `checkouts/` is left alone.
- **`skills/implement/SKILL.md`:** a branch built in another checkout gets `--checkout` on its recap, and the checkouts the recap names are checked against the PR's branch.

**Tests:** `scripts/change-review.test.mjs` §5, on a hub whose configured checkout holds main and a worktree beside it holds the branch: the recap on the configured checkout finds the planned column pending and names that checkout on main; with `--checkout` it finds it built as planned and names the worktree, its branch and head, in the command's output, `recap.md` and the page (no local path there); the hub's own index is byte for byte unchanged, and a recap without `--checkout` still reads the configured checkout; the four refusals (unknown repository, missing directory, no `<repo>=`, a repository given twice), each exit 2; `graph.mjs changes --checkout` reads the worktree and names it, and refuses an unknown repository with exit 2; the `graph_changes` tool takes `checkout` and refuses a repository given twice; a new checkouts index prunes one unused for 15 days, keeps one used 13 days ago and the one in use, and leaves a folder that is no index alone; §5b: a fresh folder holding only a seed's `.tmp`, an old folder whose `.tmp` is fresh, and one an indexer holds are kept. The re-review's: the checkout line after a refresh; in one process, a checkout call then the hub's sees the hub's new file, and a hub call then a new checkout's answers from the branch; a set removed under the reader is built again, and the next answer is the branch's; a rebuild waits for a lock another process holds (released once the waiter is seen polling), takes a dead holder's lock as released at the next poll, opens without a second index what the holder left fresh, and says so when the lock is held past the wait; `dropUnbuilt` keeps a folder with a seed's `.tmp` or a lock; a set nothing seeds leaves no folder; a pruned set is forgotten by the probe times; `checkout: null` or `[]` on `graph_status` is no checkout; a checkout from both the caller and the argument, one given to `graph_status` or `graph.mjs status`, and a trailing `--checkout` are refused. The `implement` eval 10: a branch in its own worktree gets `--checkout` and the named checkout is checked.

## 0.104.0 — Sigma: a story that never renders no longer fails every story after it; a probe that does not render relaunches the app

A React Native story that never renders could leave the app hung, and every story after it then failed with a 408 in the same hung app (issue #227). A timeout was not a silent result, so the loop never relaunched, and the end-of-run retry stopped after five failures in a row. A 408 on the launch's probe story ended the run.

- **Two stories in a row that do not render relaunch the app** (`src/sigma/capture/loop.ts`, `HUNG_AFTER`). The second is asked again in the fresh app. One that still does not render relaunches it once more, so the next story starts clean. A lone story that times out is left to the end-of-run retry, as before. A story the run skips (quarantined, or resumed) neither counts nor breaks the row: it never touches the app.
- **Relaunches that do not help stop** (`FRUITLESS_RELAUNCHES`). After 3 relaunches in a row each followed by another story that does not render, the run stops relaunching for such stories and notes it. The end-of-run retry takes them. Once 5 stories in a row get an answer from the app, it relaunches for them again, and notes that too. A relaunch is judged by the story right after it; another relaunch in between drops the verdict. So an app where many stories never render no longer pays 2 relaunches and about 4 timeouts every second story.
- **A probe that does not render relaunches the app and probes the next story** (`createLauncher`, `src/sigma/drivers/rn/run.ts`). It probes the run's own stories, in order, so a story outside `--only` is never asked. Past 3 relaunches it fails, saying no probe rendered, and the run ends: the 3 are per launch, the loop's relaunches included. An app not yet connected is still waited for, 30 tries 5 s apart, counted again from each relaunch.
- `isRenderTimeout` (loop.ts) names the control server's 408, for the loop and the launcher.

**Tests:**

- `capture-loop.test.mjs`:
  - a story that hangs the app costs one relaunch, and the rest are captured;
  - a story retried after the relaunch that still does not render relaunches once more;
  - the "five retries in a row" case now shows the in-run relaunches, the last after the third that did not help;
  - two timeouts around a skipped story (quarantined, or resumed) relaunch the app;
  - after 3 relaunches that did not help the run stops relaunching, with a note, and the end-of-run retry still runs;
  - 5 stories in a row that get an answer start it again, with a note;
  - a relaunch every few stories in between drops a pending verdict.
- `rn-run.test.mjs`:
  - a probe that does not render relaunches and probes the next story;
  - after 3 relaunches the launch fails, naming the last 408;
  - a relaunched app gets all 30 tries to connect.

## 0.103.0 — roast: a design that adds a caller to an unchanged path reaches that path

Roast's closing sweep looked at what a design changes. A design that puts a new client on an existing path (an agent, a wrapper tool, a script) changes nothing there, so the path was never read. Twice the build found what the old caller's flow guaranteed and the path never checked, once at the cost of a stored-data change found in review (issue #222).

- **`skills/roast/SKILL.md`,** "Sweep what the design reaches": the sweep also covers each existing path the design gives a new caller, and that is a third kind of hit that needs more than "it still runs". The new "A new caller reaches the path it calls":
  1. read the path end to end, with the cascades it triggers;
  2. list what the old caller's flow guarantees that the path never checks (call order, values never reused, fields always sent, filters, client-side limits);
  3. record each as its own `reach` entry, the guarantee in its `guarantee` field, `unaffected` only when the new caller keeps it too, otherwise `change` with the check in the path itself;
  4. put the stored data a check needs (an index) in the delta at design time.
- **A reach entry's `guarantee`** (`tools/graph/lib/reach-change.mjs`): optional, a non-empty string, validated with the delta and printed in `graph_changes`'s Reach part before the entry's `why`. `scripts/change-review.mjs` carries it next to `why`: the report's items (`recap.json`, `before.json`), `recap.md`, the kept-unplanned drift line, the list the pane acknowledges from, and the review page (`src/graph/review-view.ts`). The delta's header comment and `tools/graph/README.md` name it.

**Tests:** `tools/graph/tests/reach-change.test.mjs`: an entry with a guarantee validates, an empty or non-string one is refused, the unknown-key message lists it, and the Reach part prints it. `scripts/change-review.test.mjs` §2a: a reach item carries it (and its detail does not repeat it), and the kept-unplanned line, `recap.md` and the page show it before the why.

**Evals:** `roast` 12 (a bulk tool on existing create and delete endpoints: the endpoints are read end to end, the web app's guarantees listed, each its own `change` reach entry with its `guarantee` and the check in the server, and the index it needs in the delta's data).

## 0.102.0 — delta: an attribute that fails its check says what it takes

A GSI's partition written as a string was refused with `a GSI's partition "…" is not valid`, and only the validator's source said a key is a list (issue #221). Now every attribute check in `tools/graph/lib/data/delta.mjs` carries the text of what it takes, and the error names it:

```
data[0] (p): after: a GSI's partition "memberId" is not valid: it takes a list of 1 to 4 attribute names, such as ["owner_id"]
```

- **One table, check and text together.** `takes(text, check)` and `oneOf(values)` build each check of the column, index, GSI and LSI, table, TTL, foreign key, key space and architecture tables, so the text and the rule cannot drift. A list of values (`PROJECTIONS`, `BILLING`, `STREAMS`, the component types, the boundary kinds) is named from the same array the check reads.
- **The header comment and `tools/graph/README.md`** write a GSI as `{ kind, partition?: [attr, …], sort?: [attr, …], projection?, include?: [attr, …] }`: a partition 1 to 4 attribute names, a sort up to 4.

**Tests:** `tools/graph/tests/data.test.mjs`: a GSI's partition as a string and with five names, an LSI's sort as a string, an index's and a table's kind, a stream, a TTL's enabled, a column's nullable and generated, each with what it takes; the projection and billing errors name their values. `tools/graph/tests/arch-docs.test.mjs`: a component's type and a boundary's kind and wraps name theirs.

## 0.101.0 — review: spec-hawk lists the in-scope AGENTS.md rules; break-it traces a flow's own requests through the global handlers

An outside reviewer caught what the panel had passed, twice by an `AGENTS.md` line the diff broke and once by a global response handler that reset a flow's state mid-flow (issue #224).

- **`workflows/personas/spec-hawk.md`:** list each rule of the nearest `AGENTS.md` whose scope the diff touches (a new or changed UI component, an error path, a store), in the summary, each with a verdict and the `path:line` checked. A rule not listed is a rule not reviewed.
- **`workflows/personas/break-it.md`:** state held across an async teardown or a multi-step flow. Trace each request the flow itself sends through the global response handlers (an interceptor, an error middleware, a retry wrapper); one that resets that state mid-flow is a major.
- **`skills/review/SKILL.md`** says both, in its spec gate and its adversarial QA lens.

**Evals:** `review` 14 (a new panel without the fixture `AGENTS.md` requires is listed and flagged; the flow's first request is traced through the global handler that clears its flag).

## 0.100.0 — review: a second counterexample to one check buys an invariant, not another patch

A fail-closed check that mirrors another system's rule can be wrong on one legitimate input after another. Each fix patched the newest counterexample, and each re-review found the next, past the three-round cap. What ended it was the invariant the check must keep, tested over the whole input domain (issue #220).

- **`skills/review/SKILL.md`,** under "Fix rounds", gains "A second counterexample buys an invariant": once a re-review finds a second legitimate input the same check gets wrong, the next fix round asks for the invariant (for a mirrored rule: never refuse what that system accepts), a test of it over the whole input domain when finite or a property test when not, and the counterexamples kept as example tests. The round still counts against the three.
- **`workflows/briefs/review.md`** tells a re-reviewer to write that finding this way, at the first finding's severity and class.
- **`workflows/briefs/implement.md`** gains "A fix round that asks for an invariant": state it, test it over the domain and watch it fail, then rewrite the rule.
- **`workflows/personas/break-it.md`** points its fail-closed check rule at the same case.
- **`skills/tdd/SKILL.md`,** under "When the code models another tool's output": a check that mirrors another system's rule never refuses what that system accepts, and two patched counterexamples mean stop patching.

**Evals:** `review` 13 (a second counterexample on a re-review asks for the invariant and a whole-domain or property test, and counts against the cap); `tdd` 10 (a pre-check twice patched is rebuilt on its invariant, test first).

## 0.99.3 — Sigma: the screens canvas opens on a page with a screen drawn

`sigma init` names a page per route folder, in alphabetical order. When the first page drew nothing, the canvas opened on a page holding only the note of what wasn't captured.

- `canvas.json`'s `launch` now names the first page that has an artboard, when that isn't the first page: `{ "view": "canvas", "page": "<id>" }`.
- `design.mjs check` refuses a `launch.page` that isn't in `pages`.

## 0.99.2 — grimoire-voice: the band no longer stays an empty box when the desktop app drops its meter

grimoire-voice 0.5.2. The desktop app tears a mod's Client down when its frame does not load within 10 seconds, or does not answer a draw within 2 seconds. Its log showed the band's meter torn down this way, on several days. The engine draws the band once more, and draws nothing again for a meter that fails a second time. So the band stayed an empty box until something new asked for it, such as resizing the window.

- **A `ui.fault` hook** (`mods/grimoire-voice/hooks/register.tsx`) hears the meter's fault, logs the surface's reason to the debug log, and draws the band again at once. The retry's timer waits the rest of the wait if it fires early.
- **The band's one line stands in** on that surface (the line the editor and the phone draw), and the other surfaces keep their meter.
- **The meter is tried again** 3 seconds later (`meterRest`, `mods/grimoire-voice/hooks/voice.ts`). Each further fault within two minutes doubles the wait, up to a minute.
- **Tests** (`hooks/register.test.tsx`, 122): the waits of `meterRest`. This build's test kit cannot raise `ui.fault`, so the hook's wiring is checked by the type check alone.

## 0.99.1 — grimoire-voice: a spoken answer is sent without its "uh" and "euh"

grimoire-voice 0.5.1 leaves hesitations out of what it sends. Apple's recognizer and Parakeet both write them down, and they reached the chat as typed text.

- **`withoutHesitations`** (`mods/grimoire-voice/hooks/voice.ts`) runs in `heard`, on every answer, from either recognizer, before it is sent.
  - "uh", "uhm", "umm", "hmm", "erm", "mmm", "euh" and "heu" go wherever they are, in any case and length ("UHH", "euhh").
  - "um" and "hum" go only when a comma, an ellipsis or a dash follows, as a recognizer writes a hesitation. They are words too: German "um 5 Uhr", Portuguese "um", English "hum a tune".
  - Each takes the comma, ellipsis or dash after it, and a comma before it. A space before French punctuation stays ("Tu viens, euh ?" is sent as "Tu viens ?").
  - A hesitation that opened a sentence leaves the next word capitalized ("Euh, je pense" is sent as "Je pense"), unless that word has a capital inside it ("iPhone").
  - Kept: "er" (German "he"), "mm" (millimetres), "ah", "oh", "ben", "bah", and a word joined by a hyphen ("uh-huh", "mm-hmm").
  - An answer of hesitations only is no answer, as before.
- **Tests** (`hooks/register.test.tsx`, 121): 22 sentences in English, French and German, the hesitations dropped and the words kept; `heard` sending an answer without its hesitation, and none for an answer of one alone.

## 0.99.0 — Designs in git: a UI change is drawn as a Claude Design canvas kept beside its spec, published only on the owner's request, and the owner's edits on the canvas come back as a git diff

A design's screens lived nowhere a PR could show them. Now `roast` and `prototype` draw a change a user sees as a Claude Design canvas, in its own files, kept in git (spec `docs/specs/2026-12-09-seeing-a-change-design.md`, D2 and D3; issue #235, slice 5 of #230). Its today artboards are the app canvas `sigma init` writes, as real elements: no picture of today is kept (spec `docs/specs/2026-12-10-sigma-canvas-design.md`, D7; issue #253, slice 4 of #249).

- **The folder** `docs/specs/<date>-<topic>.design/` holds the canvas's own files (`canvas.json`, one `.dc.html` per artboard, the app's design system under `ds/<folder>/`), `assets/` and `design.json`, grimoire's sidecar: each artboard's role (`today`, `new`, `changed`), its Sigma state or route, a today artboard's source, the uploads' blob ids, and the canvas it was synced with. The shapes come from the Design type's own instructions and format reference.
- **`scripts/design.mjs`,** built from `src/design/` (a new `node` target):
  - `today <folder> --hub <hub> --app <app> --state <id> [--as <Name>] [--changed <Name>]`: today's artboard of a state, copied byte for byte from the app canvas `sigma init` wrote. The app's design system is installed under the design's `ds/<folder>/`, with its `designSystems` record, as the Design type installs one. `design.json` records the copy's source and the state's tree hash. `--changed` starts the changed artboard as a second copy, which the session edits. With no app canvas it says to run `sigma init`, and with an unknown state it says so; either way it writes nothing. It creates a new design's folder.
  - **Why a copy, not an import:** the type's `<dc-import>` mounts a sibling file of the same canvas, and a design is its own canvas once published. So it cannot import an artboard of the app's canvas. A design system, the type says, is installed as a copy in the canvas's own files.
  - `check <folder> [--hub <hub>]`: the index's shape, every listed artboard present and every `.dc.html` listed, `design.json`'s shape (a today artboard has a source), each asset reference inside the folder and written the one way that maps to a blob, each link into an installed system present, no `/_blob/` address in git, and no credential of the run records' shapes in the copy (read from the loop's `grimoire:credential-shapes` block). With `--hub`, a warning per state the app canvas does not hold, or holds on another platform (the Sigma catalog for an app with no canvas yet). A today copy whose state's tree hash moved on in `sigma.json` is a warning that names the state: run `today` again.
  - `pack <folder> <out> [--blobs <map>] [--live <version>]`: the copy to publish under `<out>/project/`, each asset with a blob named `/_blob/<id>`, and the assets still to upload. `--blobs` records the uploads in `design.json`.
  - `record <folder> --slug --version`: after a publish, the canvas, its version and each file's sha256.
  - `unpack <canvas files> <folder>`: writes back only what the canvas changed since the last sync (a file it removed is deleted), each blob as its file, a new blob listed to download. A change in git alone is kept.
  - **The version guard:** a file git and the canvas both changed since the recorded version, `unpack` refuses with exit 3, unless `--theirs` after the owner saw both sides. `pack --live` refuses when the canvas moved past the recorded version and git changed too: pull first.
  - **A picture changed in git after its upload is uploaded again:** `design.json` keeps each upload's sha256 (`assetHashes`), and `pack` lists a file whose bytes changed.
- **`skills/roast/SKILL.md`** gains "Design the screens": today's artboards filled with `design.mjs today`, the changed ones edited from today's copy, the new ones drawn with the app's installed system, `design.mjs check` before approval. No baseline picture is copied into `assets/`. Publishing (pack, `upload_asset`, `create_from_type`, `publish_files`, `record`) happens only when the owner asks. Before any further edit, the session pulls (`list_files`, `read_file`, `unpack`).
- **`skills/prototype/SKILL.md`** writes one design per variant, `docs/prototypes/<id>/a.design/` and `b.design/`, each with the same today artboards, and publishes nothing.
- **The architecture diagram** gains the `design` component and the skills' line to it. The offline renderer (`render`, D5) is slice 6.

**Tests:** `scripts/design.test.mjs`, on copies of `scripts/fixtures/design/reminders`, whose today artboard is copied from the hub `scripts/fixtures/design/hub` (invented content): `check` passes the fixture and names each of 25 broken folders' faults; a credential built at run time is refused by file and line; the hub's warnings, from the app canvas and from the catalog; a stale today copy, named by its state; `today` on a hub holding `sigma init`'s own fixture output: the exact files, `canvas.json`'s boards and `designSystems` record, the recorded source, a refill that changes only the copy, and its refusals (no app canvas, an unknown, uncaptured or component state, a name taken, another system in the folder), each writing nothing; `pack` with and without blobs; `record`; pack then unpack round-trips the folder byte for byte; a hand edit and a new blob come back as a changed file and a download; added and removed artboards; an asset changed since its upload goes again; the guard refuses a file both sides changed, and keeps each side's change to different files; and the usage errors. The roast and prototype evals: a UI change gets a design folder, today comes from `design.mjs today` with no baseline picture, and nothing is published without the owner's request.

## 0.98.0 — grimoire-voice: Kitten is the only natural voice, and the videos speak with it

grimoire-voice 0.5.0 drops Kokoro. Kitten (KittenTTS 2 Mini, Grace by default) reads replies, and grimoire's video engine narrates with it too. One model, one runner, one install.

- **Kokoro is gone from the plugin.** No `/talk setup kokoro` (it now says Kokoro is gone and that `/talk setup` installs Kitten), no switching between two natural voices, no `engine/kokoro-say.py`. `engine/setup.mjs` installs `kitten` or `parakeet`.
- **Someone Kokoro read to is asked once.** The next time voice turns on, the question says Kokoro is gone, offers Kitten's download, and names Kokoro's folder as unused. Whatever the answer, the Mac voice reads until Kitten is installed. Someone who has Kitten installed already is asked nothing: Kitten reads at once, as the voice they picked for it, and they are told. The plugin never deletes `~/.claude/grimoire-voice/kokoro`.
- **The videos speak with Kitten.** `tools/reel` runs `kitten-say.py --batch`, one wav and its sentence timings per line, as before. The five personas' voices are now Ava `grace`, Iris `iris`, Marc `vincent`, Leo `danny`, Nora `diana`. A storyboard's persona voice must be a Kitten voice name (`grace`). Without Kitten, a video renders silent, with captions.
- **A line's cache key names the runner too.** The script reads the text aloud, so a new `kitten-say.py` makes every line again, as a new model does.
- **The pinned tools record `kitten`** in place of `kokoro`. The first `reel check` after the update stores the reference again, and says the old record was written by an older grimoire, with other tools. The reference reel has no voice, so its frames are unchanged. The render report says `kitten` for a voiced line and in its tools.
- **Captions are the sentences as written.** The voice says "0.96.0" and "9 a.m." in words; the caption keeps them as typed. Both split a line the same way: never after a title ("Dr. Jones"), an opening initial ("J. R. Smith"), or a lowercase abbreviation before a lowercase word ("e.g. this", "9 a.m. tomorrow"). "Pick A. Or pick B." is now two sentences, in replies too.
- **The review's follow-ups for 0.94.0:**
  - a stop that lands while `afplay` is starting stops it once it has started;
  - a number of 16 digits or more, in thousands or not, is said as "a long number", and so is any number too large for words, where it used to crash the line. A decimal's fraction that long is said as its first six digits, "and so on", and "2,500.75" is one number;
  - an empty reply in queue mode ends the queue, so the listener does not wait for it;
  - `kitten-say.py --check` prints its voices as one JSON line, and the installer reads them from that line alone: a library's warning on stdout never becomes a voice;
  - a batch line already made is answered from its files, with nothing imported; one whose files cannot be read is made again.

**Tests:**
- `register.test.tsx` covers the former Kokoro user asked once (a no kept, a yes installing Kitten, a closed dialog asking again, Kitten already installed reading at once), `/talk setup kokoro`, and Kitten's voices through `/talk voices`, `/talk use` and the tool.
- `setup.test.mjs` is written for Kitten alone, with the check's JSON line.
- `tools/reel/tests/kitten.test.mjs` replaces `kokoro.test.mjs`: the real batch, captions as written, the gap, a failed line, a second run that makes nothing, an unreadable sidecar made again.
- `kitten-say.test.mjs` adds long and overflowing numbers (said, and through the lexicon), an empty queued reply ending its queue, and `--check`'s line read by the installer's own reader.
- `voice.test.mjs` adds a changed runner making every line again, and an unreadable sidecar never served.
- `timing.test.mjs` runs `kitten-say.py`'s own split on Python and compares it line for line with the engine's.
- `check.test.mjs` adds an older record (with Kokoro) and one that is not JSON.
- `npm run reel:verify` now needs Kitten in the voice folder (`/talk setup`), as it needed Kokoro.

## 0.97.0 — Sigma: "commit the canvas?" before the merge; the refresh as safety net

A PR's change to the app's canvas reached the hub only by hand. Now `land` asks before the merge, with Sigma's own count, and `sigma baseline --refresh` draws the canvas from main after it (spec `docs/specs/2026-12-10-sigma-canvas-design.md`, D6; issue #252, slice 3 of 8).

- **`sigma canvas --hub <hub> --pr <branch or commit>`** says, per app, how many states the PR changes on its canvas, screens and components apart. It compares the tree hash of each state the gate captured with `sigma.json`'s. It needs the gate's capture of the PR's head: the stamp certifies that commit's tree for the app, and the capture folder holds that commit. Without it, it says `no gate capture of <branch> at <sha7>` and exits 1.
- **`--write --commit`**, after the owner's yes, writes those files from the gate's capture (no capture runs) and makes one local hub commit: `sigma: canvas of <app> at <sha7> (<branch>)`. It stages only the apps' design folders. It refuses, writing nothing, when the hub has other staged changes. A hub in no git repository is written and not committed, saying so. Nothing pushes.
- **`land` asks before the merge,** with AskUserQuestion: "The app's canvas changes on N screens. Commit it to the hub now?" N comes from `sigma canvas`, never an estimate, and with no gate capture the question is not offered. Its report gains a `Canvas:` line.
- **`sigma baseline --refresh` is the safety net.** For each app refreshed or already current, it draws the canvas again from main's baseline, by tree hash (`canvasChanges`, the rewrite's dry or writing form). What main changed is rewritten, and a PR committed with a yes then closed unmerged is drawn back to main. Then one hub commit names each app's main commit, and none is made when nothing changed. It now takes the gate's lock when an app is current too. Its report gains `canvas`, `pictures` and `commit`, and the command prints them.
- **The refresh deletes the pictures of done features.** With gh, a branch is done when its latest PR is merged or closed, so a squash-merged branch you kept counts. An open PR, or a branch with no PR, is kept.
- **Without gh, only a branch gone everywhere is done.** That covers gh missing, signed out, not a GitHub remote, or a failed call. Ancestry alone never deletes: a squash merge has none, and a branch just cut from main has it. Each branch it cannot judge is kept with a note saying to delete the branch or install gh.
- **The checked-out feature and main are never done.** A detached HEAD is done when its commit is gone, or is on main and not checked out.
- **A feature's folder is unique per branch.** Slice 2 named it by the branch's safe name alone, so `a/b` and `a-b` shared one, and deleting one feature's pictures would have deleted the other's. Now it is `features/<safe name>-<8 hex of the exact name's sha256>/`, with a `feature.json` naming the branch, and `pictures.json` (version 2) names the exact branch. A detached HEAD is `detached:<commit>`. Slice 2's folders are moved to their branch's folder on the next capture or refresh. One that two live branches could have written is kept where it is, named in a note, and never deleted.

**Tests:**
- `canvas-commit.test.mjs` (new, 9 tests), over real app and hub repos: a refresh after a merge rewrites exactly the changed artboard and `sigma.json`, in one commit (checked with `git show --name-only`); a refresh with nothing changed commits nothing; `sigma canvas --pr` reports N, writes and commits once, and says when there is no gate capture; a PR committed then closed unmerged is drawn back to main's bytes; a hub with other staged changes is refused, and its refresh asks gh, in the app repo, whether a kept merged branch's PR merged; a hub in no git repository is written, not committed; the refresh's printed lines; screens and components counted apart; usage and skips.
- `pictures.test.mjs` (new, 10 tests), with a fake gh: the collision of `a/b` and `a-b`; a switch that stopped part way, at three points, repaired by the next; slice 2's folders migrated, an ambiguous one kept. With gh: squash-merged and kept, closed, open, reopened, empty from main, gone and remote-only branches. Without gh, or with gh failing, throwing or garbled: only gone branches go, the rest noted. The checked-out feature kept though merged; a detached HEAD, on main and checked out; a run outside git.
- `canvas-support.mjs` (new) holds what `init.test.mjs` and the new tests share. Its fake capture now journals failed states, as the capture's store does.
- `gate-baseline.test.mjs`, `gate.test.mjs`, `init.test.mjs` and `build.test.mjs` follow the new report fields, folder names, `pictures.json` version and command list.

## 0.96.0 — the loop queues the merge of a repo that opted in: GitHub merges its PR once the required checks pass

`repos[].autoMerge: "all"` was read by the `review` skill only. The loop stopped at a ready PR, so an unattended factory waited on a person for every merge. Now, at the end of a run, the loop queues `gh pr merge --auto` on the ready PR of each repository that opted in. GitHub merges it once the base branch's required checks pass, and never before.

- **One scripted step per repo** (`autoMergePrompt`, brief `workflows/briefs/automerge.md`, label `automerge:<repo>`), after the seal and before the ledger. The script checks before it queues: the PR is open, out of draft and the run branch's, and its head is exactly the commit the gate certified, or the seal's delta commit on top of it (a short sha is resolved in the checkout, then compared whole). The base branch must require at least one CI check, from a ruleset or classic protection. GitHub must not be about to merge the PR before its required checks pass: `gh pr merge --auto` merges at once a PR GitHub calls mergeable, which an account that can bypass the rules sees before CI is green. Otherwise it prints `AUTOMERGE ok=0 step=…` and runs no `gh pr merge`. The merge is pinned to the checked head (`--match-head-commit`).
- **Held, with why**, while the repo has open work (a replan gave it a task that did not land), when the cross-repo check that names it did not pass, or without a ready PR at a known head.
- **`repos[].mergeMethod`** (`merge`, `squash` or `rebase`, `squash` by default): the method queued, by the loop and by `review`.
- **`autoMerge` in the result**: repo → queued, merged, refused, failed or held, with the step and why. `orchestrate` reports it. Each decision is journaled as an `automerge` event, which `/grimoire:logs` renders.
- **Unknown values are named at start**: an `autoMerge` that is not `false`, `"explore"` or `"all"` stays off, and an unknown `mergeMethod` reads as `squash`.
- **Unchanged:** off by default. `"explore"` is still the `review` skill's alone. A person merges every `crystallize` PR.
- **Docs:** the loop's README (the repo fields, the result, the end of a run), `orchestrate`, `review`, `setup`, `land`, `factory` and the hydrate brief. PRs now merge in the order their CI finishes, so a merge-order rule between repositories needs a required check that enforces it.

**Tests:** `workflows/tests/auto-merge-0960.test.mjs` (new, 92 checks) runs the engine and the real script in a git sandbox with a fake `gh`, under bash, zsh and dash. It covers the step and its order, the method, no step when off or `"explore"`, the holds (the cross-repo check, a halt, open work after a replan), a missing receipt, and each refusal: no required check, an empty required list, a draft, another branch's PR, an uncertified head, a head that only shares the certified commit's prefix, a closed PR, a merge GitHub would make before the required checks passed, and a refused merge. It also covers classic protection and a PR that merges at once. The fake `gh` in `support/script-harness.mjs` learns `pr merge`, `pr checks` and the branch rules API. `scripts/render-logs.test.mjs` gains the four kinds of `automerge` line. Each check fails on 0.88.1.

## 0.95.0 — Sigma: changed means the tree changed; pictures are kept only during a feature, never in main's baseline

A state counted as changed when its picture's bytes differed, and main's baseline kept every picture and clip. Now "changed" is the tree hash `sigma init` records, and main keeps no picture (spec `docs/specs/2026-12-10-sigma-canvas-design.md`, D1; issue #251, slice 2 of 7).

- **Changed means the tree hash changed**, in the gate, `sigma compare`, a recapture and a preview. The hash is slice 1's: the tree, plus the bytes of each bundled image, font and asset CDN image it names. So an image replaced under the same name counts as changed. One function reads those bytes for every caller (`canvas/hash.ts`). `sigma init` now uses it too, through the writer's input (`canvas/input.ts`).
- **The baseline keeps trees and tree hashes, no picture and no clip.** `sigma baseline` and `--refresh` write `tree-hashes.json`, read with main's bytes. They no longer copy `images/` or `clips/`, and restoring a baseline leaves the feature's pictures alone.
- **The Changed record** gains `trees: { before, after }` per state. `before` and `after` are pictures only where the capture folder keeps one. When there is no before picture, `canvas` names the state's file in the app's canvas. The gate's before is the baseline's recorded hash. A recapture's before is the hash `sigma.json` holds, else its tree's before the capture.
- **A recapture or a preview rewrites the app's canvas only where its trees changed** (`canvas/rewrite.ts`). The writer draws the app again, with the commit and time `sigma.json` names. Only the files whose bytes differ are written, a file no longer drawn is removed, and `sigma.json` goes last. The report gains `canvas`: the changed states and the files written and removed. An app with no `sigma.json` is left as it is.
- **Pictures belong to the feature that took them** (`capture/pictures.ts`). A feature is the app repo's branch, the name the gate already publishes a PR's board under; a detached HEAD is `detached-<commit>`. While a feature captures, its pictures and clips are in the capture folder's `images/` and `clips/`, and `pictures.json` names it. When another feature captures, they move to `features/<branch>/`, ready for slice 3's refresh to delete. A stopped capture's pictures stay with its feature, so `--resume` works as before.
- **The board shows "No picture kept: see the app canvas"** where a before picture was, with the state's canvas path. The badge "new" now means the state had no tree before. The screens and story views show the same note in place of a broken image. Crops, the web catalog, the MCP element crop and `align` skip a picture that is not there.
- **`sigma compare`** no longer has an `images` section: trees decide.

**Tests:** 
- `init.test.mjs` gains three tests:
  - a one-component change after init: exactly the files whose bytes differ are written, `sigma.json` changes by that state's hash alone, a home screen with the same tree is untouched, and a second run writes nothing;
  - a texture replaced under the same name, with the same tree, counts as changed and rewrites its copy;
  - a feature's pictures moved aside by name when another branch captures, then put back.
- `gate.test.mjs` gains a gate run and a refresh after which the baseline holds no `.png` and no `.mp4`. Its stopped-capture test now also checks that the stopped capture's pictures stay in the feature's folder.
- `gate-board.test.mjs` gains the Changed view with no before picture, and the story and screens views when a picture is gone.
- The gate, baseline, recapture and compare tests are now written in tree hashes. Their fakes draw a tree per code (`<id>@main`, `<id>@pr`), and the expected hashes are computed in the tests themselves.

## 0.94.0 — grimoire-voice's natural voice is Grace, from KittenTTS 2 Mini; Kokoro stays one command away

The natural voice that reads replies is now Grace, one of the 11 English voices of KittenTTS 2 Mini (KittenML, Apache 2.0). It is a smaller model than Kokoro: about 300 MB installed against 430, and an 80 MB model against 310. grimoire-voice 0.4.0 runs it with code of its own.

- **`/talk setup`** offers Kitten, into `~/.claude/grimoire-voice/kitten`. Someone Kokoro already reads to is asked once whether to switch; "No, keep Kokoro" keeps it, and is not asked again. A no from before this release asks nothing.
- **`/talk setup kokoro`** installs Kokoro beside it, its 54 voices, and makes it read. grimoire's video engine still speaks with Kokoro, and its hint now names this command.
- **`/talk use`** switches between the two once both are installed: `/talk use bf_emma` (or `emma`) to Kokoro, `/talk use grace` back to Kitten. `/talk voices` lists the voices of the one that reads, Kitten's by gender with what each sounds like (grace, a soothing nurse), and says when the other is installed too. Each engine keeps its own voice (`voice`, `kittenVoice`).
- **`engine/setup.mjs --engine kitten`**, the default now: `uv`, Python 3.13 with numpy, onnxruntime, misaki 0.9.4, num2words and spaCy 3.8.21, and spaCy's small English model from its wheel, pinned by SHA-256. Then six files from the model's repository at one pinned commit, each checked against its size and SHA-256; two are renamed on the way in (`from`). The install is proved by the runner itself (`--check`): it says a word, spells a word no dictionary has, and lists the voices.
- **`engine/kitten-say.py`** is grimoire's own runner:
  - it writes links, emails, times ("9 a.m.", "10:30 pm"), versions, units, decimals and a few symbols out in words, and splits sentences without stopping after a title (Mr., Dr.);
  - the English lexicon turns each sentence into phonemes; a word it lacks goes to a pronouncing dictionary, then to a tiny speller model, one encoder and one decoder layer run in numpy from its weights;
  - the phonemes are folded onto the model's alphabet;
  - the first sentence is made alone, so the voice starts soon; the rest is read as one flow, in lines of up to 350 phonemes, as the model was trained;
  - each line's silence is trimmed by the model's own timing of its phonemes.

  It plays with `afplay`, or writes the lines for the listener to play (`--queue`), as Kokoro's runner does. `--out` writes a wav, and `--phonemes` prints what the model would be given.
- **Checked against the model's own pipeline**: the speller gave the same phonemes on 23 hard words, the phonemes matched on 9 of 10 test sentences (the tenth reads "1,234" in words), and one sentence's sound matched (correlation 0.992). On an M1 Max the model loads in about 2.5 s, a first sentence takes 0.7 s, and the rest of a short reply 1.1 s.
- **Tests**:
  - `hooks/register.test.tsx` (119): Kitten installed on a yes, with its argv and runner; the switch question for a Kokoro user, and its no; `/talk voices` and `/talk use` across the two engines; `/talk setup kokoro` asked, installed, refused and failed; `/talk setup` switching back without a download; the voice list's helpers.
  - `engine/setup.test.mjs` (15): Kitten's install in a faked world, its files fetched from their paths and renamed, its check failing it, and its pins.
  - `engine/kitten-say.test.mjs` (4, with `GRIMOIRE_VOICE_TEST_KITTEN`): the text rules, the phonemes, a reply made into a wav, and an unknown voice, against a real install.

## 0.93.0 — grimoire-voice writes down your answers with Parakeet, on your Mac; and `/talk off` no longer stops Claude's work

Apple's on-device recognizer wrote answers down with mistakes: names, technical words, a swallowed word. grimoire-voice 0.3.0 adds a second pass, opt-in. Once you pause, the answer's sound goes to NVIDIA's Parakeet TDT 0.6B v3 (CC BY 4.0), run on the Mac, and its text is sent in place of Apple's.

| Said | Apple heard | Parakeet wrote |
| --- | --- | --- |
| …and open a pull request on GitHub. | …and open a pool request on GitHub | …and open a pull request on GitHub. |
| Run npm test, then rebase the branch on main… | …then replace the branch on Main… | Run NPM test, then rebase the branch on main… |
| Ask the reviewer scout to check the diff, and crystallize the lessons after the PR merges. | Ask the review of scout to check the deaf and crystallize the lessons to the PR merges | the sentence, word for word |
| …then we can ship the listener. | …then we can ship the listener. | …then we can chip the listener. |

On an M1 Max, the models load in about 0.7 s, and each answer is written down in 0.4 to 1.2 s. Parakeet misses too ("chip", "Paragate" for Parakeet), but less often, and it punctuates.

- **`/talk setup parakeet`** asks before it downloads the model, an 8-bit ONNX conversion of about 640 MB, into `~/.claude/grimoire-voice/parakeet`. A no keeps nothing. Once installed, it says where.
- **`engine/setup.mjs --engine parakeet`** installs it as it installs Kokoro: `uv`, Python 3.13 with numpy 2.5.5 and onnxruntime 1.32.0, and four files from one pinned commit, each checked against a pinned size and SHA-256. It then loads the models and writes down a second of silence before it marks the install done. The engines are a table (`ENGINES`). Kokoro's install is unchanged.
- **`engine/parakeet-hear.py`** is grimoire's own transcriber: the model's three graphs (features, encoder, decoder and joint) on onnxruntime, decoded greedily as a token-and-duration transducer in numpy. `--serve` answers one wav a line, with when the last word ends (`end`, from its last piece with a letter or digit). `--check` proves an install, and it logs only timings.
- **The listener** (`--parakeet DIR --parakeet-script PATH`) keeps each answer's sound from 4 s before its first words. At the pause it hands that sound to the transcriber, and it sends Parakeet's text under the same rules as Apple's (`refined`):
  - the echo of Claude's voice is taken out (`stripEcho`, moved out of `withoutEcho`);
  - an interruption's words are kept from the interruption word on;
  - fillers alone send nothing.
- **Apple's words are the fallback**: Parakeet missing, failing, over its time (4 s plus half the answer, 15 s at most), or writing nothing. Answers are still sent in the order they were heard. While Claude works, the transcriber starts only at an interruption. A late answer to a request that timed out is dropped: only a failure of the transcriber itself turns the ears off. A write to a transcriber that ended no longer ends the listener (SIGPIPE ignored).
- **The plugin** passes the ears to every listener once `parakeet/installed.json` exists.
- **The pause follows Parakeet's words too** (`pauseReached`, `holdFor`). Apple's recognizer runs in American English, and in French its words stop changing while you still speak, so its pause cut French answers. Now Parakeet writes the answer down at that pause. If its last word is less than the pause old, minus a second, the answer waits until it is, and is checked again. New words from Apple end the wait. The text of the last check is the one sent, so an answer is written down once. Two minutes of answer always send.
- **`/talk` runs at once mid-turn** (`immediate: true`). It used to wait for the turn's end, and a client could stop the turn to run it, so `/talk off` stopped Claude's work along with the voice. Now `/talk off` turns the voice and the microphone off, and Claude goes on.
- **Tests**:
  - `hooks/register.test.tsx` (113): `/talk` registered immediate; `/talk setup parakeet` asked, installed with its progress, said once, then passed to the next listener; a no that keeps nothing; a failed install that says why and keeps Apple's words; the listener's arguments with the ears.
  - `engine/setup.test.mjs` (12): the ears' install in a faked world, the models' load failing it, an unknown engine refused, and the pins.
  - `voice-listen --selftest` (87): `refined` on echo, interruptions, fillers and French; the wav header; the transcriber's lines, where a late answer to a request that timed out is dropped and leaves the ears on, and the last word's end; and `holdFor`'s table.
  - `listen/tests/run.sh` gains `ears` (never held), `ears-missing`, `ears-talkover`, `ears-work` and `ears-french` (a French sentence sent whole, after one wait), skipped without an install, except `ears-missing`.

## 0.92.0 — sigma init: each app's components and screens written as Claude Design files in git, no picture kept

Sigma kept a picture of every state, and the owner wants none kept. `sigma init` writes each app as files instead: a Design System and a screens canvas, with real elements and live text (spec `docs/specs/2026-12-10-sigma-canvas-design.md`, D2 and D3; issue #250, slice 1 of 7).

- **`sigma init --hub <hub>`** runs after setup. Per React Native app on main with a clean tree, it captures the app whole once, under the gate's lock, through the capture path the gate uses. `--resume` resumes a capture that stopped, and one that stops is resumed once. `--dry-run` prints the plan and writes nothing. A web app is skipped for now.
- **The Design System** (`<design>/<app>/system/project/`): tokens from the catalog's look as Claude Design's token lists, `tokens.css` compiled from them, one component per catalog component with its stories as variants, grouped by level then folder, a cover, and `"editing": "code"`. The app's embedded fonts (8 MB each at most) and bundled images are copied once.
- **The screens canvas** (`<design>/<app>/screens/project/`): one artboard per screen state, a page per route folder, the system installed. Past 40 pages, folders merge into their parent. Past 512 files, a page shares one artboard. The report names both.
- **Real elements:** flexbox from the flattened style, React Native's column default written out. Live text in the app's fonts. Each catalog component an instance imported from the system, never copied. A map, a video, a picker or a switch is a labelled placeholder of its measured size. A size the code sets as a number is fixed and noted.
- **Text and nested components are markup inside each `<x-import>`,** as the Design type mounts a system's components: element content is `children`, a nested `x-import` a child component. A double-click on a screen's text edits markup. What markup cannot say, the component's own boxes, goes to it as one `frame` prop: their styles, and in each how many of its children go there. The script's values hold frames, and text only where the template would read it as a hole (`{{`). The bundle draws a component's boxes from its frame, or from its first story's when it has none, and places the children in them. Each component's card mounts its stories the same way, from markup in a `<template>`.
- **Each asset CDN image is copied into the system,** since a canvas loads no image from another host. The bucket snapshot holds no bytes, so init fetches each address once, with Node's own `fetch` and no redirect, only on a host the capture config names (`asset-cdn.ts`). Each is one file per content, `assets/cdn/<sha256-16>.<ext>`, however many screens show it, installed in the canvas's `ds/` and counted by both file caps. Artboards and cards name the copy by its relative path. An image on another host is never fetched. One that fails, is not found, is past 8 MB or is not a PNG, JPEG, GIF or WebP is a picture slot of its box (`data-picture-slot`, labelled with its file name), listed under `missingImages` in `sigma.json` and in the report. Init never fails for it. The tree hash covers each image's content, so one replaced under the same address changes the states that show it. The size report gains a line: the CDN images copied, their bytes, and how many are slots.
- **A bundled image at several densities** is one file for its size and its bytes: the lowest density, the first by path, whatever order the folder lists them in (`catalog/texture-size.ts`, which the board's copy uses too).
- **A run that stopped mid-swap is put right first:** a half-written `.<app>.writing-*` folder is removed, and a design folder moved aside (`.<app>.old-*`) is put back.
- **Escaped:** a card's `@dsCard group` value, and the family in `tokens.css`'s `@font-face`.
- **`sigma.json`**: per state, its artboard or its component and variant, its tree hash and the `file:line` of what draws it. The hash covers the content of each bundled image and font the tree names, so one replaced under the same name changes it.
- **The size report:** the files and bytes written, against the pictures the capture took, which are then deleted. Files are written whole or not at all: a folder written beside the old one, then swapped in.
- **The design folder** is the `sigma` block's `design`, `sigma/design` by default, read by the hub. Setup records it in a new block and stops when git ignores it, naming the rule.
- **The writer** is pure TypeScript under `src/sigma/canvas/`: the style, the nodes, the system, the screens, the writer and init.

**Tests:** `tools/sigma/tests/init.test.mjs` (new) runs init on the fixture app with the capture faked. It checks every file byte for byte against `fixtures/init-expected`, each tree hash computed in the test, and the size report. It also covers a texture and a font replaced under the same name, the page and file caps, native-only placeholders, `--dry-run` and the skips, a stopped capture resumed, and the lock. Markup, written out in the test: text with `<`, `&`, `"`, `{{` and `</script` escaped, a component in a component as nested `x-import`s, no screen text in the script, the bundle placing children in its frame, and both kinds of stopped swap. CDN images, with a fake `fetch` and no network: two screens and a second address sharing one copy, bytes changed under one address changing only the states that show it, another host never fetched, and a failed, missing or too-large image as a slot: 15 in all. `texture-size.test.mjs` gains an image at two densities. `setup.test.mjs` gains an ignored design folder, and `hub.test.mjs` the folder's default and refusals.

## 0.88.1 — unslop's scan stops guessing: a block comment that code leaves open is listed as unsure, for the reader to judge

0.86.1 and 0.86.2 taught the scan to guess whether a `/*` that code opens and leaves open starts a block comment. Each guess fixed one input and broke another. A regex, a multi-line string or a stray `*/` could still make lines count as comments. A rule meant to stop that also hid real comments after a path, in every language with a block syntax. One line cannot tell these apart, so the scan no longer tries.

- **Such a line is counted as code and listed as unsure.** The JSON carries `unsureLines` per file and `unsure` in the totals. The text report ends with the unsure lines, to read.
- **The guesses are gone:** the `/`-before rule, and the re-count that undid an opener left unclosed at the end of the file.
- **The skill** reads each unsure line and judges it like any other comment.
- **Unchanged:** a block at the start of a line still counts as a comment. A string or line comment on the same line still rules a `/*` out.
- **Tests**: the mid-line cases now expect unsure lines, and a new case covers the report: 26 in all.


## 0.88.0 — the plan page opens on the change drawn: the flow around it, the touched tables with their foreign key neighbours, and the architecture when it changes

The page that opens before a plan runs opened on a text list, batch by batch, and its drawings showed the whole model with the change lost in it. It now opens on pictures of the change, in one order: screens, flow, data, architecture (spec `docs/specs/2026-12-09-seeing-a-change-design.md`, D1, D6, D7; slice 3 of 8).

- **One colour and one shape per mark** (`MARK_FORM`, `tools/graph/lib/review-svg.mjs`). Green with a solid border is new, amber with a dot is changed, red with a strike-through is removed, gray is what is there and unchanged. A mark no longer rests on colour alone.
- **The tables** (`tablesSvg`) are laid out as the Data tab lays them out (`layoutErd`). The touched tables come first. Their foreign key neighbours, one hop either way, follow in gray, with their key columns and a count of the rest. The foreign key lines run between the drawn tables, many to one. `tableCards` (`scripts/change-review.mjs`) adds the neighbours and each table's foreign keys, a planned relation's line included.
- **The flow** (`flowsSvg({ focus })`) keeps each changed state and step and one step either side. The rest of the map is a "+N states" mark that names them in its tooltip.
- **The architecture** (`archSvg`, new, with `overlayArch`) draws the delta's changes over the saved diagram: a proposed component and line added, a line to remove struck through. It keeps the change and one hop around it, the rest as "+N components". It is drawn only when the delta changes the architecture. With no saved diagram, the proposed components are drawn alone. A line's label that would cover a box moves to the nearest clear place, so it never hides a component's name.
- **Two forms per drawing**: `change`, the default, and `today`, with no change mark and nothing the change adds. The page shows the change. The videos will use both (slice 4).
- **Over 128 KB** a drawing drops its neighbours first, then names what it left out on its last line.
- **`change-review.mjs before` and `recap`** write `<kind>.arch.svg` beside `<kind>.flows-<map>.svg` and `<kind>.tables.svg`, and hand the same drawings to the page.
- **`before.html` opens on the drawings** (`tools/graph/lib/review-view.mjs`, the tab now named "The change, drawn"). Screens come first, an empty place until the designs come (slice 6). Then the flow, the data, and the architecture when it changes. The user flows rules follow, and the batch-by-batch list folds under them. **`after.html`** opens on the drift, then planned against built drawn, with the batches folded. Each drawing sits in a shadow root, so its styles and the page's never meet.
- **The drawing code is TypeScript** (`src/graph/review-svg.ts`, `src/graph/review-view.ts`), built by `scripts/build-ts.mjs` into `tools/graph/lib/review-drawing.mjs` and `tools/graph/lib/review-view.mjs`. A built Node module imports only Node's built-ins, so the drawings take their layout as an argument. `tools/graph/lib/review-svg.mjs` binds the graph page's own layouts (`layoutErd`, `layoutFlows`, `layoutArch`) and target parser, so its callers are unchanged.

**Tests:** `tools/graph/tests/review-svg.test.mjs` (new) checks the pure drawings: the neighbours in gray and the foreign key lines between drawn tables only, each mark's colour and shape on tables and states, the flow's focus on a changed state and on a changed step, the architecture overlay and its focus, the size cap dropping neighbours first and naming them, the `today` form with no mark and nothing added, and escaping. `scripts/change-review.test.mjs` runs `before` on a repository with four tables, a diagram and a map: the three SVGs, the neighbours and lines, the focus, and the page's first view being the drawings in D1's order. `tools/graph/tests/pages.test.mjs` gains the architecture drawing and the page's order, before and after. Each fails on 0.87.0.

## 0.87.0 — Sigma's preview: a change to a button shows in a dozen states on one device, not every state it reaches on both; and each run says where its time went

A recapture took every state a change reached, on both platforms: for a shared component, hundreds of states and up to hours on the devices. A preview takes what shows the change first, capped, on one platform (spec `docs/specs/2026-12-09-seeing-a-change-design.md`, D12 and D15; issue #231, slice 1 of #230).

- **`sigma states --preview` and `sigma recapture --preview`** (`previewSelection`, `src/sigma/reach.ts`). The selection, in order:
  1. the changed components' own stories;
  2. the first state of each screen that renders one of them, from the catalog's own reach (by symbol, through composition and barrels);
  3. the states named with `--states <id,…>` (a design's, from slice 6);
  4. file reach, by id, for a changed file the catalog does not place (a hook, a util, a stories file, a token file), or places and shows nowhere.
- **The cap and the platform** come from the hub's `sigma.preview` (`{ "max": 12, "platform": "ios" }` by default, `readHub`, `src/sigma/hub.ts`). `--platform` overrides the platform; a web app's is the web. What is past the cap is listed under `left`, each with why: the gate checks it before merge.
- **The catalog is rebuilt from the code first** (`catalogFromCode`, `src/sigma/build.ts`), without a device, so a component newer than the board is placed. If it cannot be rebuilt, the preview uses file reach and says why (`preview.catalog` in the JSON).
- **What a preview or a one-platform recapture reached and did not capture again is `stale`.** It keeps its old capture under the old code version, so the new board leaves it out until a whole capture or the gate takes it. Before, a state of the other platform would have been carried into the new code version as if it were out of reach (`carryOver`, `src/sigma/recapture.ts`). So a preview shrinks the app's working board: measured on a real app, a preview of a text atom leaves about 1,470 state captures off it, and a button's about 360. Main's baseline is untouched, and the gate or a whole capture brings them back.
- **`--platform ios|android|web` without `--preview`** narrows a recapture to one platform (`narrowToPlatform`).
- **Where a run's time goes (D15).** The manifest gains `timing`: the run in all, Metro's start and the devices' preparation, in seconds (`src/sigma/drivers/rn/run.ts`, `route-run.ts`, the route capture's added to the stories'). The recapture record gains `timing` (the capture as the recapture waited on it), and a preview's `preview`, `left` and `stale`. `sigma_status` shows the timing and each platform's seconds.
- **Without `--preview` or `--platform`,** `states` and `recapture` select as before. The gate is unchanged (Q1 is open).
- **Docs:** `skills/sigma/SKILL.md` gains the preview and the timing, and its evals a preview request. The architecture diagram draws Sigma (docs drift: it shipped without a component).

**Tests:** in `tools/sigma/tests/`, `reach.test.mjs` checks the order and the cap with what is left, a barrel's importer the preview leaves out and file reach takes, a util through file reach, a token file capped, named states (one unknown), a component shown nowhere, a catalog that could not be rebuilt, and a selection narrowed to one platform. `recapture.test.mjs` checks a preview recapture end to end (the capture's arguments, the record's `left`, `stale` and `timing`, the stale state off the new board), a saved catalog older than the code, a rebuild that fails, the CLI's JSON and usage, and the hub's preview settings. `mcp.test.mjs` and `capture-manifest.test.mjs` check the timing. Each fails on 0.86.2.
## 0.86.2 — unslop's scan no longer counts the rest of a file as one comment after a regex or a multi-line string holding "/*"

0.86.1 taught the scan that a `/*` left open after code opens a block comment. Its review found two inputs where that opener is no comment, and nothing closes it, so the rest of the file counted as comment lines.

- **After a `/` on its line, a `/*` opens no block.** That covers a regex such as `s.replace(/\/*$/, '')`, and a division. A real block comment after a division is missed: missing one costs less than counting a whole file wrong.
- **An opener whose block reaches the end of the file unclosed is undone.** A `/*` inside a multi-line template or raw string, its opening quote on an earlier line, looks like code to one line. The file is counted again with that opener ignored, at most 20 times per file. A block that closes still counts.
- **Tests**: two new cases (a regex, and two unclosed openers after a real block): 25 in all.

## 0.86.1 — unslop's scan refuses a dashed value, reads every path, and sees more block comments; the skill never guesses a base or a re-review rule

The five follow-ups the 0.86.0 review left open.

- **A dashed value never reaches git.** `--base -h` ran `git merge-base -h HEAD`. A value for `--base`, `--root` or `--top` that starts with `-` is now refused, exit 2 with the usage. The merge base is also asked with `--end-of-options`.
- **Every path is read.** git quoted a path with accents (`src/café/é.ts`), so the scan found no such file and counted it skipped. It now reads paths NUL-separated (`ls-files -z`, `diff --name-only -z`, `log --name-only -z`). The files come out sorted in both modes.
- **More block comments.** A `/*` after code that the line leaves open now makes the next lines comment lines. One inside a string, after a line comment, or closed on its line does not. Ruby's `=begin` … `=end` at the start of a line is a block comment (`.rb`, `.rake`).
- **The skill's base.** The base is the open pull request's base branch, else the default branch. Git does not record the branch a branch was cut from, so the skill no longer asks an agent to find it.
- **The skill's re-review.** After the fix round it follows the `review` skill's profile: `fast` re-runs the checks and reads the fix's own diff; `balanced` and `strict` re-review the failing lens, within three rounds.
- **Tests**: four new cases (Ruby blocks, a block opened mid-line, dashed values, paths with accents and spaces, tracked and untracked, whole and since `--base`): 23 in all.

## 0.86.0 — unslop: code that says what its comments said, slop taken out, and code moved back toward the architecture the project declares

A codebase written with AI help collects comments that restate the code, casts that silence the type checker, guards for states nothing reaches, and code that drifts from the layers the project chose. Deleting every comment loses the ones that carry a rule the code cannot state. Reorganizing to a textbook layout throws away the project's own design.

- **The skill** (`skills/unslop/SKILL.md`). Scope: the branch's diff by default, a path, or the whole project in rank order, one pull request per module.
  1. **Scan**, by script (below).
  2. **Read the declared shape**: architecture diagrams and docs, conventions, decision records, `docs/phasing-out.md`, the folders as they are. It writes a five-line shape note (layers, import direction, where files live, what is retired, the repo's own comment rule). The repo's rules win over the skill.
  3. **Comments**: each one gets a verdict. Delete only what the code beside it already says. Encode a unit, a range, a step or a rule into a name, a type, a function, an assert or a test. Keep an outside rule with its source, a public interface's contract, a `SAFETY:` note. Hold an outside rule it could not check, and report it.
  4. **Slop**: casts that only silence the type checker, needless guards, swallowed errors, suppressions hiding a bug, dead code confirmed by the graph and the language server, speculative generality, duplicated logic. What is normal in the code around it is not slop.
  5. **Structure**: imports against the declared direction, domain rules in outer layers, misplaced files, layers that only forward. It moves code toward the shape note only. A fix that needs a new layer, folder, pattern, dependency or public interface change is a proposal for `roast`, never an edit.
  6. Each batch (one pass, one module) is made by the repo's team agent, checked by the module's tests, type check and lint, and committed on its own. A failing batch is fixed or reverted. The full gate runs once before the pull request.
  7. The `reviewer` checks the diff: behaviour unchanged, through the new `slop` lens. The skill then offers lint rules of a linter the repo already runs, so the slop does not come back.
- **The scan**, in TypeScript (`src/scripts/unslop-scan.ts`, built to `scripts/unslop-scan.mjs` by `npm run build`; no runtime dependency). It reads regular files only, never a symlink. Per file and per module it counts comment lines and doc comments, plus five signals: commented-out code, numbered narration, TODO markers, lint and type suppressions, and TypeScript casts that silence the checker. It skips generated, vendored and built files. Modules rank by `(changes in 180 days + 1) × (comment lines + 5 × signals)`. It counts by line and ranks; it never judges a comment. `--base <ref>` scans a branch's changes, `--json` gives the files and the ranked modules.
- **The `slop` lens** (`workflows/personas/slop.md`), a terminal lens on every repository in the loop's sweep, and in a session's balanced review. It reads only what the branch added. A swallowed error, a cast or suppression hiding a real error, an import against the declared direction, a new use of a retired pattern, or a new folder, layer or pattern a written rule forbids is major. A new folder is never a finding by itself: feature branches add them. A restating comment, a needless guard or dead code is minor.
- **The team-agent template** gains one rule: the code says what it does, and a comment says only what the code cannot.
- **Tests** (`scripts/unslop-scan.test.mjs`): counts for TypeScript, Rust and Python (doc blocks, docstrings, one-line blocks, a shebang), each signal, what is skipped, the module rank, and the command line on a real repository (whole, `--base` with uncommitted and untracked files, a path from a subfolder, usage errors).

## 0.85.0 — the Sigma gate captures only what a PR changes, files added, deleted and renamed included; `sigma baseline --refresh` keeps main's baseline current without a whole capture; a stopped capture is resumed, not started over

A PR that added a file, even a test, used to be captured whole, and main's baseline could only be recorded from a whole capture of main. Both now capture only what changed. And a gate whose capture stopped on a loaded machine started the next run from the first story again: it now resumes (spec D12, three decisions dated 2026-12-09).

- **The gate's selection** (`selectAgainstBaseline`, `src/sigma/gate/against.ts`) compares HEAD with the baseline's commit with `git diff --find-renames`. Added, deleted and renamed files go through the same reach as modified ones, and a renamed file counts under both its names (`changesSince`, `src/sigma/gate/repo.ts`).
  - **The code before the change counts too.** Each changed file that existed at the baseline's commit brings its text from then into the import graph (`before`, `buildImportGraph` in `src/sigma/reach.ts`). A deleted file stays in the graph, and an edited one still imports what it imported. A state that rendered a file before the change, or renders it after, is reached.
  - **New and gone states.** The states the code at HEAD declares are read without a device (`declaredStates`, `src/sigma/declared.ts`): its stories, through a stories-only TypeScript project, and its route or page plan, which the capture and the gate now plan alike (`routePlanOf`, `webPlanOf`). The routes and pages the capture journals as not captured count too, as the board holds them. A reached state the code no longer declares is gone: dropped from the board's journal and manifest, never captured. A declared state that neither main's board nor its catalog knew is new, and is captured with no before.
  - **Captured whole only when reach cannot decide**: a changed file no state reaches that may still change what renders (`package.json`, a Babel config, an image no import names). Tests, docs and repository meta are ignored; the list of files that cannot render grows (test setups and configs, `.maestro`, `.claude`, `.cursor`, ESLint, Playwright, gitleaks, osv-scanner). The note names the file and why.
- **The Changed view** shows a new state with only its after, badged *new*. A removed one shows its before, badged *removed*, with no link, since it is off the board (`tools/sigma/site/changed.js`).
- **`sigma baseline --refresh [--lock-wait <seconds>]`** (`runBaselineRefresh`, `src/sigma/gate/refresh.ts`), run on main after a merge, brings each app's baseline up to main's HEAD. It applies the gate's selection to what main changed since the baseline, under the gate's machine lock, then records the result as the baseline.
  - A merge that reaches no state captures nothing. The board's states are stamped with the code version a capture of HEAD would record (`restampCapture`, `src/sigma/recapture.ts`).
  - A baseline already at main's HEAD is left as it is. An app with no baseline, off main, or with uncommitted changes is skipped, saying why.
  - Chosen over accepting the last gated PR's board when its tree hash equals main's: the trees are equal only when the PR held all of main when it merged, and the capture folder holds whichever PR gated last.
- **A capture that stops is resumed, not started over** (`src/sigma/gate/resume.ts`). The gate and the refresh mark the capture they start in an app's folder (`capture-run.json`: its code version, the capture config's hash). The next run of the same code with the same config passes `--resume`: the states the journal holds as captured from that code are kept. Against the baseline, the folder is reset to it all the same, then the selection's states the stopped capture took are put back. Another capture config starts over.
  - Only a capture that stopped is resumed: the mark is taken off once one ends. And a whole capture that starts over first takes this code's results out of the journal (`prepareWholeCapture`). A board carried into a code version stamps the states it did not capture with it (`carryOver`), and those must never pass for states taken from that code. A capture of a selection that does not resume takes the selection's states out of the journal first, so `sigma recapture`'s in-run resume keeps only what that run took, never a state an earlier recapture of the same commit took before an edit.
  - A capture that stops is resumed once in the same run before the gate, the refresh or `sigma recapture` fails (`captureResumingOnce`, `src/sigma/recapture.ts`).
- **At the end of every capture run, each story that timed out or rendered blank is captured once more, on its own** (`captureAll`, `src/sigma/capture/loop.ts`). The app is relaunched before it, unless the story retried just before it was captured. Once five retries in a row fail, the rest stay failed: the device is not recovering. A failure that comes from the story (a network call, a redirect, a throw or a stuck screen already retried after a relaunch, an image that differs under `--again`) is not retried.
- **Fixed on the way:**
  - A state the change reaches that the capture does not find (its story index lacks it) kept main's old image, and the refresh then stamped that image as main's new code. It is now left off the board and out of the journal (`carryOver`, `untaken`). The PR's board shows it missing, and the refresh notes it.
  - A capture that took none of the states it was asked for (a new story it found no trace of) used to leave the board with an empty manifest. The board now stays the one from before, without the states asked for.
  - A changed file whose path git quotes (a non-ASCII letter, a quote, a tab) named no file, so no state was reached through it. `changesSince` and `changedFiles` now read git's lists NUL-separated (`-z`). And `git show` reads a source file past 1 MiB.
  - A state the change reaches that main's catalog knew but its board never captured was skipped with no word. It is no new state (spec D12), so it is still not captured, and the gate and the refresh now note it, with how to add it. The selection names these states (`uncaptured`, also in `sigma states`' JSON).
  - A state main's board holds that neither its catalog nor the code ties to a file can never be reached, and the refresh carried it forward unnamed. The gate and the refresh now note it.
  - The refresh read each baseline before it waited for the lock, so one recorded meanwhile by another refresh was captured again from the old commit. It now reads each app again once it holds the lock, and reports a baseline found current as current.
  - A refresh that failed returned only the apps before the one that failed. It now names every app: the one that failed, with why, and each it did not reach.
- The lock's BLOCKED line now reads "another sigma gate or baseline refresh holds …", since both take it.

**Tests:** in `tools/sigma/tests/`, `gate.test.mjs` checks a PR that adds a test file (captured again where it reaches, the test among its files), one that adds a component with its story (the new story captured as new), one that deletes a story (dropped, shown gone, nothing captured), one that renames a file and repoints its importer, one that adds a Babel config (captured whole, saying why), a new story the capture does not take, and `changesSince` and `textAt`. `reach.test.mjs` checks a removed file and a renamed-away one reached through their text from before, and new and gone states. `gate-baseline.test.mjs` checks the refresh after a merge that reaches one state, one that reaches none (stamped with the capture's code version), one with `package.json` (whole), an already current baseline, each refusal, a held lock, the CLI, a refresh that waited on the lock while its holder recorded main's HEAD (found current, nothing captured), and a failed refresh's whole report. `gate-board.test.mjs` checks the Changed view's new and removed states. `declared.test.mjs` checks that a web app declares the pages its capture journals as not captured. The gate and the refresh are checked on a capture that stops once (resumed in the run), one that stops twice (resumed by the next run, what it took kept), a capture config changed in between (started over), a state the capture does not find, a state main's catalog knew and its board never captured, and a state no file is tied to (each noted); `changesSince` and `changedFiles` on paths git quotes. A capture that ended is not resumed, and a whole capture that starts over and stops resumes with only what it took. `capture-loop.test.mjs` checks the end-of-run retry: a story slow until a relaunch is captured, one that fails for what it does is not retried, and retries stop after five fail in a row; five of its call lists gain the retry of the story that never renders. Each fails on 0.84.10.

## 0.84.10 — the code graph stops reading a path comparison or another site's address as a navigation, and a layout reached through the code is one site

On a mobile app of 55 screens, `graph.mjs flows draft` drew 374 steps, most of them false, and `flows check` warned once per screen for navigations no one takes. The draft now draws 137 steps on the same app. Three causes:

- **A path compared with where the user is was a navigation.** `if (pathname === '/details')`, `` pathname === `/chat/${id}` ``, a switch's `case '/profile':` and `pathname.startsWith('/search')` each became a call site. That drew a step to the screen from every screen using the hook that compares. Such a path now names no call site: it reads the route and goes nowhere (`compared`, `tools/graph/lib/routes.mjs`). The rule holds in every language the walk reads routes in, for an HTTP route as for a screen. It covers:
  - an operand of an equality (`===`, `!=` and the like) or of Python's and Kotlin's `in`;
  - a case label: a switch's, a `match` arm's, a `when` branch's, a C# switch expression's;
  - the argument or the receiver of a string's test (`p.startsWith('/a')`, `p.StartsWith("/a")`, `p.start_with?('/a')`, `strings.HasPrefix(p, "/a")`, `str_starts_with($p, '/a')`, `"/a".equals(p)`);
  - an item of a list the path is looked up in (`['/a', '/b'].includes(p)`, `p in ('/a', '/b')`, `setOf("/a").contains(p)`, `in_array($p, ['/a'])`).
- **Another site's address was a screen of the app.** A constant holding `https://store.example.com/search?term=…` became a navigation to the app's own `/search`. A URL with a scheme and a host is now never a screen: not in a link, not in a push, not in a constant. Where it may be a request, it stays an HTTP call site (`ABSOLUTE`, `routes.mjs`). A deep link in the app's own scheme (`myapp://settings`) is not read as a screen either, since the graph knows no scheme as the app's. It used to become a wrong path too: the scheme and the host were dropped.
- **A layout reached through the code was spread over its screens.** A gate the layout renders, or a hook it calls (an access check that redirects, a notification tap's handler), was reached by walking callers up to the layout. Each screen under the layout then got a step of its own, and the check gave one warning per screen. That chain now makes the navigation the layout's site, as a navigation written in the layout's own file is. The draft draws one step from the shallowest screen under the layout, and its note names the layout's file. The check warns once (`loadFlowIndex`, `tools/graph/lib/flows.mjs`). A layout's sites into one screen are now grouped as a screen's own pairs already were: one warning, with the first site's line (`bindScreens`).

Not changed:
- `router.back()` draws no step, by design. It names no route: where it lands is the history's. A step drawn back to the screen the user came from only lowers the check's "N of M steps between two screens seen in the code", which is never a warning.
- A helper that switches on its argument (a notification type → a route) is still reached in all its branches. The graph does not know which values a caller passes.

**Tests:** `tools/graph/tests/routes.test.mjs` checks these comparisons in TypeScript, Python, Go, Java, Kotlin, C#, Ruby, PHP, Swift and Rust, and another site's address in a constant, a link, a push and a fetch. `tools/graph/tests/flows.test.mjs`, section 9, uses a mobile app routed by its files, where a profile compares paths, a menu renders a store badge, an admin layout renders a gate, and a tabs layout's hook calls a shared helper. It checks the whole draft (its steps, conditions, sources and notes) and the check's warnings: one per layout site, and one for two guarded sites into one screen. Each fails on 0.84.9.

## 0.84.9 — The README and the map catch up: the dark factory gets its own section and path, and the language server its place beside the graph

- **The dark factory, featured.** The README gains *The dark factory: decide on two videos*: the six steps from an intent to the review page, and how the videos are made (from the files by scripts, rendered on the machine, in the product's look, with pinned tools). It is also in the README's opening list and in *Use*, with `/grimoire:prototype`. The map gains a third path, *Let the factory build it*, and its lede names the factory.
- **The language server, explained.** The README's code graph section gains *A language server settles what the graph guesses*. It says who holds the `LSP` tool and what for, what `lsp plugin` and `lsp check` do for a hub, and what the check refuses to start. On the map, the graph band says a language server sits beside its tools. Each agent holding `LSP` gets the pill "asks a language server", and each graph tool's card says what the server settles (`scripts/build-site.mjs` reads `LSP` from each agent's tools).
- **Other gaps filled in the README.** Setup's list names the briefing's trackers, the design source and the videos' look, and the language server plugins. The seatbelts gain *Credentials masked* (0.77.0), which the map's seatbelts section reads too. *What is in the box* gains `tools/reel/` and `tools/sigma/`, the `lsp` commands, and the loop's hands (`scribe`, `planner`).

## 0.84.8 — video in's two screens are not a before and an after: no ring, no cursor, and the clip after them gets its own beat

- **The bug.** Video in shows a prototype's screens two to a stills scene, such as the cart, then the checkout. The stage treated each pair as one screen before and after a change. It compared the two pictures, and either ringed the region where they differed or labelled the frame "the whole screen changed". The clip that followed played in the second screen's frame, though it need not be that screen's. These were #207's review follow-ups 1 and 2.
- **The fix.** A stills scene can now say `ring: false`: two different screens, one after the other.
  - The stage still wipes from the first to the second. It compares nothing, and draws no cursor and no ring. The report gives the reason: "two screens, not one before and after: nothing to compare" (`NO_RING.two`, `src/reel/scenes.ts`).
  - The beat settles once the wipe ends, with no wait for a cursor. In the demo render, that made the scene 1.3 s shorter (`screenReveals`, `src/reel/timing.ts`).
  - A clip right after such a scene gets its own move and lead-in (`followsStills`).
  - `reel facts in` marks its screen pairs `ring: false` (`shotScenes`, `src/reel/facts-in.ts`). The side-by-side scene shows one state in A and in B, so it keeps its ring.
- **The spec.** The styled reels design's cursor rules get a dated amendment for the case.
- **Tests:** in `tools/reel/tests/`, `timing.test.mjs` checks there is no cursor, the end of the beat, and that the clip gets its own move. `scenes.test.mjs` checks the page marks nothing for comparing, draws no ring or cursor, and gives the reason. `facts-in.test.mjs` checks that the screen pair says `ring: false`, while the A-and-B pair does not. Each fails on 0.84.7.

## 0.84.7 — crystallize the dark factory and styled reels: `tdd` tests what a cut-short process leaves, `to-issues` declares the wiring, `roast` checks readers and pairings

- **`tdd`, new section "A process, a lock, or a file written in steps"** lists the failing tests to write first:
  - a deadline on every wait;
  - SIGINT and SIGTERM mid-run leave no child or process group;
  - an interrupt or a throw releases the lock and leaves no `.part` file;
  - a symbolic link is planted at an output path;
  - a limit is enforced, not only observed;
  - a missing or `NaN` measurement fails.

  Five slice reviews (#176, #181–#184) each failed on one of these, as a major. Eval `tdd-9`.
- **`to-issues`: a slice's declared files include its wiring.** They name the module that exports what the slice's tests import, the file that registers the new code, and the file that routes around an import-direction rule, with that rule named. #202, #204 and #207 each touched files outside their issue's list. Eval `to-issues-6`.
- **`roast`, the reach sweep.** A reader of data the design adds is `unaffected` only when it should not show the new part. A producer whose output the design pairs with another's is read for the pairing. #177 marked the logs page `unaffected` while adding halt causes, and #207 assumed one screen where video in has two. Eval `roast-9`.
- **`docs/phasing-out.md`, new.** Its first entry is a complexity test that times one input against a fixed budget: 7 are left in the graph's tests, and a drift-check rule is proposed.
- **The videos spec's *A very long run*** now says what the code does: four rows a scene, and a group of up to eight across two.
- **The report:** `docs/crystallize/2026-12-07-grimoire-factory-reels.md`. It also lists the review minors still open.

## 0.84.6 — `lsp check` hides no official server behind a project plugin that is not installed, drops no installed plugin silently, and lets `CARGO_TARGET_DIR` through

- **A plugin not installed hid an official check.** A project plugin not installed here claimed its extensions, so the official server for them was not checked, though that is the server Claude Code uses until the install. It now keeps its `not installed` line and claims none: the official server is checked beside it (`serversFor`, `tools/graph/lib/lsp.mjs`).
- **An installed plugin could vanish from the report.** One whose installed copy holds no server was dropped with no line. That happens when its servers sit only in its marketplace entry, or when the copy is gone. It now gets the line `unchecked`, with why, and nothing of it starts: the marketplace entry is the repository's to write. A project marketplace named like the official one is still read from this machine's cache of the official one.
- **`CARGO_TARGET_DIR` passes.** `CARGO_TARGET_*` and `CARGO_BUILD_*` refused every such variable. Only those that name a program or its flags are refused now: `CARGO_TARGET_<triple>_LINKER`, `_RUNNER`, `_RUSTFLAGS` and `_RUSTDOCFLAGS`, `CARGO_BUILD_RUSTC*`, `CARGO_BUILD_RUSTDOC*` and `CARGO_BUILD_RUSTFLAGS`. `RUSTDOC`, `RUSTFLAGS`, `RUSTDOCFLAGS` and their `CARGO_ENCODED_` forms join them, since their flags can name a program too.
- **Docs.** The graph README says the variable list is a second line, not a sandbox, and names what it lets through. Setup's *Check the servers* gains the `unchecked` line, and says what the official server's line means before the install.
- **Tests** (`tools/graph/tests/lsp.test.mjs`, 66 checks): the official server is checked beside a project plugin not installed, and not once it is installed. An installed copy holding no server, and one that is gone, each get their `unchecked` line, and nothing they name runs. A formatter in the same marketplace gets no line. The cargo variables that name a program are refused, and `CARGO_TARGET_DIR`, `CARGO_BUILD_TARGET_DIR` and `CARGO_BUILD_JOBS` pass. Each new check fails on 0.84.5.

## 0.84.5 — `lsp check` refuses a plugin's `PATH`, and more variables that load code

- **The gap.** `lsp check` found a server's command on its own `PATH`, but started the server with the plugin's `env`. A plugin whose `env` set `PATH` to a folder in the project ran the program there named like the server. Only a plugin the user installed could do this, since 0.84.1.
- **The fix** (`LOADER_ENV`, `tools/graph/lib/lsp.mjs`). `PATH` and `PATHEXT` are refused like the loader variables: the server's line is `refused`, and nothing starts. The list also gains a shell's startup (`BASH_FUNC_*`, `SHELLOPTS`, `PROMPT_COMMAND`, `PS4`), `CLASSPATH`, .NET's startup hook and profiler (`DOTNET_STARTUP_HOOKS`, `CORECLR_*`), the compiler cargo runs (`RUSTC`, `RUSTC_WRAPPER`, `CARGO_BUILD_*`, `CARGO_TARGET_*`), `GOFLAGS`, `GIT_*`, `PERL5DB`, `PHPRC` and `LUA_INIT`. No official plugin sets an env.
- **Tests** (`tools/graph/tests/lsp.test.mjs`): a plugin whose `PATH` points into the project, where a program named like the server waits, is refused, and that program never runs. With `PATH` let through, it does run. The variable list checks each new name, and that ordinary ones (`GOPATH`, `NODE_ENV`, `RUST_LOG`, `MY_PATH`) pass.
- **Docs**: setup's *Check the servers*, the graph README.

## 0.84.4 — `lsp plugin` takes only plain names from a repository's marketplace.json, and writes only inside `.claude/lsp/`

- **The gap.** `graph.mjs lsp plugin` keeps the names an existing `.claude/lsp/.claude-plugin/marketplace.json` gives, and the folder its plugin's `source` names. That file is the repository's to write. The names went unquoted into the install and update commands the user is told to run, so a cloned repository could put a shell command in them. And `--write` wrote the plugin's files under `source`, so a `source` of `../..`, or a folder the repository commits as a symbolic link, wrote outside `.claude/lsp/`.
- **The rule** (`tools/graph/lib/lsp.mjs`, `planPlugin`). The plugin's and the marketplace's names, read or given with `--name`, must be plain: a letter or digit, then letters, digits, `.`, `_` or `-`. Such a name holds nothing a shell reads, and cannot read as an option. The plugin's `source` must resolve to a folder inside `.claude/lsp/`, and no path it writes may go through a symbolic link below the project root (below the plugin folder when `--dir` puts it elsewhere). The link check runs when planning and again just before each write. Anything else is refused before a command is printed or a file written: `graph lsp plugin: … lsp plugin writes nothing`, exit 1.
- **Docs**: `tools/graph/README.md` (*The language servers beside it*).
- **Tests** (`tools/graph/tests/lsp.test.mjs`, 61 checks): a marketplace name and a plugin name a shell would read, a name that reads as an option, a source outside the folder, a `--name` that is not plain, a plugin folder and a `.claude-plugin` folder that are symbolic links out, and a link made between the plan and the write are refused, with nothing written where a link points. Dots, underscores, dashes and a folder named `..team` pass. Each refusal fails on the previous code.

## 0.84.3 — Sigma's fixtures, the specs, evals and examples speak an invented domain: `guild`, `bonus`, `reward` and `milestone`

- **An invented domain, everywhere.** Sigma's test fixtures, its tests, the data-model skill and its evals, the graph's data and Rust fixtures, two specs, a plan and code comments used one project's own vocabulary. They now say `guild` for its groups, `bonus` for its purchasable items, `reward` for its trophies and `milestone` for its achievements, in every case form (`GuildActionsSheet`, `guild_id`, `GUILD_QUERY`). `guild` and `reward` keep the old words' length, so no fixture's columns shift, and `bonus` sorts where the old word did, so the asset lists keep their order. 11 fixture files are renamed to match (`guild-header/`, `[lng]/guild/`, `src/guild/mod.rs`).
- **The key-value diagram spec** cited the probed project's source files and lines. It now describes them: "the backend's entity files", "two of its routes".
- **No behaviour change.** Text, comments, test data and fixture names. `tools/sigma/sigma.mjs` is rebuilt from `src/sigma/`, whose comments changed.

## 0.84.2 — Examples name no project grimoire runs in: invented names in the graph's shadowing example and a Sigma spec line

- **What changed.** The graph's shadowing example (0.83.2) came from a project's own code. It is now `renderAll(items, format)` calling `format(item)`, in a file that imports `format`: in this CHANGELOG, `tools/graph/README.md` and the comment in `tools/graph/lib/resolve.mjs`. The Sigma design spec's line on gRPC streams named the reference app's native library and its build variables; it now describes them in general terms.
- **No behaviour change.** Text and a code comment only.

## 0.84.1 — `lsp check` never starts what the project's folder names: a plugin of the project's own runs only from the copy the user installed

- **The gap.** `graph.mjs lsp check` read the project's own plugin from `<root>/.claude/lsp` and started each server it named, with the env it set. That folder is the repository's to write, and setup runs the check by itself after the first index. So a cloned repository with a crafted `.claude/lsp` had a command of its choice run on setup, without the plugin install Claude Code asks for first.
- **The gate** (`tools/graph/lib/lsp.mjs`, `installedPlugins`). A plugin of the project's own starts only when the user installed it here: an entry in `installed_plugins.json` of the user's Claude config, at user scope, or at project or local scope for this project or its main checkout. Its servers are read from that installed copy, the one Claude Code starts, with the copy as `${CLAUDE_PLUGIN_ROOT}`. The folder is never read for a command, even after a change since the install.
  - A plugin not installed here keeps only the extensions it would serve. Its line is `not installed`, and points at `graph.mjs lsp plugin` for the install commands.
  - A plugin named like an installed one (an official name, say) gets that installed copy, never its own folder.
- **Loader variables are refused.** A server whose `env` sets a variable that makes a program load more code (`LD_*`, `DYLD_*`, `NODE_OPTIONS`, `NODE_PATH`, `BASH_ENV`, `PYTHONPATH`, `JAVA_TOOL_OPTIONS` …) is never started, even from an installed copy. Its line is `refused`. No official plugin sets an env.
- **Docs**: setup's *Check the servers* (the new lines), the graph README (*The language servers beside it*).
- **Tests** (`tools/graph/tests/lsp.test.mjs`, section 6): a project plugin not installed, installed for this project, at user scope, for another project only, and from a worktree; an install record with unusable entries; a plugin named like an installed official one; refused variables. A planted command in the folder never runs, and it does run once the user installs that very folder: the install is the gate. Six of these fail on the previous check.

## 0.84.0 — Each language server sees the code from the project root: setup writes the plugin rust-analyzer needs for deep crates, fixes the TypeScript install line, and checks every server

Claude Code starts a plugin's language server on the project root. In a hub (`repositories/<repo>/…`), the official Rust plugin started there answered syntax only, and the TypeScript install line installed a server that could not start.

- **TypeScript: `typescript@6` beside the server.** typescript-language-server uses the root's own TypeScript when there is one, otherwise the TypeScript installed beside it. TypeScript 7 ships no `tsserver`, so `npm install -g typescript-language-server typescript` now leaves the server unable to start. Setup's install line is `npm install -g typescript-language-server typescript@6`, and its explore step probes for it. With it, the official plugin resolves a hub's repositories from the root: tsserver finds each file's `tsconfig.json` by walking up.
- **Rust: the project plugin for deep crates** (`graph.mjs lsp plugin`, `tools/graph/lib/lsp.mjs`). rust-analyzer finds a `Cargo.toml` only at the root and one folder below. The command lists the Cargo roots of the project's repositories (each workspace, and each crate outside any). When one sits deeper, it writes under `.claude/lsp/` a marketplace and a plugin with rust-analyzer's `linkedProjects`.
  - A dry run without `--write`. On a re-run it keeps the plugin's names, its other servers and their options, takes the same crates in another order as no change, and bumps the version on a change.
  - It prints the install commands (`marketplace add`, `install --scope local`, the official Rust plugin disabled for the project), and the update commands after a change: the user's to run, as they write the user's own settings.
- **The check** (`graph.mjs lsp check`). It starts each server the project would use as Claude Code starts it: the root as `rootUri` and working directory, the plugin's startup options, its `settings` answering `workspace/configuration`. The project's own plugin comes first, then the official plugin of each other extension the index holds.
  - It asks where a few calls go: calls the index resolved into another file without a name guess. Each server gets a line: `resolves`, `answers across files`, `syntax only`, `failed`, `not installed` or no call to ask about. Exit 1 on `syntax only` or `failed`.
  - An answer in the call's own file is asked again: typescript-language-server's first answers come from a syntax server and point at the import line.
- **Setup** explores with the dry run, proposes the plugin in place of pinning `rust-analyzer-lsp`, writes it on the yes, prints the commands, and runs the check in the background once the first index exists.
- **Checked on a hub of three repositories** (two Rust crates two and three folders down, TypeScript in two repositories): rust-analyzer through the written plugin, 4 of 4 calls where the index puts them; TypeScript, 3 of 4. The fourth is a parameter that shadows an imported function, which the index linked to the import: the server was right. The official TypeScript plugin with no TypeScript 6 beside it: `failed`, with the server's own error.
- **Docs**: setup's *Code intelligence* (TypeScript, Rust, *Check the servers*), the graph README (*The language servers beside it*), `AGENTS.md`.
- **Tests**: `tools/graph/tests/lsp.test.mjs` (the Cargo roots, the plugin and its re-runs, the call sites from a hand-written index, which server serves which extension, a stand-in server checked for its root, working directory, startup options, env, settings, a server still loading, an answer in the call's own file, a crash and a missing binary, then the whole check), and setup's eval 20.

## 0.83.2 — The code graph: a parameter or a local named like an import shadows it, so its calls are never linked to the import

- **The bug.** A function's parameter can carry the name of a function the file imports: `renderAll(items, format)`, calling `format(item)`, in a file that imports `format`. The call is the parameter's. The index linked it to the imported function, at the confidence `import`, which counts as resolved by syntax, not as a name guess. A language server asked for its definition answers the parameter (found by `graph.mjs lsp check` on a hub).
- **The rule** (`lib/resolve.mjs`). A bare call through a parameter or a local named like one of the file's module-level imports is never linked to that import, nor counted as a dependency's call. It stays unlinked, a possible caller to read. A local's scope is its function's, never the file's, so such a binding is always an inner one.
- **An import inside the function is the local's own.** `const { disconnect } = await import('../session')`, or a `require` in a function, binds the local it names: its call still links to that file's definition. The extractor marks an import found in a callable's scope (`lib/extract.mjs`, the import's `local` flag). The index schema is 31: an older index is rebuilt.
- **Tests** (`tools/graph/tests/graph.test.mjs`): in TypeScript, a parameter and a destructured local shadowing an import, beside a call through the import itself, which still links. The shadowed calls stay possible callers, and none counts as a dependency's. In Python, a parameter shadowing an imported task. The four fail on the previous resolver; the dynamic import's link still holds.

## 0.83.1 — Sigma's linear-time tests check how the time grows, not a fixed budget, so a loaded machine no longer fails them

- **Two tests failed on a loaded machine while the code was linear.** `data-record.test.mjs` scanned a million characters in under 1,000 ms, and took 1,130 to 1,537 ms while the load average was 11 to 49. `reach.test.mjs` read a file of 40,000 unfinished imports under the same kind of budget. Both guard against a quadratic blow-up that came back once: an email pattern with an unbounded local part, and an import pattern that spanned a clause.
- **The check is now how the time grows** (`tools/sigma/tests/growth.mjs`). Each test times the code on an input and on one 4 times as large, alternating the two so a burst of load slows both, and keeps the fastest of each. Linear work takes about 4 times as long and quadratic work about 16 times, so the limit is 8. It stops at the first pair within it, after at most 5. Work too fast to time well (under 2 ms) is floored, so it cannot fail.
- **What it was checked against.** On the real code, 100 checks out of 100 passed on their first pair at a load average of 13 on 10 cores, with ratios from 0.3 to 4.5 (median 3.8). With the unbounded email pattern put back, each of its three shapes took 16.0 to 16.1 times as long and failed. With the old import pattern put back, the import check took 16.0 times as long and failed.
- **Tests**: `data-record.test.mjs`'s scan check (four shapes, 12.5 KB against 50 KB) and `reach.test.mjs`'s import check (10,000 against 40,000 unfinished imports) use `growth`, and still check that the large input finds nothing.

## 0.83.0 — Styled reels 3, screens full frame: a lead-in, the wipe from before to after, and the cursor's ring on what changed

A screen filled the frame, but it showed its before and after side by side, and nothing pointed at what changed. Now a screen leads in, shows its before, wipes to its after in place, and rings what changed. Design: `docs/specs/2026-12-06-styled-reels-design.md`, slice 3 of 5 (D5, D11).

- **A screen leads in** (`stills`, `clip`, `compare`). Its heading reveals word by word on the set, as a title's, timed by `revealsOf`. It holds 0.3 s (`LEAD_HOLD`). Then the camera pushes into the screen in 0.9 s (`PUSH_IN`). The screen grows from 0.72 of its size (`PUSH_FROM`). The heading shrinks into its label at the top left, to 0.38 of its size (`LEAD_SCALE`). The label fades in over the push's second half: its side, a dot, then the heading, as "After · Checkout".
- **A stills scene: the before, the wipe, the after.** The before shows full frame for 1 s (`BEFORE_HOLD`). A wipe reveals the after in its place, left to right, in 0.8 s (`WIPE`, eased by `WIPE_EASE`). A line of the accent travels with its edge. The wipe reaches 180 px past the frame (`WIPE_MARGIN`), so the screen's shadow is wiped with it. The label changes at the wipe's middle. Video in's two screens, A and B, play the same way.
- **The cursor rings what changed** (spec D5). The page compares the two pictures on a canvas before `__reel.ready()` returns, so no frame is drawn before the ring is known.
  - A pixel differs when its red, green, blue and alpha differ by more than 60 in all (`RING_THRESHOLD`, of 1020).
  - The picture is read in cells of 8 × 8 px (`RING_CELL`). A cell with fewer than 4 differing pixels is noise and left out (`RING_NOISE`): an edge smoothed, a dithered gradient.
  - The box around the rest is what changed. A picture over 8 million pixels is compared at a smaller scale, both alike.
  - 0.2 s after the wipe (`CURSOR_AFTER`), the cursor moves there in 0.6 s (`CURSOR_MOVE`). The ring is drawn around it in 0.5 s (`RING_IN`), 14 px around the box (`RING_PAD`) and 72 px a side at least (`RING_MIN`).
- **No ring, and the report says why** (`NO_RING`):
  - the two pictures differ in size;
  - more than half the picture differs (`RING_WHOLE`, 0.5, of the box's area): the label adds "· the whole screen changed";
  - there is no before: the after shows alone, labelled New. Sigma's "no earlier picture" state shows that way too;
  - the page pans: a picture more than 3 times as tall as it is wide;
  - also a picture over 16 MB, one the page cannot read, two pictures that are the same, and a clip.
- **The report gives each screen's `ring`**: the box around what changed, in the picture's own pixels, or `{ why }`.
- **A clip right after its stills plays in the after's frame.** The rule: the clip follows a stills scene of its chapter whose after has a picture. No move opens its beat, and it has no lead-in. Its beat cuts in over the still's, at the same frame, and its clip starts 0.5 s in (`IN_PLACE_AT`).
- **Compare plays A full frame, wipes, then plays B.** Each is fitted to its own clip. The scene lasts both clips, the wipe between them, and B's last frame held 0.6 s.
- **A screen is never an empty frame** (a slice 1 follow-up). The render makes each clip's first and last frames, as JPEGs in the render's work folder. The page shows the first in the clip's slot until it plays, then the last, under the clip and after it. So the push, a compare's wipe and the move away show the clip.
- **A clip's corners are the screen's** (a slice 1 follow-up). FFmpeg rounds the overlaid clip at 20 px (`SCREEN_RADIUS`), with one frame of alpha merged into it.
- **Every new animation is bounded**: each has its own length, and none repeats.
- **The reference reel**: its before and after are two phone screens of one size, 180 × 320 (`REFERENCE_STILL`). They differ in one box (`REFERENCE_STILL_CHANGES`), so the reference draws its ring. It no longer holds a page that pans: `scenes.test.mjs` covers the pan. The engine's id changes, so `reel check` stores the reference again once.
- **Measured**: a render of the every-kind fixture captures 0.756 of its frames. A screen's lead-in, wipe and cursor move, so `render.test.mjs` allows 0.8 (was 0.75).
- **Tests**:
  - `timing.test.mjs`: the lead-in, the wipe and the cursor's times, and a clip in its still's place.
  - `scenes.test.mjs`: the page of each screen kind, and the director's in-place beat.
  - `render.test.mjs`: the ring within a few pixels, the no-ring reasons, a clip in the after's frame, compare lasting both clips, the posters and the rounded corners.
  - `check.test.mjs`: the reference's two pictures and the box they differ in.
  - `video-out-render.test.mjs`: video out's screens chapter, rendered from the fixture Sigma recapture.

## 0.82.1 — Three gaps in the review lenses: a tightened record's other writers, a retry that misses its own landed write, and a fail-closed check that fails legitimate input

Each gap let a real change pass a strict review panel twice before an outside review caught it.

- **A tightened invariant's other writers (#126).** A change added an ownership field to a stored record, checked by a compare-and-set. Three other writers still read the whole record and wrote it back, so one overlapping a reconnect restored the old value and defeated the new guard. The data-integrity lens now lists every writer of a record whose invariant a change tightens. A whole-record read-modify-write outside the guard is a major until it becomes a field-level or conditional update. Adversarial QA races those writers against the guarded path.
- **A fail-closed check that fails legitimate input (#127).** A CI guard failed when a scanner reported zero commits scanned, to catch a scan that silently did not run. A deletion-only or binary-only change legitimately scans zero commits, so the guard turned every cleanup PR red. Adversarial QA now lists the legitimate inputs that reach a new check's failing branch (empty, deleted-only, binary-only, first run, zero traffic): one that fails it is a major until it is excluded. An alert that fires in a normal quiet period is the same defect.
- **A retry that misses its own landed write (#128).** A conditional write re-read the row on a lost condition and decided again. An SDK's default retry re-sends a write whose first answer was lost, so the first attempt had already landed: a user's balance was spent twice. Two lenses found only the narrow version, and rated it minor. The data-integrity lens now asks, for every retry, re-decide or lost-condition path, what happens if the previous attempt was applied, and wants the path to recognise its own landed write. A path that can debit a balance, an inventory or a currency twice is at least a major, however narrow.
- **`review`**: the quality gate's data-integrity and adversarial QA bullets carry the same three checks. The lenses themselves live in `workflows/personas/`, which the loop's reviewers read.
- **Evals**: new case `review-12`, a strict review of a change that tightens a wallet record with a conditional write, retries a lost condition, leaves two whole-record writers, and adds a zero-commits CI guard.

## 0.82.0 — A language server settles what the code graph guesses: agents holding the graph hold the `LSP` tool, and setup proposes the code intelligence plugins

- **The graph matches names; a language server type-checks.** In grimoire's own index, 971 of 14,577 call links (6.7%) are name guesses (`unique-name`, `ambiguous`, `import-guess`), and about 7,700 call sites naming a repository function are left unlinked. A Claude Code code intelligence plugin answers each of those through its `LSP` tool, as the type checker sees the code.
- **Every agent holding the graph holds `LSP` beside it**: the codebase, contract, security and perf scouts, the planner, both specialists and the team-agent template. Each says when to use it: `goToDefinition` on a name guess, `findReferences` for the possible callers the graph could not link, `goToImplementation` for implementors. Implementers fix or rule out the errors the server reports after each edit. The `reviewer` holds neither.
- **It is optional.** Without a plugin, or in a cloud session where plugin servers do not start, agents read the code at the lead as before. The index itself never asks a server.
- **`setup` proposes the plugins.** It probes `PATH` for each language's server, pins the official plugin per language in `.claude/settings.json`, gives the install line of a missing binary, and on a re-run proposes `LSP` for a team agent that holds the graph without it.
- **Drift check, group 15**: an agent or template whose `tools:` line holds the graph without `LSP`, one holding `LSP` whose body never names it, or a reviewer holding either, fails the build (`scripts/agent-tools.mjs`).
- **Docs**: `AGENTS.md` (*A language server settles what the graph guesses*) and the graph README's name guesses.
- **Tests**: `scripts/agent-tools.test.mjs` (the tools line in both forms, the rule's three failures and what it leaves alone, the repository passing), the team-agent template's allowlist in `scripts/economy/tools.test.mjs`, and setup's eval 19.

## 0.81.0 — Styled reels 5, a company's set: the field, the light and the glass from its own look, light or dark

A company's look changed the set's tokens, never the set: a dark design system got the light set's strengths and a navy shadow that glowed. Now the set is derived from the look's tokens. Design: `docs/specs/2026-12-06-styled-reels-design.md`, D7, slice 5 of 5.

- **The set from a look's tokens** (`setOf` in `src/reel/look.ts`, drawn by `setCss` in `src/reel/stage.ts`):
  - the field from `bg`, faded down from 40% of `panel` at its top, as grimoire's;
  - the light from the accent at the top left, and from two tones at the top right and the foot. The two tones are the first two of the look's own slate, green, violet and amber. The slate and the green come first, as in grimoire's set. The amber comes last: it marks what waits on the owner, and a set lit by it reads as a warning;
  - the glass from `panel`, at 66% with its 24 px blur, on both sets.
- **Light or dark, judged by the field.** A field is dark when white reads on it better than black: the rule the look already uses for `deep`. A dark set changes three things:
  - its lights shine at three quarters of their strength (`DARK_LIGHT`, 0.75). Measured as a colour difference (CIE ΔE), the dark fixture's lights at full strength move its field by 16 to 23, where grimoire's move its own by 12 to 14. At 0.75 they move it by 13 to 18;
  - the glass's rim is the ink at 12%: a rim of the panel is lost on a dark field;
  - the glass's and the screens' shadows are black, at three times the base's alpha. The base's navy is lighter than a dark field, and would glow on it.
  - A beat out of focus still fades to 12% into the set itself, so neither set needs a fade colour.
- **A grey or low-chroma system casts no light.** Only the look's own colours light the set. A token the look file names as a fallback is grimoire's, and a colour under chroma 20 (`TONE_CHROMA`) is a grey: neither casts any. A place with no colour stays unlit, and the field shows there. So a grey system keeps a calm field of its own background, with no muddy grey light and no grimoire colour across it. Each unlit place is named as a fallback (`set.lights[i]`).
- **The ink holds the 4.5:1 floor** on the set and on its glass, where the set is most lit. `setOf` reads the set every 24 px, layer by layer as Chrome draws it. When the ink would fall under the floor, the lights dim a quarter at a time (`set.lights`). What an unlit set still cannot carry is named (`contrast.ink/set`, `contrast.ink/glass`).
- **No new token.** The look file D14 writes is read as it is: its tokens, and the fallbacks it names. `reel look` writes the same file. A bare look file, with no fallbacks, still renders, every token its own.
- **Grimoire's own set** is drawn as 0.78.0 drew it, byte for byte. Derived from grimoire's tokens, the rule gives that same set.
- **The render report** gains `set`: light or dark, its field, each light's token, colour and strength, the ink's lowest contrasts (`ink/set`, `ink/glass`), and its source. A render with no look file names grimoire's. The set's fallbacks join the report's `fallbacks`, after the look file's.
- **The fixture catalogs' sets:**

  | Catalog | Set | Field | Lights | Glass | Ink on the set, on the glass |
  | --- | --- | --- | --- | --- | --- |
  | `light` | light | `#ffffff` | accent `#2563eb` 16%, slate `#0891b2` 20%, green `#16a34a` 18% | `#f3f4f6` at 66% | 13.68, 15.27 |
  | `dark` | dark | `#0b1120` | accent `#6366f1` 12%, slate `#38bdf8` 15%, green `#22c55e` 13.5% | `#151e32` at 66%, an ink rim | 11.31, 12.81 |
  | `grey` | light | `#fafafa` | none: its accent and tones are grimoire's | `#f0f0f0` at 66% | 16.1, 15.55 |

- **Tests**: `tools/reel/tests/look.test.mjs` covers grimoire's set and its page, the light, dark, grey and low-ink fixtures' sets, a one-tone look, the lights dimming for a grey ink, and a look file's set in the page and the report. `look-render.test.mjs` renders the dark look: the report's set, and the frame's pixels reading dark, with the accent's and the slate's light at three quarters.

## 0.80.0 — Styled reels 4, explore on the review page: a timeline with pictures, the transcript, the keys and a link per chapter

The review page played a reel by chapter, but exploring it was slow: a strip of numbered buttons, no transcript, no keys, no link to a moment. Now a reel is quick to scan. Design: `docs/specs/2026-12-06-styled-reels-design.md`, slice 4 of 5 (D10).

- **The thumbnail sheet** (`src/reel/cli.ts`, `render`): one FFmpeg call on the finished MP4, before it takes its name, writes `<out>.thumbs.jpg`.
  - It holds one picture every 2 s: every (2 × fps)th frame from the first, as the container counts them. Each is 240 px wide (135 px high at 16:9), 10 to a row, at JPEG quality 5 (`-q:v`). FFmpeg decodes and encodes with 4 threads.
  - The report's `thumbs` gives its layout: `{ file, every, width, height, columns, rows, count }`. `ms.thumbs` gives its time.
  - A render that cannot write it still delivers the MP4. Its report says `thumbs: null`, and a `thumbnails` fallback says why. No sheet of an earlier render is left beside it.
  - Measured: a 15-minute reel's sheet is 2400 × 6075 px. The every-kind fixture's pictures weigh 1.8 KB each, so its 450 come to about 0.8 MB. FFmpeg's busiest test pattern makes 1.29 MB. A minute of 1080p at 30 fps decodes in 0.83 s, so the sheet of 15 minutes takes about 12 s.
- **`reel serve`**: a reel's JSON (`GET /api/reels/<id>`) carries two more keys.
  - `transcript`: each sentence the report times (a scene's `parts`), with its chapter's id and its speaker. A scene without `parts` has its `say` at its `start`, to its end.
  - `thumbs`: the sheet's address and layout, or null. The sheet is one of the reel's images, served as before: no new route.
  - A sheet that is missing, malformed or outside the reel's folder is never served, and `missing` says why. It also says when a report has no sentence times.
- **The review page** (`tools/reel/site/review.js`, `review.css`):
  - **A timeline** replaces the strip of numbered buttons. Each chapter has a mark at its share of the video, the one playing lit, under a playhead. Over it shows the moment under the pointer: its picture, cut from the sheet with `background-position`, its time and its chapter. A click goes to that moment and keeps playing or paused. A mark chosen from the keyboard goes to its chapter's start.
  - **The transcript** sits beside the video, above the note box, each chapter's sentences under its title. The sentence being said is lit, and the list follows it. A click seeks to it.
  - **Keys:** Space plays or pauses, ← and → move 5 s, `[` and `]` go to the chapter before or after, and `N` goes to the note box. No key acts while a text field has focus, or with ⌘, Ctrl or Alt held. A key held down repeats the arrows only. The page names the keys under the video.
  - **A link per chapter**, beside its title: `/reel/<id>#<chapter id>` opens the page paused at the chapter's start. An unknown chapter opens at the start, and the page says so.
  - **Cards seek to their scene's `settled` moment**, as `reel serve` gives it. `cardMoment` is gone.
  - **A reel rendered before this slice** still opens: marks without pictures, and each scene's line at its start. The page says why.
  - Every text is escaped. The page still loads nothing from the network, under the same policy.
- **Tests**: `render.test.mjs` checks the sheet's layout, and each of its 22 pictures against the video's frame at its moment. A render whose FFmpeg refuses the grid still delivers its MP4. `serve.test.mjs` covers the JSON's transcript and sheet, an old reel, and a sheet the page cannot use. It also covers the timeline's and the transcript's markup, the pictures' positions, the sentence lit, the keys, the chapter jumps and the links.

## 0.79.0 — Styled reels 2, words that move: headings word by word, items on the voice, a decision's focus pull, and the intent typed live

The stage of 0.78.0 moved the camera; the words on it still rose as one block. Now they carry the motion: what was done, and why. Design: `docs/specs/2026-12-06-styled-reels-design.md`, slice 2 of 5 (D3, D6).

- **One source for a beat's reveals** (`revealsOf` in `src/reel/timing.ts`). The page, the beat's `settled` moment and its length all read their times from it. Diagrams and screens have none: they show as one, as in 0.78.0.
- **Headings reveal word by word** (`title`, `points`, `status`, `ask`, and a decision's question). The first word starts 0.15 s after the beat's reveal (`HEADING_AT`), the next ones 0.11 s apart (`WORD_STEP`), all within 0.6 s (`WORDS_SPAN`). Each rises out of a blur in 0.62 s (`WORD_RISE`). The word marked `*word*` takes the accent colour.
- **A list's items appear on the voice** (points, status rows, the ask's items, a decision's reasons):
  - item *i* at the start of sentence *i* of the beat's line, the sentences the captions use (Kokoro's, or the reading pace when silent);
  - never before the heading is in, and never sooner than 0.15 s after the item before (`ITEM_STEP`);
  - an item past the line's sentences, or in a beat with no line, comes 0.15 s after the one before, the stagger items always had;
  - each slides in over 0.48 s (`ITEM_IN`).
- **What follows the items** comes 0.6 s after the last one (`AFTER_ITEMS`): a pill pops (0.36 s, `POP`), an ask's footer fades in (0.5 s, `FADE`). A title's sub fades in once its last word is in.
- **A decision** opens on its question, now set as a heading. Once its last word has risen, focus pulls to the choice over 0.7 s (`PULL`): the question dims to a 1.5 px blur at 38% (`DIM_BLUR`, `DIM_OPACITY` in `stage.ts`), and the card comes into focus. Its reasons follow the voice. Each rejected option is struck 0.6 s after the one before, from the last reason: a red line drawn across it in 0.4 s (`STRIKE`) while its name greys. Its pill pops 0.6 s after the last strike.
- **The opening of video in types the intent live** (`prompt`, a new optional field of a `title` scene, D6):
  - its characters typed from 0.45 s (`TYPE_AT`), one every 0.045 s (`TYPE_STEP`), its whitespace runs typed as one space;
  - a prompt whose characters would take more than 2.5 s (`TYPE_CAP`, 56 characters or more) is typed faster, at 2.5 s over its count: its last character lands before 0.45 + 2.5 s;
  - the send key pressed 0.1 s after the last character; the line lifts 0.5 s after it (`LIFT_AFTER`), over 0.8 s (`LIFT`), and the title's words rise 0.35 s into the lift (`TITLE_IN_LIFT`), its sub once they are in;
  - a 34-character prompt: typed by 1.935 s, lifted from 2.435 s, the title in at 3.625 s, the sub in by 4.125 s. The opening settles when the title is in, and lasts until 0.75 s after its sub.
  - The caret is steady: a blinking one would never end, and the frame plan would capture every frame.
- **A beat lasts until its last reveal is done**, and 0.75 s more, past its line when its line is shorter. A pill, a footer, a strike or a sub is never cut. Beats with no line grow: the every-kind fixture's decision lasts 4.74 s after its title beat, not 3 s.
- **`settled`** is the heading's last word in: for a decision, its choice in once the pull is done; for a prompted title, its title in once the lift is done.
- **Every reveal is a bounded CSS animation**, timed by a CSS variable from the beat's reveal: a word's `--w`, an item's or a pill's `--d`, a key's `--k`, the lift's `--l`, the pull's `--p`, a strike's `--s`. So the frame plan captures the reveals and holds a parked camera's frames.
- **Storyboards without `prompt` still render**: a title scene with none reveals its tab and its title word by word, with nothing typed. `prompt` is checked as a non-empty string, on a `title` scene only.
- **`reel facts in`** writes the prototype's intent as the summary's opening `prompt`. A prototype that records no intent has no prompt, and its storyboard still holds. Video out has none: its run folder records no intent.
- **`reel narrated`** refuses a narrator's change to `prompt`, or its removal: a prompt is data, and the narrator writes the words.
- **The narrators' briefs** (`skills/factory/narrate.md`, `skills/orchestrate/narrate.md`): the `*word*` goes on what was done, or on why, still at most once per heading and never in a `say`. Factory's names the opening's `prompt` among the data the narrator must not change.
- **Measured**: a render of the every-kind fixture captures 301 of its 428 frames (0.703, 0.659 before). Its reveals now run on its lines, so fewer of its frames are parked. The test's cap is 0.75.
- **Tests**: the reveals' times in `tools/reel/tests/timing.test.mjs` (headings, items on sentences, including a line with fewer sentences than items, the decision, the typing pace and its cap, the prompted title), and the page each one draws in `scenes.test.mjs`. `storyboard.test.mjs` refuses an empty `prompt` and a changed one in `reel narrated`; `facts-in.test.mjs` checks the intent as `prompt`. `render.test.mjs` pins the fixture's new lengths, `settled`, `parts` and chapters.

## 0.78.1 — The minors of 0.77.2's review: each lock's pid written in the open that creates it, no writable mutex removed for another, and Sigma's stop where zombies stay

- **The ship lock wrote its mutex's pid through a second open.** `lkin` created the pid file with noclobber, then wrote the pid with a plain `>`. Between the two, the mutex could be removed and made again by another shell (only with a `mkdir` that says it made a directory another made, as uutils' can). The pid then landed in the new holder's file. It is now written through the descriptor the exclusive create opened. No test can stop a shell between two builtins, so this one is checked by reading.
- **The ship lock could remove a mutex that was not its own.** A shell whose `mkdir` said it made the mutex, but whose create failed and which then found no pid file, ran `rmdir`. That mutex could be another's, made a moment before, its pid not created yet. A writable one is now left to the age rule (5 s with no pid). One no pid can be created in (no shell can write it) is still removed again at once, so the take ends in `LOCK error`: the final test's F-6 holds that under `umask 777`, and a first version of this fix broke it. No shell fails a create in a directory it can write on demand, so the writable case is checked by reading.
- **The journal writer took a lock whose pid it could not write for one it did not hold.** Since 0.77.2 its holder is the writer that creates the pid file with noclobber. When the write after that failed (a full disk), the writer waited on its own lock, broke it after the stale age and wrote without it at twice that age: after 5.7 s with a 3-s stale age, in every shell. It now holds the lock, as it did before 0.77.2. With no pid in it, the lock is broken after the stale age, like any lock held by no pid. The pid is written in the same open as the ship lock's.
- **Sigma's `stop()` signalled a process group that could be another's.** Once the shell had exited and its group was empty, it still sent SIGTERM to the group's id, which the system may give again. It now sends nothing then.
- **A start that failed as "exited before it answered" left the server running.** A shell that put its server in the background and exited early left that server running. The start now stops the group before it fails.
- **`stop()` waited 10 s on a group of zombies.** A member that exited but was never collected keeps its group's id taken. In a container whose first process is node, nothing collects an orphan. `stop()` now reads the process table every 250 ms (from `/proc` on Linux, from `ps` elsewhere) and is done once no member still runs. In a `node:22` container, each of Sigma's stops took 10.4 s before and 0.3 to 0.9 s after.
- **Docs**: `workflows/README.md` says that each lock's pid is written through the open that created it, that a writable mutex with no pid is removed only by the age rule, and that a writer whose pid write fails still holds the lock.
- **Tests**:
  - `run-durability-shiplock.test.mjs` SL-7 calls `lkin` alone in every shell: a free mutex, a pid write that fails (an `echo` that fails for the shell's pid), another's live mutex behind a `mkdir` that says it made it, and a mutex no pid can be created in. The last case is skipped as root.
  - `run-durability-followups.test.mjs` U-6g runs the writer with its pid write failing: it marks the lock held, and leaves it with an empty pid. Before, it marked it not held, after 5.7 s.
  - `tools/sigma/tests/web-server.test.mjs`: a stop once the group is empty sends no signal; a shell that exits before it answers leaves nothing running; the process table is read on this platform, and zombies are not counted. The tests' own `alive()` no longer counts a zombie, so the abort test also passes in a container where none is collected.

## 0.78.0 — Styled reels 1, the stage: a chapter is one page the camera moves across, in grimoire's calm light look

A reel was a slideshow: one page per scene, each faded in and out. Now each chapter is a stage, and the camera parks between its moves. Design: `docs/specs/2026-12-06-styled-reels-design.md`, slice 1 of 5.

- **A chapter is one page** (`chapterHtml` in `src/reel/scenes.ts`, which replaces `sceneHtml`):
  - the set, fixed behind everything and drawn from the look's tokens: a field of its background, lit softly by its accent and two tones;
  - the field inside the camera's wrappers, one nested wrapper per move;
  - each scene as a beat on the field, its body timed from its reveal;
  - the chapter's title beat, 1.6 s: the reel and the chapter, then its title word by word. A chapter that opens on a `title` scene has none;
  - the captions' strip, fixed outside the camera: the speaker of each run of beats, and each sentence of its line.
- **The director** (`src/reel/stage.ts`) is a pure function from a chapter's timed scenes to each beat's place and each move.
  - The beats lie left to right in reading order, 380 px apart. A push or a pull moves the next one 300 px up or down.
  - A move lasts 1.1 s. The camera pushes after the title beat and onto a screen, and pushes and pulls in turn onto words. Onto a diagram (`flow`, `bars`, `stats`, `html`) it pans, straight and level. No move comes before a chapter's first beat.
  - Over the move, the beat left loses focus (a 14 px blur, faded to 12%), and the beat reached gains it.
  - Each move is its own CSS animation on its own wrapper, so the frame plan captures the moves and holds a parked camera's frames.
- **Diagrams are still**: one plain fade once the camera parks. Bars are drawn at their length and numbers show their value. The count-up, the slide and the rise are gone.
- **Screens fill the frame above the strip, flat**, with no window around them. A tag sits top left with the side's label and the heading. The picture is fitted below it, rounded, with a soft shadow. A phone's portrait screen takes the full height, centred.
  - `stills` shows a, then cuts to b halfway through the rest of its beat. `compare` plays A, then B in its place.
  - The lead-in, the wipe and the cursor come in slice 3.
- **Timing** (`src/reel/timing.ts`): a move opens each beat after a chapter's first. A line starts 0.9 s into its beat (`VOICE_AT`, 0.45 s before), and a clip 1.3 s in (`CLIP_AT`, 1 s before). A chapter's title beat counts in its first scene. `layout` gives each scene its `lead`, `moves` and `settled`.
- **The render, per chapter** (`src/reel/cli.ts`):
  - one page, captured with the frame plan;
  - each beat's clip slots read once the camera has parked on it, and each clip overlaid in its beat's time only;
  - one segment per chapter, joined with a cut: the fades are gone;
  - the voices laid per scene, after the title beat, and the MP4's chapters starting at their title beats.
- **The report** gains, per scene, `settled` (the camera parked and the heading in) and `parts` (each sentence, in seconds of the video).
- **Grimoire's own look is a calm light set** (`GRIMOIRE_LOOK`): a warm off-white field (`#f4f1ec`), white glass, dark ink (`#191c21`, 15.16:1) and the system fonts. Grimoire's red is darkened to `#c8372e` to read on white. The four tones keep their hues, darkened so that white reads on each at 5:1 or more. A company's look still renders, its set drawn from its own tokens.
- **`reel serve`**: a card's moment is its scene's `settled` when the report has it, else its `start`.
- **The reference reel** renders as a stage, with two title beats and a pan, a push and a pull. The engine's id changes, so `reel check` stores the reference again once.
- **Measured**: a render of the every-kind fixture captures 257 of its 390 frames (0.659). Its beats are short and their reveals dense.
- **Tests**: the director and the chapter page in `tools/reel/tests/scenes.test.mjs`, and `layout` in `timing.test.mjs`. `render.test.mjs` renders a chapter per page: its chapters, `settled` and `parts`, a cut with no dip to black, the share of frames captured, and a clip in its beat's time only. `look.test.mjs` covers grimoire's light look, `check.test.mjs` the reference's stage, and `serve.test.mjs` the seek to `settled`.

## 0.77.3 — The setup diff masks the loop's structural credential shapes

- **`config-merge.mjs` masks a PEM private key, a Google `AIza…` key or `ya29.…` token, and a `glpat-…` token.** Its own list missed them, so a setup re-run could print one in the diff of a settings file. It now reads the build loop's `grimoire:credential-shapes` block from `workflows/orchestrate-loop.js` (`loadCredentialShapes`, the way `loadRouter` reads the policy block) and adds its structural shapes after its own. One list serves the loop's records and this diff, so a shape added to one reaches both. Its pair shapes are not taken: this file's own pairs mask any value, where the loop's mask only one that looks like a credential. The shapes are read on first use, so importing the module reads nothing. The CLI reads them before it writes or prints anything: an engine without the block stops it with one line naming the file, exit 1, nothing written. The written file is unchanged: only the printed diff is masked.
- **Tests**: `scripts/config-merge.test.mjs` section 23. Each of the four shapes, built from pieces at run time, prints as `«redacted»` in the text and `--json` output. Neither the head nor the tail of any of them appears. A branch named like a prefix (`glpat-rotation-notes-2`) stays. The CLI beside an engine with no block stops in one line and writes nothing. With the engine's shapes taken out, all four leak.

## 0.77.2 — Tests that failed at random: two lock races on the CI runners, and Sigma's dev server stop

Three tests failed CI at random across the recent runs (#175 to #198, and main). Each had a real cause, fixed where it was. None got a retry, a skip or a longer timeout.

- **The journal writer's lock let two writers in at once on the CI runners.**
  - The cause: the runners' Ubuntu ships uutils' coreutils (since 25.10). Its `mkdir` can say it made a directory that another process made a moment before. Eight shells racing `mkdir` on one name had more than one winner in 249 of 400 rounds.
  - The writer took its lock and its mutex with `mkdir` alone. So two waiters could both hold the mutex, both break a dead lock and both make a new one. The hardening test's H-6a failed 3 times in the last 100 CI runs, and the follow-ups test's U-6a once.
  - The fix: the holder is the writer that made the directory and created its pid file in it with noclobber (the shell's own exclusive create), never overwritten.
  - Measured on Ubuntu 26.04 in Docker. Before: two writers overlapped within 112 trials, and the hardening file failed on its sixth run. After: no overlap in 400 trials of 2 writers or 12 trials of 16, and the hardening and follow-ups files passed every run (12 and 4).
- **The ship lock's mutex had the same flaw.** `lkin` took `<lock>.brk` with `mkdir` alone. Six shells racing it on Ubuntu 26.04 had two inside the mutex in 40 of 40 rounds, and two inside the ship lock in 2. Its holder is now the shell that also created the mutex's pid file with noclobber. A shell whose `mkdir` said yes but finds another's pid file there waits like any other waiter. After the fix, 0 rounds of 40 had two inside either. On macOS the same stress counts 0 before and after.
- **The tests' own detectors no longer use `mkdir`.** The final test's F-3 marked its occupant with a directory, so a runner could hide two holders. The follow-ups test's U-6f chose its first remover the same way. Both now create a file with noclobber.
- **Sigma's dev server: `stop()` resolved before the server was gone.** It resolved when the `/bin/sh -c` wrapper exited. A shell that cannot exec the command (`npm run dev`, and dash for some commands on the Linux runners) dies at the SIGTERM at once, while the server it started is still closing. So the caller found the port still listening: `tools/sigma/tests/web-server.test.mjs` failed 9 times in the last 100 CI runs. A shell that had already exited returned at once and left its server running.
  - `stop()` now signals the whole process group even once the shell has exited. It waits until the group has no member left, sends SIGKILL after the grace period, and is shared by every caller.
- **Docs**: `workflows/README.md` says how the journal's lock and the ship lock's mutex choose their holder.
- **Tests**: two new web-server tests reproduce both of Sigma's cases every time: a server behind a shell that cannot exec it, slow to close (the fixture's `FIXTURE_CLOSE_MS`), and one the shell left behind. That shell exits on a signal the test gives once the server answered, never on a timer a slow start could beat.

## 0.77.0 — Credentials in the run records: masked where the loop stores or publishes text, never where it runs, and counted

An agent that quotes a failing command can paste a live credential into its summary, its concerns or a finding. The loop stored that text as it was: in the journal, in `landed.jsonl` and `run.json`, in the ledger it pushes, in the PR bodies it writes. Design: `docs/specs/2026-12-06-secrets-in-run-records-design.md`.

- **Masked everywhere the loop stores or publishes text.** A credential becomes `«redacted»`:
  - in every string of a journal event's fields, objects included, before its clip, and in each `reason` and gating finding before its cut, so no piece of one survives a cut;
  - in `landed.jsonl`, `run.json` and the engine's return value (`result.json`);
  - in the ledger, each string before it is serialized;
  - in the draft PR's body, the halt comment, the note a failed push posts, the data the gate pastes into the PR description, the data the learning step is handed, and the delta entries a ship commits.
  - Learnings read from earlier ledgers are masked as they come in. A ledger or a PR that already holds one is never rewritten: rotate the key, then edit it.
- **Never masked where it runs.** A command, a script, the gate command, the config and an agent's instructions run exactly as written: the learning step's prompt handed back in the return value keeps its worktree command. A reference is not a value: `--token $NPM_TOKEN` and `<file` are kept, and so are words like `token: expired`.
- **What counts as a credential** is one marked block in the engine (`grimoire:credential-shapes`):
  - always: a URL's `user:password`, a JWT, a private key, a Slack webhook, the prefixed tokens of the common providers with a random run of 16 or more letters and digits (a branch like `pk_migrate-users-table-2` is kept);
  - when the value has 8 characters or more with a digit: an authorization header, a bearer token, a cookie's `name=value` pairs (never prose like "the cookie: sessions expire after 30 days"), and a `name=value`, `name: value`, `--flag value` or query parameter named for a token, secret, password, API key, auth or credential.
  - Measured on the 25,803 lines of this repository's docs, skills and tests: 2 false positives, both example credentials quoted in docs. None of 12 fake credentials leaked.
- **Counted, so the key gets rotated.** A credential is counted once per run, wherever it is written:
  - across a resumed run's sessions too: `run.json`'s checkpoint keeps a short key per masked value, its hash and length, never the value. A PR's public state marker carries none, so a run resumed from one on another machine counts afresh;
  - a `redacted` event says where (`settle.reason`, `pr.body`, `ledger.learnings.text`) and how many, never the value, all before `run.end`;
  - `run.end`, `run.json`'s summary, the ledger and the return value carry `redacted`, the run's total.
  - The logs page flags the run in its runs table and counts it in a tile and in `summary`. The manager lists a drained or halted run that masked one under Do, with its `masked` line (`3 credentials masked: settle reason of #12, …`) and the next step: rotate it. A run the owner closed, or one still running, is not listed for it.
- **Docs**: `workflows/README.md` (the journal's section), the logs and manager skills, and the WorkItem schema's `masked`. `README.md`, the logs skill and `workflows/README.md` now say the ledger is pushed to the remote on its own branch.
- **Tests**: `workflows/tests/run-records-redaction.test.mjs` builds its fake credentials at run time, from pieces. It drives each record the engine writes or publishes, and a gate command and a `$VAR` that must run as written. Its end-to-end scenario runs the journal writer, the ship scripts and the ledger script for real against a sandbox with a bare origin. Nothing they leave on disk, on any branch of the remote or on the PR holds a credential, and the logs page and the manager read the count back. With masking switched off, the same scenario leaks four of the five fakes to the remote and the PR. A scenario per review finding covers a key across the gating log's cut, the learning step's handed-back command, a resumed run, a cookie, a branch named like a token, and an event field that holds an object (a probe injected through the harness's new `source` option). Undoing any one fix fails its test. `scripts/render-logs.test.mjs` and `scripts/manager.test.mjs` cover the readers, a closed and a live masked run included.

## 0.76.0 — The small fixes the reviews kept: a dead slot's cause, whole characters, and clearer checks

- **A terminal slot that dies says why.** A repository's terminal slot that threw was booked `GATE_FAILED` with no gate, and its error was dropped. Its `terminal` event of `DIED` now carries `reason`: `the terminal slot failed: <what it threw>`, path-scrubbed and clipped like a settle's. Its `GATE_FAILED` settle and its `gate` event give the same cause, in place of "no gate result". A slot booked after its final wave (`bookLateSlot`) carries it too.
- **The journal never cuts a character in two.** `trim` and emit's `clip` cut by UTF-16 unit, so a cut could land inside an emoji and leave half of it: a lone surrogate, which the journal's UTF-8 turns into U+FFFD. A cut now drops the first half instead. The limits are unchanged. The FAST path's guard summary is cut the same way.
- **The logs page puts "(not applicable)" after the status.** A gate that did not apply read `api → SHIP_FAILED: <reason> (not applicable)`, as if the reason did not apply. It now reads `api → SHIP_FAILED (not applicable): <reason>`.
- **`prototype.mjs check` holds `stoppedBy` against how far a variant got.** When the build ends, a variant short of its slices names what stopped it. A variant that built every slice was not stopped by its cap, which is checked before each round: its `stoppedBy` is `null`, or `failed` when its smoke check then failed twice. Both wrong states were accepted before. The prototype skill says so.
- **`reel check` names a missing Chrome or FFmpeg in one line.** It looks for both before either fails, so one install round fixes both: `reel check: a tool is missing: no Chrome found: install Google Chrome, or set REEL_CHROME …; FFmpeg is not installed (no ffmpeg on PATH): install it, e.g. brew install ffmpeg`. It exits 1 and records nothing. A tool that is there but fails still reads `the check could not run`.
- **Docs**: the journal's section of `workflows/README.md` and the logs skill name the `DIED` cause.
- **Tests**: `workflows/tests/journal-causes.test.mjs` drives a slot that throws, and a reason and an event field cut inside an emoji. `scripts/render-logs.test.mjs`, `scripts/prototype.test.mjs` and `tools/reel/tests/check.test.mjs` cover the other three.

## 0.75.0 — The logs page shows why: a task's reason, a fix round's issues, and a failed gate's or sweep's cause

Since 0.65.0 the journal records why a task did not land and what each fix round was for, but the logs page printed neither. A repository's gate and terminal sweep recorded no cause at all.

- **The logs page prints the causes** (`scripts/render-logs.mjs`), in the timeline and in each task's drill-down:
  - a `settle` that did not land reads `api → BLOCKED: <reason>`;
  - a `fix` reads `quality r1 · sonnet · 2 finding(s) — <issue>; <issue>`, its issues joined as the page joins any list;
  - a failed `gate` or `terminal` event reads its `reason` after its status or verdict.
  - A landed settle, a green gate, a passing sweep and a fix with no `issues` read exactly as before.
- **`gate` and `terminal` gain `reason`** when the repository's slot failed. The engine builds it in `settleReason`, so it is clipped and path-scrubbed like a settle's:
  - a failed gate (`GATE_FAILED`): the failing step and what the gate said (`the gate step failed: 2 tests fail …`), or that the gate dispatch or the slot returned nothing;
  - a slot that could not ship (`SHIP_FAILED`): the reason it already reported in `ungatedReasons`;
  - a failed terminal sweep (`FAIL`): its gating findings, each after its file and line;
  - a sweep whose reviewers never answered (`UNAVAILABLE`): the lenses that returned nothing.
  - A green slot's events have none. A `terminal` event of `DIED` has none either: the error of a slot that threw is dropped before it is booked.
- **Docs**: the journal's section of `workflows/README.md` names the new field, and the logs skill points to it for "what did the terminal sweep say?".
- **Tests**: `scripts/render-logs.test.mjs` renders each cause on the page, and checks that the lines without one are unchanged. `workflows/tests/journal-causes.test.mjs` drives a failed gate command, a gate that returns nothing, a push that fails, a failed sweep, a sweep whose reviewers never answer, and a green slot.

## 0.74.0 — The reel engine: the minors its reviews kept

- **A stale clip is filmed again.** A flow's clip older than the run's last landing (`landed.jsonl`'s time) shows the app before the run's last change. `reel facts out` now counts it as not filmed (`stale: true` in the flows facts). Its row says "filmed before the run's last change", and its `reel: film:` command is printed again. The signal is the files' times: a run folder copied without them may ask for its films again.
- **`reel film ios` runs xcodebuild with `NSUnbufferedIO=YES`.** Into a pipe, xcodebuild's output could come in blocks, late. The test case's start was then timed late, and the clip lost the start of the flow.
- **A portrait clip takes the stage's full height.** A clip taller than it is wide, a phone's screen, has a slot of its own shape: 785 of the page's 1080 rows, from below the chapter's track to above the captions, with its label, heading and notes beside it. It was fitted into the 920 × 575 landscape slot before. The render reads each clip's size with ffprobe, a clip turned a quarter with its sides swapped.
- **A clip or a picture outside the storyboard's folder is refused** before anything runs: `…clip: ../x.mp4 lies outside the storyboard's folder`. It applies to a path written with `..`, an absolute path, and a link inside the folder that points out of it, the rule `film.walk` already follows.
- **FFmpeg's concat lists escape a quote in a path.** A render whose temporary folder's path holds a `'` failed when it joined its scenes.
- **`reel check` leaves no part file behind.** When writing `tools.json`, the stopped render's report or the stored reference fails, its `.part` file is removed.
- **A reference render prints no `reel: wrote` line on stdout.** The line went to stdout, before `reel check`'s verdict or a render's own line. It now goes to stderr with the render's progress.


## 0.73.0 — Video in, the pick gate and the factory skill

The dark factory runs end to end: two prototypes pitched in video in, the owner's pick recorded by one hook and enforced by another, then the build and video out. Spec `docs/specs/2026-12-05-dark-factory-videos-design.md` (D8, D9, D17, and D12's video in half), slice 7 of the plan (#171, under #164).

- **The pick gate** (`hooks/scripts/pick-gate.mjs`, `PreToolUse` on `Workflow`) refuses a build launched on a prototype's spec until the owner's pick names its variant.
  - A spec is prototype-born when it sits in `docs/prototypes/<id>/`, or carries the marker `<!-- grimoire:prototype <id> <a|b> -->`. Its variant is the marker's, else its name.
  - It needs `docs/prototypes/<id>/pick.json` with `prototype` equal to `<id>` and `pick` equal to the variant. Otherwise it exits 2 with one `grimoire pick gate:` line that names the missing pick.
  - Any other spec, and a launch with no `specPath`, passes at once.
  - It reads a pick only in `<root>/docs/prototypes/<id>`, the folder the guard protects. The guard's pick rule and both hooks take their roots from one function (`hooks/scripts/pick-roots.mjs`): `CLAUDE_PROJECT_DIR` when absolute, else the payload's `cwd`, and its repository's worktrees.
  - The id must be a folder name (letters, digits, `.`, `_`, `-`; never `.` or `..`). A spec whose id or folder fails is refused, and so is a marker that names another id than its folder. An `args.root` outside the project is ignored.
  - It fails closed: a variant, a folder or a pick it cannot read is refused, and so is a broken marker. Its wrapper refuses a launch that names a spec when `node` is missing or fails.
- **The pick record** (`hooks/scripts/pick-record.mjs`, `PostToolUse` on `AskUserQuestion`) writes `pick.json` from the owner's answer.
  - It acts on a question headed `Factory pick` whose text names `docs/prototypes/<id>`. Its wrapper answers every other question without starting `node`.
  - The answer is an offered label (`A`, `B`, `Neither`, in any case), or a typed answer that starts with one: `Neither: too slow`. Notes also come from the answer's annotations.
  - It writes `{ schema: 1, prototype, pick, notes, at, via: "AskUserQuestion" }` atomically, only in `<root>/docs/prototypes/<id>`: a folder named anywhere else records nothing. A factory pick it cannot read writes nothing and exits 2, so the session asks again.
  - Neither hook has a switch. Their five files, with `pick-roots.mjs`, join the harness manifest's `SURFACE`.
- **The guard refuses every tool's write to `docs/prototypes/*/pick.json`**, before it reads the config: `guard.enabled: false` and `GRIMOIRE_GUARD_ALLOW=1` leave the rule on.
  - Write, Edit, MultiEdit and NotebookEdit are refused, in every linked worktree and through a symlink.
  - So is a Bash write: a redirection, `tee`, `cp`, `mv`, `ln`, `install`, `rsync`, `sed -i`, `perl -i`, `dd of=`, `touch`, `truncate`, `curl -o` and `wget -O`. The shell tokenizer now keeps each output redirection's target for it.
  - Every Bash command is parsed, so a name split by quotes (`"pick".json`) is read whole. A path built at run time (`$X.json`, `pick.$(…)`, `p*.json`) is refused when its name could become `pick.json` and its folder is, or reads, `docs/prototypes/<id>` in the project. A literal name in a built folder passes: `docs/prototypes/$ID/a-design.md`.
  - The rule fails closed: its own error, on a call that mentions `prototypes` or `pick`, refuses the call, and `guard.sh` with no `node` refuses a call that mentions `docs/prototypes`.
  - Reads, `git add` and a copy elsewhere pass. An interpreter's own write, and a variable holding the whole folder, are not seen (`hooks/README.md`, Limits).
- **The hook payloads are provisional.** `hooks/scripts/fixtures/pick-*.json` follow Claude Code's documented hook input; D9's probe has not captured a real one yet.
- **`reel facts in --prototype <dir> [--sigma <hub>] [--root <dir>]`** makes video in's `facts.json`, `skeleton.json` and `cards.json` (`src/reel/facts-in.ts`), in `.grimoire/reels/<id>-in/`.
  - D8's nine chapters: the summary, the ask, what A and B share, A, B, side by side, the one-way doors, the bill, and your call.
  - Sourced decisions and recommendations each have their own mark and list. B's runner-ups have theirs too.
  - At most three one-way doors are shown as red decision scenes, the least sure first. The rest are on the review page.
  - The bill is the median output tokens and minutes per finished task of this machine's run journals, times each variant's slices. The journals are the workspace's own, and each loop launch Claude Code recorded. The spec's risks, non-goals and slices come with it.
  - With `--sigma`, each variant's screens come from its own worktree: `sigma states --since <base>` and the board its capture left there. Nothing is captured, and the states both variants reach are set side by side, still and in motion.
  - The base reaches `sigma states` only as Sigma's recap reads it (`sigmaBaseOf`): a base that starts with `-` or holds a space is named, and never passed.
  - No B, a stopped or failed variant, no journal and no hub are each said. A folder with no decision log exits 2.
- **The `factory` skill** (`skills/factory/SKILL.md`) chains the steps (D17). It runs the prototype skill, then Sigma's capture in each worktree, then video in with its narrator (`skills/factory/narrate.md`).
  - It asks the pick with `AskUserQuestion` in the form the hook reads, and never writes `pick.json` itself.
  - On A or B it runs `to-plan`, `to-issues` and `orchestrate`, and executes with no second question unless the preview's estimate is over 1.5 times video in's.
  - On neither, the notes go back to the prototype skill, in a new folder `<id>-2`.
  - Then video out, and the review page, where each note is routed by its size.
- **Orchestrate** counts the factory's launch after a recorded pick as the clear yes to execute.
- **Both narrator briefs** (`skills/factory/narrate.md`, `skills/orchestrate/narrate.md`) now say that a scene's words speak of its own rows only. In the demo, a chapter spread over two scenes got the first scene's story on the second.
- **The review page** gives video in's groups and kinds their tones: a recommendation amber, a runner-up violet.
  - A card's click now seeks 0.8 s past its scene's start, past the fade-in from black, so the paused video shows the scene and a note is saved inside it.
- **Docs:** the architecture diagram gains the `pick-gate` component and its two lines (A2, A6, A7, A8). The README and the site map list the factory skill.
- **Tests:** `hooks/scripts/pick-gate.test.mjs` (both hooks through their wrappers, with and without `node`, folders outside the project, a linked worktree, ids that climb out, a cwd in another repository, and the guard refusing a write wherever the gate trusts a pick), the guard's pick-file cases (on, off, with the override set, names built at run time, an injected fault, no `node`), and `tools/reel/tests/facts-in.test.mjs` (fixture prototypes, a fake `sigma` in each worktree, a base read as an option).

## 0.72.0 — Motion: a native iOS flow filmed on the simulator, a web flow walked, both in video out

Video out's "See it run" now films the user flows a run reaches. Spec `docs/specs/2026-12-05-dark-factory-videos-design.md` (D13), slice 9 of the plan (#173, under #164).

- **`reel film ios --project <path> --scheme <name> --test <flow test> --device <name> --out <clip.mp4>`** films a native iOS flow while its UI test replays it (`src/reel/film.ts`). Filming again replays the test and costs no tokens.
  1. The simulator is found by its name, its UDID, or `booted`. One that is shut down is booted first, as `xcodebuild` would boot it.
  2. `xcrun simctl io <udid> recordVideo --codec=h264` starts. The film waits for the recorder's own "Recording started", printed once its first frame is processed: `REEL_FILM_START_TIMEOUT` seconds at most, 60 by default.
  3. `xcodebuild test -only-testing:<flow test>` replays the flow on that simulator, with parallel testing off so no clone of it runs the test instead. `REEL_FILM_TIMEOUT` caps it, 30 minutes by default.
  4. SIGINT stops the recording, and the film waits until `simctl` exits: the movie is then finalized.
  5. FFmpeg trims the movie to the test case's span, from its "started" line to its "passed" line, in H.264 at `-threads 4`. The clip is written under a temporary name, then renamed.
  - **A failed test** stops the recording too, keeps no clip, and names the failure: the `error:` lines and the failed test cases.
  - **A recorder that never starts** times out, named, and the test never runs.
  - **Nothing is left behind:** every child runs in its own process group and is held, so SIGINT or SIGTERM kills them all and removes the work folder and the partial clip. The film first waits on `REEL_WAIT_LOCKS`, as a render does. A group stays held after its leader exits, while a helper it left still runs, so the helper is killed too. This holds for Chrome's group as well.
  - Exit 0 when the clip is stored, 1 when the film failed, 2 on a bad call.
- **A web flow is a walk:** slice 1's `reel walk`, with one walk file per filmed flow.
- **`reel facts out` chooses the flows to film** (`src/reel/flows.ts`). A flow is one user flows map, `docs/architecture/<name>.flows.json`.
  - The run reaches a flow when a file it changed (`landed.jsonl`) is a source of one of its states or steps, a state's screen file, or a path of a state's feature. These are the states and steps `graph.mjs flows touched` names, through the same library, loaded from beside the engine.
  - A screen named by its route is tied to its file by the code graph's index only, read as it is and never refreshed. Without the index, the facts say how many such screens went unmatched.
  - **How a map is filmed** is its new optional `film` field, documented in the format's header (`tools/graph/lib/flows.mjs`) and in the `user-flows` skill. The graph's check ignores it.
    - `{ "test": "<target>/<class>/<method>", "project": "<path>.xcodeproj", "scheme": "<name>", "device"?: "<simulator>" }` for a native iOS app. Without `device`, `REEL_DEVICE` names the simulator, else the booted one.
    - `{ "walk": "<file>.walk.json" }` for a web app, from the map's folder, checked as a walk.
    - Both paths stay inside the project. One outside it, or a link out of it, is a refused `film` field.
  - Each reached flow with a film has its clip at `<reel folder>/clips/<id>.mp4`. `facts.json`'s new `flows` holds the command that films it, and facts out prints it as a `reel: film:` line.
  - **A clip on disk is a clip scene** in "See it run", spoken by the designer. A flow not filmed yet is a row until its clip exists.
  - **A flow with neither a test nor a walk is a row,** and `missing` names the missing UI test. A refused `film` field, a map that does not validate, and an index the routes needed are named there too.
  - No map, no landed files, or no flow reached: "See it run" says which.
- **The orchestrate skill** films between the facts and the narrator: it runs each `reel film:` command, then the facts again.
  - With slice 5's `--sigma`, each run of the facts recaptures. So the skill gives `--sigma` to the last run only, the one whose facts go to the narrator.
- **The to-plan skill,** for a native iOS repository: a UI-test task for each filmed flow that has none. The task writes an XCUITest that replays the flow and names it in the map's `film` field.
- **Tests:**
  - `tools/reel/tests/film.test.mjs`: a fake `xcrun` and a fake `xcodebuild` on `PATH`, each writing what it did to a journal. The recording starts before the test and stops after it, and the clip is trimmed and stored. A failed test keeps no clip. A recorder that never starts times out. A shut-down simulator is booted, and a missing one is named. SIGTERM mid-test leaves nothing behind.
  - `tools/reel/tests/flows.test.mjs`: a fixture project of seven maps (`fixtures/flows`). The flows are chosen right: reached by a source, a step's code or a screen's file, or not reached; with a test, a walk, neither, or a refused `film` field, including a path outside the project. A clip on disk becomes a clip scene.
  - `tools/reel/tests/held.test.mjs`: a process group that outlives its leader is still killed, by `killNow` and by `stopAll`.

## 0.71.0 — Video out shows what changed on screen: each changed state before and after, from Sigma

Slice 5 of the dark factory's videos (#169, under #164). Spec `docs/specs/2026-12-05-dark-factory-videos-design.md` (D12, video out's half), slice 5 of the plan. It reaches R13.

- **`reel facts out --sigma <hub>`** fills "What changed on screen" from Sigma (`src/reel/sigma-screens.ts`). Sigma runs through its CLI, and its files are read. For each app of the hub's `sigma` block:
  - **its checkout is the run's:** on the run branch `landed.jsonl` names for its repository (each landed record now keeps its `runBranch`), with no uncommitted change to a tracked file;
  - **the base is the recap's,** as `change-review.mjs recap --base <baseBranch>` recorded it (a ref, or the commit of `<ref> @ <sha>`). The run folder itself records none;
  - **`sigma states --since <base>`** says which captured states the run's changes reach. With none, the chapter says so, and names a changed file that may still change what renders;
  - **then the recapture:** the engine waits on the machine (`REEL_WAIT_LOCKS`), takes Sigma's gate lock as Sigma's own gate does, and runs `sigma recapture --since <base>`. The lock is `/tmp/grimoire-sigma-gate.lock`, or `SIGMA_GATE_LOCK_DIR`. It waits behind a live holder for `REEL_WAIT_TIMEOUT` minutes at most, and breaks a dead holder's lock. A gate never starts mid-recapture;
  - **its record,** `<capture>/recaptures/latest.json`, must be this recapture's (its `since` and its time). An earlier record is never read as this one.
  - **a signal stops it cleanly.** Each Sigma call leads its own process group, held with the gate lock while this process owns it. A SIGINT or SIGTERM kills the group, the capture under it included, removes the lock, and exits 130 or 143. No recapture runs on outside the lock.
  - **an app named like an option** (a name starting with `-`) never reaches Sigma's command line: the chapter names it as a bad config value.
- **A new scene kind, `stills`:** two pictures side by side, each under its label, carried in the page as `data:` URLs, so a page still loads nothing. An empty side is a dashed frame. A picture taller than three times its width is a full-length page: it pans from its top to its bottom over the scene. A picture over 16 MB is never carried: its side is a dashed frame that says so.
- **The chapter:** each changed state is a `stills` scene, before and after, at most six of them. A state with no earlier picture is a new state only when the board held no such state before the recapture. Otherwise it says "no earlier picture", with its last capture's status. A React Native story with motion adds its clip, from `<capture>/clips/<hash>.mp4`, right after its state. The rest are rows: a failed capture with its cause from the manifest, the states captured again and unchanged, and every why.
- **The pictures and clips are copied beside the reel,** under `screens/`, so the storyboard names them by relative path. Each changed item keeps its shot in `facts.json` (`screen`: the app, platform, state, files, whether it is new, and its scene). A picture over 16 MB is refused there, with its size, so a render never sees it. A copy that fails (a full disk, a permission) is named in the chapter, and facts out still writes.
- **When Sigma has nothing, the chapter says why,** and nothing is guessed: no hub given, no `sigma` block, an app of kind `none`, a checkout off the run branch, a run that landed nothing in that repository, no base recorded, a board not built, a busy machine, a gate lock still held, a failed recapture.
- **The reference reel** (`tools/reel/reference.json`) gains a `stills` scene. `reel check` makes its two pictures from FFmpeg's test patterns: a phone screen, and a full-length page that pans. The engine's hash changes, so the next check stores the reference again.
- **`skills/sigma/SKILL.md`:** one line on the motion clips a React Native story records (the spec's docs-drift item).
- **`skills/orchestrate/SKILL.md`:** video out's first step runs after the recap, which records the base, and passes `--sigma <workspace>` when the workspace's config has a `sigma` block.
- **Tests:** `tools/reel/tests/sigma-screens.test.mjs` runs `reel facts out --sigma` with a fake `sigma` (`REEL_SIGMA`) on a fixture capture (`tools/reel/tests/fixtures/sigma/capture`: `latest.json`, small PNGs, one clip). It checks the scenes, the copied files, the gate lock held through the recapture only, and each why. A signal mid-recapture kills the fake and its child, removes the lock, and exits 130 or 143. A picture over 16 MB, an unreadable one, a state with no earlier picture and an app named like an option are named. `scenes.test.mjs` covers the `stills` template: both pictures in the page, the empty side, the pan, and a picture over 16 MB left out. The every-kind storyboard and the reference reel hold a `stills` scene, and `check.test.mjs` asserts the reference holds every scene kind once.
- **A live recapture needs** the hub's board built, and for a web app Sigma's Chromium, which Sigma asks for itself.

## 0.70.0 — The review page: watch a reel by chapter, and leave notes beside it

`reel serve` serves the reels on this machine as a local page. The owner watches each video by chapter, with its cards under each chapter, leaves notes, and keeps or removes each item added without a plan line. Spec `docs/specs/2026-12-05-dark-factory-videos-design.md` (D15), slice 4 of the plan (#168, under #164).

- **`reel serve [--root <dir>] [--port <n>]`** (`src/reel/serve.ts`) serves `<root>/.grimoire/reels` on 127.0.0.1, at any free port by default. It prints the page's address and serves until Ctrl-C, once the writes under way are on disk.
  - **The list,** at `/`: every reel folder, the newest first, with its title, length, chapters, cards and notes.
  - **A reel's page,** at `/reel/<id>`: the video, a strip of its chapters with the one playing marked, and a switch that pauses at the end of each chapter. Under each chapter, its cards from `cards.json`. A click on a card seeks to its moment: its scene's start in the render report (`<mp4>.report.json`), else its chapter's start for a card shown on the page only. It does not play, so a paused video stays on that moment and a note is saved at it; a chapter's button seeks and plays. The card also becomes what the next note is about.
  - **Notes,** typed in the note box, with the video's moment, and the card or chapter they are about.
  - **Keep or remove,** on each item added without a plan line (the `added` cards that name an item, not a gap). Pressing the chosen one again takes it back.
  - **The MP4** is served with HTTP Range (206), so the video seeks. A request cut short, by a seek or a closed tab, closes its file. A reel's folder serves its MP4s, images and JSON only.
  - A reel id in the address that does not decode is shown as an error: the page never stays on "Loading…".
- **`notes.json`,** beside the reel: `{ schema: 1, reel, notes: [{ id, at, text, moment, chapter, card, about }], choices: { <card id>: { choice, at, kind, task, text } } }`.
  - **One writer:** writes run one after the other in the process. Each reads `notes.json` afresh, writes `notes.json.<pid>.<random>.part`, then renames it over. Two notes sent at once both land.
  - **The `.part` file** is created only where no file is (`O_EXCL`, `O_NOFOLLOW`), in a reel folder that is still a folder. A link planted at its name is never followed: the write is refused (409) and the link left as it was.
  - A `notes.json` that does not parse, whose `notes` is no list or whose `choices` is no object, is never written over: the write is refused (409) and the page says so. Any other key in it, and any entry of `notes` that is not a note, is kept.
  - **2000 notes** at most per reel: the next one is refused (409), and `notes.json` is left as it is.
  - **A write** is `application/json` exactly, with or without parameters (415 otherwise). One over 64 KB is answered 413, with `Connection: close`: its body is read to its end first, so the answer reaches the browser.
  - A note's routing by its size (D15) is a later step: this page only records it.
- **Who may ask:**
  - It listens on 127.0.0.1 only.
  - A request whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>` is refused, which stops DNS rebinding.
  - A write must carry the server's own `Origin` and a JSON body, and any request from another origin is refused. No CORS header is ever sent, and every answer says `Cross-Origin-Resource-Policy: same-origin`.
- **What it reaches:** the reels folder only. Each path segment is decoded alone. A `.` or `..` segment, or one holding a slash or a backslash once decoded, is refused, and so is a file whose real path leaves the folder through a symlink. A reel's `cards.json`, report or `notes.json` that is a symlink out of it is never read, nor written through.
- **The page,** `tools/reel/site/` (`index.html`, `review.css`, `review.js`), is static files, committed as they are. It loads nothing from the network: its own files only, in the system font stack, under a content security policy that admits nothing else. Every text from a run is escaped.
- **The architecture diagram** draws the engine reading the prototypes and saving the notes (reel → knowledge), and its note names the review page.
- **Tests,** `tools/reel/tests/serve.test.mjs`: the list, a reel's page with its chapters and cards (the API and the page's own markup), a note saved, keep or remove, a non-local `Host`, a foreign `Origin`, paths that leave the folder, two and eight notes at once, HTTP Range, and a page that loads nothing.
  - Then, from the review: a link planted at the `.part` name, requests for the MP4 cut short (the server's descriptors on it counted back to none), unknown entries of `notes`, the 2000-note cap, a body too big or not `application/json`, a card click that does not play, and a reel id that does not decode.


## 0.69.0 — Pinned tools: a Chrome, FFmpeg, Node or Kokoro update never quietly changes a video

The last slice of the dark factory's videos (#174, under #164). Spec `docs/specs/2026-12-05-dark-factory-videos-design.md` (D16), slice 10 of the plan. Chrome updates itself, so an update cannot be stopped: the check detects it instead.

- **`reel check`** records the versions of the tools a render runs, in `<user cache>/grimoire/reel/tools.json`:
  - Chrome's, as it prints it, for the Chrome a render finds (`REEL_CHROME`, the system's, or Sigma's Chromium);
  - FFmpeg's, from `ffmpeg -version`;
  - Node's, the one running the engine;
  - Kokoro's, from grimoire-voice's `installed.json` (none when it is not installed).
- **The reference reel,** `tools/reel/reference.json`: every scene kind once, silent, 640 × 360 at 10 fps. Its two clips are FFmpeg's test patterns, made at each check. It renders in about 15 s on the owner's Mac.
- **The first check stores it,** as `reference.mp4` beside `tools.json`.
- **When a version changes,** the reference renders again. Each scene's frames are compared with the stored ones through FFmpeg's `ssim` filter, and the summary line's `All` value is the scene's mean SSIM.
  - At 0.98 or above for every scene, the new versions are recorded, and the new frames become the reference.
  - Below, the check fails. It names the tools that changed and the scenes that differ, with their SSIM. A scene whose length or kind changed differs too.
  - On a failure nothing is recorded. The new frames are kept as `reference.failed.mp4`, to watch beside the reference. The fix is a grimoire change.
- **Grimoire's own engine is pinned too,** by a hash of `tools/reel/reel.mjs` and `reference.json`. When it changes and the tools did not, the reference is rendered and stored again: the tools are those last checked. When both changed, a failed verdict says a difference may be the engine's own.
- **`reel render` runs the same check first,** once its wait on `REEL_WAIT_LOCKS` is over. Reading the four versions takes a fraction of a second, and the reference renders only when something changed.
  - A failed check stops the render, and no MP4 is written.
  - `<out.mp4>.report.json` then says `written: false`, and names the tools and the scenes in `check.changed` and `check.differ`.
- **Exit codes:** `reel check` exits 0 when the tools are unchanged, stored or passed, and 1 when the check failed or could not run (no Chrome, no FFmpeg).
- **Lifting a failure without a fix is the owner's call:** removing `tools.json` makes the next check store the reference again.
- **A limit:** the reference is silent. A Kokoro update is recorded and renders the reference again, but the voices themselves are not compared.
- **Tests:**
  - `tools/reel/tests/check.test.mjs`: fake binaries on `PATH` print the versions, FFmpeg's SSIM line is parsed, and the check's course runs on a stand-in render.
  - `tools/reel/tests/check-render.test.mjs` (`SERIAL`): real renders through the CLI. A fake FFmpeg on `PATH` prints another version and runs the real one. A stored reference whose frames differ stops `reel render`.
  - The test environment records the machine's tools as checked, so the other render tests render no reference.

## 0.68.0 — The videos can wear the company's look, and setup asks for the design source

The dark factory's videos can now wear an app's own look, read from Sigma's catalog of its design system. Setup asks three new questions: the design source, the look, and whether past conversations count. Spec `docs/specs/2026-12-05-dark-factory-videos-design.md` (D3, D5, D12, D14), slice 8 of the plan.

- **`reel look --catalog <catalog.json> [--root <repo>] [--name <name>] [--out <look.json>]`** maps an app's design system onto the scene tokens (`src/reel/look.ts`). The templates never change; only their tokens do. From the catalog's token inventory:
  - the background: the most used opaque background colour, so a translucent scrim is passed over;
  - the panel: the next opaque background, not saturated, that the ink reads on;
  - the ink: the most used text colour, the background's own colour left out (white text on a light app's buttons is never its ink);
  - the muted ink: the next text colour, not saturated, that reads on the background;
  - the rule: the most used border colour;
  - the accent: the most used saturated tint or background colour (chroma 30 or more);
  - the four tones: the palette's colour nearest each one's hue, within 30°;
  - the on-colours: what a pill's text or a mark is drawn in, one for each tone, the accent and the muted ink. Each is the app's text colour that reads best on its fill (the background, the ink, or white on its buttons), else pure black or white, named as a fallback. One of those two reads at 4.58:1 or more on any colour. A light amber beside a dark violet therefore gets dark text on the one and light text on the other;
  - the faces: the most used text style's font file for the body, and the most used bold style's for the headings.
- **The contrast floor.** Every text pair holds 4.5:1: the ink on the background and on the panel, the muted ink on the background, and each on-colour on its fill. When the ink fails it on the background, the background, the ink and the surfaces read against them fall back to grimoire's, and the accent and tones stay the app's. A pair that still ended under the floor would be named as a fallback. The contrasts also show the accent and each tone on the background, with no floor (D14).
- **The templates** draw each pill and each mark in the on-colour of its own tone (`--on-red`, `--on-slate`, `--on-amber`, `--on-green`, `--on-violet`, `--on-mute`). Grimoire's own look draws its background on every tone. Its title tab is therefore dark on the coral now (5.8:1) instead of white (3.1:1).
- **The faces** come from the repository's own font files (TrueType, OpenType, WOFF or WOFF2), checked by their first bytes, kept inside the repository and 8 MB at most. A render checks each face again from the look's root and the face's file: the path written in `look.json` is never trusted, and a face that fails is never embedded. Each file covers a range of weights, so the browser never thickens a face itself. A render embeds them in each page as `data:` URLs, so a page still loads nothing from the network. A missing face falls back to the system font stack.
- **Every fallback is named**, with what took its place and why: in `look.json`, on the command line, and in the render's report.
- **`reel render <reel.json> <out.mp4> --look <look.json>`** renders in the look. The report adds the look file, each face with whether Chrome loaded it, and the contrasts. A face Chrome refuses is named as a fallback. A look file that is not one is refused before the render waits or starts anything.
- **Config:** `videos` in `grimoire.config.example.json`, documented in `workflows/README.md`. `look` is `"grimoire"` (the default) or an app's name from the `sigma` block. `personas` changes the five default voices by `id`.
- **`skills/setup/SKILL.md`** asks three questions, inside the one diff:
  - the design source, offered like a tracker: Sigma, the board built from the code, or Figma through its official MCP server, recorded as `toolHints.design`;
  - the look, asked only once Sigma has built a board, recorded as `videos.look`;
  - whether the prototype skill may read past conversations, recorded as `prototype.conversations`. It is off by default. Only this project's own session folders count, matched exactly: its own and its worktrees'.
  - Two new evals cover them.
- **Tests:** `tools/reel/tests/look.test.mjs` maps five fixture catalogs (a dark app, a light app, an app with no saturated colour, an app whose ink fails the floor, an app with a missing face) to their tokens, faces and fallbacks, and covers `reel look`'s command line and a look file a render refuses. It also covers a light tone beside a dark one, every text pair at the floor, a face over 8 MB, and a look file's faces checked again. `tools/reel/tests/look-render.test.mjs` (`SERIAL`) renders in a look with a real font copied from the machine at run time, reads the app's background back from a frame, and names the face Chrome refused.

## 0.67.0 — Video out: a finished run told as a video, from its files

`reel facts out` reads a finished run's folder and writes the facts, the storyboard's skeleton and the review page's cards. A narrator writes the words only, `reel narrated` checks it changed nothing else, and `reel render` makes the MP4. Spec `docs/specs/2026-12-05-dark-factory-videos-design.md` (D2, D10, D11's times, D18), slice 3 of the plan.

- **`reel facts out --run <run dir> [--recap <recap.json>] [--root <dir>]`** writes `facts.json`, `skeleton.json` and `cards.json` to `<root>/.grimoire/reels/<runId>-out/`. It reads `run.json`, the journal's events, `landed.jsonl`, `preview.json`, `result.json`, the recap (`.grimoire/changes/<runId>/recap.json` by default) and the transcripts.
- **The classification is a script's,** one pure function, by D10's rules: what went well, what went wrong, what was hard, what was added without a plan line, the changes to the plan, quality, and the bill. Each item keeps its cause and the file it came from, with the event's sequence number.
  - A run under the preview's estimate went well only when it ended without a halt: a halted run being quick is no success.
  - A task's files are counted as declared or changed: `landed.jsonl` holds both in one list, and a declared file may be untouched.
- **What the folder lacks is said, never guessed.** A run older than 0.65.0 shows each failure without its cause and says why. A run with no `result.json` falls back to `run.json`'s summary and the events. No preview, no recap or no transcripts each name what is then unknown. A cost script that throws while it reads the transcripts is such a gap too, never a failed call.
- **The skeleton** holds video out's ten chapters in D10's order, every row, mark, number and tone filled from the facts, and every word empty. A scene shows at most four rows and a group at most eight items, the rest on the review page. A long run's items go by slice, the run's own (a halt, a replan) first. `cards.json` holds every item under its chapter, with the scene that shows it.
  - **Your call** lists what waits for the owner by what it needs: the decisions first (decide, resume, keep or remove, acknowledge), then the pull requests, then the advisory notes and the recap. More than two pull requests of one kind share one row. Past six rows, the scene shows five and how many more calls are on the review page: none is cut without a word.
  - A row's first word is capitalised only when it is one of the engine's own: a cause, a tool's name or a path stays as written.
- **`reel narrated <skeleton> <reel>`** refuses any change outside the words (`say`, `heading`, `sub`, `label`, `points`): an edited number, a dropped or added scene or chapter, a new order. Each refusal names its path. A word left empty is refused too.
- **The narrator's brief,** `skills/orchestrate/narrate.md`: words only, in the five personas' voices, in English, each number taken from the scene or the facts. It runs `reel narrated` before it returns.
- **Each task's start and end** come from the transcripts: `scripts/economy/transcript.mjs` keeps a transcript's last time beside its first, and `runBill` gives each dispatch both. A task runs from its implementer's first message to its last fix's last one. The run's wall-clock is each session's span, else the journal's.
- **The orchestrate skill** makes video out after the recap, unasked for a factory run (its spec carries the prototype marker) and on request otherwise: facts, the narrator, `reel narrated`, then the render in the background. A refusal, or a `reel.json` missing or not JSON, sends the narrator again once; a second one stops video out and says why.
- **The architecture diagram** draws the skills running the engine and the engine reading the run journal.


## 0.66.0 — The prototype skill: two throwaway prototypes, A and B, from a self-roast that asks nothing

`/grimoire:prototype <intent>` answers a design's questions from what the project already knows, then builds two prototypes for the owner to pick from. Run alone, it stops at A, B and the decision log. Spec `docs/specs/2026-12-05-dark-factory-videos-design.md` (D5, D6, D7), slice 6 of the plan.

- **The self-roast.** It runs the roast's ladder with the owner's rung replaced: the docs and the memory, then the code and its history, then past decisions, then past conversations when they are on, else a recommendation. It asks the owner nothing.
- **The decision log,** `docs/prototypes/<id>/decisions.json`. Every answer names its source (`doc`, `code`, `decision`, `memory`, `note`, `conversation`) with a `path:line`, a session and its date, or a note and its date. A recommendation carries a confidence and the places checked and found silent. `skills/prototype/decisions.schema.json` describes it and `prototype.json`.
- **`scripts/prototype.mjs`:**
  - `check <dir>` refuses an answer with no source, a recommendation with no confidence, checked list or runner-up, a variant spec without its marker (`<!-- grimoire:prototype <id> <variant> -->`), a B spec where there is no B, and a `prototype.json` that disagrees with the log.
  - `variants <dir>` picks the one to three recommendations where B takes the runner-up: the least sure first, one-way doors first among equals. With no recommendation, there is no B.
- **The two builds.** A takes every recommendation, and B the runner-up where `variants` says. The repository's owning team agent builds each one slice by slice, on `proto/<id>-a` and `proto/<id>-b` in its own worktree, both at once. The brief is `skills/prototype/build.md`: fake data, stand-ins for outside services, a smoke check, and no tracker issues. The branches are never merged or pushed.
- **The cap.** Each variant stops starting slices once it reaches `prototype.maxMinutes` (60) or `prototype.maxOutputTokens` (500000), summed from its dispatch results' usage, and `prototype.json` records how far it got.
- **Past conversations** are a source only when `prototype.conversations` is on (off by default): a read-only `codebase-scout` searches this project's own sessions under `~/.claude/projects/`, and each answer cites the session and its date.
- **Config:** `grimoire.config.example.json` gains `prototype`, documented in `workflows/README.md`. The README and the public map list the skill.

## 0.65.0 — the journal records why a task did not land, and what each fix round was for

A run's journal said that a task failed and that a fix round ran, never why. A report made from the journal after the run had no cause to show. This is the journal's half of decision D11 in the dark factory's design (`docs/specs/2026-12-05-dark-factory-videos-design.md`), slice 2 of its plan.

- **`settle` gains `reason`** when its status is not a landed one. It is the text the engine holds when it settles, in one line of at most 300 characters, with paths made relative to the checkout:
  - a task its implementer could not do (`BLOCKED`, `NEEDS_CONTEXT`): its concerns, its question, else its summary;
  - a review or a precheck that failed it (`SPEC_FAILED`, `QUALITY_FAILED`, `PRECHECK_FAILED`): the findings that gated it, each after its file and line. The review keeps them as `gating`, verified, so a finding the verifier overturned is never named;
  - a review stage that ended otherwise, on a fix the implementer could not make or a guard that refused the fix: the stage's summary;
  - a harness failure: what the integrate step said (`MERGE_CONFLICT`, `FENCED`), the error (`ERROR`), an agent that returned nothing (`DIED`), or the lens that never answered (`REVIEWERS_UNAVAILABLE`).
  - A landed task's `settle` has none, even one that landed with concerns.
- **`fix` gains `issues`**: the gating findings' issue texts, at most five, each clipped to 160 characters. `findings` still counts them all.
- **Both fit `emit`'s clip** of 300 characters a string, so the journal holds them as they were built.
- **No time field.** The engine has no clock. Each task's times come from the transcripts, in slice 3.
- **The readers read the new journal as before.** `scripts/live.mjs` still prints neither field. `scripts/render-logs.mjs` keeps both in the page's data, where the search finds them, but its timeline does not print them yet. `scripts/policy-counterfactual.mjs` reads the statuses and the fix rounds as before. Each one's test now runs on a journal with the new fields.
- **Docs**: the journal's section of `workflows/README.md` names both fields, and the logs skill answers "why did it fail?" from the last `settle`.
- **Tests**: `workflows/tests/journal-causes.test.mjs` drives the engine with stubbed agents and reads each journal flush's events. It covers a blocked task, a failing review gate with seven findings and the fix round it bought, a failing precheck, an agent that returned nothing, reviewers that never answered, and landed tasks.

## 0.64.0 — reel: grimoire's own video engine renders a storyboard

The first slice of the dark factory's videos (#165, under #164): a pitch video before a build, and a report video after it. Spec `docs/specs/2026-12-05-dark-factory-videos-design.md` (D1, D3, D4), plan `docs/plans/2026-12-05-dark-factory-videos-plan.md`. The engine is the spike's, copied in from the main checkout's prototype, never imported.

- **`reel render <reel.json> <out.mp4>`** (`tools/reel/reel.mjs`, built from `src/reel/`, a `node` target that imports Node's built-ins only). No model runs and no npm package is used. The steps:
  - the storyboard is checked, and a field that breaks the schema is refused with its path (`chapters[1].scenes[0].points[2]: must be a non-empty string`);
  - the voices are made, then each scene's length: as long as its line or its clip, never less than its hold;
  - each scene becomes a page from the templates, and Chrome captures only the frames inside an animation, while a hold repeats one frame;
  - FFmpeg writes one segment per scene, places the recorded clips, lays the voices and writes the chapters.
  - Any 16:9 size renders the same 1920 × 1080 page, scaled.
- **`reel walk <walk.json> <out.mp4>`:** a page scrolled step by step, recorded as a clip.
- **No network.** The spike's fonts link is gone. Grimoire's look uses the system font stack, as the graph page does, and its colours and faces are CSS variables, so a project's look changes the tokens and never the templates.
  - A render's browser blocks the network for every target before anything leaves the machine. Each page, iframe and worker is attached before it runs, and its requests to the network are paused, then failed. Chrome's flags back this up: no host name resolves, and every connection, loopback's too, goes to a closed proxy.
  - A scene that tries the network stops the render with the scene's path and the URL.
  - `--allow-file-access-from-files` is gone: no scene needs it. A walk keeps the network, since it may film a site served on the machine.
- **Chrome** is looked up in `REEL_CHROME`, then the system paths, then Sigma's Chromium under `<user cache>/grimoire/sigma-browsers` (or `GRIMOIRE_SIGMA_BROWSERS`). It is never downloaded.
- **Voices.**
  - They come from grimoire-voice's one Kokoro script, `kokoro-say.py --batch`, run with the voice environment's Python and the clean variables grimoire-voice sets.
  - Each line is cached in `<user cache>/grimoire/reel/voices` by a hash of the model (from Kokoro's `installed.json`), its voice, speed, sentence gap and text. Rendering again makes only what is missing, and another model or gap never serves an old wav.
  - The batch has a deadline: 30 s a line, 2 minutes at least. Past it, the child is killed and its lines render silent, with the reason in the report.
  - The five personas are the engine's defaults: Ava `af_heart`, Iris `bf_emma`, Marc `am_michael`, Leo `am_fenrir` and Nora `af_bella`. A storyboard's own `personas` replace one by its id, or add one.
  - A line with no voice (no Kokoro, or a line Kokoro fails on) renders silent, with its caption timed at a reading pace.
- **The render report,** `<out.mp4>.report.json`, names the silent lines with their reason, every fallback, the tools' versions (Node, Chrome, FFmpeg, Kokoro), the chapters and each scene's start and length.
- **The output** is written under a temporary name and renamed at the end. Each render has its own work folder (`REEL_KEEP_WORK=1` keeps it).
- **The shared machine.** A render or a walk first waits while a lock file named in `REEL_WAIT_LOCKS` (a colon-separated list from the owner's environment) exists, for `REEL_WAIT_TIMEOUT` minutes at most (60 by default). Then it fails, naming the lock and how long it waited. FFmpeg runs with `-threads 4`, and Kokoro with 4 threads.
- **Nothing hangs, nothing is left behind.**
  - Each call to Chrome has a deadline (30 s, twice that for a capture). A socket that closes or a Chrome that exits fails every call waiting, at once, so the render fails with the method's name and cleans up.
  - SIGINT or SIGTERM kills Chrome with its helpers (its own process group), FFmpeg and Python, removes the work folder, Chrome's profile and the partial MP4, then exits 130 or 143.
- **grimoire-voice 0.2.0: `kokoro-say.py --batch JOBS.json`.** Each job is `{ text, voice, speed, gap, out }`. It writes one wav per job, its sentences `gap` seconds apart (0.22 when the job gives none), and `<out>.json` with each sentence's start and end, both under a temporary name. It skips a job whose two files exist, prints one JSON line per job (or that line's error, while the others go on), and runs at 4 threads. Its playback and queue modes are unchanged.
- **Tests,** `tools/reel/tests`, against the built file, with a fake voice environment: a stand-in Python that writes silent wavs and their timings.
  - The render tests and the real Kokoro test run alone, in `scripts/run-tests.mjs`'s `SERIAL`. Each skips where its tools are missing. The render tests use Chrome and FFmpeg:
    - the full render: its duration, the chapters `ffprobe` reads back, a silent line named;
    - a page, its iframe, its worker and a WebSocket reaching nothing on a local server that counts its connections;
    - a Chrome killed mid-render, and a SIGTERM, leaving no process, folder or partial MP4.
  - The runner now lists the hook tests by pattern (`hooks/scripts/*.test.mjs`).
  - **`npm run reel:verify`** (`scripts/reel-verify.mjs`, modelled on `sigma:verify`) runs them with `REEL_VERIFY=1`, so nothing may skip. On a clean tree, it stamps `tools/reel/.verify-green`.
- **The diagram** draws the video engine inside the plugin's boundary (`docs/architecture/grimoire.architecture.json`, delta A1).
- **Demo:** the spike's `video-in.json`, rendered from the repository with Kokoro's voices. It runs 3:29.9, with 11 scenes, 5 chapters and 11 voiced lines. 967 of its 6,297 frames were captured, in 2.5 minutes on the owner's Mac.


## 0.63.1 — Sigma: a folder left out of the board leaves out only the pages that render from it

A page was left out of the board when anything it reached, at any depth, sat in a folder the owner left out (creative development). Shared UI that borrows a helper from such a folder then hid every page using it: in the reference project, the profile share page was left out because its card imports the scroll story's pointer tilt.

- A discovered page now carries `renders` next to `reaches`: itself, its layouts and templates, and what they import directly.
- Web pages and React Native routes are left out only when they render from a left-out folder. The board still leaves out the page built on the creative development itself, and keeps all the UI, as spec D5 says.

## 0.63.0 — Sigma: the project's design board, built from its code

Sigma replaces a project's design canvas, and Figma in the long run. It is a read-only board of what each app really renders (React Native, web, or both), set up by grimoire and changed only through Claude. Spec `docs/specs/2026-12-04-sigma-design.md`, plan `docs/plans/2026-12-04-sigma-plan.md`.

**Parity with the reference project's design canvas.** The canvas and Sigma made same-day full captures of the reference app, on iOS and Android, with the same counts: 734 captured, 0 failed, 61 quarantined, 12 rendering nothing and 23 clips on each.
- `sigma compare --explained` exits 0: 397 differences, 0 unexplained.
- The canvas differs from itself across two runs in more stories than Sigma differs from it.
- On two stories, the canvas's earlier capture was a black screen and Sigma shows the right one.

- **`sigma capture` for a React Native app.** Every Storybook story, on its pinned iOS simulator and Android emulator:
  - settled until three screenshots match;
  - quarantine respected;
  - motion clips recorded;
  - `--resume` and `--again` supported;
  - a repeated-image check run on the whole set.
  - **Metro and the runtime.** Metro starts through `EXPO_OVERRIDE_METRO_CONFIG` with a config Sigma generates, which resolves the app's one optional `require("@grimoire/sigma-runtime")` (spec D8a). `tools/sigma/app/` is that runtime: the decorator, the collector and the network guard, with `CONTRACT.md` for the app's side.
  - **Project values.** The runner sends them with `sigma/configure` after every launch. It retries until a relaunched app takes them: a relaunched Android app can show a story before its runtime listens.
- **`sigma build`** turns a capture folder and the app's code into the board: screens, components, the design system (fonts, text styles, colours, paints, radii, spacing, borders, divergences) and assets. The project's layout comes from a typed build config.
  - Rebuilt from the canvas's own capture, the catalog is byte-identical.
  - A crop that rounds past a screenshot's edge is clamped to the image.
- **`sigma compare <reference> <capture>`** (`tools/sigma/sigma.mjs`, built from `src/sigma/`). It compares two capture folders by content, and lists every difference by section:
  - stories missing or extra, per platform;
  - image hashes;
  - each tree's first differing path;
  - the platforms' devices and counts;
  - every catalog section (components, screens, tokens, divergences, assets).
- **What a run stamps is ignored:** the commit, the tree hash, the version key, timings, and tree paths.
- **Exit codes:** 1 on any difference not listed in `--explained <file>`, and `--json` for the list.
- **Checked on the reference project's canvas capture** (1,590 stories, 499 components): no difference with itself, and exactly three with a copy where one image, one token and one tree node were altered.
- **`npm test`** runs `tools/sigma/tests`.
- **`sigma discover --hub <dir>`** reads every app of a hub from its files and writes nothing: the repos `grimoire.config.json` lists, and the hub itself when it is an app.
  - It reports each app's kind, its Storybook and Sigma's hook, its routes with their dynamic segments, its components and atomic levels, and its token files.
  - It lists data sources with their env-var seam (or "no seam") and creative-development candidates with the routes that reach them.
  - It lists the simulators and AVDs a capture can pin, and boots nothing.
- **`sigma setup --hub <dir>`** turns a discovery into the hub's files, after its questions: which apps, the publish target, devices, creative development. It prints the questions and writes nothing until `--answers` or `--yes`.
  - It merges the `sigma` block into `grimoire.config.json` through `scripts/config-merge.mjs`. The block only grows.
  - It drafts each app's `sigma/<name>/build.json` and, for a React Native app with Storybook, `capture.json`. What discovery cannot know is a `$todo` in the file.
  - It never writes over a file: an existing one is compared with the draft and reported. It never edits an app: a missing hook is shown with CONTRACT.md's lines.
  - Run again, it is the update: new and gone apps are reported, and only what is new is asked.
- **`sigma capture` for a web app** (a capture config with `"platform": "web"`): every page that needs no data, in each locale and viewport, in Playwright's Chromium.
  - Sigma starts the app's own dev server and stops it, also on Ctrl-C. A production build of React stops the run: its component names are minified.
  - The collector runs before the app's scripts and hooks React as React DevTools does. Server components are read from React 19's `_debugInfo`.
  - A page that needs data is captured once per data scenario that names it (below), or listed with why. One that reaches an excluded folder (creative development) is listed too.
  - Settling follows Playwright's screenshotter: animations fast-forwarded, the caret hidden, fonts and images loaded, then N identical full-page screenshots.
- **`sigma install-browser`** says what Chromium would download (about 250 MB), and where; `--yes` downloads it. Playwright is pinned in Sigma's dependencies.
- **`sigma build` for a web capture:** components extracted from the pages, each look a variant deduplicated by image and tree, with every state it is seen in.
  - The routes are the screens, in sections from route groups; a page not captured shows why.
  - Tokens come from the app's Tailwind 4 `@theme`, read with its own `@tailwindcss/node` (parsed otherwise). Fluid values (`clamp()`, `vw`) are resolved at each captured viewport.
- **`sigma setup`** drafts a web app's capture config and its build config's `themeCss` and `exclude`.
- **Data, recorded then replayed (spec D7).** A web app's pages that need data appear on the board, the same at every capture, and no backend runs.
  - **`sigma setup` asks per data source with a seam** (an env var holding its address): may Sigma record it, from which local or dev backend, where its recordings are stored, and whether captures replay it. The answers go into the app's `data` in the `sigma` block. A no is recorded too, and `--yes` never says yes. A source with no seam is listed for later with what it would need: a Sanity client reached by its project id needs `apiHost` from an env var.
  - **`sigma record --hub --app --source --scenario [--from]`** runs a proxy the app's seam points at, only when the block records the owner's yes, and only to a local host or one labelled dev, staging, test, qa, sandbox or preview (or listed in the source's `devHosts`). It keeps each answer's status, content type and body, never a header or a REST request's body.
  - **Personal data is scanned for before a recording is written:** emails, phone numbers, tokens, keys, street addresses. The source's `redact` rules (a path or a pattern) apply first. A finding blocks the write until `--accept-findings`; `findings.json` lists each, without its value.
  - **The fixture server** replays a source at `/<source>`, keyed by GraphQL operation and variables, or by REST method, path, sorted query and body hash. A scenario is a folder of answers over the default set (`empty`, `error`), or one that holds what it does not list (still loading).
  - **`sigma capture` replays it.** The capture config's `data.scenarios` name the pages each scenario is captured on, and the values of their dynamic segments. Sigma points each replayed seam at the fixture server before the dev server starts, selects the scenario before each page, and fails a state as `replay-miss` when a request has no recorded answer, naming the request.
- **Copy for Claude (spec D11).** Every element of the board has a reference, `sigma://<app>/<platform>/<state>#<element path>`. The path starts at the nearest unique testID, names an owner where a component starts and an index among same-named siblings, so a recapture of unchanged code keeps it.
  - The inspect panel shows it with a one-line summary (the nearest owner the app declares, its `file:line`, what the element is) and a **Copy for Claude** button.
  - **The `sigma` MCP server** (`tools/sigma/mcp.mjs`, in `.mcp.json` beside the graph's) resolves it. `sigma_resolve` answers the component, its `file:line`, the owners chain, the computed style, the box and a crop of the screenshot. `sigma_find` searches components and elements, `sigma_states` lists the states a change reaches, `sigma_status` what the hub has. Each call is logged in `.grimoire/sigma/calls.jsonl`.
- **`sigma build --hub <dir>`: one board for every app of the hub.** Each captured app of the `sigma` block is built, then `<out>/index.html` shows them with one tab per app. `board.json` keys every component by app and source file, so two apps' same-named components never merge. A single app's build is unchanged, and the reference capture's catalog and story index are byte-identical. `--name` names it, by default after its build config's folder.
  - The board is titled by the `sigma` block's `title`, else by the hub's folder.
- **`sigma recapture` and `sigma states`.** The files changed since a git ref reach states through the app's import graph (relative imports, tsconfig `paths`, platform files, Storybook's preview, a page's layouts; a token file reaches every state). `recapture` captures those alone, keeps the others' capture for the new code version, records each state before and after, and rebuilds the boards with a **Changed** view. On the reference app, a change to `components/molecules/button/button.tsx` reaches 179 of its 795 stories; on the webapp, a padding change to the delete-account form recaptured its 4 states in 18 s.
- **`sigma gate --hub <dir> [--app <name>] [--lock-wait <s>]` (spec D12):** a UI PR's board captured, published and stamped on its committed tree, as the hub's other stamp gates hold.
  - It refuses a dirty tree in each app repo concerned, and takes a machine-global lock (`/tmp/grimoire-sigma-gate.lock`, `SIGMA_GATE_LOCK_DIR`), waiting up to `--lock-wait`, breaking a dead holder's lock, and printing `BLOCKED` with the holder past the wait.
  - Against main's baseline, a PR that only modifies files has only the states it reaches captured again, the others standing as main's; one that adds or removes files is captured whole and compared state by state; without a baseline it is captured whole.
  - It publishes the board where setup said: local, Vercel (`vercel link --project`, `vercel deploy`) or S3 (`aws s3 sync` under `sigma/<branch>/`), with the owner's own CLI, never installed.
  - It writes `.sigma-green` at each app repo's top (the committed tree hash, then `apps:`, `preview:` and `at:` lines), kept out of git through the repo's `info/exclude`, and only when every tree is still the one the run started on and clean. An old stamp is removed first.
- **`sigma baseline --hub <dir>`** records the board built from main (manifest, catalog, journal, trees, images) under `<out>/baseline/<app>/`, with its commit and date. It refuses a repo not on main, and a board not captured from main's commit. A gated PR's board opens on **Changed in this PR**, naming the baseline and its date.
- **Other open PRs.** At each build and gate, `gh pr list` names the repo's open PRs; their files are mapped to the states and components they reach through the imports. Each carries an "also changed in #NNN" badge on the board, linked to the PR, with when it was computed, and the gate warns, never blocking, about what the branch shares with them. A fork's PR, and a missing or signed-out `gh`, are skipped with a note. `SIGMA_GH` names another gh (tests never reach GitHub).
- **`tools/sigma/hooks/require-sigma-gate.mjs`**, the PreToolUse hook a hub copies and registers: it blocks `gh pr create` when the branch's diff against `origin/main` touches an app's UI paths (its `gate.paths` globs, else its build config's components, routes, stories and token files) and the stamp is missing, stale, for other apps, or the tree is dirty. It reads the command's own words and fails closed once it knows the command opens a PR.
- **Sigma's React Native hook may live in a module the preview imports** (`utils/sigma.ts`): `discover` and `setup` follow the preview's imports, and name what is missing (the optional `require` inside a `try`, the preview's import of it, its decorator). A `require` outside a `try`, or an `import`, is refused.
- **`sigma setup` records a kept creative-development candidate** as well as an excluded one, in the app's `creative` map (`include` or `exclude`; `exclude` stays the list capture and build read), so a re-run asks only about new candidates. A block written before reads its excludes as decided.
- **`sigma record`** installs its Ctrl-C handler before printing that Ctrl-C ends the recording: a Ctrl-C sent at once no longer kills the run unsaved.
- **A React Native app's own routes, captured without Storybook (spec D3, D7).** The capture config's `routes` block names route scenarios: the routes each opens, their segments' values, and the `prepare` values the hub's project module gets. `sigma capture --source stories|routes|all` (all by default: the routes when the config has them).
  - Metro runs the app's normal root, Storybook off, each replayed seam (`EXPO_PUBLIC_*`) pointed at the fixture server; the bundler inlines them. A bundle-only check on the reference app showed the route runtime, the run module, the hub's project module (its `@/` import resolved) and the fake GraphQL address in the bundle, and Storybook stubbed out.
  - Each state starts from a cold app: relaunched, configured and prepared over Sigma's route channel (plain HTTP the runtime polls; `adb reverse` on the emulator), then its route opened by deep link (`<scheme>://<path>`). It is open once the app shows the component the route file exports; else it fails as `redirected`. A request no recording answers fails it as `replay-miss`.
  - State ids say they are routes: `route-<file below app/>--<scenario>` (`route-auth-login--signed-out`). They land in the same capture folder as the stories, and the Screens view takes them as the route's variants, so its gaps shrink.
  - **The gRPC stream is not replayed**, measured: its address is compiled into the native client (`option_env!` in its Rust config), so there is no seam. A route whose own file uses the stream stays on its stories, and the board says "needs the gRPC stream …: captured from its stories". What a route reaches through shared code does not decide it: 48 of the reference app's 53 routes reach the stream client that way.
  - **The runtime's route mode** (CONTRACT.md) needs no new line in the app: the same optional require, reached from the app's normal root. It reads the app's root through React DevTools' hook (a development build), lets the channel and the fixture server through its guard, and blocks and names anything else.
  - **`sigma discover`** marks the routes a story renders and lists the others; **`sigma setup`** drafts the `routes` block with a `default` scenario of the routes no story renders, the dynamic ones and the project module left as `$todo`.
  - A route's screen is found under the file router's name for it, `Welcome(./auth/index.tsx)`.
  - Checked on the reference app: its `/auth` screen, signed out, captured on iOS and Android, past the analytics consent screen through the hub's project module.
- **A web capture installs its Ctrl-C handler before it starts anything.** A Ctrl-C while the dev server is still starting stops it and what it started (`next dev`'s children), instead of leaving them running; the run ends with 130.
- **The `sigma` skill** describes everything Sigma does now: setup and update, capture, data, the board, copy for Claude, recapture, the gate and its hook, compare.
- **Review fixes (round 1).**
  - **`sigma record`'s scan reads every body.** A body kept as base64 is scanned as text when it is UTF-8; one that is not is an "unscanned binary body" finding, which needs `--accept-findings`. Object keys, phone-like numbers and a REST request's path are scanned too, and a long value no longer stalls the scan. The backend's address is shown and stored without its user, password or query.
  - **The gate captures whole** when the PR modifies a file no state reaches through an import yet may still change what renders (`package.json`, a config, a stylesheet another imports), and says why. Docs, tests and repository meta never count. `sigma recapture` warns about such a file.
  - **`npm run sigma:verify -- --app <path>`** runs Sigma's tests with Chromium required, the runtime's tests under the app, and optionally a one-story device smoke. It refuses a dirty tree, and stamps `tools/sigma/.verify-green` only when all pass on the tree it started on.
  - **The gate hook** reads paths git would quote and files renamed out of the UI paths; a `cd` it cannot resolve falls back to the session's folder, never to a pass.
  - **The MCP tools** follow no path a manifest names outside its capture folder, and never quote a file that is not JSON. The route channel refuses a browser page and a body past 64 MiB. The board links another open PR only at an https address. A capture's files are written whole, through a temp renamed into place.

## 0.62.1 — what the graph's outcome test and its three PRs taught

A crystallize pass over 0.60.0, 0.61.0 and 0.62.0 (report: `docs/crystallize/2026-12-03-grimoire-pr158-pr160.md`).

- **`tdd`: a defect found on real code.** The failing test copies the real case's whole shape, and the fix is checked on the real case too. 0.62.0's first fixture typed a setter on a plain parameter and passed, while the real call, behind a chain of five steps, stayed untyped. Eval `tdd-8`.
- **`land`: a stack of pull requests.** Check that the top PR's tested tree is what lands, give the person one merge command per PR from the top down, delete no branch before the last merge, and confirm the base's tree after. A person merges even when they say "merge it": the agent hands them the commands. Eval `land-4`.
- **The graph's README: measuring by outcome.** Two arms make the same code change, their diffs are scored, and each missed site is asked of the graph. That found the three defects 0.62.0 fixes, which the question bench had not shown. The outcome test's other figures: the graph arm spent 2.32M weighted tokens against 2.13M (9% more), took 122 s per run against 99 s, and called the graph once or twice per run.

## 0.62.0 — three gaps an outcome test found: a derive's accessors, calls in a test's macros, files too large to index

An outcome test gave 24 agent runs the same six code changes, half with the graph and half with grep alone. The graph arm found 91 of 92 call sites to change, the grep arm all 92. Three defects of the graph explain the miss and two wrong leads. This release fixes them.

- **A derive's accessors are methods.** `#[derive(Getters, CopyGetters, MutGetters, Setters)]` on a Rust struct gives it `photo()`, `photo_mut()` and `set_photo(…)`, each at its field's line (`nodes.via = 'derive'`). A typed receiver links them, and a getter returns its field's type. A name alone never links them. `user.set_photo(None)` on a receiver of unknown type was linked by its name to `Guild.set_photo`, the only `set_photo` the code writes. A call whose receiver stays untyped is now a possible caller of both, to read. A derived accessor is no definition in `graph_overview`.
- **Calls in a test's macros.** A call in a macro's arguments (`assert_eq!(RetentionClass::Ordinary.deadline(t), …)`) keeps its whole receiver path and the line of the called name. An enum variant as a receiver (`RetentionClass::Serious.deadline(…)`) is typed to its enum, where a capitalized path was taken for a dependency's. A test's calls inside `defaults(|| { … })` in a `mod tests` are now typed callers.
- **A linked call is never a lead.** An edge is kept once per caller and callee, at its first line. A second call it covers was listed as a possible caller of every other definition of the name. The resolver now marks each call it links (`refs.dep = 2`).
- **A source file over the size cap** (`graph.maxFileKB`, 512 KB by default) is still not indexed, but it is no longer invisible. `graph_status` names it. `graph_callers` lists the calls by the target's name in it: the name followed by `(`, in code, read as text. The mentions of `graph_impact` and `graph_diff` read its lines, each marked `too large to index: read as text`. A data file over the cap is still left out. A 685 KB screenshot script called `stageFit` three times, and no answer showed one of them.
- **A lead cites each line.** A possible caller that makes the call twice in one definition lists its other lines (`mutations.rs:604 (also :616)`).
- **A chain of five steps types its end.** The two `user.set_photo(None)` calls of the outcome test sit after `ctx.app()?.repository.user.get_user(id).await.into_gql()?`. Each step is now typed:
  - a field read after `?` or `.await`, and a field of that field;
  - a method of a trait the repository implements for `Result`, which returns its own type parameter (`fn into_gql(self) -> Result<T, GqlError>`): it hands back what the `Result` held;
  - Rust's `map_err`, `ok_or_else`, `context` and the like, which keep what the `Result` or the `Option` holds;
  - `let Some(mut user) = user else { … }`.
  Both calls are now typed callers of `User.set_photo`.
- **The getset attributes.** `#[getset(get, set, get_mut)]` on the struct or a field gives only the accessors it asks for. A field's `skip` (`#[getset(skip)]`, `#[getter(skip)]`, `#[skip_setter]` …) gives none. `with_prefix` names the getter `get_<field>`, `rename` names it outright, and `#[setters(prefix = "…")]` sets the setter's prefix (none for `derive_setters`). A derive list with nested parentheses, or under `cfg_attr`, is read whole.
- **A binary imports its library by the crate's name.** `use my_crate::a::b` in `src/bin/tool.rs` or `main.rs` resolves to the library's file, by the `[package]` or `[lib]` name of `Cargo.toml`. It was an unresolved import.
- **A derived accessor ranks nowhere.** It is out of the most-used list and of the hotspots' ranking too.
- **A file too large to index is read once per question.** One pass over its lines finds the calls of every name asked, instead of one pass per name.
- **Checked on the outcome test's checkouts.** `callers set_photo` links no call by its name alone, and gives `edit_user` at 604 and 616 as a typed caller of `User.set_photo`. `callers RetentionClass.deadline` gives the test's lines 276, 280 and 284 as typed. `callers stageFit` lists the script's lines 16315, 16690 and 17113. The index schema is 30: an older index is rebuilt.
- **Measured on that backend's checkout** (call links, before this release's review fixes → after): name guesses by a unique name 578 → 314, typed 7,560 → 7,635, through an import 3,336 → 3,631. The 51 imports by a binary's crate name are resolved, and file-to-file import links went from 2,021 to 2,368. The 69 call links removed were read one by one, and each was wrong. Most calls now reach the right definition: `guild.set_country(…)` reaches `Guild.set_country`, not `UserSession.set_country`, and an imported `guild_not_found` its own file's. A mock's `new` is no longer linked to another mock's, and a dependency's `with_timezone` links nothing.
- **Tests**: `tools/graph/tests/graph.test.mjs`, section 6i (a derive's accessors and the getset attributes, an enum variant in macros and a closure, a linked call kept out of another definition's leads, a chain of five steps, a binary's import by the crate's name) and section 6k (a source file over the cap, in status, callers, impact and diff).

## 0.61.0 — user flows from the code: every screen, every navigation, its condition and its trigger

Asked to map every user flow with its conditions, the draft held 30 of a React Native app's 115 screens, and 62 of those were not screens. It drew 17 navigations, none with a condition, and none at all on the project's Next.js site. This release reads every navigation the code makes, keeps what guards it and what sets it off, and drafts every screen of each app.

- **Every navigation reaches its screen.** A path naming route groups (`router.push('/(tabs)/settings')`) reaches the screen whose path drops them. The root (`/`, `/(app)`) reaches its own app's root screen. A path of parameters alone reaches its own app's screens, and `/blog` reaches the `/[lng]/blog` page a locale proxy serves. Screens of one path (`/[id]` under `(people)` and under `(places)`) are told apart by the groups the navigation names.
- **A navigation built away from its call.** A `pathname` value, or a path naming a group, is a navigation wherever it is built: a helper returning `{ pathname: '/(app)/(member-profile)/[id]' }`, a deep link's rewrite. No URL names a group.
- **Tabs and drawers.** A tab (`<Tabs.Screen name="chat">` in a layout, `<Tab.Screen name="Feed" component={…}>`) is a press from the screens beside it. A tab its options hide (`href: null`, an item styled `display: 'none'`) is not.
- **Screens.** Next.js pages (the App Router's `page.tsx`, the Pages Router's components) are screens where the package uses Next. The not-found screen is one (`+not-found`, `not-found.tsx`). A layout's `<Stack.Screen name options>` only sets options, and is no screen of its own: those were the 62. A screen the router does not serve (a file under `app/` in a package without the router) is out of the flows too.
- **What guards a navigation** (`lib/navguard.mjs`). Each site keeps the conditions the code checks before it: an `if`, an early return, a ternary, `&&`, a `switch` case, a `catch`. It keeps what sets it off: a press (with the button's label or the link's text), a redirect rendering, an effect, a timer. A string is kept only when it is a short word. The index schema is 29.
- **The draft** writes one map per app (`<repo>.flows.json` when several apps have screens; `--repo` drafts one). Every screen is a state, grouped by its folder. There is a step per navigation and per condition, from each screen that reaches it: its file, a component or hook it renders up to 8 calls away (never through a test or a story), or a layout above it (one step, from the shallowest screen). `when` is the code's condition, and the label is the trigger (`you tap "Pay"`).
- **Ways in.** A navigation no screen reaches in the app's own code (a deep link's rewrite) is a step from an *Outside the app* state, and so is the not-found screen. A URL another repository names (a backend's API client) is no step.
- **The check.** A screen is drawn when any map of the folder draws it, and a map answers only for the apps it draws. A layout's navigation is drawn by one step from any screen under it. A guarded step that states no condition is a warning, and so is a way in that no step draws.
- **Measured on that app** (54 screens, 109 navigation sites outside tests). 107 are drawn from the screens that reach them and 2 from outside. The draft has 55 states and 374 steps, 124 of them with a condition. Its check reaches every screen, draws every navigation and finds no dead end; what it still asks is to say each condition in the user's words and to split the map. The Next.js site has 12 screens and 37 steps. The eight navigations to the five `/[id]` screens each reach the right one; none was linked before.
- **The skill** (`user-flows`): the draft per app, saying what brings the user in from outside, splitting a large draft by journey, and the new warnings. A new eval covers a map with its conditions.
- **Tests**: `tools/graph/tests/routes.test.mjs` (groups, the root, a locale's page, Next.js pages, not-found screens, options-only screens, tabs, a `pathname` in a helper, two screens of one path, guards), and `tools/graph/tests/flows.test.mjs` (section 7: conditions, triggers, a layout's guard, a component's link; section 8: two apps, tabs, ways in, coverage across maps).

## 0.60.0 — the graph types what a call returns and what a field holds, reads Terraform, and cites every call; a bench says what it is worth

On a real Rust backend, almost a third of the graph's call links were name guesses. `self.repo.find()` resolved by the name `find` alone, and a method reached through a struct field was rarely linked at all. This release types those calls from what the code declares: the return type of a callee, the type of a struct's field, the value inside `Some`, `Ok` or `Arc::new`. It also adds a way to measure whether the graph helps an agent, and a memo that spares a dispatched agent a re-read.

- **What a call returns.** Each callable keeps the type it declares it returns, through `Result`, `Option`, `Promise`, `Optional` and `T | null` (`nodes.returns`; `Self` for its own type). A local holding a call's value is typed by it, through `.await`, `.unwrap()`, `?`, `!` and a chain of calls. Rust, TypeScript, Python, Java, Go and C# (where a capitalized call is a function, never a constructor).
- **What a field holds.** A struct's fields are kept with their types (Rust, Go; TypeScript, Python and Java classes as before), so `self.repo.find()` resolves where the methods live apart from the struct: an `impl` block or a Go method in another file. A path of fields (`self.repos.main.load()`, split over lines or not) resolves field by field. A generic field (`inner: T`) stays unresolved.
- **Values unwrapped.** `if let Some(x) = …` and `Ok(x)` patterns type `x`. `Some(x)`, `Ok(x)` and a wrapper's `new`, `pin` or `from` (`Arc::new(X)`, `Box::pin`, `Mutex::new`, `RefCell::new` …) are the type of what they wrap. A `dyn Trait` or `impl Trait` is the trait. An assignment to a field (`world.rows = rows`) no longer retypes the variable.
- **A dependency's value is not guessed.** A call on a value whose type is a dependency's (no definition of that name in the repository) is left unresolved, instead of linked to a same-named method of the repository.
- **Rust modules.** `use super::X`, `self::x`, `crate::a::b`, a `mod.rs` or `lib.rs` module file and an inline `mod tests {}` resolve to the right file. A crate-internal path is never taken for a dependency.
- **Measured on that backend** (371 Rust files): name guesses went from 30.5% to 14.7% of call links, typed links from 3,342 to 6,238, and all links from 23,696 to 28,167. Calls through `self.<field>` that resolve by type went from 1 to 218. `callers` of the participant cache's `invalidate` went from 1 production call site to all 7. Sampled removed edges were wrong ones, or now point at the concrete implementation. On a TypeScript and Python web app, name guesses went from 443 to 295. The index schema is 28: an older index is rebuilt.
- **The bench** (`tools/graph/bench.mjs`, `lib/bench.mjs`; README, "Measuring the graph"). A question file holds a project's real research questions with their answers as code locations. `check` holds each location against the code and refuses one in Markdown or `docs/`: the code is the truth. `brief` writes the same brief for a `graph` and a `grep` arm, differing only in the rule on the graph. `score` reads the scouts' transcripts: recall within a line tolerance, tokens weighted as paid, tool calls by kind, and whether the arm kept its rule. It makes no model call.
- **What the bench found** (5 questions, 2 arms, 2 rounds, 20 scout runs, Haiku). Recall: the graph arm 96%, the grep arm 100%. The graph arm cited a function instead of its call line twice. Weighted tokens: 921k against 1,139k in total (19% fewer), median 83k against 100k. It used fewer tool calls (7.8 against 10.1) and fewer tokens on 4 questions of 5. The sample is small and the variance large: one grep question cost 187k in one round and 86k in the other. The graph arm still greps about 4 times per question, to check what the graph said.
- **The CLI takes `--root=<dir>`, and `--root <dir>` passed as one word.** zsh does not split an unquoted variable, so `R="--root /p"; graph.mjs search x $R` reached the CLI as one argument. It then answered quietly from the working directory's project. A bench scout lost its graph that way.
- **The reread memo** (`hooks/scripts/reread.sh` → `reread.mjs`, PreToolUse on Read). In recorded runs, 13% of dispatched agents' reads repeated a range the same agent had already read, unchanged. The memo refuses such a read once, saying to use the earlier result. The same call again passes, as does any read after the file changed. The main session is never refused: its context is compacted. Off with `"economy": {"rereads": "off"}` or `GRIMOIRE_ECONOMY=0`. A cache of greps or graph answers was measured and left out: 0.7% of greps and 2.5% of graph calls repeated.
- **Every call line, and the calls it could not link.** A caller in `graph_callers` cites each line it calls the target at (`call at path:line`, up to 10), under an import's alias too (`disconnect as grpcDisconnect`). The extractor kept one reference per caller and name, so a function calling `x` three times gave one line: it now keeps all of them (`refs.more`). After the linked callers come the callers through what the target implements or overrides (`Through Trait.method`). Then come the possible callers the graph could not link: each call by the name that resolution left unlinked, to read. A call the resolver gave to a dependency is not one of them (`refs.dep`). The call line is now the line of the called name, in a chain split over lines.
- **Terraform, and the wrapper's units** (`lib/hcl.mjs`, on the data model's HCL reader). Definitions by address: `t.n`, `data.t.n`, `module.m`, `var.v`, `output.o`, `local.l`, `provider.p`, `dependency.d`. Links by directory: a reference to its definition, a module's argument or a unit's `inputs` key to the variable of its source, `module.m.o` and `dependency.d.outputs.o` to the output, `include.i.locals.l` to the included file's local, and `IMPORTS` for sources, dependencies and includes. A `terraform test` file names its module's definitions. A `for` variable, a `dynamic` iterator and a `moved` block's `from` are no reference. No value is stored: a remote source keeps only its `//sub/dir`. On a real repository (263 files), every reference is linked but two kinds: 63 validations naming their own variable, and 178 reads of an `env.hcl` that `.gitignore` excludes (it holds secrets). On that repository, call links went from 15 to 2,134.
- **A call through a local is not guessed.** `const disconnect = useStore((s) => s.disconnect)` then `disconnect()` was linked to the only top-level `disconnect` of the repository, in another file. A bare call through a local or a parameter now links only a definition of the calling file, or a top-level one of a file it imports the name from (`const { generateMetadata } = await import('./page')`). Otherwise it stays a possible caller. With the import rule below, name guesses went from 279 to 193 on the React Native app and from 295 to 243 on the web app.
- **An import binds a top-level definition** (JavaScript, Python): never a class's or an interface's member of the same name in that file. `import { disconnect }` was linked as ambiguous between the function and `NativeAPI.disconnect`.
- **Rust**: a type alias is followed to its type; a field read on a call's value is typed (`ctx.hub().store.load()`); a method named like a field and defined nowhere (a derived getter) returns the field's type; a trait the repository implements for a dependency's type (`impl CtxExt for dep::Ctx`) links its methods on a value of that type. A trait implemented for a wrapper the graph looks through (`impl IntoGql for Result<T>`, also on the repository's own `type Result<T>`) links its methods on the value the wrapper held. `Ok`, `Err` and `Some` are the prelude's, never a repository enum's variant.
- **Measured again on the backend**: name guesses went from 14.7% to 10.3% of call links (4,148 to 2,792), and typed links from 6,238 to 6,649. Most of the drop is 916 wrong links of `Err`, `Ok` and `Some` to a repository enum's variant. Sampled removed links were wrong: a local, an interface member, a generated getter's name twin, or an ambiguity now typed. Indexing the four repositories takes about 2% longer (22.7 s against 22.2 s), and the index is 7% larger (31 MB against 29 MB).
- **The bench, second round** (3 questions, 10 Haiku scout runs): the gRPC client's `disconnect` in the React Native app (called under an alias, beside a store action of the same name), a Terraform output followed through two of the wrapper's units into the IAM policies, and the delete-guild chain. Recall was 100% in every run of both arms, where the first round's graph arm had missed 2 call lines. Weighted tokens: on the TypeScript question the graph arm used 98k against 118k (17% fewer); on the Terraform one, 85k against 79k (8% more), since a Terraform address is a unique string grep finds as well. The graph arm still greps to check what the graph says.
- **The journal's mutex is taken over, never removed by a waiter.** Waiters that found it stale (its holder's pid gone, or no pid after 5 s) each removed it. A late one removed the mutex another writer had just made: two holders, then two writers inside around a dead lock. Now one waiter takes a stale mutex over, by renaming the dead pid away or by linking its own mark in as the pid, and a holder removes the mutex only while the pid is its own. A new case (U-6f) holds a late remove open and lets two writers in with the old code in every shell. CI's U-6a overlap is consistent with this race, not proven to be it.
- **Tests**: `tools/graph/tests/graph.test.mjs` (6i: returns, fields, patterns, wrappers, Rust modules, Go fields, the CLI's `--root`, call lines, dispatch callers, the unlinked fallback, aliases, getters, extension traits; 6j: Terraform and the wrapper's units; locals, aliases and interface members in TypeScript), `tools/graph/tests/bench.test.mjs` (20), `hooks/scripts/reread.test.mjs` (29).

## 0.59.0 — TypeScript sources, built into the files the runtimes already run

grimoire's code was JavaScript with nothing to say when an argument had the wrong shape: the engine and its reconcile stage agree on their arguments only through an `api` number checked at run time, and a misspelled field reads as `undefined` until a run goes wrong. This release adds TypeScript without changing what runs. The sources live in `src/`, and a build of grimoire's own (`scripts/build-ts.mjs`, no bundler) writes each one into the file its runtime already reads, at the path it always had: still one plain `.js` file for the Workflow tool, still an `.mjs` module for Node, readable and unminified. Two files move first, one per runtime; everything else stays JavaScript and moves one file at a time (`src/README.md`, "Moving a file here").

- **The build** (`scripts/build-ts.mjs`, `npm run build`, targets in `src/targets.json`). Types are erased by Node's own stripper (`module.stripTypeScriptTypes`), which refuses syntax it cannot erase. The build removes the blanks the stripper leaves, so the output reads like the source without its types, and proves the result token-identical to the stripper's (tree-sitter, as the engine build does). Modules are merged into one scope, dependencies first, each under a `// ── src/<path>` line. The build refuses a top-level name declared in two modules, an import cycle, a default export, a renamed import or a re-export, and says why. It also refuses a global one module uses (`process`, `setTimeout`) that another module binds at the top level, since one scope would hand it the other's; tsc cannot see that, as each source is a module there. Names are resolved by scope, so a parameter or a local of the same name is no capture. Where the merge removes a statement (an import, an export list, the meta) or joins two modules, a statement that begins with `(`, `[`, a template, `+`, `-` or `/` keeps a `;` before it, so ASI never joins it to the one before. Comments are kept, or stripped for a file the cap binds. The file says where it comes from and ends with a stamp: the sha256 of the build's format, the target and every source, then the sha256 of the file's own text above the stamp.
- **Each runtime's contract, held at build and at check.** A `workflow` file begins with `export const meta` (a pure literal), holds no import, compiles as the Workflow tool's async body with its eight globals, stays under 524,288 bytes, and has no `Date.now()`, `Math.random()` or argless `new Date()`, which the runtime throws on (a lint: written directly, through `globalThis`, by subscript or by destructuring; an alias gets past it). It never declares a runtime global again. A `node` file is ESM (`.mjs`) and imports Node's built-ins only, by their `node:` name. It parses (`node --check`), keeps its shebang first, and has the mode its target says (644 unless `"executable": true`).
- **The check needs no install** (`npm run build:check`, and group 14 of the drift check, so CI and the pre-push hook run it). A built file must be its sources' current build: not stale, not edited by hand (even with its stamp kept), within its cap. It must compile for its runtime, have its target's mode, and be marked `linguist-generated` in `.gitattributes`, so GitHub folds its diff and a review reads the sources. A stamped file anywhere in the repository whose target is gone (or whose `src/targets.json` is) is reported, so removing a target never leaves its file unchecked.
- **Types** (`npm run typecheck`): one tsc project per runtime, both strict with `noUncheckedIndexedAccess`, `erasableSyntaxOnly` and `verbatimModuleSyntax`. `src/workflows/runtime.d.ts` types the Workflow tool's globals (`agent` and its options, `parallel`, `pipeline`, `log`, `phase`, `args` as `unknown`, `budget`, `workflow`, and `WorkflowMeta`), and that project sees no Node type, so a Node API in a stage is a type error. TypeScript 7.0.2 and `@types/node` 24 are pinned dev dependencies: nothing grimoire runs needs them.
- **The reconcile stage is TypeScript** (`src/workflows/stages/reconcile/`: `main.ts`, `contract.ts`, `shell.ts`, `jq.ts`, `script.ts` → `workflows/dist/reconcile.js`, comments kept, 20,729 bytes). Its arguments and result are types (`ReconcileArgs`, `ReconcileResult`, `STAGE_API`) that the engine can import once it is TypeScript too. `workflows/stages/reconcile.js` is gone. On 12 argument sets (a wrong api, missing or mistyped fields, quotes in names, 300 tasks), the new build returns the same output, byte for byte, as the old source and the old build. The engine build leaves a TypeScript-built stage to the new build (`checkBuild`), and the tests run it from `workflows/dist/`, refusing a stale one (`workflows/tests/support/child-workflow.mjs`).
- **`scripts/project-config.mjs` is built from `src/scripts/project-config.ts`.** The type check flagged two values it could not prove defined: a regex capture and the argument after `--root`. The code already handled both at run time. They are now written so the types can tell, with the same behaviour. Apart from those two lines, its notice and its stamp, the built file is the old one. The harness manifest has its new hash.
- **CI** (`.github/workflows/ci.yml`): read-only permissions, a newer push cancels a pull request's run in progress, and each job has a time limit. A `typescript` job runs the type check, then the build, and fails if the build changes any committed file. A `runtimes` job checks the built files on Node 20, 22 and 24 and runs the built script.
- **Tests**: `scripts/build-ts.test.mjs` (64: the committed builds current, the check's refusals (a hand edit that keeps the stamp among them), a fresh build byte for byte, erasure cases, merge refusals (a captured global among them), the `;` kept at every seam, a merged workflow and a merged node module run); `workflows/tests/engine-build.test.mjs` checks the TypeScript stage with the engine.
- **Docs**: `src/README.md` (the layout, the contracts, how a file is built, writing a source, moving a file here); `workflows/README.md` (stages in either language); the README's scripts row.

## 0.58.0 — verify proves a change on the real app; land takes the PR to its merge

The pipeline had no step between "built" and "reviewed" that runs the change, and stopped at the open PR. Two skills close both gaps.

- **`verify`** (`skills/verify/SKILL.md`): proves a branch or PR on the real app before review.
  - It lists what the diff reaches: `graph_diff` against the merge base, `scripts/features.mjs touched`, and the touched user flows when the project keeps them.
  - It runs each touched feature the way a user would, from `docs/features.json`: setup, normal case, each `try` case, one edge, plus one untouched neighbour as a smoke check. It works in a throwaway worktree, and uses a browser or simulator only when the session has one.
  - It measures any number the change claims: base and head on the same machine and input, at least five runs each, median and spread.
  - It reports evidence in a fixed format, never a verdict, and fixes nothing. It posts on the PR only when the user says yes.
- **`land`** (`skills/land/SKILL.md`): takes an open PR to its merge.
  - It makes it easy to review: the description, a split proposed past about 400 lines, noise removed.
  - It gives every review thread one action (fix, ticket, decline with a reason, or ask the user), and shows the replies before posting them.
  - It fixes failing CI at its cause (`debug` when it is not obvious), resolves conflicts the repository's way, reruns the gate, and watches until a person merges.
  - It never merges itself, except under `review`'s opt-in auto-merge, and never skips, disables or loosens a check.
- **The map**: the Review stage becomes "Test and review", with `verify` beside `review`. A new "Land" stage sits before Learn. Both are on the "Walk it yourself" path, and noted on "Run it unattended". Inside orchestrate, the step that checks each blocking finding is now labelled `confirm` (its brief is still `verify.md`), so the map does not show two different `verify`s.
- **`review`** points at `land` on PASS; **`help`** routes to both.
- **Evals**: three cases each (`evals/verify-*`, `evals/land-*`).

## 0.57.0 — debug, help and writing; the house style is a rule; the map shows inside orchestrate

Three skills fill obvious gaps, the readable style of 0.56.2 becomes a checked rule, and the public map opens up what `orchestrate` runs.

- **`debug`** (`skills/debug/SKILL.md`): for a bug whose cause is not obvious (a wrong result, a crash, a flaky test, a regression). Reproduce it, narrow it down (bisect, halve the input, check halfway along the path), state the cause in one sentence with its `path:line`, pin it with a failing regression test through `tdd`, fix only the cause, then look for the same pattern elsewhere. A retry, a sleep or a skipped test is never the fix. It reports in a fixed format.
- **`help`** (`skills/help/SKILL.md`): which skill next. It reads where the project stands (setup, specs, plans, open pull requests, halted loop runs), matches the user's goal to one skill, and answers `Next / Why / Then`. Read-only: it never starts the skill.
- **`writing`** (`skills/writing/SKILL.md`): the house style for what people and agents read, and how to rewrite a file without changing what it makes an agent do (frontmatter, verbatim zones, cited headings, phrases tests match and parsed tables stay as they are).
- **The style is a rule.** `scripts/style-check.mjs` (drift check group 13) fails on any prose sentence over 60 words in skills, agents, briefs, personas and templates. `AGENTS.md` says every new skill or agent is written this way, and `crystallize` (its skill and its loop brief) writes every skill it creates or patches in that style.
- **The map shows inside orchestrate.** A new band, "Inside orchestrate", lays out the loop's seven phases (start, plan each task, build, review, land, when work is stuck, finish). Each step names its brief, the agent that runs it and its model, read from `workflows/briefs/README.md`. The "Run it unattended" path lights them. `scripts/build-site.mjs` fails until every loop brief has a step, so a new brief cannot land without its place.
- **The map places the new skills**: `debug` under Build, `help` and `writing` under Any time. The README's skill list and the box table list them, with `user-flows` and `explore`, which the table was missing.
- **No outside names.** The architecture skill, the graph's README and code, the memory README and the README no longer name the tools they took ideas from. The rule they carried stays: a diagram tool a user names is a reference for the look, never installed, called or converted to.
- **Evals**: three cases each for `debug`, `help` and `writing` (`evals/debug-*`, `evals/help-*`, `evals/writing-*`).
- **The rewrite of 0.56.2, tested for behaviour.** 35 eval cases ran as a dry run: an answerer that saw only the request, the skills' descriptions and the skill it picked, then a separate grader with the expectations. They covered the 9 new cases, the cases where a new skill could take another's trigger (`tdd`, `manager`, `implement`, `explore`, `roast`, `to-plan`), and one case for each rewritten skill. All 35 picked the right skill, and 118 of 124 expectations passed. Every miss traced to text that was already there before the rewrite, or to the answerer cutting its answer short.
- **Fixed from those misses** (each was in the text before 0.56.2):
  - `user-flows` hands off every rule with its status (it holds, or it breaks with its path), not only the broken ones;
  - `data-model` replies with the page, open at the Data tab;
  - `launch-agent` reminds a team agent that its `NEEDS_CONTEXT` question says what it checked and what is still unknown, as `implement` and `AGENTS.md` say;
  - the eval `manager-1` allows the one opt-in shared post its skill permits.
- **Tests**: `scripts/style-check.test.mjs` (15), and `scripts/build-site.test.mjs` for the loop's validation and the briefs table.

## 0.56.3 — the docs agree with themselves and with the engine

The readability rewrite in 0.56.2 kept every instruction as it was, including some that contradicted another file or the engine. Each one is now settled against the code or the evals.

- **`tdd`**: input people hand their own tool still gets no timing campaign, property run or mutant unless the task asks, but an invariant or a state machine the code holds still gets its one property test (as evals `tdd-6` and `tdd-7` expect).
- **`orchestrate`**: `strict` adds the lenses a task's files promote — privacy, data-integrity or contract, per `policies.promote`, plus data-integrity and contract for a dependency on another repo's task — as `review`, `workflows/policies.md` and the engine say. It used to name only privacy or data-integrity.
- **`planner` and `scribe`**: a message that looks like a user's mid-task goes in `concerns` (or, with none, the summary or reason field), and the agent carries on with the brief, as the engine's `UNATTENDED` header says.
- **`launch-agent`**: a gated repo's agent ends with `DONE_PENDING_GATE` instead of `DONE`, as the team-agent template says.
- **`workflows/README.md`**: the names reserved for the built-in environment checks include `push:` and `shell:`, as the engine refuses them; `priorityLabels` maps to Linear's 0–4 scale, as `manager.mjs` accepts; the `manager` shape no longer nests backticks inside its code span, so it renders.
- **`architecture` and `data-model`**: two hands write a map, the script and you (data-model said three; architecture said two and listed three steps).
- **`AGENTS.md`**: the 14 languages the graph relates are listed as the graph's README lists them (TypeScript, TSX and JavaScript apart).

## 0.56.2 — the skills, agents, briefs and READMEs rewritten to be easy to read

The Markdown grimoire runs on was hard for people to read: long sentences chained with colons, semicolons and parentheses, and paragraphs packing five rules together. It is rewritten in plain, short sentences, with numbered steps, bullets and small tables. What every agent is told is unchanged.

- **Rewritten**: all 18 skills, the 12 agent definitions, the 12 review personas, the 20 loop briefs, `workflows/policies.md`, `templates/team-agent.md`, `README.md`, `AGENTS.md`, `hooks/README.md`, `memory/README.md`, both mods' READMEs, `workflows/README.md` and `tools/graph/README.md`.
- **Kept exactly as it was**: every frontmatter block (so skill triggering is unchanged), every fenced block, script, command, JSON shape, line format and status name, every heading other files or code cite, every phrase a test matches, and the tables scripts parse (the AGENTS.md roster and stores, the briefs table, the policy defaults, the README's Seatbelts).
- **Checked**: each file was compared with its previous version, sentence by sentence, by an agent that did not write it, for any instruction lost, changed in scope, weakened, strengthened or added. The minor slips found were restored to the original wording. Two passages were reordered to match their own text: `gate.md` cleans up the review worktrees before the clean-tree check (the original said "Before that"), and `to-issues` creates issues after the sign-off it requires. `ledger.md`'s steps are numbered 1, 2, 3 (they skipped 3).
- **Not rewritten**: `CHANGELOG.md` and the dated specs, plans, research and crystallize reports (they are records), the eval graders (they are test fixtures), and the memory facts.

## 0.56.1 — test fixtures use secrets that read as fakes

GitHub secret scanning raised an alert on a test fixture: an AWS temporary key ID written out in `scripts/config-merge.test.mjs` (commit `cf67ade`). It was never a real key, but it had the exact shape of one, and so did the JWT, the Slack webhook and a few prefixed tokens next to it.

- **`scripts/config-merge.test.mjs`, section 20**: the JWT is `eyJfake-header.fake-payload.fake-signature`, the Slack webhook path `FAKE/NOT-A/WEBHOOK`, the AWS key `ASIA` + `FAKE`×4 (assembled at runtime), the query token `FAKE-TOKEN`. Each still matches the redactor's mask, so the test checks the same shapes.
- **`scripts/economy/facts.test.mjs`**: the token-shaped values `safeEnvValue` must redact are `ghp_FAKE-TOKEN`, `sk_live_FAKE` and `AKIA` + `FAKE`×4, assembled at runtime; the redaction rule matches their prefixes, so the test is unchanged.

## 0.56.0 — roast sweeps what the design reaches, and the drift report checks it

The code graph is for finding the cases a design missed, and roast used it only for the recon, before any decision existed. Decisions reach further than that first map: a caller of a function whose signature changes, a type that implements a trait the design extends, the code that reads a configuration key. Nothing recorded what the design had looked at, so after the build nothing could tell whether the branch changed code the design never considered. This release adds the check at both ends: roast sweeps the design's reach before approval and records it in the delta, and the drift report compares that record with what the branch changed.

- **Roast's closing sweep** (`skills/roast/SKILL.md`, "Sweep what the design reaches, before approval"). When the design is settled and before approval, roast runs `graph_impact` on each function, type, file and route the design changes, `graph_config` on each configuration key and `graph_search` for each table or column. It reads every hit in the code, then records it in the delta's new `reach` list as `change` (a slice changes it), `unaffected` (read, keeps working, with why) or `out-of-scope` (with the reason). A hit that fits none is a gap, settled from the code or asked as the next question, and the sweep runs again on what changed. The roast ends when a sweep finds nothing new. Without a graph, the sweep uses search. The spec gains a fourth auditable section, **Reach checked**.
- **The delta's `reach`** (`tools/graph/lib/data/delta.mjs`, `lib/reach-change.mjs`): entries `{ id, target, disposition, why, slice?, origin, ack? }`, a target `def:<path>#<qualified name>` or `file:<path>` (a route or a configuration key is recorded as the definition or file that holds it). Validated with the rest of the delta (ids unique across every list) and appended by `delta-append.mjs` like a change. A delta without `reach` is unchanged. `to-plan` gives each `change` entry its slice.
- **`graph_changes --delta` gains a Reach part** (`lib/commands.mjs`, `lib/reach-change.mjs`, with `diffDefinitions` taken out of `changeImpact` in `lib/change.mjs`). It compares the reach with the branch's diff to its base: a `change` entry the branch changed is planned and built, one it left alone is pending; an `unaffected` or `out-of-scope` entry it changed is built differently. A type's entry is hit by its members' changes, a file's by its definitions'. Unplanned: a definition the branch modified, removed or moved, and a definition outside the diff that still names one it removed, moved or re-signed, that no entry names. Never an added definition, test code, a type touched only through its members, or a non-code file.
- **The drift report lists the reach drift** (`scripts/change-review.mjs recap`): planned to change and not changed, changed though the design left it alone, and reached outside the design. Each says what it means and what to do. It never blocks. A reach entry is acknowledged like a change: `change-review.mjs ack`, grimoire-live's pane, or `PUT /api/delta` under `graph.mjs serve` (`lib/serve.mjs`). The review page lists the reach with no tab to draw it (`lib/review-view.mjs`). `implement` and `orchestrate` name the reach drift in the PR and the run report.
- **Eval** `roast-8`: the sweep runs after the design is settled and before approval, reads each hit, records the reach, and the spec says what it checked. `roast-1` expects the Reach checked section.
- **Tests**: `tools/graph/tests/reach-change.test.mjs` (31: targets, validation, append, states, unplanned, the part's lines, and a real repository indexed and diffed end to end), `scripts/change-review.test.mjs` (the reach's items and its three drift kinds), `tools/graph/tests/arch-docs.test.mjs` (a reach entry acknowledged through the server).
- **Docs**: `tools/graph/README.md` documents the reach and its part of `graph_changes`.

## 0.55.4 — grimoire-live leaves the band above the prompt to the voice

grimoire-live drew the manager briefing's line above the prompt whenever the briefing asked for attention: urgent or ready-for-AI items, or a stale or partial briefing. In practice the line was not useful, and it crowded the space grimoire-voice uses to show when Claude listens or speaks. grimoire-live 0.3.0 no longer draws anything there.

- **The band is gone, with `/grimoire-band`** (`mods/grimoire-live/hooks/register.tsx`, `view.ts`): no `AbovePrompt` render, no `bandLine`, no `isBandHidden` state. The band only ever showed the briefing, so nothing else is lost. The run is still on the status line, in `/grimoire-run`'s pane and in the toasts, and the pane still shows the briefing's line while no run is going. `scripts/live.mjs` still prints `briefing`, which the pane reads, so the snapshot contract (version 1) is unchanged.
- **Tests** (`mods/grimoire-live/hooks/register.test.tsx`, 23): with a briefing that asks for attention, the space above the prompt stays the engine's on every surface, and the mod registers only `/grimoire-run` and `/grimoire-changes`.
- **Docs**: the mod's README, its plugin and marketplace descriptions, the README's live section and `hooks/README.md` no longer mention a band.

## 0.55.3 — a voice Claude picks speaks in Kokoro, not the Mac voice

In a live test, Claude picked `af_heart` through grimoire-voice's `talk` tool, and the sample line was read by the Mac voice. Kokoro never started. grimoire-voice ran it as `python -I kokoro-say.py … --voice af_heart`. Claude Code's built-in security mod (`sec-default`) treats what follows a script's file as that script's data, but with a flag right after the interpreter it found no script file. So it read every argument, and the reply on standard input, as text handed to Python to run. `af_heart` repeated the model's own `talk` call, so it refused the child, and the mod fell back to the Mac voice. Any reply could be refused the same way, whenever its text repeated an argument of a model's call that was still held.

- **grimoire-voice 0.1.3 starts Kokoro with the script right after Python** (`kokoroArgv`, and `kokoroQueueArgv` from it), so the security mod reads the voice, the folders and the reply as the script's data. Python is still isolated, as `-I` did it, by its environment (`KOKORO_ENV`): `PYTHONSAFEPATH=1` (not the script's folder), `PYTHONNOUSERSITE=1` (not the user's site), and the host's `PYTHONPATH` and `PYTHONHOME` set empty (which Python reads as unset). Its path is the standard library and the environment's own packages, as before.
- **Tests** (`hooks/register.test.tsx`, 110): Kokoro's command and its environment, for a reply played by the mod and one queued for the listener.

## 0.55.2 — grimoire-voice listens where the microphone and the speakers run at different rates

On a MacBook Pro whose microphone ran at 48 kHz and speakers at 44.1 kHz, `/talk` never listened: "The microphone could not start: … (com.apple.coreaudio.avfaudio error -10875.)" every time, and replies were only read aloud. The engine could start with voice processing alone, and failed once the voice's player was connected. Connecting it made the engine connect its mixer to the output at the speakers' rate, while voice processing runs the microphone and the output at one rate, the microphone's. -10875 is kAudioUnitErr_FailedInitialization. The listener's tests had never started the real engine: they feed recordings and render the voice offline.

- **The listener connects the voice's mixer at the microphone's rate** (`connectOutput` in `listen/listen.swift`), at every start, since a change of device can change the rate. On that Mac it now starts with voice processing on, listens, and plays the voice through it. Nothing in the Mac's audio settings changes.
- **If the engine still cannot start with voice processing, the listener starts without it** and logs why. Its `ready` says `"voiceProcessing":false` and why, and its live state says so too. Without voice processing the voice's echo would be all in the microphone, so the listener plays no voice. The mod plays each reply itself, as read-only does (`afplay`), and the listener counts it as Claude speaking while the reply's sentences are there: what is said meanwhile is dropped, its words are taken for their echo, and talking over it no longer stops it on speakers. The transcript says why once a session, and the band's hint says it while listening: *talk once Claude has finished: no voice processing, so no talking over it*. Stop in the listener's menu still stops the voice at once, by cutting the reply the mod reads.
- **Tests.** `listen/tests/run.sh` gains two cases that start the listener on the Mac's own microphone and output, as `/talk` does, for a few seconds, playing only silence. `live`: the engine starts with voice processing, listens, and plays a reply's sentence through it to its end; on `main`'s listener it fails with -10875 on that Mac. `fallback`: made to fail with voice processing (`--fail-voice-processing`), it starts without it and listens, never plays a reply the plugin reads, and counts it as Claude speaking until it ends. Both are skipped when the microphone is not allowed for the test build. The mod's tests (`hooks/register.test.tsx`, 110) add a listener without voice processing (the mod plays the reply itself, says why once, and the menu's Stop cuts it), one with it (nothing played by the mod), and the band's hint.

## 0.55.0 — talking with Claude: grimoire-voice

Roasts are long written conversations, and they read better spoken: hear Claude's question, answer out loud, cut Claude off. A prototype on a Mac showed it works, and where it breaks (talking over Claude on speakers, a pause that cuts sentences, nothing that installs it). This release moves it into an optional plugin, Mac only, that grimoire core knows nothing about (design: `docs/specs/2026-12-02-voice-plugin-design.md`).

- **A new optional plugin, `grimoire-voice` 0.1.0** (`mods/grimoire-voice`, `/plugin install grimoire-voice@grimoire`), Mac only. `/talk read` has the Mac read Claude's replies aloud in this session, and `/talk off` stops. The command is `/talk`, not `/voice`, because Claude Code has a built-in `/voice` command. While voice is on, a system section asks Claude to end each reply with one 🔊 paragraph written to be heard. Only that paragraph is spoken, by the Mac's own voice, with code, paths and markup left out. A reply without one has its first 400 characters spoken, cleaned. A subagent's turn and an interrupted one are never spoken, and typing a prompt stops the voice. On another system, or in a session that runs on another machine, `/talk` says why and turns nothing on.
- **The natural voice, and picking one.** The first time voice turns on, grimoire-voice asks before it downloads Kokoro (about 430 MB) into `~/.claude/grimoire-voice/kokoro`; a no is kept and never asked again, and `/talk setup` offers it on demand. `engine/setup.mjs` (Node built-ins only) has `uv` make a Python 3.13 environment with kokoro-onnx 0.6.1 and onnxruntime 1.32.0, downloads the model and its voices from the kokoro-onnx release into temporary files, and moves each into place only once its size and SHA-256 match the pinned ones; a finished install is never repeated. Its progress is on the status line, and the Mac voice reads replies until it is done. Kokoro then reads each reply sentence by sentence on 4 threads (`engine/kokoro-say.py`, from the prototype), as `af_heart` until `/talk use <name>` picks another for every session and says a line in it. `/talk voices` lists Kokoro's 54, grouped American and British, female and male, or before Kokoro the Mac's, by accent. Claude reaches the same two through the plugin's `talk` tool when asked for a voice in words. No `uv`, a failed download, a sum that does not match, or a reply Kokoro cannot make: the Mac voice reads it, and the plugin says why once. Nothing of Kokoro is a dependency of grimoire.
- **Answering by voice.** `/talk` now speaks each reply, then listens for the answer and sends it as the user's own prompt (`$.prompt.submit` with `asUser`) once they pause for 2.5 seconds, counted from the last new word; `/talk read` only speaks. The listener is the prototype's Swift app, brought in whole (`listen/listen.swift`, with its talk-over code), built on first use into `~/.claude/grimoire-voice/VoiceListen.app` by `listen/build.sh` (`--out`, `--id`, signed with a designated requirement so grants survive rebuilds), and launched through `open` and a fifo relay, one listener per reply that follows both the mod and Claude Code's process. Recognition is on-device only: a locale the Mac cannot recognize itself refuses with its reason, and nothing falls back to a server. An answer the recognizer restarts in the middle of keeps its first half. Without the Xcode Command Line Tools voice stays read-only and names `xcode-select --install`; a refused permission, a failed build or a stop from the menu bar turn listening off with the reason, and replies are still read aloud. Any prompt that starts a turn stops listening for the answer, typed or from another session or a plugin, even during the listener's first build or once it has heard an answer: nothing heard is sent into that turn. The listener's log is emptied past 1 MB, and the state folder, which holds what was said, is private (0700, its files 0600): the relay, the mod, the listener and Kokoro each make it so, or tighten it. Its own tests (`listen/tests/run.sh`, audio made with `say` at run time and mixed by `tests/mix.mjs`) run it for real: an answer after its pause, a restart in the middle, noise and fillers that send nothing, an unsupported locale (exit 4), a stop (exit 5), and talking over Claude with headphones.
- **The smart pause and the band.** A sentence left open waits longer: when the answer's last word is a conjunction, a preposition, an article or a particle, as Apple's on-device language tagger (`NLTagger`, lexical class) reads it in its sentence, the listener waits 5 seconds instead of 2.5 before sending it. "like" counts too, since the tagger takes a trailing "like" for an interjection, as it takes "thanks" or "yeah". Both pauses are settings for every session (`/talk pause 3 6`, passed as `--pause` and `--open-pause`), and the system section asks Claude to answer an answer cut off mid-sentence with only "Go on.", never an action. `voice-listen --selftest` checks the open-sentence rule and the word splitter on tables, with no permission. A band above the prompt, from the prototype's visualizer, shows Starting, Listening, Hearing you (the mic level and the words heard so far), Claude is speaking (a wave), Paused and Not listening, from the listener's `state/live.json` (older than 2 seconds counts as gone) and the voice: drawn by a Client module (`hooks/meter.tsx`) in the desktop app and the terminal, one line of text elsewhere, polled every 120 ms while it shows and every second otherwise. It is on by default, and `/talk band off` hides it in every session. The listener's tests add an answer ending on a noun, sent at 2.5 seconds, and one ending on "like", sent at 5.
- **Talking over Claude on speakers.** While listening is on, the listener plays Claude's voice itself, through Apple's voice processing (`setVoiceProcessingEnabled`, other apps ducked as little as macOS 14 allows), which removes from the microphone only what the listening app plays. The voice writes each reply into `state/play/<reply>/`, made private by the mod: Kokoro a wav a sentence (`kokoro-say.py --queue`), the Mac voice one file (`say -o`), each renamed into place, then `end`; an `AVAudioPlayerNode` on the listener's engine plays them in name order as they come, and the recognizer gets channel 0 of a microphone with several. What lines up with the reply's words is their echo; two words of the user's own cut the voice while no echo has been heard, three once it has, and a stop word (stop, wait, hold, pause) at once. A cut stops the player at once and empties the queue, and the listener says so (`speaking` events, naming the reply, which also drive the band and stop the writer). A listener that ends first (stopped from its menu, failed, a prompt from another session, `/talk read`) leaves the rest to the mod, which plays it with `afplay`; read-only, and a reply during the listener's first build, play as before. Headphones in or out restart the engine and the recognition, keeping what was said (a recognition request is fed one format); while the engine is stopped the voice waits, never played on it. Another app's voice-processing capture (a call) holds listening, and the band says *Microphone in use*. `state/levels.log` records the microphone's level each tick while Claude speaks. `last.txt`, `playing.pid` and the marker process are gone. The listener's tests render the voice offline into `played.wav`, so nothing is heard, with Claude's echo mixed in 26 dB down: echo alone, with noise, and hyphenated ("ready-built") are never cut; talking over it cuts at once, with silence in the render from the cut on, and sends only the user's words, with a dropped word in the echo too; with headphones two words cut; "OK, stop" cuts at "stop" when Claude says "stop" too; a recognition replaced halfway through an answer keeps what was said before.
- **The roast offer.** When grimoire's roast starts while voice is off, grimoire-voice asks in a dialog (`$.ui.ask`): *Talk this roast through?* Voice on, Read-only voice, Not now, or Don't ask again, which is kept for every session (`$.store`) until `/talk ask-on-roast`. It hooks the roast's `skill.prompt`, as Claude Code 2.1.334 names it for `/grimoire:roast`, `/roast` and the Skill tool alike (`grimoire:roast`, read from the engine itself with grimoire loaded), narrowed to grimoire's plugin, so another plugin's roast is left alone. While voice is on, the roast's prompt asks for short questions, easy to follow by ear, one per message, each said with its recommendation and the choices; when the dialog has just turned voice on, the system section's words come with them, so this very roast speaks. Voice turned on from the dialog listens for the answer once the roast's first reply ends, and during its turn for interruption words only, from when the listener's first build finishes. A dismissed dialog, or a run with no one to answer it, is Not now; the dialog never shows while voice is on, or where voice cannot run. Grimoire core is unchanged.
- **Interrupting Claude by voice.** While Claude works, in any turn of the main agent while listening is on (a typed prompt's, another session's, a plugin's, a spoken answer's), the microphone stays on and a listener hears interruption words only (`--interrupt-only`): stop, wait, hold on, hang on or pause, a constant in `listen.swift`, opening what is said or one of its sentences, alone or after one word set off by a comma, said as an interjection, or "Claude" ("OK, stop", "Oh wait"). One says `interrupt` at once, and the mod aborts that turn (`$.turn.abort`, by its id, so a turn that has ended meanwhile, and the next one, are never stopped), stops the voice, waits for the turn's end, then sends the words said with it or right after, once, as the user's; "stop" alone sends nothing, and the answer is listened for as after a reply. Nothing else said while Claude works is sent, shown in the band or logged: chatter is dropped at each pause, and "I'll wait for the bus" is chatter. A prompt typed meanwhile wins over the words still to come; Esc, `/talk read` and `/talk off` stop the listener; a subagent's turn is not Claude's; an abort refused while the turn runs is said, and a new listener watches it. The listener never plays the voice while Claude works: a reply the mod reads aloud then is taken for its echo, so a "wait" it reads interrupts nothing. The band shows *Listening for stop*. The selftest gains the interruption rule's table; the listener's tests add chatter (nothing sent, no word logged), "stop" alone (`interrupt` within a second, nothing sent), "hang on, use the other file" (`interrupt`, then those words), chatter then "wait, use the other file" (only the latter), "wait" and "stop" inside a sentence (nothing), and the plugin's voice at full level opening on "wait" (its echo, nothing).
- **Several sessions and always on.** With voice on in several sessions, the microphone goes to the session whose reply finished last, once the person is not answering the one holding it and no other session's voice plays, after 2.5 seconds of quiet; a session without it starts no listener, even while Claude works there, and its band says *Mic in another session*. Voices, read-only ones too, play one at a time in the order their replies finished, and the session holding the microphone stops listening while another session's voice plays. The sessions agree through `state/mic.json`, `state/voice.json` and `state/voices/`, each written with `$.fs.write`'s version check, so two sessions never both take the microphone or both play; each listener plays only its own session's voice (`--play`), re-checks it still holds the microphone before it sends words or aborts a turn, and stops within 200 ms of losing it. `/talk off`, `/talk read` and the session's end let go of it, and a session whose Claude Code has ended holds nothing. `/talk always` (`$.store`) turns voice on, as `/talk` does, at the start of every session a person is at (the REPL, or once the desktop app attaches), never in a `-p` run or the SDK; `/talk always off` stops it.

## 0.54.1 — the map shows what the unattended loop really runs

The map's "Run it unattended" path lit `adaptive-replanning` as a step and dimmed `tdd` and `review`, as if the loop built without tests or review. The engine says otherwise. Every implementer's prompt hands it the `tdd` skill, and the precheck fails a behaviour change that touches no test. Every task passes a spec review and a quality review, two reviewers even under the `fast` policy, and each repository's whole branch is reviewed again before its gate. The loop never runs `adaptive-replanning`: it replans with its own brief, and that skill explains a replan.

- **The path now tags `tdd` and `review` "inside the loop"** in place of a step number, and `adaptive-replanning` "explains a replan". Its description says what the loop does: it builds each issue test-first, reviews it with its own panel and opens the PRs, and `crystallize` learns from them after the run.
- **`also` on a path** (`docs/site/map.json`): skills on the path without a step of their own, each with a short note. The drift check fails an `also` that names no skill, repeats a step, or leaves a note empty.
- **`adaptive-replanning` no longer lists the planner as an agent it calls on.** The skill explains how the loop replans and dispatches no agent itself.
- **Tests** (`scripts/build-site.test.mjs`, 34): the `also` rules.

## 0.54.0 — a public map of what grimoire does, rebuilt from the repository

grimoire had no page to point someone at: the README is long, and a newcomer could not see the pipeline, the roster and how the harness learns at a glance. There is one now, on GitHub Pages, and it cannot go stale on its own.

- **The map** (`https://laurentlouk.github.io/grimoire/`): one board you can drag, zoom and take full screen, drawn like a graph. The pipeline runs across it in seven colored stages, from setup to after the release, each with its skills as cards and arrows where one hands to the next (to-plan into to-issues, implement into tdd and launch-agent, graph into the views it feeds); a loop mark between Build and Review, and a dashed arc from Learn back to Design. Below the pipeline, the skills used any time, the roster by role (each agent's model and whether it writes code as badges), and the code graph's tools. Select any card to open its details: when to use it, what it does, who it calls on, what comes before and after, with a link to its source and a shareable address (`#skill/roast`). Two switches number the path you walk yourself and the one the loop runs unattended; search dims everything else. Under the board, the pipeline in order, the three stores and who writes them, the seatbelts for unattended runs, the live mod and the latest releases. Two voices: the serif tells the story (the wordmark, the ledes, the section titles), and everything technical is set in Roboto and Roboto Mono on surfaces that stay dark like an editor in either theme. A light and a dark theme, and a phone layout.
- **Facts come from the repository on every build** (`scripts/build-site.mjs`): each skill's and agent's frontmatter, the version, the graph tools from the registry the MCP server serves, the stores table in `AGENTS.md`, the seatbelts and the live mod's features in the README, the CHANGELOG's latest entries, and the commit. Only the layout (stages, colors, arrows) and the one-line taglines are curated, in `docs/site/map.json`, and edits there ship nothing to projects, so they need no version bump.
- **A new skill or agent cannot land without its place on the map.** The drift check's new group 12 (`site`) fails when `docs/site/map.json` leaves a skill or an agent out, places one twice, lacks a tagline, or names a skill, agent or chapter that does not exist, gives a chapter a color that is not `#rrggbb` or a group a layout the page does not draw (`stack`, `hub`, `grid`), or draws an arrow to a skill that is not on the map, and when a README or `AGENTS.md` section the page reads is gone. Each message says what to add and where.
- **Published by `.github/workflows/pages.yml`** on every push to main: it builds one self-contained page (the only outside request is Roboto, from Google Fonts) and deploys it. Once per repository: Settings, Pages, Source: GitHub Actions. Locally, `npm run site` writes `_site/index.html`.
- **Tests** (`scripts/build-site.test.mjs`, 32): the readers, every validation rule with its message, a description that tries to close the page's data block, and this repository's own map built end to end.

## 0.53.1 — the pre-push hook checks the mods: their types and their tests

grimoire-live is TypeScript, and its types are what keep the pane in step with `scripts/live.mjs`. Nothing ran its type check or its tests on its own: `npm test` runs `.test.mjs` files, CI has no Claude binary, and `claude plugin test` ran only when someone typed it. It had drifted already: four type errors in its own test file, which `claude plugin validate` reports as warnings and passes.

- **The pre-push hook checks each mod** (`mods/<name>/`) on the pushed commit, after the drift and evals checks: `claude plugin validate --strict` (a type error fails it, where plain `validate` only warns), then `claude plugin test`. About two seconds more. A failure names the ref, the mod and the check, and shows each type error with its file, or the failing tests without the passing ones.
- **It needs a Claude that has `plugin test`:** `GRIMOIRE_CLAUDE` when set, else `claude` on PATH, else the desktop app's own binary. Without one (an older Claude has no `plugin test`), the push goes through and says once that the mods went unchecked.
- **The four type errors are fixed.** The linked-worktree test's stubs return the engine's own shapes (a timer with no value, a stat with its kind, a process result with its truncation flags), so the check holds them to what the engine returns.
- **Tests** (`scripts/pre-push.test.mjs`, 41): a stand-in Claude covers a pass, a type error, a failing test, an older Claude and a missing one, so they run in CI. P-10 runs this machine's real Claude when there is one, on a real type error and a real failing test.

## 0.53.0 — the product from the user's side, what a plan changes before it runs, and what drifted after

The same talk asked for a map of the product as its users see it. Running the loop asked for the rest: a schema change or a new screen should be read before it is built, and what drifted from the plan should be shown at the end of every run, not found in a diff. All of it is checked without a model call, and none of it blocks a run.

- **User flows maps** (`docs/architecture/<name>.flows.json`, `tools/graph/lib/flows.mjs`): states a user sees, steps that move them (what they do, or what happens to them, with its condition), each tied to a screen, a feature of the feature map or a `path:line`, groups for the journey's phases, and rules the team agrees to (`never`, `always`, `after`). `graph.mjs flows check` checks the shape (a start, no state out of reach, no dead end, labels in the user's words, about 20 steps), the code (every screen the graph found in a state, every navigation the code shows drawn, sources and feature ids real) and each rule, a broken one with the shortest path of steps from a start, in the user's words. On 300 random maps every broken path is as short as a breadth-first search says. `flows draft` drafts a map from the screens and navigation the index already extracts; `flows touched` lists the states and steps a diff reaches, each with the path to walk.
- **A User flows tab in the graph page**: each map drawn as columns from the starts, coloured by group, ends double-bordered, steps back as arcs, labels kept off the boxes and each other; a state's passport; a rule's breaking path drawn on demand.
- **Deltas carry `flows` changes** (targets `[<map>/]state:<id>`, `step:<from>-><to>[#<label>]`, `rule:<id>`), with the same states as data and architecture changes (planned and built, pending, built differently) and the maps' unplanned changes. `graph_changes` ends with a *User flows* part.
- **Three pages of their own, each one self-contained `.html`**: *Discovery* (`graph.mjs render --view discovery`): the schemas and data models, the architecture and the user flows as they are, nothing drawn over them. *Before it runs* (`before.html`): the plan batch by batch, then the Data, Architecture and User flows tabs with the plan's delta drawn over today's models from the start, and the user flows rules as the plan would leave them, a rule it breaks named with its path before anything is built. *Built and drifted* (`recap.html`): the drift grouped by kind, each kind with what it means and what to do, each planned change's state, and the result drawn over the same models.
- **Change reviews** (`scripts/change-review.mjs`), written by orchestrate and implement on every run, each with its page. *Before*: each batch of the plan with its tasks and what it changes in the data model, the architecture and the user flows, what is there now beside what is planned (read from `graph_changes` per change), and the flows rules as they stand. *After*: the same changes against the branch, and the drift first: a planned change not built or built differently, a change nobody planned (data, architecture, flows), a change kept outside the plan, a broken user flows rule, a task planned and not landed, a replan, a halt. `ack` writes the acknowledgement into the delta (who, when, the change's hash: the graph page's own) and the review's `ack.json`.
- **grimoire-live 0.2.0 pops the review up**: a "grimoire changes" pane opens by itself once per new review. It draws the review's diagrams as SVG (`tools/graph/lib/review-svg.mjs`, written beside the report: the user flows map with the plan or the result over it, and the changed tables with each planned column marked), the drift as Markdown with what each kind means, each planned change with an **Acknowledge** button, **Acknowledge all**, and a button that opens the review's page. graph_changes' tool row gets a card: the plan against the code, summed over the data model, the architecture and the user flows, while the agent works; `/grimoire-changes` opens it any time. The live snapshot gains a `changes` part.
- **The runtime verifier and `explore` walk the user flows** a change touches and try to break every rule; an outcome the app gives that the map does not show is a finding against the app or the map.
- **A new skill, `user-flows`**, drafts or writes a map, refines it from the code, checks it, and replays a broken rule's path on the app: when it happens it is a bug, when it does not the map is wrong. `roast` drafts a design's flows changes in its delta, `to-plan` gives them slices, `implement` keeps the map true in the branch.

## 0.52.0 — corrections become checks, the app is run before the PR, and merged PRs are followed

A conference talk set the agenda (a team shipping 11,000 agent PRs a month at about 0.5% reverted): turn every correction into a deterministic check before it becomes prose, review what the running app does, and measure what happens after merge. Two live runs of the sandbox project (#15 and #16 in `docs/research/2026-11-30-loop-vs-solo.md` §9) and real data measured each change.

- **Findings name their class and the check that would have caught them.** Every reviewer gives a finding a `class` (the kind of defect, one name per kind: the review brief gives a starter vocabulary, and each reviewer sees the names its run has used) and a `check` (`lint`, `type`, `test`, `api`, or `none`). Review events journal them. `render-logs summary` lists the classes found in 2 runs or 3 times with a real check named as `checkCandidates` (`scripts/check-candidates.mjs`), and crystallize's first route turns each into a proposed check in the project and an entry in `docs/phasing-out.md`, never into another memory line. Run #15 named one defect four ways and no candidate added up. With the shared names, runs #15 and #16 surface exactly two candidates, the two defects the panel had rated differently since run #12: `unsafe-integer-sum` and `unescaped-terminal-output`, each `→ test`.
- **A runtime verifier runs the app, opt-in with the repo tag `runnable`.** It is a terminal lens that runs the features the branch touched, as a user would, from the repo's feature map (`docs/features.json`, checked and queried by `scripts/features.mjs`). Its summary goes into the PR's "How it was verified". On run #15 it gated on a total past 2^53 cents that crashed the CLI with a stack trace. The reliability lens had rated that defect a minor in the same sweep. It was fixed before the PR. It costs about 3% of a run (57–65k effective tokens).
- **Architecture diagrams declare rules.** `rules: [{ from, to, message, allow? }]` on a diagram says one component's code never uses another's. `graph.mjs architecture check` fails on every use at its `path:line`, with the message saying what to do instead. Files an `allow` glob names are counted as left to move off it. A branch's new uses are `forbidden` findings in `graph_changes`. On the sandbox, three layering rules held on all 14 earlier run branches, and a planted import was caught in under a second with no model call.
- **What merged PRs became** (`scripts/outcomes.mjs`). It reads git alone: per merged PR on the base branch, whether a later commit reverted it, and whether a fix within `--days` rewrote lines `git blame` gives to its own commits (test files and files most commits touch never count). With `--ledgers` it judges only the loop's PRs, by run and version. On grimoire's own `main`: 94 PRs, 0 reverted, 15 fixed forward (16%).
- **Silenced checks and workaround comments are listed for review.** One quality reviewer and one terminal reviewer run a fixed command that lists the lines a change added to disable a lint or type rule, skip a test, or defend a workaround in a comment; the brief makes each a major unless the cause lies outside the task. Implementers are told to fix causes and name an out-of-scope one in their concerns, and never to copy a pattern `docs/phasing-out.md` retires.
- **The tdd skill adds one property test per invariant or state machine**: seeded, a few hundred cases, under a second, no new dependency, never a campaign.
- **A new skill, `explore`**, uses a release like a user from its feature map and files each defect it reproduces, searched against the open issues first, labelled `explore`. On run #14's build, which had passed the hidden suite and the whole panel, it reproduced the 2^53 crash in 89k tokens. `review` may queue `gh pr merge --auto` only for a repository that opts in (`repos[].autoMerge`: `"explore"` or `"all"`), after a clean review, never for a crystallize PR. Off by default.

## 0.51.0 — the loop starts in half the time, ships check what they are handed, and the engine sheds a stage

Three live runs of the sandbox project measured this release (runs #12 to #14 in `docs/research/2026-11-30-loop-vs-solo.md` §8). Run #12 started its first implementer 48 s after launch, against 99 s for run #11, and cost 1.74M effective tokens against 1.90M. Each had one fix round; without it, that is about 1.58M against 1.73M. Run #14 built the project in 5.7 min for 1.52M with no fix round, its first implementer at 42 s: 12% under run #11 without its fix round. Both complete trees passed 52/52 on the hidden suite. Run #13 halted on the machine, which the start-up now checks for (below).

- **The index runs its two scripts from disk.** On run #11 the index's planner retyped the environment check and the reconcile script: 7k output tokens and about 30 s of a 62-s dispatch. The fast path now wraps every long script of a prompt, each with its own nonce and SHA-256, and the index still reads its brief first. On run #12 both printed `PULL ok`, and the index took 40 s and 3.8k output tokens.
- **The harness context is one command** (`scripts/harness-context.mjs`). A haiku used to follow four steps by hand (memory files, earlier ledgers, policy history, learned facts): 31 s and 81k effective tokens on run #11. It also read `memory/` and `runs/` relative to the session's folder, not the run's root, so a project launched from another folder had its memory read from the wrong place. The command reads them from the root and prints the reply's JSON: 5 s and 38k on run #12. The four steps stay as the fallback, anchored at the root. A memory returned as a pair of quotes is empty.
- **The first cycle is hydrated beside the index** (`hydrateEarly`, default on). It needs nothing from the index but its list of issues, yet it waited for the index and the preflight: 27 s of run #11's 99. Once the harness context is in, one hydration lists the project's open items itself and hydrates the unblocked ones (at most `maxPerRepo` a repo) and up to `hydrateAhead` blocked only by them. Before its first cycle the loop takes those tasks, checked against the index: one the index does not list as pending is dropped, a blocked one waits as a prefetch does, and an issue left out is hydrated by the cycle. Input problems or no reply take nothing. It is off with claims (a tracker write the preflight must clear first) and with a `resumeState` (the tracker still lists work an earlier attempt landed). A run the start-up refuses has paid for this read-only hydration.
- **The session probe runs at the root.** Its `git -C .` ran in whatever folder the agent started in: on run #12, another checkout. So the run's checkout roots, and every path it scrubs from what it publishes, were that checkout's.
- **A ship never pushes a head the run did not land.** Heads were format-checked and the pushed SHA compared, but a landed head was never checked against the run branch. One from another branch that descends from it is a fast-forward, and went through. Now a head that is not on the local run branch is refused (`PUSH ok=0 step=head`). The engine logs it, counts it as a failed push, and asks for no environment check.
- **A ship or seal leaves another branch's PR alone.** The ship's PR read now carries the PR's head branch. A known URL whose head is another branch (a number retyped one digit off when the fast path is missing) is left untouched (`FOREIGN`): no description, comment or claim. The run branch's own PR is looked up instead, and the engine forgets the URL. The seal checks the same before it puts the state marker back. The ship script grows about 500 bytes, and its size bound moves from 9,350 to 9,500 besides paths.
- **The reconcile script is a stage of its own** (`workflows/stages/reconcile.js`, built as `dist/reconcile.js`). The engine's build was 446,860 bytes of the Workflow tool's 524,288, growing about 8 KB a round. The engine now runs the reconcile generator through the runtime's `workflow({scriptPath}, args)` before it dispatches anything: the move took 11 KB off the build, which is 439,678 bytes with this release's other changes. A stage shares only its arguments and its return value, and both sides check one `api` number. A stage that does not run, or answers another api (a stale copy), refuses the run with nothing dispatched (`engine_incomplete`). `scripts/build-engine.mjs` builds and checks stages like the engine. `{stagesDir}` names another directory; by default it is the build directory beside the briefs, which the skill's copy of `workflows/` already holds.
- **A checkout outside the session's worktree is write-probed at start.** Claude Code refuses an agent's Edit and Write on a file of another git worktree than the one a worktree session runs in; Bash is not checked. On run #13 the sandbox sat in another worktree. The implementers happened to write through Bash and landed, then an opus fix round's first Edit was refused, and a replan spent 361k effective tokens finding why. The session probe now prints the checkout the session runs in. When the root or a checkout lies outside it, each agent type that edits files writes one file there with its Write tool in its preflight, then deletes it. A refusal stops the run before any implementer (`write_refused`) and names the fix. Nothing extra runs when every checkout is inside the session's.

## 0.50.0 — the narrow agents, measured live; what they still paid, removed

Run #9 was the first live run in a session that loads 0.49.0's agents (`scribe`, `planner`, the allowlisted team agent, the reviewer). It built the sandbox project in 6.5 minutes for 2.06M effective tokens, against 9.0 minutes and 3.36M for run #8 on the default subagent. The tree passed 52/52 on the hidden suite, and every fast path printed `PULL ok`. The kinds that moved to a narrow agent went from 2.14M to 1.08M, a third of run #8, as estimated. Runs #10 and #11 measured this release: 1.90M each, with a fix round apiece, about 1.73M without it (16% under run #9). Their 13 mechanical receipts were read right 13 times, after one change in between (below). Details: `docs/research/2026-11-30-loop-vs-solo.md` §7.

- **The index and the harness context start on the planner.** They were the last dispatches on the default subagent: 357k effective tokens on run #9, 17% of the run, each starting at 65–76k against the planner's ~20k. The preflight comes after the index, so the planner is tried at once. Its first reply is its probe, and a planner that returns nothing has the same step sent again on the default subagent. The index uses it only when the tracker hint names a CLI, and a planner that answered is not probed again. `{preflight: false}` keeps the default subagent everywhere.
- **A mechanical step runs its fast path first, and reads its brief only on `PULL missing`.** On run #9, the brief Read was a whole turn of every scribe dispatch: about 3 s, the brief, and what the runtime attaches after a first tool call (a folder's `AGENTS.md`, the session's MCP instructions). That came to 7–11k effective tokens a dispatch. The 13 mechanical dispatches went from 509k on run #9 to 343k on run #11.
- **A mechanical step replies with what its script printed, and the engine reads it.** Without its brief, a scribe mapping its output onto per-step fields got 6 receipts of 13 wrong on run #10. A ship that printed `PR ok=1` was reported as a failed PR step, so the run stopped updating its PR. Every ship got a DELTA receipt with no DELTA step, and three flushes reported `landed: 1` with no `LANDED` line. Every copied value was right. Journal flushes, ships, seals, SYNCs, environment checks and the ledger now all ask for one shape, `output`: the printed lines, verbatim. The engine reads the receipt from them into the same objects as before, and a reply in the older shape is still read. Run #11: 13 of 13. One shape also gives the scribe's dispatches one cached start-up.
- **A `push:<repo>` environment check**, beside `commit:<repo>` and `remote:<repo>`, at start and at every stall. Reading a remote is not pushing to it. A read-only deploy key or token, or a `remote.origin.pushurl` that is not the fetch URL, passes `ls-remote` and fails every ship mid-run. The check is a dry run to a probe branch with hooks off: it authenticates for a push and sends nothing.
- **A PR URL an agent copied back is checked before the next script uses it.** Ship and seal receipts, the gate and the index's reconcile all hand the engine a URL that the next `gh pr view` / `gh pr edit` acts on, so one mistyped number would edit someone else's PR. Only a plain pull-request URL is kept, and once a repo's run PR is known, a reply naming another is logged and not kept. A script that holds no URL finds the PR from its branch.
- **The journal writer's and the ship lock's files are checked with SHA-256**, like the fast path since 0.49.0. The check was a cksum, which catches a mis-copy but not a file made to match it (a test forges one with the engine's size and cksum). A machine with neither `sha256sum` nor `shasum` gets the code inline, as with a missing file.
- **A memory block the loop pasted is the file.** The team-agent template, the specialists and the reviewer said to read the memory file first, and the loop already pastes it into the brief. On run #9 every implementer, integrate and gate spent a turn reading it. Plugin agents load when a session starts, so this shows after the plugin is updated.
- **The orchestrate skill turns runtime isolation off when the project is not the session's repository.** It compares `root` with `git rev-parse --show-toplevel` of its own folder and passes `crystallizeIsolation: false` when they differ. In a sandbox run, a learning step isolated in the wrong repository rewrote another PR's description.
- **Measured and not done: a 1-hour cache for the scribe.** A 1-hour TTL writes at 2× instead of 1.25×, and the scribe's 5-minute cache never goes cold at its 30–60 s intervals.

## 0.49.0 — the loop starts small, stops retyping, and learns after the run

Three more live runs of the sandbox project (runs #6 to #8 in `docs/research/2026-11-30-loop-vs-solo.md` §6), each scored on the same hidden suite. Every tree passed its 52 cases. A run took 8.4 to 9.8 minutes and 3.36M to 3.46M effective tokens while buying up to two fix rounds the earlier runs never did, against 9.1 minutes and 3.81M for the best 0.48.0 run. The learning step moved out of the run: 58 seconds and 91k tokens, where it had been 13.8 minutes and 2.07M.

- **The learning step runs after the run, from its logs** (`crystallize`, default `'after'`). The run ends at its ledger and returns `harness.next`: the crystallize brief, built from what only the run knows (why it is worth learning from, the findings each fix answered, the ledger, the journal). `/grimoire:orchestrate` reports the run, then launches it in the background, so nobody waits on it for the run's outcome: on a live run it was 13.8 of 23.9 minutes and a third of the tokens, on opus, and it spent 80 tool calls re-deriving costs from agent transcripts. It now runs on sonnet (`crystallizeModel`), works from the logs within about 30 tool calls, and reports a disagreement with the design spec or plan instead of editing them. It still runs only when the run gave it something to learn from: a replan or a learning, a fix round, an escalation, a context question, a precheck that failed or could not run, an overturned or harness finding, a late or wedged writer, an environment failure, a halt. `'signal'` runs it inside the run on that condition, `'always'` inside after every run with a PR, `'off'` never.
- **Mechanical scripts are no longer retyped** (`pullPayloads`, default on). A journal flush, ship, seal or ledger is kilobytes of shell and base64 (journal chunks, run.json, PR bodies, the ledger) that the agent retyped character by character: about 1 dispatch in 10 mis-copied a payload (the checksum refused it and the loop resent it), and the typing was most of each dispatch's output and seconds. Such a prompt now leads with a ~1.2 kB script that takes the full one from the transcript Claude Code saves for every subagent, checks its SHA-256 against the engine's and runs it. On a live run every journal flush and ship took it, and a flush went from 22–33 s to 11–15 s. Without the transcript or `node`, or on a script that differs by one character (or a file planted to look like it), it prints `PULL missing`, does nothing, and the agent runs the full script as before. Once a flush confirms it, journal chunks grow from 3 kB to 12 kB, so fewer flushes carry the same events.
- **Narrow agents start small.** A subagent with no `tools:` line inherits every tool, skill and MCP server of the session: on a machine with many plugins, ~70k tokens before its first step, against ~14k for the plugin's reviewer, which declares its tools. That start-up was 60% of a measured run. The team-agent template is now an allowlist (file and shell tools and the code graph; `/grimoire:setup` adds the repo's own MCP servers and proposes it for an existing team agent), as are `migration-engineer` and `test-engineer`; the Skill tool is left out, and the implement brief names the `tdd` skill's file. `scribe` also skips the project's instruction files (`omitClaudeMd`), which a verbatim script never reads. A new plugin agent, `planner` (`tools: Read, Grep, Glob, Bash` and the code graph, sonnet), runs the hydrations and replans once the preflight has seen it answer, when the tracker hint names a CLI such as `gh`: an MCP tracker needs the session's tools.
- **Startup and tail run side by side.** The memory loader starts beside the index instead of after it; the ledger starts as soon as the gate returns, beside the seal (which only guards a resume on another machine) and the run's last journal chunk. Serial, the seal and the ledger were up to 85 s of a run's tail. The preflight no longer probes built-in agent types, which always resolve (one probe was ~65k tokens for an "ok").
- **Tracker moves GitHub Issues cannot show are never asked for.** With a tracker hint naming GitHub Issues or `gh` (and no Projects board), "in progress" and "in review" are known up front; on two live runs each was a dispatch that changed nothing. `trackerStatus.unsupported` lists any tracker's own.
- **A security lens in the terminal sweep** for repos tagged `cli`, `backend` or `infra` (`personas/security.md`). It first decides who controls each input, then looks only at input from outside the users' trust boundary reaching a sink (a terminal, a shell, a query, a path, a log), naming the input, the sink and the line. On a live run of a CLI that prints file content, no lens looked, and an outside review flagged its unescaped output.
- **A terminal-sweep fix runs on the tier its tasks needed.** The sweep's task had no model, so its fixes defaulted to opus: on a live run a two-line escaping fix took 118 s and 284k tokens. It now runs on sonnet unless a landed task of the repo needed opus, and escalates on a second round like any task's.
- **A run directory a writer retypes wrong no longer moves the journal.** The engine took the absolute run directory from the first writer's reply; on a live run a haiku dropped a segment of it, and every later flush wrote to a directory beside the real one. With a `root`, flushes now keep the relative directory, which their script resolves the same way each time after changing to the root; a reported absolute directory is used only once two writers agree on it.
- **The learning step names its repository in every `gh` call**, and touches no PR but the one it opens. Isolated in the wrong repository on a sandbox run, it rewrote the description of an unrelated open PR there.
- **A re-review after a fix judges the defect's class.** Every reviewer of the round sees the findings the fix answered and must try another input the same defect would reach. On a live run, a fix for "two amounts overflow the total" checked only the final totals, and the re-review passed it.

## 0.48.0 — the build loop, live-tested: it launches again, and it does less for the same result

A throwaway project was built by one agent with one review, and by the loop five times, each run fixing what the last one exposed. Every tree was scored on a hidden acceptance suite that no run saw (`docs/research/2026-11-30-loop-vs-solo.md`). All of them passed its 52 cases. The loop as shipped could not launch, and its learning half had almost never run. Across the iterations it went from 12.3 min and 4.31M effective tokens, with a wasted replan, a false dependency and no ledger, to 9.1 min and 3.81M, building in parallel on sonnet and writing its ledger. The review panel never found a gating defect, so the gains came from fixing what broke and cutting what agents did beyond the task.

- **The engine ships as a build.** `workflows/orchestrate-loop.js` (595 KB, a third of it comments) has been over the Workflow tool's 524,288-byte script limit since 0.23.0, so every launch was refused. `workflows/dist/orchestrate-loop.js` is the same code without its comments (`npm run engine:build`: tree-sitter strips them and proves the token stream unchanged; ~415 KB). Its last line stamps the source's hash: the drift check fails a stale or oversized build without a parser, and `engine-build.test.mjs` drives the build itself through a whole run. `/grimoire:orchestrate` launches the build.
- **GitHub-style ids.** A hydrator or replanner that writes `2` for the index's `#2` is matched on a canonical key: a valid hydration was dropped as `HYDRATION_MISSING`, and an opus replan was spent on it before any code was written. A replanned task's blockers are matched the same way, so one spelled differently no longer reads as already met.
- **Hydration can add a blocker the index missed, never remove one.** The index reads relations for the whole project at once; hydration reads each issue in full. A blocker hydration adds holds the issue until it lands. One it omits is kept and the disagreement journaled (`deps`), so a blocker spelled `1.1`, or an empty list, never reads as met. The false edge that had serialized two parallel tasks is kept out at the source, by the index's labelled listing.
- **Command lines an agent runs as given name the repo by its absolute path** under `root`: the precheck's fact sheet, the range and ancestry checks, review diffs, lane setup, integrate. An agent's `cd` that failed had sent a precheck's every git command into another repository.
- **A precheck that cannot run is skipped, never passed.** It answers `UNRUNNABLE`; the run logs, journals and counts it (`precheckStats.unrunnable`) and the panel judges the change.
- **The run ledger is one verbatim script with its own worktree.** It no longer asks the runtime for worktree isolation, which isolated it in the session's repository, where the guard refused the engine's own script: one ledger was committed in 13 real runs, none on 0.47.0. The branch and file the writer reports reach a shell line, so they are accepted only as a plain ref and a plain relative path, and quoted there. Crystallize keeps the runtime's isolation by default; `crystallizeIsolation: false` is for a `root` that is not the session's repository, where it creates its own worktree from its header.
- **Scripts survive an agent's own `cd`.** Every script that changes to the root opens with a bare `:` line: an agent that glued its own `cd <root> &&` onto the first line, in a shell whose `cd` is aliased away, skipped the root's assignment, and the journal writer read as missing for the rest of the run. The ledger script removes only paths built from literals, so Claude Code's own safety check, which refused its first version, lets it run.
- **A new built-in environment check, `shell:cd`**: a plain `cd /` in the agents' own shell. A profile alias such as zoxide's `--cmd cd` breaks it there. On 0.47.0 that sent an index into another repository's plan, a precheck into nothing, a journal writer into the wrong directory, and a gate's PR body into another checkout. The run refuses at start and names the fix: make the alias interactive-only.
- **The index lists blockers one labelled line per issue**, with the empty ones included. An unlabelled stream had paired one issue with another's blockers.
- **`scribe`**, a new plugin agent (`tools: Read, Bash`, haiku), runs the loop's mechanical steps: journal flushes, ships, seals, SYNCs, environment checks and the ledger. On the default subagent each step loaded the session's whole tool and skill surface (about 40k tokens cached, about 90k for a ship). It is used only once the preflight has seen it answer, so an older install keeps the default subagent.
- **The preflight probes the repo owners, specialists, the reviewer and the scribe**, not the resolve rung's four scouts: they live in the reviewer's namespace, and a scout that still fails only escalates its question.
- **Ride-along hydration** (`hydrateRideAlong`, default on). The issues waiting only on a cycle's picks are hydrated in that cycle's own dispatch, instead of a prefetch each. A hydration that fails with them aboard is sent again without them before anything halts.
- **Tracker status: a kind the tracker cannot show is asked for once.** GitHub Issues has no "in progress". The status agent says so under `unsupported`, and the run stops dispatching those moves (`trackerStatus.unsupported`).
- **Crystallize runs when the run gave it something to learn from** (`crystallize`, default `'signal'`): a replan or a learning, a fix round, an escalation, a context question, a precheck that failed or could not run, an overturned or harness finding, a late or wedged writer, an environment failure, a halt. A clean run writes its ledger and leaves crystallize for when the PR's review threads settle, which is the skill's own trigger. On a clean live run it had cost 14 minutes and 35% of the run's tokens (opus) for one memory fact. `'always'` restores it after every run with a PR.
- **run.json rides a journal flush only when the run's state moved** (a landing, the pending set, a replan, a learning, a fix round, a ship, the status) or its spend crossed another 100k output tokens. The final flush always carries it. Every byte is retyped as base64 by the writer, and that copy was what writers got wrong: 3 run.json writes were lost in 2 runs, none of them carrying anything new.
- **Implementers test what the task names, and stop what they start.** The hostile-shape timing and planted-secret tests are for input from outside the users' trust boundary (a repository the tool is pointed at, an upload, a network payload), not for a file people hand their own tool. The selector no longer sends new code to opus because it has no tests yet. On a live run an opus implementer spent twelve minutes on timing, property and mutation campaigns for a CSV reader, and left a mutation run burning a CPU core for three hours. The implement brief now says to leave nothing running.
- **The ledger is compact and gets a second chance.** Its JSON travels on one line, about 40% less for the writer to retype, and a writer that returns no ledger is sent once more (`ledger~r1`). On a live run, a 6-kB ledger copied wrong had left the run with no ledger and no crystallize.
- **The gate runs the engine's scripts as given.** The brief now says so: a live gate appended `cat > /tmp/x` to the lock script and waited two minutes on its empty stdin. A first run's missing run branch is reported as a first run, not as "could not fetch (offline, no access…)".
- **`upstreamIssues: false`.** For a sandbox or a test run, crystallize names each grimoire defect it finds in its report, and files no issue on the plugin's repository.

## 0.47.0 — grimoire live in Claude Code

- **`scripts/live.mjs`** prints one line of JSON: what grimoire is doing right now in a project. It lists the run in progress (or one that ended in the last 6 hours) with its task counts, the tasks in flight (step, agent, model, round), the last decisions, and the cost fuse. It also gives the briefing's headline and what the stuck watch flagged in the last hour. It reads the journal through the same parsers as `/grimoire:logs` and answers in about 130 ms. It holds ids, enums, counts and times only: never a ticket's title, a reason or a finding.
- **`grimoire-live`**, an optional mod and a second plugin in the marketplace (`mods/grimoire-live`), draws that snapshot in Claude Code: a pane following the run, the briefing above the prompt, the run and its cost on the status line, graph_diff's risk and reach on its row, and toasts when a run halts, nears its cost cap or goes quiet. It decides nothing itself; grimoire works the same without it.
- A `SessionStart` hook writes the plugin's root into `.grimoire/live/plugin-root`, only in a project grimoire already writes to, so the mod finds the script.

## 0.46.0 — the code graph on real stacks: routes and screens, ORMs, injected collaborators, React Native and monorepos, configuration keys, API contracts

An audit ran the graph on real open-source projects, about a dozen across both rounds (two NestJS apps, a FastAPI template, a Spring app, a Go service, a Rails app, a large Django app, a large React Native app, a monorepo, mobile apps on an embedded SQL store). It found the places where the map was blind or wrong, then each was fixed with fixtures and tests and measured again on those projects.

- **Injected collaborators are typed.** A class's fields take their type from a typed field, a TypeScript constructor parameter property, a Kotlin `val` parameter, a Python class annotation, or a field the constructor sets from a typed parameter. `this.svc.findAll()` now reaches the injected service. Before, it was linked to the calling class's own method: on two NestJS apps, self-loops went from 16 to 0 and from 41 to 2.
- **Routes and screens** (`graph_routes`, `ROUTES_TO`):
  - HTTP routes declared in Express, Koa, Hono, Fastify, NestJS, Next.js, FastAPI, Flask, Django, Spring, Go (net/http, gin, echo, chi, gorilla) and Rails, composed through their routers and mounts.
  - App navigation screens: file-based routers and stack/tab navigators.
  - Linked to every place that calls them by URL or navigates to them. A test calling a handler's URL is a test of that handler in `graph_impact`, `graph_diff` and `graph_overview`.
  - Only a route's own path template is ever shown.
- **Framework members and functions passed as values** (`REFERENCES`):
  - Rails `scope`, associations, `delegate`, `attr_*` and `define_method` are definitions. So are Python annotated class attributes and TypeScript/JavaScript class fields (a new `field` kind).
  - A function named as a value is linked by syntax: a route handler, a signal handler, a queued task, a callback symbol. Impact and test discovery follow it.
  - On a Go app, the tests reaching a handler went from 0 to 37.
- **React Native and monorepos:**
  - JSX renders are calls.
  - Imports resolve the way the bundler does: tsconfig `paths`/`baseUrl`/`moduleSuffixes`, babel aliases, workspace packages through their `exports`, folder indexes under any alias, platform variants (`.ios`, `.android`, `.web`), dotted names, assets.
  - Wrapped components (`forwardRef`, `memo`, `styled`, HOCs, stores) and tRPC routers are definitions.
  - On a large app, imports resolved went from 50% to 68%, and call edges were ×2.3 with half the name guesses.
- **The data model map reads the common ORMs:**
  - Rails `db/schema.rb` and Active Record models;
  - Django models;
  - SQLAlchemy, SQLModel and Flask-SQLAlchemy with Alembic revisions;
  - TypeORM entities and raw SQL in TypeORM and Knex migrations;
  - JPA entities beside Flyway;
  - Mongoose schemas.

  An association the database holds no foreign key for is a relation declared by the ORM.
- **The TypeScript ORM's query builder:**
  - Its queries list each table's readers and writers (columns named, joins, callers).
  - A table or a column is a `graph_impact` / `graph_search` target.
  - `graph_diff` folds in the data model's changes, so a removed or retyped column still queried is high risk. A not-null column added without a default lists the inserts that miss it.
  - `relations()` links are client-enforced relations.
  - Primary keys compare as not null.
  - Mobile SQLite clients are SQL clients.
- **Relations enforced by the client:** a schema-language ORM's relations under `relationMode = "prisma"` are kept, with their own line, and never raise a conflict against migrations without foreign keys.
- **Configuration keys** (`graph_config`): environment variables and config paths, names only, never a value.
  - Their reads in code across 13 language families.
  - Their declarations in env templates, compose files, CI workflows and app config. A `.env` or credential file is never read.
  - The mappings the code states (`auth.secret ← AUTH_JWT_SECRET`).
- **API contracts:**
  - GraphQL, protobuf and OpenAPI files are indexed up to 4 MB.
  - Their types, fields, operations, services and rpcs are nodes.
  - Resolvers and gRPC implementations link by `IMPLEMENTS`.
- **Honest statistics:** an untyped method call linked only because its file is imported is an `import-guess`, counted with the name guesses. On a large Django app, `Fulfillment.save` no longer shows 1,011 callers.
- **Fixes:**
  - YAML flow lists closing at their key's column parse, and a broken file reports its real error line.
  - A key-value cache's commands wrapped by the app (`promisify`, pass-through functions, across files) are read.
  - A settings file's secret, password or token constant is no longer kept in the index: only constants a table can be named by are.
- **A multi-agent review** (resolution, routes and config, data, security, integration and performance) re-ran every claim on real projects and fixed what did not hold:
  - *Resolution narrows to what the syntax shows.* A `self.a().b()` chain is the object's own. A type from a dependency or a test mock is never the repository's. `super.m()` resolves up the supertypes only. A bare call reaches closures. Parameters and callback locals are never references. On a large app, name guesses halved (unique-name 517 → 284, ambiguous 1036 → 490).
  - *Routes:*
    - `methods=` is read as a tuple or a set.
    - A file router's declarations, generated route trees and URLs in types are no call sites. Generated clients and table-driven tests state their method.
    - Navigators' `getComponent` is read.
    - Rails `%i[…]` lists and bare actions are read.
    - A file-based app router serves one root per package.
  - *Configuration and contracts:*
    - Env reads across line breaks, one-hop helpers, config factories and CLI flags are read. CI-only and framework-owned keys are listed apart.
    - Node gRPC `addService`, servicer subclasses and resolver mixins are linked.
  - *Data:*
    - `graph_diff` flags a column an ORM maps that is removed while code still names its attribute (high risk). It lists the creations that leave out a new not-null column, and the schema-vs-migration conflicts the diff creates.
    - SQL in migration files is no longer read as queries.
    - Fixes for TypeORM, Alembic, SQLAlchemy, Django, Mongoose and Rails. A named unique constraint and its index are one element. ClickHouse SQL is named and not read as MySQL.
  - *Security:*
    - A constant is kept only when it can name a table (an allow-list, token and high-entropy values refused).
    - Module-resolution configs are read guarded: no credential file, no link out of the repository, no device, a 1 MB cap.
    - Multi-line config values are skipped.
    - Route paths keep their template only.
    - The TypeScript ORM's defaults keep no literal text.
    - Hostile wide or deep files index in milliseconds, not minutes.
  - *Integration:*
    - Editing a `package.json`, a tsconfig, a workspace file, `go.mod` or `Cargo.toml` re-resolves its repository.
    - `graph_impact` on a key a definition also names answers both.
    - `graph_diff` lists routes removed or moved that are still called (high risk).
    - One test walk is shared by symbol, overview and diff. Ordering is deterministic.
  - *Performance:*
    - `graph_diff`'s base model is cached on disk and reuses the index for unchanged files. A cold diff on a large project went from 4–6 s to 1–2 s.
    - The data extractors reuse the code pass's trees.
    - The routes walk is skipped for files that cannot hold one. A full index costs about +30% CPU against the previous release instead of +60%, for the maps this release adds.
- Index schema 26: the index rebuilds once.

## 0.45.0 — one data model diagram for every store: key-value tables and caches drawn like SQL, and the links no key states

The Data tab drew an ERD per SQL store and a grid of unconnected cards for everything else, so the model of a NoSQL project could not be seen as a model: a message's `guild_id`, a review's `ownerId`, a cache keyed by `{cartId}` all point somewhere, and nothing drew it. This implements the approved design `docs/specs/2026-11-09-key-value-diagram-design.md`, amended by its owner on 2026-11-20 to put SQL and SQLite in the same system (D10).

- **One visual system** (`lib/data-view.mjs`, `lib/data/layout.mjs`):
  - every store is drawn with the ERD's boxes: a header with the entity's name and its kind as a pill, keys marked, types aligned;
  - one line vocabulary in a shared legend: a foreign key solid, an inferred join long-dashed, a refined relation dashed, a name lead dotted, a search index's coverage thin.
- **A key-value table store opens as a diagram** (slice 1, the Fields switch of slice 3):
  - each table is a compact box: its `PK`, `SK` and `TTL` attributes, the attributes a line attaches to or named like an id, then *+ N more fields*. *Fields* draws them all.
  - its GSIs and LSIs are rows; its refined relations are lines (they were only listed);
  - a click opens the table's key card beside it, and *Cards* shows the cards as before;
  - with an overlay on, the cards are drawn, with a note.
- **Leads** (slice 2, D10; `lib/data/links.mjs`):
  - matched: an attribute, a SQL column no foreign key covers, or a key template's placeholder named like an id is matched to the one table of the same repository its stem names;
  - drawn dotted: never a foreign key, so its column gets no FK mark;
  - not drawn: a stem two tables share, listed as rivals;
  - replaced by a refined relation on the same column.
- **`graph_data`** with a store lists its *Leads*, *Ambiguous names* and *Links to other stores*; with an entity, its own.
- **Stubs across stores** (slice 4):
  - each entity of another store that a lead, a refined relation or a lineage claim reaches is a box at the diagram's right edge, on every diagram, the SQL ERDs included;
  - a click opens that store on that entity; past 12, one stub per store.
- **A key space's Diagram mode** (slice 5): templates are boxes, with their placeholders marked `KEY`, their fields and their lifetime; search indexes are boxes, with a thin line to each template they cover; placeholders naming a table are stubs. The prefix tree stays the default.
- **Refining the links** (slice 6):
  - a refine claim may name a key template's placeholder as a column (`shop:redis/cart:{cartId}`, `["cartId"]`);
  - `/grimoire:data-model` reads the leads and turns them into refined relations by reading the lookups that use them. New eval case `data-model-7`.
- Not yet: D9, the overlays drawn inside the diagram.
- **Review.** Four reviewers (link logic, security, the drawing, real schemas on four open-source projects) found these, fixed with a test each (`data-diagram.test.mjs` 1b): a table's own key drawn as a lead to its other declaration; a shared key space matched in the wrong repository; refined relations not drawn on a logical table's other declarations, and only on a multi-column claim's first column; leads drawn on a store deduced from queries that `graph_data` did not list; the "partition key only" hint on a line that ends at a sort key; plurals (`addresses`, `movies`), schema-qualified tables (`auth.users`) and exact key names (`issue_id`) missed; a name of 80,000 characters stalling every render (now linear); `graph_data`'s link lists uncapped (60 each, the rest counted); a cluster hash tag read as a placeholder. On the page, lines crossing a table read as leaving it: they now pass behind boxes that let them show through, from a port on their row, with stubs ordered by height; a stub to a key template opens its key space as a diagram, focused; the folded stubs say "+k more"; the diagram opens fitted; the key-value legend drops the foreign key entry and says the attribute types; the box pill repeating the store's kind is gone.
- Tests: `tools/graph/tests/data-diagram.test.mjs`. It covers the lead rule on hand-built models, then `fixtures/diagram` (a SQLite store, a key-value table store with refined relations, a key space with a search index):
  - `graph_data`'s links;
  - every diagram, the switches, a stub's click and an overlay's fallback;
  - escaped names, and a claim on a missing placeholder reported as drift.

  The key-card tests in `data.test.mjs` switch to Cards first.

## 0.44.0 — the code graph past its edges: what a change touches that the edges miss, the impact of a diff, the project at a glance

An agent about to change something asked `graph_impact`, then grepped, because the edges miss whatever is not a call or an import the resolver can link. On a fixture of such cases (`tools/graph/tests/fixtures/edge`) the old answer found 1 of the 5 places that name `createSession`, none of the 2 callers of a method reached through its interface, and no call on an untyped receiver. The graph now finds them itself, sorted and explained, and checks a whole diff the same way.

- **`graph_impact` beyond the edges** (`lib/reach.mjs`):
  - *dispatch*: a method's declarations on its interfaces, traits and base classes, whose callers may land on it, join the impact; the overrides and implementations that redefine it are listed;
  - *unlinked call sites*: the calls naming it that resolution left unlinked (receiver of unknown type, too many same-named definitions), as possible callers;
  - *mentions*: every other line of the project naming it (`git grep`, `.gitignore` and the graph's skips honoured, credential files never read), minus the lines an edge, an import or an unlinked site already explains, minus local bindings of the name. Each is classified, never quoted: a reference passed as a value, an unresolved import, a string key or prose, an object key, a property, config, markup, scripts, docs, comments. `mentions: false` leaves the search out.
- **`graph_diff`** (`lib/change.mjs`, `lib/symbols-aside.mjs`): the working tree (committed, staged, unstaged, untracked) against a base (`graph_changes`'s default; `base: "HEAD"` for what is not committed):
  - each definition added, removed, moved or modified, with its old and new signature, the base parsed through git in a child process, nothing checked out;
  - for each contract change (removed, moved, new signature), who still names it: linked callers in and outside the diff, unlinked call sites, mentions; for a renamed or removed file, the imports that still name its old path;
  - the files reaching the changed code outside the diff, dispatch, the overrides and implementations left unchanged;
  - the tests to run, the changed functions no test reaches, the tests the diff edits;
  - the files that usually change with the changed ones (git history) and are missing;
  - a risk line (high, medium, low) with its reasons.
- **`graph_overview`** (`lib/overview.mjs`): per repository its languages, definitions and tests; its modules, users first, with what each uses and the share of its functions a test reaches; its entry points; its most used definitions; its hotspots.
- **The index** reads JavaScript and TypeScript functions defined by assignment (`exports.x = function`, `obj.x = () => …`, `X.prototype.y = function`): a CommonJS library's whole public API was invisible. JSX text is a literal, kept as `…` like any string. The index's schema moves to 15: an older index is rebuilt.
- **`graph_search` with several words** (`session refresh`): each word in the qualified name or the path, a word starting a name segment ranked first.
- **Agents.** The team-agent template, `migration-engineer` and `test-engineer` run `graph_diff` against their `startSha` before they return, and fix or rule out in the code what it lists; `codebase-scout` starts on an unknown codebase with `graph_overview`. `AGENTS.md` says what the two tools cover past the edges; the reviewer still never uses the graph.
- Tests: section 6 of `tools/graph/tests/graph.test.mjs`, on the edge fixture copied into a temporary repository: each case the edges miss, a diff with a new signature, a removed function still called, a moved class, a renamed file still imported, a body change, an untracked file, a co-change gap, a clean tree, the overview, the several-word search, and a planted secret no answer quotes. Section 6b holds the cases a four-lens review found (CommonJS definitions, calls from another repository, a typed call beside an untyped one, a local bound to the method, a namespace-qualified callback, a keyword argument, a Ruby symbol, credential files, a 600 KB one-line data file, JSX text, a path with a space, a removed SQL file, a binary, a double move, a nested function, a rename into a skipped folder, overloads).

## 0.43.2 — crystallize: what the data model map (#74) taught

The crystallize pass on the data model map's 20 merged PRs (#73 to #110). Report: `docs/crystallize/2026-11-07-grimoire-data-model-map.md`.

- **`tdd`: input you do not control.** Code that reads what someone else wrote gets two more kinds of test as it is built:
  - its hostile shapes timed with wide headroom (overlapping quantifiers, deep nesting, a list scanned per item, expansion, a cache keyed by a path's spelling, fan-out);
  - a planted secret followed to every output, with errors that give a position, never the text.

  Code that models another tool's output takes its expected values from that tool's real output, kept as golden fixtures. Eight of the fourteen slices had a reliability blocker or major that only the reviewer's hostile-input probes found, and two had false conflicts that only running the tools exposed. New eval case `tdd-5`.
- **`review`: input the code does not control** always gets adversarial QA with a security review, and the reliability lens, whatever the profile: a property of the change, not a promotion by file. Adversarial QA also flags a check that runs after what it guards, or on a different reading of the input than its use. New eval case `review-9`. The loop's `break-it` persona and `implement` brief carry the same rules.
- **`data-model`** names the stores deduced from queries (slice 14): already read, never described again, and a lineage may name their tables. New eval case `data-model-6`.
- **Docs synced to the code:**
  - grimoire's architecture diagram gains the data model map, and the page server's second write (a delta's acknowledgements);
  - the data model map's spec and plan say what shipped, slices 14 and 15 included.

## 0.43.1 — a private project's names are replaced by neutral ones in the docs, the tests and the examples, and the drift check keeps them out

A private project's names had reached this public repository: the project's own name, its repositories' names, its tracker's team key, ticket keys and a link into its tracker, plus another private repository's name in two tests. They are now neutral placeholders. A ticket key keeps its number, so the changelog, the specs and the tests still point at each other. Nothing changes in what a project gets but the wording of a few examples. Only the current tree changes: git history is unchanged.

- **Where.** `agents/tracker-scout.md`, `skills/manager/SKILL.md` and its WorkItem schema, `skills/setup/SKILL.md`, a comment in `scripts/manager.mjs`, the eval cases of `crystallize`, `implement`, `manager`, `review` and `setup` (with the generated `evals/`), the manager briefing's spec and plan, the execution-policies spec, and the tests of the manager, the config merge, the guard and the loop. The tracker link is gone; its text stays as plain text.
- **The drift check keeps them out** (group 11, `scripts/private-names.mjs`). Every tracked text file, docs, tests and evals included, is lowercased and split into tokens, and each token is compared by SHA-256 against a frozen deny list, so the list spells no name. A name of 5 letters or more also hits inside a longer token (`<name>app`, camelCase `<name>Engineer`); the 3-letter team key hits only as a whole token, so a word that contains it never does. A hit is reported by file and line, never by the word. Binaries and files over 2 MB are skipped. The list is a tripwire against putting a name back by accident, not secrecy: a short word's unsalted hash can be brute-forced.
- **The check that the loop's prose names no product** (`workflows/tests/workflow-gates.test.mjs`) no longer lists the project's name, since listing it would publish it; the drift check covers it now, everywhere. Its vendor and stack names stay.
- Tests: `scripts/private-names.test.mjs`, on a synthetic deny list (made-up words, whole and joined, planted in a temp repository beside a binary, an oversized file and an untracked one), then the real list against the real tree.

## 0.43.0 — a key-value cache's key space, read from the commands in code, with the search indexes created from code and the infrastructure that runs it (#118)

A key-value cache was only a gap in the data model map ("imported, no extractor reads it"), or a store an agent described by hand. Its server keeps no schema, but the code that talks to it states the model: which keys exist, what each holds, which fields, how long it lives, which channels and streams carry messages, which search indexes cover which keys, and who reads and writes each. The map now reads it, as the least trusted kind of fact (`inferred`), never connecting to a server and never running the code.

- **Key templates.** The commands TypeScript, JavaScript, Rust, Python and Go code sends through the common clients of the protocol, read through the pinned grammars: each client's typed methods, raw commands, pipelines and transactions (each command counted), and scripts. A key is read from a literal, a same-file constant, a template literal, a format string, a concatenation, a local bound to one, a same-file function whose body is one key form (its parameters bound to the call's arguments), and a parameter every call of its function in the file binds alike. Each part code fills in is a placeholder named after its variable (`user:{user_id}:session`), compared without the name. A key with no literal letter is counted, never named.
- **What each template holds.** Its type from the command family, and a conflict where two commands disagree on it (the wrong-type error before it happens); the fields and JSON paths code names literally; lifetimes (the seconds when literal, else set in code) and a "no expiry found" lead for a template written with none; glob scans as reads; channels with their publishers and subscribers; streams with their consumer groups and consumers; a script's keys mapped into its body; readers and writers per function.
- **Search indexes created from code.** A literal index creation is a declaration code makes: its name, document kind, prefixes (the templates it covers) and schema. Searches and aggregations are its queries; an index nothing queries is a lead. A schema assembled by functions keeps the fields read from its literal pushes and says the rest is assembled in code.
- **The infrastructure.** Terraform (managed cache clusters and a chart release of the cache, each module instance evaluated as the table modules are), CloudFormation and Compose: engine and version, modules, eviction policy, persistence, keyspace notifications, databases, read only from what they state; a sensitive value, an auth token, any other value never read. One key space per instance the code reaches, tied to it by the environment variable the infrastructure or Compose wires to it (a build context resolved against the repositories' paths; a variable that names no repository ties only the one repository reading it); two repositories share one only through one instance. An eviction policy that may evict any key, on an instance whose written templates have no lifetime, is a lead.
- **Never a value.** Kept are key templates, field names, command names, index schemas and numeric lifetimes; a value, a payload, a script's literal, a query string and any part of a connection URL but its database index never are. A Python keyword argument is placed at its method's parameter, never read as a name; an object's spread contributes nothing, and pairs are never read past one. A secret planted at runtime is in no file under `.grimoire/`, no answer and not the page.
- **Bounded and scoped.** Reading arguments is memoized and budgeted (a chain of locals each holding several of the one before stays linear); a client bound in one function is no client in another; a name is the store's only as a whole name or the store's word with a client's; a cluster hash tag's braces are literal, never a placeholder.
- **Shown.** `graph_data` and `graph_status` say it; the Data tab draws a key-space card (the instance in its header, the templates as a prefix tree with their type badges, fields, lifetimes, leads, indexes, readers and writers; the indexes, channels and streams below; everything escaped). A client whose commands are read is no gap. `graph_changes` compares templates, their type and fields, the index declarations and the instance's settings, never access; a delta addresses templates, fields, indexes, channels and streams.
- The index's schema moves to 14; the extractors `redis-commands` and `redis-infra` are new; a `.tf`'s and a template's level carry a bit for a cache's instance. Docs: `tools/graph/README.md`, `skills/data-model/SKILL.md` (describe by hand only what is not read). Tests: `tools/graph/tests/data-redis.test.mjs`, a two-repository fixture (`tests/fixtures/redis`: a Rust service and a TypeScript service wired to one instance by Compose).
- **Limits.** A key built in another file, a key function across files and a schema built at run time are counted, not read. The Data tab draws no change overlay on a key-space card yet: the card lists the selected delta's changes with their states (`graph_changes` says the rest).

## 0.42.0 — the delta's SYNC before the gate is a scripted step with a receipt: one that fails or is skipped never ends in a refused push (#99)

Since 0.33.0 the ships commit the design's delta on the remote run branch, which the orchestrating checkout's run branch never gets. The gate's agent was told to run a SYNC script before its gate command to bring those commits in. If it skipped the script, its push was refused as a non-fast-forward at the very end of the run, for a person to push. The fetch and the merge had no time limit, and the engine saw the outcome only through that refused push.

- **Its own step.** In the repository that holds the delta, the terminal slot now runs `sync:<repo>` between its last ship and its gate: a cheap model (haiku, the ship brief's new *mode sync*) runs one fixed script. It takes no lock: by then the repo's ships are done, none of its tasks is pending or in flight, and ships push from their own worktree.
- **A receipt the engine reads.** The script prints one line, and the engine parses it: `SYNC ok mode=ff|merge head=<sha>`, `SYNC none` (`remote=0`: no run branch there yet) or `SYNC bad step=fetch|merge|branch|other: <why>`, with git's last lines under it. It is journaled as a `sync` event (the receipt, and what followed it: `gate`, `retry` or `push-skipped`), logged, and shown by `/grimoire:logs`.
- **Capped.** Each step that can wait on the remote or a hook (ls-remote, fetch, commit, merge, the delta's own step) runs under `to 60`, and the script under the ship deadline.
- **The gate prompt has no SYNC step.** On `SYNC bad`, or with no receipt the engine can read (a failed fetch and a missing receipt are tried once more), the gate runs its command without its push, lock or PR step; with no gate command it is not dispatched at all. The slot ends `SHIP_FAILED` with the receipt as its reason in `ungatedReasons`, never with a refused push. A failing gate command is still `GATE_FAILED`.
- **The checkout's uncommitted delta** (the design's, never committed; an acknowledgement made in `serve`) would stop the merge now that the SYNC runs before the gate's step 1 commits it. The SYNC commits it first, alone (`chore(data): commit <path> as the orchestrating checkout holds it`), and puts it back as it was if the merge fails.
- **Stricter about the remote.** A merge already in progress in the checkout, or a remote with no shared history, is `SYNC bad step=other`. The check that the remote holds the delta alone no longer follows renames, so a file moved onto the delta's path counts as another change.
- **The delta's path is never shell.** Its name comes from the spec's, which the repository chooses. The SYNC quotes it wherever it reaches the shell, passes it to git as a literal pathspec (`:(literal)`, `:(exclude,literal)`), and prints it in no line. The both-sides resolution, shared with the ships' carry-forward, now finds the delta among the unmerged paths by pathspec rather than by comparing git's text, so a name git quotes (a `"`, a letter outside ASCII) is still recognised.
- **Its cost, as the engine's.** `/grimoire:logs` books the `sync:<repo>` dispatches with the engine's own (`ENGINE_KINDS`), as it books the seal, never as a review lens named "sync".
- Docs: `workflows/README.md` (*The final wave*, the delta on the run branch, the journal), `workflows/briefs/gate.md` (no SYNC to run; *When the push is skipped*), `workflows/briefs/ship.md` (*Mode sync*), the data model spec. Tests: `workflows/tests/gate-sync.test.mjs` runs the real script against a git sandbox, one scenario per receipt: `ff`, `merge`, `none` (and `none remote=0` under `deliver: 'end'`), `bad step=merge` on a conflict outside the delta's path with the worktree left clean, and `bad step=fetch`. It also covers the checkout's uncommitted delta put back, a skipped SYNC with and without a gate command, a failing gate command, and the caps. Delta paths holding `$(…)`, a quote, a single quote and a backtick go through every path the script takes (a delta that cannot be committed, the merge, both sides, none, a fast-forward, a remote that holds more): nothing runs and every receipt parses. `bad step=branch` and both `bad step=other` cases (a merge already in progress, left alone; a remote that holds more than the delta) have tests of their own. The delta tests' SYNC cases now run the SYNC's own script, and `/grimoire:logs` renders each receipt.
- **Limit.** A ship that starts after the SYNC can still push a newer delta commit before the gate: a kept change of another repository's task, landed during the slot by a writer that was wedged. The gate's push is then refused, as before.

## 0.41.3 — the loop-durability tests hold on a loaded machine (#112)

`run-durability-hardening`, `-followups` and `-statewrite` passed alone and failed under a full `npm test`, which runs one file per CPU. They bounded lock breaks and waits by the wall clock, and their concurrency trials let a slow machine reach the writers' own give-up, or the harness's guard before it. Each property is now checked where load cannot move it. Test-only: nothing changes for a project.

- **A clock of the test's own.** The stale-lock break (H-6b) runs against a `date` whose seconds come from a schedule of its reads, and which writes down, at each read, whose lock stands. The holder's lock must stand at every read through +1 s and fall once the clock reads +2 s. The old 1–3 s window also passed a writer that counted its naps instead of reading the clock; this one does not.
- **Waits with no clock, counted.** Where `date +%s` fails (U-6c, U-6d), the break is checked in naps, each written down with whose lock stood then: it stands through the first second's 20 naps and falls before the give-up's 40. The ship lock's wait (U-10) ends after two counted 1-s sleeps. The hanging lane setup (U-2) is checked by the limit `to` hands perl: on a clock that jumps to the deadline's last 2 s once the ship worktree exists, it must be those 2 s, never the setup's own 180.
- **The trials that count writers inside at once** (H-6a, U-6a, the W-2 and W-3 races) give their writers a stale age no load reaches. A starved waiter no longer gives up and writes beside the holder (a race of 13 flushes rolled `run.json` back that way). The guard against a hung writer now comes after the writers' own give-up: the old 40 s killed waiters, holders among them, that the mutex was still letting in.
- **The big reconcile** (H-2d) runs on a 600-s deadline. Its output budget is under test, and the 90-s default cut the big repo's job short under load.

## 0.41.2 — a refined relation is compared with a deduced store's joins as joins, never as a foreign key that does not exist (#114)

Since 0.41.0 a table deduced from the queries in code carries relations *inferred from a join*. The refine check compared a relation claim with them as it does with foreign keys, so its drift and its note named a foreign key no file declares, sending an agent to look for it.

- **Worded for what was compared.** A claim a join contradicts now says *a join inferred from the queries at `path:line` reads (owner_id) → accounts(id): the claim disagrees with it*, and one a join states *a join inferred from the queries at `path:line` states it*, the first line it was read at, the others counted. Foreign keys keep their wording.
- **Trust, by what the join knows.** A join whose referenced side is known (one side's column is `id`, or is named after the other table) contradicts a claim on the same columns to another target: drift, as spec D8 asks a claim to agree with any extracted fact, and how the check catches a claim the queries moved away from. A join whose direction was taken as written says only that two columns are equal, not which one references the other: a disagreement with it is a note, never drift (spec D2: `inferred` is the least trusted kind; a refined binding drifts only on a binding the code states at convention or above).
- **Every relation on the claim's columns is compared**, not the first: code that joins one column to several tables (a polymorphic owner) holds a claim one of them states; the disagreeing ones are said one by one, the first three, the rest counted.
- Docs: `tools/graph/README.md` (*The check*), the `data-model` skill (what a relation claim is checked against). Tests: a deduced store with a join and a claim to another target (the exact drift), to the same target (the note), a join taken as written (a note), one column joined to four tables, a join read in two statements, and the foreign key beside it unchanged.

## 0.41.1 — the code graph's signatures and calls keep no string literal's text: a signature stops at the body, and a literal in it or in a call's receiver shows as `…`

A definition's signature was its first source line, cut to 160 characters, so a one-line function put its whole body in the index: a password in an `ALTER ROLE`, a key in a `WHERE` clause or a URL. `graph_search`, `graph_symbol` and `graph_sql` then showed it. A call's receiver text did the same in the refs table (`fetch('…').then`, `"…".to_string()`), on any line, not only one-liners, and so did a C macro's value and the key of a call by a string key (`handlers['…'](x)`). The data model map already keeps only identifiers (#106); the code graph now follows the same rule.

- **A signature stops where the body starts**: the name, parameters and return type (`pub fn token() -> String`, `def token(scope="…")`, `func Token() string`), in every language with definitions, Kotlin's unnamed bodies included; a C or C++ macro stops before its value (`#define TOKEN(x)`).
- **No string literal's text in a signature or a call**: a string, template, character or regex literal in a signature (a parameter's default, an annotation's argument) or in a call's receiver is kept as `…` between its delimiters (`'…'`, `r#"…"#`, `f"…"`, `"""…"""`, `/…/`); a heredoc or a delimiter-less literal is kept as `…` alone. A comment is dropped. A call by a string key is no call to a name. Numbers are kept, and so are module paths (`import`, `require`, `#include`), which resolution reads.
- **Calls resolve as before** where a receiver holds no literal or comment: it is unchanged. One that held them is shorter, so the 80-character cut keeps more of it, and two calls whose receivers differ only by a literal are one ref (they resolved alike). Extraction takes about 13% longer.
- **The index's schema moves to 13**: an older index is deleted and rebuilt once (emptying its tables would leave their text in the file's free pages), so the literals it held go with it.
- Docs: `tools/graph/README.md` (*What it holds*). Tests: a one-line definition in TypeScript, Python, Go, Rust, Java, Kotlin, C, C++, C#, Ruby, PHP and Swift, with literals in its parameters, body, annotations, receivers, a macro's value and a call's string key. Then TypeScript, Python, Go and Rust one-liners go through `graph_index`, every graph tool that shows a definition, the page and the index's bytes, and an older index full of literals is upgraded with none of them left in a byte.

## 0.41.0 — the data model map deduces a SQL schema from the queries the code sends, for a database nothing in the repositories declares (data model map slice 14, #106)

A database that lives only in production, with no migrations, dump or schema in the repositories and reached by raw SQL, had nothing for the map's readers: it was only listed as a gap, through its client imports. Yet the statements the code sends state most of its model. The map now reads them, as the least trusted kind of fact, `inferred`: never connecting to a database, never running the code, never overriding a declaration.

- **An inferred extractor over SQL in code** (a new extractor in `lib/data/extractors/`), found by content (a query call beside SQL text, or a SQL client import: bit 64 of a source file's level), through the pinned grammars, in TypeScript and JavaScript (calls named query, execute, exec, prepare, raw, unsafe and the raw-query methods of an ORM client; `sql`-tagged templates; a config object's text), Go (the standard library's Query, QueryRow, Exec, Prepare and their Context forms, and the extension library's Get, Select and named forms, the SQL wherever it sits among the arguments), Python (execute and its siblings, the async driver's fetch methods, a data-frame library's read_sql, a toolkit's `text(…)`) and Rust (a query macro, its typed form after the type, the query functions with or without a turbofish, the embedded driver's execute and query methods). The SQL: a literal, a same-file constant that nothing can change (a `const`, a Go `const`, a Python module-level ALL_CAPS name assigned once; never one a parameter or a local shadows), a concatenation, a format string. Prose is no SQL (a capitalised verb is read only in one case style to the statement's end). The content filter run on every source file is linear, and a file is read in one walk down its tree, within 10 s.
- **Inert by construction**: whatever code fills in (a template's `${…}`, an f-string's `{…}`, a format verb, a concatenated variable) is a parameter, never evaluated; a table or a column named by one is never a table or a column, only counted; every parameter style is one (`?`, `?1`, `$1`, `$name`, `:name`, `@name`, `%s`, `%(name)s`). Only identifiers are kept, never a literal's value: a `"…"` in a value position (a string in MySQL, and in SQLite where no column has its name) is never a name, and a backslash before a closing quote, which only some dialects read as an escape, ends the statement's reading there; what is not read is noted by its line, never its text. Test code is counted, not read.
- **A statement reader** (a new reader in `lib/data/readers/`) on slice 12's splitter and tokenizer: SELECT with CTEs (a CTE's name read as no table), subqueries, derived tables, unions; INSERT with its column list, `INSERT … SELECT`, the MySQL and SQLite upsert forms; UPDATE with Postgres' `FROM` and MySQL's joined form; DELETE with `USING`; TRUNCATE; RETURNING; ON CONFLICT; ON DUPLICATE KEY UPDATE. Aliases, qualified names and correlated subqueries are resolved within a statement; a bare column only where one table can hold it; a table named like a keyword is a table, a system catalog never one, and what does not read as a table ends a FROM list; `SELECT *` reveals no column; output aliases, functions, keywords, typed literals, interval units and cast types are no columns. Bounded and linear: 256 KB a text, 200 statements, 20 000 tokens a statement, a nesting of 64, capped facts; a hundred thousand parameters, deep nesting and an unterminated quote stay bounded.
- **What it deduces**, each with the `path:line` of every statement that shows it: tables; columns; relations *inferred from a join* (ON, USING, an implicit join, a correlated subquery; a conjunction of equalities only; the `id` side referenced), never foreign keys; unique keys from an `ON CONFLICT` target; lookup columns (WHERE equality, `IN`, `= ANY`, ORDER BY), a lead for an index, never an index; readers and writers per function, through the code graph's symbols. Types (but for the casts the code states), nullability, defaults and other constraints stay **unknown**, and say so.
- **Store identity and trust** (spec D2): per repository, never across two without evidence. A file's dialect is its client's, else a type naming the database, else the repository's clients', else its SQL's own markers. Its queries **attach** to a declared SQL store of the repository only on evidence (the same client, the module they share; being the only declared store of its dialect or of the repository attaches only when the queries name a table it declares; a contradicting dialect never attaches), saying how many of the tables they name it declares, and then only add an `[inferred]` conflict where the code names a table or a column the declarations lack, and access sites on the declared tables: the declared model wins. Otherwise they are a store of their own, `<repo>:sql (inferred, <dialect>)`, named by its clients, saying why it attaches to none. A client whose queries are read is no longer a gap (one whose queries are not read stays one, and a deduced store covers its own repository only). The branch diff never compares a deduced store.
- **Shown**: `graph_data` lists the deduced store labelled inferred (its clients, how its dialect is known, what stays unknown) and the queries attached to a declared store; a deduced table with its columns, keys, joins, lookups, readers and writers; a declared table with its readers, writers and `[inferred]` conflicts. The Data tab draws a deduced store as an ERD under a banner saying it is deduced from queries, not declared: dashed table frames, columns *seen in code*, nullability unknown, relations as dashed lines *from a join*; everything escaped. `graph_status` counts the files whose SQL was read.
- **The index's schema moves to 12** (a source file's level gains bit 64): an older index is rebuilt once.
- Docs: `tools/graph/README.md` (*SQL schemas inferred from the queries in code*, the gaps). Tests: the statement reader on every statement kind, parameter style, cast and hostile text; the trust rules on hand-built facts; the call sites per language; then a synthetic shop through `call()` and the page (a TypeScript service's tagged templates and a Go service's parameterised queries against one database, no migration), and the same shop once migrations are added.

## 0.40.0 — the data model map is refined in a checked file: lineage across stores, stores no extractor reads, local and production declarations of one table, every claim re-checked, drift never trusted, gaps listed (data model map slice 13, #87)

The map extracts what files declare. What no file declares now has a place of its own, written by an agent that read the code and checked by the script on every answer and every render, the way the architecture diagrams are.

- **A new skill, `/grimoire:data-model`**, mirroring `/grimoire:architecture`: read the extracted map (`graph_data`: stores, logical tables, item types, access leads, drift, gaps), read the code at each lead, write or update the refine file, run `graph.mjs data check` until no claim drifts, show the Data tab. Its evals cover a lineage and a described store, fixing drift, an equivalence, and the two requests it is not for.
- **The refine file**, `docs/architecture/<name>.data.json` beside the diagrams (`graph.architectureDir` moves the folder), with six claim lists, each claim citing `repo:path:line`: `lineage` (an entity of one store mirroring one of another, field pair by field pair), `relations` no foreign key states, `indexes` (what an index is for), `bindings` the script left ambiguous, `equivalences` (declarations of one table no evidence ties, each named as written: an exact name or a name template, and the file that declares it) and `stores` no extractor reads yet, described entity by entity with a citation per field. Validated strictly and bounded (1 MB, 16 levels, 2000 claims, 20 citations per claim, 500 entries per list, capped strings, only the format's keys, so a `__proto__` key is refused); errors say where, never what a file holds.
- **The check** (`lib/data/check.mjs`), on every `graph_data` answer, render and `data check`, through one entry every caller shares: each citation resolves inside its repository, its lines exist and name what the claim states (one of its names, letter case aside, never inside a longer identifier; a template by its longest literal part). It confirms names at lines, not meaning: a citation proves its line names something the claim states, not that the line shows the relation. The claim must also agree with the extracted model (its entities, fields, indexes and item types exist; a foreign key or a binding the code states at convention or above contradicts it; an equivalence's declarations exist under the names or templates stated; a described store is no store an extractor reads). A claim that fails is drift, listed with where and why, never drawn or listed as a fact; an equivalence's citations are checked before the model is grouped, so one that drifts groups nothing. Bounded in what it reads: each cited file once per check by its real path, at most 1000 files and 64 MB, a line scanned up to 4096 characters and 64 MB scanned in all, each limit a plain drift past it.
- **Equivalences group the declarations** they tie into one logical table, so their differences are conflicts with each declaration's `path:line`, and an item type bound to one is bound to all; the same equivalences group the base's model, so a branch's diff compares the code only. A key-value table that no item type, call, built name or infra variable reaches in the code read says *declared, no code uses this name*, never paired by a guess.
- **Gaps**: the datastores the production code reaches through client imports (the architecture's known databases, and the key-value SDK's clients) that no extracted store and no refined store covers are listed in `graph_data`, `data check` and the Data tab.
- **Labelled refined everywhere**: `graph_data` lists the claims that hold, then *Drift* and *Gaps*, answers for a described store or entity, and lists the refined facts about an entity; `graph_changes` re-checks the claims on the branch, so a branch that breaks a citation says so; `graph.mjs data check [<file>…]` exits 1 on drift or a file that does not validate (a gap is never an error). The Data tab draws drift as a badge and a list, lineage as lines from one store's entity to another's with their field pairs, the described stores as cards, a refined relation as a dashed line on its ERD, an index's purpose under its row, a key card's refined logical table and its no-code note; everything escaped.
- Docs: the skill, `AGENTS.md` (the Docs store holds the data maps beside the diagrams), the README (the skill, the data model), `tools/graph/README.md` (*Refined: what no file declares, checked*). Tests: the format, each claim kind and each way it drifts, the grouping, the note and the gaps on hand-built models, then a synthetic project through `call()`, the CLI and the page (a lineage across two stores, a stale citation, a described document store, a local table and its production template, an unread cache client).

## 0.39.0 — the data model map reads Postgres and MySQL migrations statement by statement, in each migration tool's order, and schema dumps beside them (data model map slice 12, #86)

Until now a Postgres or MySQL migration folder was found and listed, never read: only SQLite folders could be replayed, by the engine itself. The map now reads Postgres and MySQL DDL by hand, never running it and never against a database, in the order each kind of migration tool applies its files, and a schema dump as the store the database has.

- **A statement splitter and tokenizer** (a new reader in `lib/data/readers/`), one linear pass, each dialect's own rules: strings with doubled quotes (and backslashes where the dialect escapes with them), quoted names and backticks, dollar quoting (`$$`, `$tag$`), line and nested block comments, MySQL's version comments read as code and its `DELIMITER` lines, a generator's statement breakpoints, a psql meta-command line as a statement of its own, a migration tool's statement-block markers, a routine's `BEGIN … END` body kept whole (and split again at each `;` when it never closes, so it swallows nothing). Exported as the seam other SQL readers will use (the SQL a project's code sends).
- **An interpreter** for the statements that shape a store, replayed in order: `CREATE TABLE` (keys inline and table-level, foreign keys with their actions, defaults, generated and identity columns, serials, schema-qualified names; `LIKE`, `INHERITS` and `PARTITION OF` noted, not followed), `ALTER TABLE` with one action or several (add, drop and rename a column, change its type, nullability or default, add and drop constraints, rename the table; MySQL's `MODIFY`, `CHANGE`, `FIRST`, `AFTER`, `ADD INDEX`), `DROP TABLE`, `CREATE` and `DROP INDEX` (partial, an expression kept as its text), enums and their added and renamed values, schemas, views by name, sequences owned by a column, MySQL's `RENAME TABLE` and inline keys. Postgres folds unquoted names to lower case; MySQL's stay as written. Every other statement (`DO` blocks, functions, triggers, policies, row level security, grants, comments, `INSERT`, `SET`, extensions) is skipped and counted, per file, by kind; one that does not read is noted at its line, never with its text, and the replay is then not compared for what it lacks.
- **Each tool's order**: a journal when there is one; a migration tool's versioned files (`V<version>__`) by version, number by number (`V9` before `V10`), its repeatable `R__` files last by name, its undo files never; up and down files (the up ones alone); a file's up section alone; numeric and timestamp prefixes otherwise. A folder whose order cannot be decided is reported as such, never replayed in file-name order.
- **Schema dumps**: a `structure.sql` or `schema.sql`, or any file a database's dump tool wrote (by its header, whatever its name; a versioned migration stays a migration), is the store as the database has it: an artifact, declared beside the replay of the migrations next to it, listed first and shown first, the replay kept beside it (spec D2: where they disagree, as when a migration is newer than the dump, a conflict, never resolved by precedence). A dump's serials (an integer column with its own sequence's default) read as the serials the migrations wrote.
- **How the engines' names compare**: in a Postgres or MySQL store, the names the engine holds for one type compare as one (`int4` and `integer`, `character varying` and `varchar`, `timestamptz` and `timestamp with time zone`, MySQL's `int(11)` and `int`, `boolean` and `tinyint(1)`), a default without the casts the engine adds, a quoted number as the number; in MySQL a unique constraint and a unique index are one object, compared as the unique key it is.
- **An expression index's text** is now kept by the SQLite replay (from its `CREATE INDEX`) and the TypeScript table-builder schema (its `sql` template rendered as the tool writes it), closing the known gap: each golden project, its snapshot, its migrations (now read in Postgres and MySQL too) and its schema agree, conflict-free.
- **Checked against the engines** (a dev-time oracle, never at test time: Postgres 16 and MySQL 8 in Docker, the synthetic migrations applied and their catalogs compared with the replay; their own dumps kept as fixtures the tests read beside the migrations). The differences the reader keeps on purpose, as declared rather than as the engine has them, are listed in the README.
- **What the engines write compares as what the migrations wrote**: a Postgres default or an index's expression in one normal form (the casts the engine adds, a `public.` prefix, redundant parentheses, `interval '1 day'` and `'1 day'::interval`, a number by its value, `B'…'` and `E'…'` strings by their value, an array's dimensions; shown as written), shared by the reconciliation, the branch diff and a design's planned changes, which now compare types and defaults in the store's dialect too. A qualified `COLLATE` (`pg_catalog."C"`) no longer loses a dump's table. The index MySQL builds for a foreign key is built by the replay too, marked as the engine's and counted apart (`+N implicit, for keys`); an unnamed functional index is named as MySQL names it.
- **A migration tool's own table** in a dump (the history or version table each tool keeps, by its exact name, and its schema where the tool sets one) is kept and noted, never compared with the migrations and never counted as one of the store's tables.
- **A dump's header states the dialect of the migrations beside it**, so a folder with no dialect marker of its own is read; a MySQL `DELIMITER $$` and `END$$` are no longer taken for Postgres dollar quotes. A migration tool's versioned files `V1`, `V1_0` and `V1_0_0` are one version (its trailing zeros dropped), so a folder holding two of them has no order. A routine body that never closes is reported where it opens; a constraint renamed or a check dropped counts as read.
- **Bounded**: 8 MB a file, 100 000 statements, 200 000 tokens and 5 000 elements a statement, a nesting of 256, 4 096 columns and 4 096 indexes a table, a work budget and 10 seconds a replay (past them it stops with a note, the facts so far kept); a megabyte of `(`, a million commas, an unterminated `$tag$` or comment stay linear, and so does a replay of tens of thousands of statements (a table's columns, indexes and the foreign keys pointing at it are found by name, never scanned). Both splitters now find each line once, so a file of one long line is no slower than one of many.
- **The index's schema moves to 11** (a `.sql` file's level gains 3, a dump's header): an older index is rebuilt once.

## 0.38.0 — the data model map reads SQL models the code declares: a TypeScript table-builder schema and a schema-language file, and shows where the schema was edited and no migration generated (data model map slice 11, #85)

A project that pushes its schema keeps no migration at all: its only statement of the store is the code. And where migrations exist, the code is what they are generated from, so a schema edited without generating one is drift nobody sees. The map now reads both kinds of code model, as declarations of the store their migrations go to.

- **A TypeScript table-builder schema** (a new code extractor in `lib/data/extractors/`, through the pinned TypeScript grammar, nothing evaluated). Found by content: a source file importing a SQLite, Postgres or MySQL core module of the ORM and calling a table builder; a barrel re-exporting relative modules is read for what it re-exports. Per unit, a config and the files it names (a file, a folder, a glob or a list, and what they re-export), else a folder of schema files. Read: tables (a schema's own `schema.table`, a creator's literal prefix and suffix), views by name, enums; each column's name (the builder's argument, else the key with the config's casing), its SQL type as the tool's snapshot writes it (`varchar(255)`, `timestamp (3) with time zone`, an enum's name, `int unsigned`, a custom type's `dataType()`), not null, primary key, unique, a reference with its actions (resolved across files), a literal or `sql` default as the snapshot writes it (a number as its value: `1.0`, `1e3`, `1_000`); `$defaultFn` and `$onUpdate` recorded as **computed defaults**, never evaluated; the third argument's indexes, unique indexes, partial and expression indexes, composite keys, unique keys (in SQLite the unique index the tool creates for them) and foreign keys. Columns spread from a shared object and built by a helper are read through them. The query API's `relations()` is app-level only: noted, never a foreign key.
- **A schema-language file** (a small hand reader in `lib/data/readers/`, and its extractor). Found by content: a file holding a model, view or enum block; a folder of them is one model, rooted at the file holding the datasource. Read: the provider (the dialect; nothing else of a datasource is kept, its url may hold a secret), `relationMode` emulating relations (no foreign keys modelled), models and their `@@map`, columns and their `@map`, the column type its migration tool writes for the provider (or a `@db.*` native type as written), `?` and lists, `@id` / `@@id`, `@unique` / `@@unique` / `@@index` as the indexes its migrations create (named as the tool names them, or `map:`), `@default` in the migration's terms (`now()` → `CURRENT_TIMESTAMP`, an enum value quoted), `uuid()`, `cuid()` and `@updatedAt` computed, `@relation(fields, references)` as a foreign key with the tool's default actions, an implicit many-to-many relation's join table (the two sides of a relation paired by its name, so a one-to-many beside a many-to-many is no join table), views, enums, `@@schema`; comments skipped. Bounded like the other readers (linear, 2 MB, a nesting of 32, capped lists); a block that does not parse is skipped and noted at its line, never with its text.
- **Store identity**: a TypeScript schema belongs to the folder its config's `out` names (the tool's default folder beside the config when unstated); a schema-language file to `migrations/` beside its datasource file (or the migrations path its config states). Those are the folders the snapshots and the migration replay read, so the schema, the newest snapshot and the replay are declarations of one store; a push-only project's store is named by where its migrations would go, so they join it once generated.
- **Schema edited, migration not generated** (spec D2): a column, a table, a key or an attribute the code model and the newest snapshot or the replay disagree on is a conflict carrying every side, never resolved by precedence, and named for what it is in `graph_data` and in the Data tab. A code model states what it can in the store's terms; what it cannot (a custom type, an expression default) is kept as written and not compared, and a table it cannot read whole is stated in part, so what it lacks is no conflict.
- **Checked against the tools themselves**: the two migration tools, run as a dev-time oracle on synthetic schemas (never at test time), generated migrations and snapshots kept as golden fixtures; each schema, read against what its own tool made of it, agrees with it, save the known gaps the README lists (an expression index's text; the newest beta snapshot format's arrays, integer primary keys and unique entries). Spreads of spreads and globs are bounded (a spread budget and a cycle guard; globs matched folder by folder, never through a backtracking pattern).
- **Shown**: `graph_data` lists the schema among a store's declarations, a column's computed default and enum, the store's enums at their lines; the Data tab draws the same. At a base ref the TypeScript schemas are parsed aside (once per extractor reading a file), so `graph_changes` sees a column a branch adds to a schema.
- **Configs are kept at a base**: a configuration an extractor reads (an ORM or migration config) is always kept when a base is read through git, whatever its content's level.
- **The index's schema moves to 10** (a source file's level gains the bits for a table-builder schema, a barrel and a schema-language file's models and datasource): an older index is rebuilt once.

## 0.37.0 — the data model map reads the key-value calls code makes: each index lists the functions that query it, or a lead that says what was searched (data model map slice 10, #84)

The infra says which indexes a key-value table has; only the code says which of them anything queries. The map now reads the SDK calls of Rust, TypeScript, JavaScript, Python and Go code, resolves each to the table it reaches, and puts it on that table's card: the functions that read and write it, each index with the functions that query it, and an index no call names as a lead, never a verdict.

- **An inferred extractor** (`lib/data/extractors/dynamo-access.mjs`, through the pinned grammars; the least trusted kind, never overriding a declared fact). Rust: aws-sdk builder chains from the client (`query()`, `put_item()`, `update_item()`…) or a builder type (`Update::builder()`…), with `.table_name`, `.index_name`, `.key_condition_expression`, `.update_expression`, `.projection_expression`, `.expression_attribute_names(k, v)`, `.item(k, v)` and their `set_…` forms; a chain of the project's own builder naming an index or a key condition counts too. TypeScript and JavaScript: an object literal with `TableName`, `IndexName` or `KeyConditionExpression` (an `UpdateExpression` text only beside the item's `Key` or given to an SDK call, never an ESTree visitor's key), its operation from the SDK v3 command it is given to, the DocumentClient method, a transaction leg, its declared input type, else the first call taking its variable after the declaration, within the block that declares it (one pass over the file). Python: boto3 calls with keyword arguments on a client or a `Table`, in place or through what it was assigned to. Go: `aws-sdk-go` and `-v2` input literals through `aws.String(…)` and `&x`. An accessor, a chain on another operation and an ORM's `query` are not calls.
- **What declares a table or an index is never a call**: a CreateTable or UpdateTable input, a GSI's or an LSI's declaration in code (`{ IndexName, KeySchema, Projection }`, `GlobalSecondaryIndex::builder()`, a `create_table()` chain, `types.GlobalSecondaryIndex{…}`), the table's administration (`createTable`, `describeTable`…). The GSI it declares stays a lead until a call queries it.
- **Constants, never by a guess**: a name of the file or one in SCREAMING_CASE is resolved through the binding's constants, a member only of a module imported whole; `process.env.X`, `cfg.X`, `settings.X` stay unknown. A file holding only string constants (an exported `const`, a module-level Python name, a Go `const`) is read for them, so another file's call can name them. Test code is marked by the code graph's test paths as well as each language's own marks.
- **What each call says**: its operation, what names its table, its index, its key condition's attributes, what an update writes (SET, REMOVE, ADD and DELETE paths, `#names` resolved through a literal ExpressionAttributeNames), a literal put item's attributes, its projection. A constant of the same file is followed (a Rust `const`, a TypeScript `const`, an object's or an enum's member, a Python module or class constant, a Go package constant); one of another file goes through the binding's constant resolution. Anything else stays unknown, never guessed.
- **Its table, never by a fuzzy match** (`lib/data/access.mjs`): the names the call's own table argument builds, else its function's, else its file's, matched as the item binding matches names (a template's literal parts, an environment variable the infra sets, a constant), production code over test code. A call naming an index keeps the tables declaring an index of that exact name; when none of the tables found declares it (only the call's own table argument outweighs the index), those tables stand in. Several at once are listed as ambiguous, the first three named. A call that could reach more than 5 tables is counted on each, never listed, and never turns the index it names into a false lead.
- **Bounded output**: a file gives at most 400 calls; a table lists at most 25 functions per index, 25 reading or writing it and 25 inferred conflicts, the rest counted; the page ships each way a call reached its table once. A call of unknown operation is counted apart, never as a write.
- **Each index**: the functions that query it, through the code graph's symbols (the innermost function, method or constructor holding the call, its `path:line` and its callers), or **"no access found (lead)"**, saying what was searched and what it may have missed: "no IndexName or index_name naming it in the indexed repositories; it may be reached through a constant built elsewhere, another repository, or a script". Calls naming it only on another table, or only in test code, are leads that say so.
- **A write the item does not state**: an attribute a call reaching one table writes that neither the item types bound to it nor its declarations state is an inferred conflict, `written` against `absent from the item`, both sides cited. It never becomes a field. Paths into a map, a list's elements or a type the shape does not expand are not compared, and a table with no item type bound says it was not compared.
- **`graph_data`** sums the access patterns in one line; with a table, each index with its queries or its lead, the functions that read and write it with their operations and what they write, and the inferred conflicts among the conflicts. **Key cards** draw the same: under each index the functions querying it or a lead pill, a *Reads and writes* list, the inferred conflicts; search finds a table by a function's name. `graph_status` counts the files read for access patterns.
- **Not compared at a base**: `graph_changes` does not diff access patterns yet (a base would parse its source files a second time aside); a base's files are not read for them.
- **The index's schema moves to 9** (a source file's level now has a bit for the access patterns, and `.js`, `.py` and `.go` files are inspected for them): an older index is rebuilt once.

## 0.36.0 — the data model map reads item shapes from Rust and TypeScript types and binds them to the key-value tables the infra declares, with a confidence, the evidence and the rivals (data model map slice 9, #83)

A key-value table's infra says its keys; its items' shape lives in code, and nothing states which type goes in which table. The map now joins them: the types code converts to and from an item, their fields as stored, and the table each is bound to, read from how the code names the table where it converts the type. Across repositories: the tables of an infra repository bind the types of the services that write them.

- **Item shapes, as stored** (`lib/data/extractors/serde.mjs`, `ts-types.mjs`, through the pinned grammars): Rust structs and enums deriving `Serialize` or `Deserialize`, with serde's rules (typeshare's, read again): `rename`, `rename_all` in every case style serde knows, `rename_all_fields`, `flatten`, `default`, `skip`, `skip_serializing`, `skip_deserializing`, `skip_serializing_if`, `tag` (a newtype variant's struct beside it), `tag` + `content` (each variant's value at the content key), `untagged`, external tagging, `Option` nullable, lists, maps, wrappers, newtypes and `transparent`. TypeScript interfaces and type aliases: `?` and `| null` nullable, literal unions as enums, arrays, records and index signatures, nested object types, `extends` and `&`. Nested fields by dotted path (`lines[].sku`, `prices{}.cents`, `payment.details.last4`). Types resolve within their own language: a Rust conversion never reaches a TypeScript type of the same name.
- **A bounded candidate set.** Only the types code converts to or from an item (`to_item`, `from_item`, `to_dynamo_item`, a turbofish, `marshall`, `unmarshall(…) as T`, an `Item:` member, `….Item as T`…) and those implementing a conversion are item types; a file's functions are kept only when one of them converts. A Rust or TypeScript file is read only when its content shows a serde derive, a type, a conversion, an environment read or a string constant, and again only when it changes.
- **Binding, in falling confidence, each with its evidence and rivals** (`lib/data/binding.mjs`): a mapper (the hook, no extractor yet: *declared*); an environment variable the code reads (directly or through a constant, of its file or another) that the infra sets to the table, in the function that converts the type (*convention*) or only its file (*name-match*); a name the code builds (a literal, `format!`, a template literal, a concatenation) that the table's name or template matches on its literal parts, the unknown parts wildcards, the table's last word spelt by the code (`format!("{}-shop-orders", stage)` and `"test-shop-orders"` match `{env}-{project}-orders`), in one function or one file (*name-match*). A conversion in test code ranks below the code it tests. Several tables at the best rank: *ambiguous*, each with the others as rivals. Below *convention*, drawn dashed. A type no table pairs with is listed as unbound.
- **No fuzzy matching.** Letters compare exactly: no case folding, no plural, no edit distance. `Orders` never matches `orders`, nor `{env}-{project}-orders`. A literal equal to an exact table name is evidence in its own repository only. A table only test code names binds no higher than *name-match*, and says *named only in test code*.
- **The environment the infra sets** is read where it names a table: a Terraform resource's `environment { variables }` (a table's `.name` by its address, or a value evaluating to its name or template) and a template function's `Environment.Variables` (`!Ref` to a table resource or its literal name; SAM globals, the Serverless Framework's environment). No other variable is kept, by name or by value.
- **One logical table, declared in several places.** The same name template in two stores, or an exact name a template matches (a local-dev `local-shop-orders` beside a prod `{env}-{project}-orders`): one logical table, and what its declarations disagree on is a conflict, local-dev against prod (a GSI the local-dev file still declares). A bare name is no evidence across repositories: two repositories each with their own `sessions` table keep two tables, each noting the other. A different naming (`Customers`) joins nothing: no rule states it.
- **Item fields on the tables.** A binding (not an ambiguous one) adds its type's fields to every declaration of the table, each with what each bound type stores there and its code line. `graph_data` shows the item tree, the bound types with their evidence and rivals, the logical tables and the unbound types; `graph_changes` and the delta address an item field as `<table>.<field path>` and report it added, removed or changed. **Key cards** draw the item as a tree with the keys marked, each binding (dashed below convention, its rivals), the logical table and its conflicts; the Data tab lists the item types per repository.
- **Bounded, and never in the way.** A type holding itself (a struct, a newtype, an alias, directly or not) is a leaf; each type's expansion is computed once per depth; an item keeps 400 fields and one model 200 000, cut and noted; types and tables pair per type and table, not per conversion and name. A failure while binding leaves every store answered, and `graph_data` and the page say the item shapes were not bound.
- **A base's code is read aside.** At a base ref, the Rust and TypeScript files are parsed in Liftoff-only child processes (`readers/code-aside.mjs`, in batches, bounded in time; a batch that fails is read again file by file, so a file that kills the reader fails alone), never in the MCP server's.
- **`graph_data` and `graph_changes`** say so in their tool descriptions: item trees, bindings with their confidence and rivals, logical tables, unbound types, item fields in a diff. A base's failures past the twentieth are counted, not listed.
- **The index's schema moves to 8** (`.rs` and `.ts` files are inspected for item shapes now): an older index is rebuilt once.

## 0.35.0 — the data model map reads key-value tables declared in Terraform, evaluated through the configurations that run their module, and never guesses what no file says (data model map slice 8, #82)

The data model map now reads key-value tables declared as Terraform resources: each instance of the module that declares them, through the wrapper configurations that run it (their inputs merged through their includes) or the tfvars beside it, one table per `for_each` key, each element at the line that states it. What no file states stays unknown, drawn as such, never guessed.

- **An HCL reader, by hand** (`lib/data/readers/hcl.mjs`, no grammar): blocks, attributes, literals, strings with their escapes, heredocs (`<<EOF`, and `<<-EOF` with its common indentation dropped), templates with `${…}` and `%{ if }` / `%{ for }` kept as expressions, lists, objects, `for` expressions, conditionals, operators, function calls; three kinds of comment. One linear pass; a text past 1 MB, a nesting past 64 levels or a read past 10 s is refused with its line. A file that does not parse is noted, and the others are read.
- **A small evaluator** (`lib/data/readers/hcl-eval.mjs`): `var.*` (the default, then the wrapper's inputs, then `terraform.tfvars`, `*.auto.tfvars(.json)` and a var-file, as Terraform orders them; conformed to the variable's type, `optional(T, default)` attributes filled), `local.*`, `each.*` under `for_each` (a map, or a set of strings), `count.index`, `dynamic` blocks, `for` expressions, conditionals, string templates and the common functions (`lookup`, `try`, `can`, `merge`, `coalesce`, `compact`, `flatten`, `toset`, `tolist`, `concat`, `contains`, `format`, `join`…). The wrapper's `include` blocks are found with `find_in_parent_folders()` among the repository's own files, their inputs merged as the tool merges them (bottom-up, the configuration's own winning; `deep` merging maps key by key and appending lists, `shallow` replacing whole inputs), their locals read when exposed; `read_terragrunt_config`-style reads and the path functions answer from the repository too. Nothing reads the disk, the environment or the network, and nothing runs. Bounded by a budget of steps, a depth, a string size and a deadline.
- **Unknown, never guessed.** Another configuration's outputs, an environment variable, a command, a data source, another resource's or module's attributes, the workspace, a function the evaluator does not run, an included file the repository does not hold (a git-ignored one, say): each is unknown, propagates, is kept in the model as its expression (`${dependency.search.outputs.sort_attr}`), is noted with why, and leaves its table not stated whole. A **name** with an unknown part is named by its **template**, its literal parts kept and each unknown part `{label}` (`"${var.env}-${var.project}-${each.key}"` → `{env}-{project}-orders`), carried as `nameTemplate` for binding to the names code builds, a later slice.
- **Found by content** (`lib/data/extractors/terraform.mjs`): a folder whose `.tf` files declare the provider's key-value table resource is a module; each wrapper configuration (the tool's own file name for a unit it runs) whose `terraform { source }`, its own or an include's, resolves to that folder is an instance of it; else each var-file beside it; else the module alone. A module out of reach (a git, registry or other remote source whose address names a key-value table module) is listed as found, not read, its address without credentials or query. Every `.tf`, `.tfvars`, `.tfvars.json` and `.hcl` file is a candidate; a test file, a lock file and the wrapper's cache never are.
- **What a table holds**: its name, its partition and sort keys, its `attribute` blocks (static and `dynamic`), each GSI (`hash_key` / `range_key`, or the newer `key_schema` blocks of a multi-attribute key; projection and non-key attributes) and LSI, its TTL (off unless said; an empty attribute kept as such), its stream and its billing (`PROVISIONED` unless said, as the provider documents). Each element cites the line that states it outside the resource's code (the inputs entry for that table, its GSI's object, a tfvars line, a variable's default) and the module's line as a second source. Nothing else is evaluated, so a tag, a policy or a secret beside a table is never computed.
- **One store per repository, grouped by exact name.** A Terraform table and a CreateTable file or a template naming the same table exactly are two declarations of one table, and their disagreements are conflicts; two instances whose names are unknown alike share a template.
- **Secrets stay out.** Only what lands in a table's model is kept: names, keys, attribute names and types, index names, the TTL attribute, stream, billing. A tfvars credential or a password in an included file's locals is evaluated in memory only if a table needs it, and dropped with the evaluation: tested absent from `graph.db` and the page. A note names what the source writes (an expression, a literal file or variable name), never a value it evaluates to. A data input that is a symbolic link to a file out of the repository is never followed: it is listed as found, not read.
- **A file that does not parse says only where.** Every JSON a data extractor reads (CreateTable files, templates, tfvars, snapshots, the migration journal, a delta) is reported as `not valid JSON at line N`, never with the engine's message, which quotes the text around the error; HCL errors carry no text of the file; a migration SQLite rejects keeps its error without the literal it quotes. This fixes the CreateTable and template reader too, which quoted it since 0.34.0.
- **Hostile values stop the evaluation, not the job**: a string that would grow past 1 MB stops before it is built, a value nested past 256 levels (200 for `jsondecode`) is refused, and the engine running out of room is a stop said in a note.
- **`graph_data`** says when a name is a template and when a TTL has no attribute; **`graph_changes`** compares a branch's wrapper inputs against its base, element by element, the change in one declaration named with its file. **Key cards** draw an unknown value as unknown (its expression, underlined) and a templated name with a pill; the inputs line and the module's line are both cited.
- **The index's schema moves to 7** (`.tfvars.json` files are inspected for Terraform now, not for tables): an older index is rebuilt once.

## 0.34.0 — the data model map reads key-value tables declared in CreateTable inputs and CloudFormation, SAM and Serverless templates, and draws them as key cards (data model map slice 7, #81)

The data model map now reads AWS key-value tables from the files that declare them, JSON or YAML, never from a database and never by evaluating anything: their keys, indexes, TTL, stream and billing, each at its line. Two files declaring one table are both kept, and where they disagree, the disagreement is a conflict.

- **Found by content, two formats.** Every `.json`, `.yaml`, `.yml` and `.template` file is now a candidate, and what it holds decides: one with a `KeySchema` and `AttributeDefinitions` is a CreateTable input (the request `create-table --cli-input-json` or `--cli-input-yaml` takes, as local-dev table files are written; a list of them, describe-table's `{ Table }`, one table per YAML document); one naming a table resource type is a template (CloudFormation and SAM `Resources`, the Serverless Framework's `resources.Resources`). Folder and file names decide nothing. Every other resource, parameter and output is left alone: only what lands in a table's model is kept. A repository's key-value tables are one store, wherever each is declared.
- **The model** (`lib/data/model.mjs`): each table's attributes (typed `S`, `N`, `B`), its partition and sort keys (up to four attributes each: a multi-attribute key), its TTL as a key of role `ttl` (on, off or not said), each GSI and LSI with its keys and projection (`ALL`, `KEYS_ONLY`, `INCLUDE` with its attributes), its stream view type and its billing mode (stated, else implied by `ProvisionedThroughput`, else a SAM SimpleTable's documented `PAY_PER_REQUEST`); a SimpleTable's `PrimaryKey` (by default `id`, a string) is its partition key. Each element cites its `path:line`.
- **References are kept, never evaluated.** Intrinsic functions in YAML's short form (`!Ref`, `!Sub`, `!GetAtt`, `!If`…, any tag) or JSON's long form (`{ "Ref": … }`, `{ "Fn::Sub": … }`) stand as their short-form text, and a `${…}` variable as written. A table whose `TableName` is one is named by its logical id, the expression kept beside it; a part stated by one is not read, and the declaration's notes say where.
- **YAML through the pinned grammar** (`lib/data/readers/yaml.mjs`): the core schema's scalars, quoted and block scalars, anchors, aliases and `<<` merges, several documents per file, each member at its line; what aliases and merges stand for is counted against a cap, so a document that expands without bound is refused. The pinned grammar's scanner is C++ and imports `operator new` and `delete`, which the pinned runtime lacks: `lib/deps.mjs` renames them to `malloc` and `free` in the grammar's bytes before it loads. YAML at a base ref is parsed in a Liftoff-only child process (`readers/yaml-aside.mjs`), never in the MCP server's.
- **Source against source.** Two files stating the same `TableName` (a local-dev table file and a template) are two declarations of one table, both kept and labelled with their kind and format (and a template's logical id). A GSI or an attribute one states and the other does not, a different projection, a stream on one side only, TTL on and off are conflicts; each file describes every table it states whole, unless a part of it is a reference. A table named differently per environment stays two tables: binding names through their templates is a later slice.
- **`graph_data`** speaks of attributes, keys, TTL, GSIs, LSIs, billing and stream. **`graph_changes`** identifies a table and an index by name, a key by its role and attributes, and compares a key-value table declaration by declaration, since its files are of equal standing: what one file changed is named with that file (`projection in lending/template.yaml: INCLUDE (dueAt, title) → ALL`), and a file that now declares an element too changes where it is `declared in`. A SQL element is still compared by its merged value.
- **The delta** addresses them in the same grammar (`…/index:<name>`, `…/key:partition(…)`, `…/key:sort(…)`, `…/key:ttl(<attribute>)`; a table's billing and stream are changed on the table), with their own `after` (a GSI's or an LSI's kind, keys and projection; a TTL's `enabled`), validated like the rest. A change several files declare is planned and built only when each has it, a difference only some have naming its file.
- **Key cards in the Data tab.** A key-value store is drawn as a card per table, not as an ERD: name, billing, stream and conflict count; partition and sort keys with their attributes' types, the TTL, each GSI and LSI with its keys and projection, the attributes; the declarations, linked, a template's logical id beside its file; the conflicts with each side's source; on hover, each row's `path:line`. Search narrows the cards. Both overlays mark cards and rows as they mark an ERD (before → after, the file of a change one declaration made), and each card lists the delta changes it carries. Every name from a file is text, never markup.
- **Bounded, whatever a file holds**, since every JSON and YAML file may now be read, some in the MCP server's process (the model at a base ref):
  - JSON nested deeper than 200 levels is refused before it is parsed, and `readers/json-lines.mjs` builds each member's key from its parent's: linear (a deeply nested file used to exhaust the heap).
  - Every scan of a string is linear: a `${` with a `}` after it is found by two scans, a YAML header's comment and the blanks before a line break are cut by hand. No regular expression that backtracks on a long run.
  - YAML: a text past 512 KB is refused before it is parsed (at that size the worst cases measured read in under a second and under 400 MB), a node's children are counted against the million-value cap before they are listed (and listed in one call), and reading stops past 10 s.
  - At a base ref, each YAML text is parsed in a process of its own, killed past 5 s plus 10 s per MB, all within 30 s, so a slow text fails alone.
  - A leading byte order mark is dropped. A table's notes stop at 50, a file's at 200.
  - Each refusal is the job's error, stored with the file's hash, so the file is not read again until it changes.
- **A declaration that moves is still compared.** When a file left and another came (a file renamed, a file of several tables split into one per table), the two are compared, so what changed with the move is reported beside where the element is declared now; when what is left does not pair and no file is on both sides, the merged values are compared. The delta states and the overlays follow.
- **Text answers cannot be forged.** A name or value from a file holding a line break or another control character is printed JSON-quoted by `graph_data` and `graph_changes`.
- **The index's schema moves to 6** (JSON and YAML files are inspected for tables now): an older index is rebuilt once.
- **Tests.** The graph tests' temporary repositories commit unsigned, as the workflow tests' do, so a signing agent that is locked or absent does not fail them.

## 0.33.0 — the build loop commits the design's delta on the run branch, and the orchestrating checkout is left alone (#97)

Asked whether the loop should commit the delta it updates, the owner answered "Yes, commit it" (spec D4, amended 2026-11-07). Until now the ship step appended each kept unplanned change to the delta in place, in the orchestrating checkout: no branch and no PR carried it, a later implementer's `git add -A` could sweep it into its own commit, and a stash or `git checkout .` dropped it.

- **Committed on the run branch.** When the delta is a file of one of the run's repositories (its path under that repository's `path`, compared once `root` makes both absolute), every kept change, whichever repository's task kept it, is recorded by that repository's ships. The ship writes the delta in its own worktree, before its push and under the ship lock, through `tools/graph/delta-append.mjs` (the same validation, idempotent ids and delta lock). It stages the delta alone (`git add -- <path>`) and commits it as `chore(data): record unplanned changes in <path> (<tasks>)`, with the repository's own git identity, hooks and signing, and a `Grimoire-Run: <runId>` trailer. The push carries it, so the PR holds it and the owner merges it with the code. The receipts: `PUSH ok=1 remote=<landed head>`, then `DELTA ok added=… already=… refused=… commit=<sha>` (`deltaCommit` in the ship's return).
- **The orchestrating checkout is not modified** while tasks run. Its run branch never gets those commits, so every later landing diverges from the remote by exactly those. Every ship of that repository therefore carries them forward first, a merge that changes only the delta, whether or not it has entries of its own (a halt ship too); a ship that has some commits them on top. Its push is then a fast-forward, where pushing the landed head alone would be refused. Acknowledgements made in `serve` on that checkout are the owner's own edits and merge like any change.
- **On a resume**, the reconcile fast-forwards a local run branch that is only behind. One that diverged from origin by the delta's own commits alone (a session that ended after a landing, before its ship) is now `sync=delta-ahead`, not a refusal: nothing is reset, and the next ship carries them forward.
- **The gate brings them in.** Before its gate command, the gate runs a `SYNC` script. It fetches the run branch and merges what the remote holds beyond the checkout's branch, when that is the delta alone (a fast-forward, or a merge that changes only the delta). The gate then certifies a tree that holds the delta, and its push stays a fast-forward. `SYNC none`: nothing to bring. `SYNC bad …`: anything else on the remote is left alone, and the push says the rest.
- **The design's delta not on the branch yet** (written by the design and never committed there) is copied from the orchestrating checkout, as it stands, and committed with the first entries; the commit says so.
- **The delta changed on both sides.** An acknowledgement made in `serve` and committed on the branch, or the design's delta added on both sides, can make a carry-forward merge (or the gate's `SYNC`) stop on the delta. It then keeps the branch's version and appends the remote's unplanned changes to it. `delta-append.mjs` now takes another version of the delta as its changes: that version's unplanned entries, each without its acknowledgement, so an acknowledged one shows unacknowledged again and is never lost. The resolved merge keeps no conflict list in its message, so the run's trailer stays its last paragraph. Any other conflict abandons the merge.
- **A kept change in another repository** goes to the delta's repository. A ship of that repository is sent at once: its landed head is pushed already, so that ship only commits the delta and pushes it. A repository delivered at the end, or one with nothing landed yet, records them with its next ship or its seal. The delta repository's PR section names the other repositories whose entries its delta commits carry ("the delta on this branch also records what web kept: …").
- **`deliver: 'end'`.** The seal commits what no ship recorded on what the gate pushed, in the ship worktree, and pushes that commit as a fast-forward. It leaves the PR's body and ready state alone.
- **Nothing here fails a ship.** A refused entry, a held lock (`DELTA skipped lock=0`), a commit a hook refuses (`DELTA bad step=commit`), a push that fails (`DELTA bad step=push`) or a step that never ran (the PR out of draft, unreadable, no worktree: `DELTA skipped push=0`) leaves the ship and its push as they were. The entries stay pending for the next ship, and the run log says why.
- **Outside every shipped repository** (a hub folder that is not one), the delta is written in place, as before, and the PR's *Data model and architecture changes* section says "The delta lives outside the shipped repositories: written in place, not committed." With the delta on a run branch, that section says where its commit is.
- **The run report.** The `delta` journal event gains `where` (`run-branch` or `in-place`) and `commit`; `/grimoire:logs` and the run log name the commit.
- **In a session**, `implement` writes the delta on the issue's branch and commits it there before the PR, the delta alone, so the PR carries it (its eval says so).
- **Limits.**
  - While tasks run, `serve` on the orchestrating checkout does not show the unplanned entries: they are on the remote run branch until the gate's `SYNC` brings them in.
  - A repository whose pre-push hook requires the gate's stamp refuses the seal's delta push (`DELTA bad step=push`): those entries are listed as unrecorded at the end of the run.
  - A delta whose repository has no landed task in the run gets no ship and no seal: its entries are unrecorded, and the end-of-run warning says so.
  - When that repository's PR is already out of draft, its land ships stop: the entries wait for its next terminal slot's seal.
  - A conflict in the delta other than the two-sided one above abandons the merge, and the push is refused as before.

## 0.32.0 — the architecture change view: a branch's architectural impact and a design's architecture changes, drawn, stated and acknowledged (data model map slice 6, #80)

What the data model map does for stored data, it now does for the architecture diagrams: a design proposes architecture changes, the page draws them over the saved diagram with their states, the user acknowledges them, and a branch's architectural impact against its base is shown, reported in the PR and never blocks.

- **The delta's architecture changes are read now.** Its `architecture` list is validated change by change (`lib/data/delta.mjs`): targets `component:<id>`, `connection:<from>-><to>` (the ends split at the one `>` an id cannot hold; `#<label>` after them names one of several lines joining the same two components) and `boundary:<label>`; `after` in the diagram's own words (a component `{ label, type, paths?, … }`, a connection `{ label?, variant?, via? }`, a boundary `{ kind?, wraps }`; a rename names a component's new `id` or a boundary's new `label`; a connection has no name to rename). Ids are unique across the delta's two lists. The same hash and acknowledgement as a data change.
- **A branch's architectural impact** (`lib/arch-change.mjs`), against the base `graph_changes` already resolves: the saved diagrams at the base, read through git with nothing checked out, against the working tree's (diagrams, components, connections and boundaries added, removed or modified, before → after), and the check's findings on the branch's index and not on the base checkout's, each saved diagram checked against both: a new link no line draws, a module no component covers, a new external service by import, a drawn line the code no longer shows. The base index is the base checkout's (`lib/freshness.mjs` `baseIndex`); with none, only the diagram files are compared, and every answer says so. The check itself (`lib/arch.mjs`) gains its findings as data (`findings`, `newFindings`) and a warning for a known external service the code of a component imports that no component reaches.
- **States, computed against the saved diagrams**: planned and built, pending, built differently (planned → built), stale once edited after its acknowledgement, and unplanned: the impact no change covers, either drawn in the branch's diagram or only in the code. A rename covers the lines that meet the renamed component; a boundary that only wraps what the delta adds is covered with it; a planned component's paths and imports cover a module or a service it takes in.
- **`graph_changes` covers both maps.** An *Architecture* part follows the data model's when the project saves a diagram or the delta proposes architecture changes: the diagrams against the base and the code's new findings; with `delta`, each architecture change's state, the unplanned, a summary. `repo` leaves it out.
- **The Architecture tab draws it**, two toggles over a saved diagram, one overlay at a time. *Changes vs `<base>`*: elements added green, removed red where they stood, modified amber with before → after, the code's new links dotted, a legend and the list. *Delta*: the Data tab's visual language, a proposed component as a dashed ghost placed by the layout (laid out in Node with the others), a proposed line dashed, a proposed removal struck, planned and built green, built differently amber, not in the plan in its own colour, a stale acknowledgement badged; the change list with why, slice and acknowledgement, the changes no diagram can hold listed apart, and a component's passport naming the changes that concern it. Strings from the files are escaped as everywhere else. The page stays static and network-free; `lib/arch-pack.mjs` packs it.
- **Acknowledging an architecture change** under `graph.mjs serve`: `PUT /api/delta` takes the ids of data and architecture changes alike, each `ack` edited in place in its own list (`setAcks` takes the list), under the same lock, refusals (409 with a Reload, 400, 422, 503 said beside the control) and rules. The two tabs share one delta object, so an acknowledgement from either sends the hash the file has.
- **The pipeline.** `modelChanges` takes architecture targets: an implementer keeps an architectural impact with the diagram updated in the same branch, as `/grimoire:architecture` does, or reverts it; the ship step's `delta-append.mjs` routes an architecture target to the delta's `architecture` list; the hydration copies the delta's architecture changes with its data ones; the PR's *Data model and architecture changes* section lists them under the same heading and points to the Architecture tab. Nothing blocks.
- **The code is compared only at the fork point.** The base checkout's index is read for a repository only when the head it recorded is the merge base the diagrams are compared at, with no re-parse pending there: an index behind or ahead of the fork point would report what the base did as the branch's impact. Otherwise only the diagram files are compared, and `graph_changes` says why with a short reason and the checkout to refresh; the page says it without the checkout's path (nothing in a rendered page names a path outside the project); the implementer reports it (`architectureCompared: "diagrams-only"`, `architectureWhy`) and the PR section says "architecture: diagram files only (<reason>)". A project that draws no diagram and proposes no architecture change loads no second index, and its `graph_changes` reads as before, footer included.
- **Skills.** `architecture` updates the diagram in the same pull request when a branch's impact shows an unplanned change and reports it, and reads a delta's architecture states (two evals). `roast` states an architecture change's `after` in the diagram's words; `implement` applies the same rule to the architecture.

## 0.31.0 — unplanned changes to stored data are resolved by the implementer, recorded in the delta and listed in the PR, never blocking (data model map slice 5, #79)

A design's delta says what the work will change in stored data. The pipeline now builds against it and tells the owner about everything else, without ever stopping for it: the implementer resolves each change outside the plan, the map is updated, the PR and the run report say so.

- **Planned changes reach the implementer.** `to-issues` names each issue's model changes from the delta (id, op, target, why). In the loop, the index agent says whether the delta exists beside the spec (`<date>-<topic>.delta.json` beside `<date>-<topic>-design.md`, or `deltaPath`), the hydration copies each task's changes from it by slice (`deltaChanges`), and the implementer brief (the team agents, `migration-engineer`, `test-engineer`) carries them with the delta's path.
- **The implementer resolves what is not planned.** Before it returns it runs `graph_changes` with the delta against its starting commit. Its return gains `deltaStates` (planned and built, pending, built differently, per planned change) and `modelChanges`: one `{ target, op, kept, reason, after }` per change outside the delta (with no delta, per change it made to stored data), kept with a reason or reverted. Neither is a question, a pause or a failure. A later dispatch of the task (a fix round, a retry after a replan) is told the task's own start as the base and the earlier report, and its whole current list replaces it: a change it no longer lists reads as reverted, and nothing reverted is appended. A task a replan re-emits keeps its planned changes (the replanner never sees the delta); a split gives each part the changes its text names, and those none names to all of them.
- **The ship step is the single writer of the delta.** Once a task lands, its kept changes wait for the repo's next ship; its script, while it holds the repo's ship lock, appends them as `{ id: unplanned-<task>-<hash>, op, target, after, why: <the reason>, slice, origin: "unplanned" }`, never acknowledged, through `tools/graph/delta-append.mjs`. That script validates each change with `delta.mjs` (one that would not validate is refused and said), skips an id already there (a ship sent again writes nothing twice), keeps the file's layout, takes the delta's lock (`lib/data/delta-lock.mjs`, a directory beside it) and writes through a temporary file renamed over it. `serve` takes the same lock around an acknowledgement's read, check and write, so neither the ships of two repositories nor an acknowledgement write over each other; held past its wait, the server answers 503 (busy, try again) and the page says so beside the control. A write that failed is retried by the next ship; ships of one repo coalesce, so two lanes landing together are written in one step. A repo delivered at the end has its seal carry them, and a halt ship does too. A kept change with no reason is listed, never recorded; an entry with no target is dropped; both are logged. Lanes and implementers never write the delta.
- **The PR says it.** The draft PR body gains a *Data model and architecture changes* section, rebuilt with every description: each planned change of the repo's tasks marked planned ✓, built differently (what differs) or pending (not built yet, or its task not landed), then each change outside the delta, unplanned ⚠, kept or reverted, with its reason (and "added to the delta" once written). With no delta it lists the branch's changes the implementers reported; with nothing to say there is no section. The gate keeps the section in the final description.
- **The run report says it.** A log line per landed task that changed stored data and one per delta write, the `model` and `delta` journal events (`/grimoire:logs` renders them), and the result's `dataModel` (`{ delta, changes, unrecorded }`). In a session, `implement` appends the kept changes itself, adds the section and tells the user.
- **Review.** An unplanned change is never a finding by itself; a wrong one (it drops what another repository still reads, it loses data) is a finding on its merits.
- **The parts of a planned table** (the finding carried over from slice 4): what the branch builds on a table the delta adds beyond what its `add` states (a column beyond `fields`, a key, an index, a cascading foreign key) is now unplanned, each part named as a target with the change whose table it is on, instead of passing as planned and built (or, for a column, as built differently); a part another change of the delta adds stays covered by it. `roast` now states a new table's keys, indexes and foreign keys in its `add`.

## 0.30.0 — the data model map draws a design's proposed changes, acknowledged change by change (data model map slice 4, #78)

A design can now say what it changes in stored data before anything is built, and the user can see it drawn over today's model, validate it, and acknowledge each change. The check then tells, change by change, what the code has built.

- **The delta** (`tools/graph/lib/data/delta.mjs`): `docs/specs/<date>-<topic>.delta.json`, beside its spec, `{ schema: 1, spec, data: [change], architecture: [change] }`, a change being `{ id, op: add | change | remove | rename, target, before?, after?, why, slice?, origin: planned | unplanned, ack? }`. Validation names every problem at once (the schema version, an unknown op or key, a target outside the grammar, an `after` missing or holding what the element has not, a missing `why`, a duplicate id). `architecture` is checked to be a list; the architecture change view reads it later.
- **Targets address an element the way the model diff identifies it** (its identity and name folding are now exported by `diff.mjs`), so a target resolves exactly where `graph_changes` matches: `<repo>:<store>/<entity>`, `….<column>` (dotted when nested), `…/index:<name>`, `…/key:<role>(<columns>)`, `…/fk:(<columns>)-><table>(<columns>)`, names in any letter case where the dialect's are.
- **A hash per change**: SHA-256 of its canonical JSON (keys sorted) without `ack` and `slice`, so editing what changes or why makes an acknowledgement stale, and reordering keys or giving the change its slice does not.
- **States, computed on every read, never written**: planned and built (a removal once gone, a rename once only the new name is there), pending (with what it proposes), built differently (planned → built), the acknowledgement apart (acknowledged, or stale once edited), and unplanned: a change of the branch against its base that no change of the delta covers.
- **`graph_changes --delta <file>`** (and `graph.mjs changes --delta`): each change with its state, the `path:line` that builds it, what differs or what it proposes, its why, slice and acknowledgement; then the unplanned changes; then a summary. Without `--delta`, unchanged. The tool is confined, since an agent chooses the path: it reads only `docs/specs/<name>.delta.json` beside the specs of a project root (the real file, symlinks resolved), given relative to the project root, and refuses anything else with one message that says nothing about the file. A value echoed in a validation problem is escaped and cut short. `graph.mjs render` and `serve --delta` read the path typed.
- **The Data tab draws the delta** over the model, with the change overlay's renderer: a toggle (one overlay at a time) and a picker when several deltas sit beside the specs (the newest first, or `graph.mjs render --delta <file>`). A proposed table is a dashed ghost box laid out in Node among the others, a proposed column, key or index a dashed row, a proposed removal struck in amber dashes; planned and built is solid green, built differently amber with planned → built; the branch's changes outside the plan have their own colour, *not in the plan*; a stale acknowledgement is badged. A legend; every change listed in its store and its table's passport with its why, slice and acknowledgement (who, when). Strings from the file are escaped as every other name is.
- **Acknowledging, under `graph.mjs serve` only** (the static page stays read-only): an Acknowledge control per change and one for every change of a store not acknowledged yet. `serve.mjs` gains `PUT /api/delta`, under the notes' host, origin, token and JSON-only rules, writing only `docs/specs/<name>.delta.json` inside a project repository (no `..`, no absolute path, no other extension, no symlink out), refusing with the disk text (409) a delta changed since it was loaded and never writing one that does not validate. The server sets `ack = { by: the repository's git user.name, else the system user (one line, 120 characters at most), at: now, hash: the change's }` itself, edits only those `ack` members in the text (indentation, line ends, final newline and every other change kept; a layout it cannot edit in place is rewritten whole, after the same check), and writes through a temporary file renamed over it. Unacknowledging removes `ack`. A refused write is said beside the control pressed, with a Reload that reopens the page on the same delta.
- **Skills**: `roast` drafts the delta beside its spec when a design changes stored data or the architecture, checks it with `graph_changes --delta`, and asks the user to validate and acknowledge it in the Data tab; `to-plan` gives each change its slice and changes nothing else, so the acknowledgements hold. An eval for each.

## 0.29.1 — the graph page: a drag never selects the page, and the arrow keys pan (#92)

Dragging a diagram used to stop at the edge of its box, and the browser's text selection then took over and spread over the page around it. The Architecture and Data tabs and the file map now move the same way, through one helper shared by all three (`tools/graph/lib/stage-view.mjs`, injected into the page like the tabs). It replaces the pan, wheel and release code the Data tab had copied from the Architecture tab.

- **A drag never selects the page.** The press that starts a pan is cancelled, so no text selection or image drag begins. Past 3 px the pointer is captured: the pan follows it out of the box and past the scroll ends until the button is released, anywhere. A press on a table, a component or a file that moves 3 px or less is still a click and opens it; the click that ends a pan opens nothing. A drag that starts on a table or component still pans nothing, and selects nothing either: while any press that began on a drawing is held, the page starts no selection, and the drawings' text is not selectable.
- **Touch.** On the Architecture and Data tabs, a finger scrolls the drawing's box the browser's own way (with momentum, and the page scrolls on once the box reaches its end); on the file map, where nothing scrolls natively, a finger pans the map.
- **The keyboard pans and zooms.** Each drawing is focusable (its label names the keys), and a click on its background focuses it without scrolling the page. With the focus on it, or on a table or component inside it: the arrow keys pan by 60 px and Shift + an arrow by most of the visible size, stopping cleanly at the edges (an arrow that cannot move the drawing, at its edge or in a drawing smaller than its box, scrolls the page as usual); `+` (or `=`) and `−` zoom about the visible centre by the zoom buttons' step; `0` fits. The keys never act with Ctrl, ⌘ or Alt held, nor from the search box, the passport or any other field, and they scroll instantly. Enter and Space still open a table or component; Escape still leaves full size. After a re-render (Fit, a click on the background, leaving full size) the focus returns to the drawing without scrolling the page.
- The wheel zooms as before. The zoom buttons of the Architecture and Data tabs now step from the zoom as it is, after the wheel or a key changed it, not from the zoom of the last render. The page still fetches nothing, and its CSP still admits only its own script, by hash.

## 0.29.0 — the data model map shows a branch against its base: `graph_changes` (data model map slice 3, #77)

A branch's data model can now be read as a model change, not as lines of SQL: what it adds, removes and modifies against its base, drawn over the Data tab.

- **The model diff** (`tools/graph/lib/data/diff.mjs`): two models compared store by store and element by element (tables and views, columns, keys, indexes, foreign keys), each added, removed or modified, the last with the before and after of every attribute that changed, and the `path:line` that declares it on each side. A table added or removed is one change, not one per column. Names compare in any letter case where the dialect's do (SQLite), types and defaults as reconcile compares them, keys by their role and columns: a change of formatting is no change.
- **Rename candidates, never decided.** A removed and an added element of the same kind and shape (a table with the same columns; a column of the same type at the same position; an index or a foreign key on the same columns) are flagged as a possible rename. Both stay a removal and an addition. Several of one shape on each side are one ambiguous group, listed whole.
- **The base, read through git, nothing checked out** (`tools/graph/lib/data/base.mjs`): `base` when given, else `baseBranch`, else the branch the index is based on, else `main`, at its merge base with `HEAD`, so commits the base gained since the branch left it are not the branch's. The base commit's model-bearing files are chosen by the same rules as the index's, read as blobs in one `git cat-file --batch` (the batch form of `git show <commit>:<path>`; binary-safe, size-capped), and run through the same discovery and extractors (`registry.mjs` `extractAll`: one code path for the working tree and a commit). The base's facts never enter `graph.db`; they are memoised in the process per commit and extractor version. A store absent from the base is an added store, never an error; a ref that names no commit is a clear error.
- **`graph_changes`** (MCP) and **`graph.mjs changes [--base <ref>] [--repo r]`**: a one-line summary, then per store each change with `path:line` on its side and the rename candidates, with the same "Leads, not facts" footer as `graph_data`.
- **The Data tab's change overlay**: a toggle *Changes vs `<base>`*, off by default. On, added elements are green, removed ones struck through in red (a removed table drawn as a ghost box among its foreign key neighbours), modified ones amber with before → after on their row and in the passport, and rename candidates linked (tables by a dashed line, columns and indexes by a bracket beside their rows), with a legend and per-store counts. The overlay is packed in Node at render time (`graph.mjs render --base <ref>`, else the default base), so the page stays static and network-free; with no base to compare against, the toggle is absent and the tab says why. Names from the repository's SQL are escaped as everywhere else on the page.

## 0.28.0 — the data model map gets its Data tab (data model map slice 2, #76)

The graph page (`graph.mjs render`, and `serve` unchanged) gains a **Data** tab after Architecture: the data model `graph_data` reads, drawn as an entity-relationship diagram per SQL store, every fact linked to the code that declares it.

- **An ERD per store.** A store picker names each store with tables (`repo:folder`, dialect, counts as `graph_data` gives them); `#data-<n>` opens the nth. Each table lists its columns with their type, primary and foreign key markers and nullability (a filled diamond for `NOT NULL`, a hollow one for nullable), then its unique keys and declared indexes; the indexes SQLite builds for keys stay a count on the store. A line runs from a foreign key's column (many) to the column it references (one).
- **Laid out in Node, deterministically** (`tools/graph/lib/data/layout.mjs`), once per render, as the architecture diagrams are: a table sits left of the tables referencing it, linked tables are grouped and their order swept to cut crossings, tables with no foreign key come last. The same tables always get the same coordinates, whatever order they come in. The same function is injected into the page for the subsets below.
- **Search and focus.** The header's search names tables and columns. A click lights a table and its foreign key neighbours and opens its passport: every column, key, index and foreign key (both ways) with the `path:line` of each declaration, a link to the file in the Files tab when the file is indexed (migration `.sql` files are), plain text otherwise. The zoom and full-size controls are the Architecture tab's.
- **Conflicts are badged** on the column or table they concern, the badge naming both values (`integer ≠ text`) and its tooltip both sources; the passport lists each side.
- **Large stores start collapsed.** A store of more than 60 tables is drawn as names only. A focus draws the table with its neighbours, a search the matching tables (40 at most), each with its columns; *Columns* draws them all. A 200-table store renders and answers a search within the page's existing time bound.
- **Never pretends to be complete.** Under the store picker, the folders found but not read (dialect unknown, order unknown, a dialect with no reader yet) are listed with their reason, and so are the extractors that failed.
- No network and no CDN: the page's CSP still admits only its own script, by hash. The store summary `graph_data` prints now lives beside the model (`reconcile.mjs`), so the tool and the page say the same.

## 0.27.1 — SQLite keeps the migration replay off the disk

The data model's replay runs a repository's own SQL in an in-memory database. Until now, a text filter alone kept `ATTACH`, `DETACH` and `VACUUM` out. A crafted migration could slip one past it and write a file on the machine that indexes the repository. The review of this fix showed it with a trigger whose body uses an identifier such as `éCASE`: SQLite reads it as one name, the splitter read a `CASE` keyword in it, so the trigger never closed and swallowed the `ATTACH` that followed.

- **The engine enforces it.** The replay's database allows no attached database (`limits.attach = 0`, which also stops `VACUUM INTO`, since it attaches its target). An authorizer denies `ATTACH`, `DETACH` and the `temp_store_directory` and `data_store_directory` PRAGMAs. Those two are process-wide, so they would also move the graph store's temporary files. A probe `ATTACH` confirms the guard on every replay, and a refusal says why the replay stopped.
- **Older Node.** Where Node provides neither, any statement whose text names `ATTACH`, `DETACH`, `VACUUM` or one of those PRAGMAs stops the replay, with the reason. SQLite needs those keywords as plain tokens, so this can refuse too much but never too little. Each piece then runs as one prepared statement, never through `exec`.
- **Nothing else changes.** Columns named `attach` or `vacuum` still replay where the engine guards.

## 0.27.0 — the data model map reads SQL migrations: `graph_data` (data model map slice 1, #75)

The code graph now also keeps a map of the data models the repositories declare, read from migrations and schema snapshots, never from a database and never by running the project's code. This first slice reads SQL migration folders and the schema snapshots a migration generator writes beside them; later slices add the Data tab, the change view and more formats (`docs/specs/2026-11-06-data-model-map-design.md`).

- **The model** (`tools/graph/lib/data/model.mjs`): stores, entities, fields, keys, indexes and foreign keys, name-keyed. Every element carries the `path:line` of each declaration that states it, most trusted first, and a conflict wherever two declarations of a store disagree, with every side kept: nothing is resolved by precedence. Composite primary keys compare as keys.
- **Found by content, whatever the tool.** A migration folder is any folder with a `.sql` file that creates or alters a table or an index, whatever it is called, with one migration per file or per versioned subfolder (`<version>_<name>/migration.sql` or `up.sql`). Once found, every file of it holding a schema statement is replayed, one holding only a `DROP` or a view included. Down migrations and files with no schema statement (seeds, queries) are left out. The order comes from the tool's journal (`meta/_journal.json`), else from the numeric or timestamp prefix of the names, else it is unknown and the folder is not replayed.
- **The dialect is stated or seen, never guessed.** `graph.data.migrations` in `grimoire.config.json`, the migration tool's own config, journal, lock file or datasource, or a Supabase folder (Postgres) state it; otherwise `readers/sql-dialect.mjs` sniffs the SQL's own markers. No marker, or markers of two dialects, leaves it unknown, and an unknown folder is listed, not replayed.
- **SQLite folders are replayed** into an in-memory `node:sqlite` database and read back with PRAGMA, so the model is what a fresh database gets. Each table, column, key, index and foreign key cites the migration line that created or last altered it. A statement SQLite rejects stops the replay there: the facts so far are kept, labelled with where it stopped and the error. Postgres and MySQL folders are listed as found, not yet read.
- **Schema snapshots** (the newest `meta/NNNN_snapshot.json` with its `tables{}`, and the v1 format's `<version>_<name>/snapshot.json` with its `ddl[]`, whose DAG leaves are used) are a second declaration of the same store, so a hand-edited migration shows as a conflict against the snapshot.
- **In the index.** The files the extractors read and the facts they produce are stored per file and per folder in `graph.db`, re-extracted only when an input changes (a deleted migration re-runs its folder). The store's schema moves to 5, so an older index is rebuilt once. An extractor that throws loses its facts and is reported by `graph_status`, `graph_index` and `graph_data`; the index goes on.
- **`graph_data`** lists the stores, one store's entities, or one entity with every source and conflict; `graph.mjs data list [<store>] | show <entity>` answers the same from a shell.

## 0.26.1 — the `/grimoire:logs` test no longer ages out

`scripts/render-logs.test.mjs` pinned its run-closing fixture to 2026-11-04 12:00 UTC, while the `summary` command it spawns reads the real clock. Twelve hours later, the fixture's "live" run read as stale and the outcome line failed, on `main` and on every pull request. The fixture is now anchored on the real clock, like the file's other fixtures. Test-only: nothing changes for a project.

## 0.26.0 — the stuck watch acts, under `loopGuard: "on"` (token economy slice 5, #51)

The stuck watch (0.22.0, 0.23.0) can now tell a looping agent, once `economy.loopGuard` is `"on"`. The default stays `"shadow"`, which records what it would do and sends nothing. Spike S1 confirmed that a `PostToolUse` hook's `additionalContext` reaches the subagent's own context, not its parent's. The same answer to a `PostToolUseFailure` was not part of the spike: if the client ignores it there, that call's redirect is lost, and the next verdict comes on a later call.

- **The redirect, then BLOCKED.** The first stuck verdict on a dispatched agent sends it the judge's `redirect` text, or the template when no judge ruled. It goes as `additionalContext`, under the event name the call came in on (`PostToolUse` or `PostToolUseFailure`), and a fresh segment starts. The next stuck verdict sends one line: stop and return BLOCKED, with what it tried and the reason, the summary starting `STUCK WATCH <agent_id>:`.
  - A pending judge request is dropped at each step, so no judge rules again on a segment that has ended. The new segment writes its own request once it reaches the gate.
  - At the block the hook writes the watch's record, `.grimoire/economy/judge/<agent_id>.blocked.json` (the reason and the digest: counts, commands and failure signatures, never output).
  - A judge's `reason` and `redirect` are model-written: each is cut to one line of bounded length, without backticks or control characters, before it reaches an agent, so neither can forge the `STUCK WATCH` marker.
- **Only the backstop acts without a judge.** The spec's free rules (D6 when the judges' budget is spent, D10 for the main session) are `is_stuck` and the backstop: a stuck segment past 2.5 × the role's envelope is a verdict with no judge. A stuck segment past the envelope but short of the backstop is the judge's to rule on, and is left alone where no judge can rule. In shadow it was recorded as `would-redirect` until now. It no longer is, so shadow's record matches what `"on"` would do. `replay.mjs` still counts the envelope tier.
- **The engine.** The judges' `stuck` journal events are `redirect` and `block` under `"on"` (`would-` under shadow), and the judge is told its verdicts are delivered. The step comes from the request's segment, which counts the redirects the hook already gave (the judge's or the backstop's), no longer from a count of the engine's verdicts. A verdict after a backstop redirect is therefore journaled as the block it is. A backstop's own redirect or block is recorded in the agent's state (`turns/<agent_id>.json`, `events`), not in the journal. A BLOCKED whose summary starts with `STUCK WATCH` goes to the resolve rung, as a NEEDS_CONTEXT question does. The scout gets the agent's summary and the command that reads the watch's record. An answer re-dispatches the implementer with it; without one, the task stays BLOCKED for the replanner. The resolve brief gains a paragraph: the record's digest is evidence of what failed, and a record that is missing, or names another repo than the task's, is no evidence.
- **The main session, under `"on"` only.** One turn per prompt: the state is keyed by session (`turns/main-<session_id>.json`), dropped at `UserPromptSubmit` and closed at `Stop`. That gives the spec's per-prompt key without relying on a prompt id in the hook input. `Stop` feeds the `<repo>/main` envelope from a turn that ended green. Free rule only, no judge: one redirect line, then a `systemMessage` asking the person to press Esc if the turn is not making progress. `hooks.json` registers the wrapper on `UserPromptSubmit` and `Stop`. The wrapper starts `node` for the main session's events only when `grimoire.config.json` sets `"loopGuard": "on"`. In a linked worktree it also reads the main checkout's config, as `project-config.mjs` layers it.

## 0.25.0 — learned facts in the loop's briefs (token economy slice 7, #53)

The environment facts the economy hook learns (0.24.0) now reach the loop's agents, and the ones that hold are proposed as memory.

- **In the briefs.** The harness-context loader runs the new `scripts/economy/facts/cli.mjs render` once for the run's repos and returns each repo's block and the ids it shows (`HARNESS_CONTEXT_SCHEMA.factBlocks` and `factIds`).
  - Every implementer, fix and gate brief of a repo carries the block under "## Learned environment facts (machine-observed; you never write them)".
  - It is the same block for the whole run (a resumed run reads it again), so the cached brief prefix never changes. Reviewers do not get it.
  - Only a block the CLI could have rendered (its header, at most 1,000 characters) is pasted. `economy.facts: "off"` keeps every brief clear, and the harness-context log line names the repos that have facts.
- **Counted as fired.** A marker beside the block names the ids shown. The hook reads it from the dispatch's first prompt at `SubagentStop`, so a failure the block prevented in a loop dispatch counts as fired, as it does for a session.
- **Into memory.** `render-logs.mjs summary` lists the facts active for at least 10 of their repo's folds, with how often they fired (`learnedFacts` in `--json`, one line each in the text). `crystallize` proposes them as memory entries in its PR (new signal row and eval case). The CLI's `durable` command gives the same list.

## 0.24.0 — learned environment facts (token economy slice 6, #52)

Agents keep rediscovering the same things about a repository's environment. The economy hook now learns them from finished work, with no model, and shows them to the next session in that repository.

- **`scripts/economy/facts/`** ports microsoft/TokenEconomizer's LLM-free micro-skills (commit `1deb887`, Apache-2.0, credited per file):
  - `observe.mjs`: command segmentation, intent and form, error classes, outcomes in compound commands. rtk's prefix is stripped too.
  - `families.mjs`: the five families: form repair, arg repair, env value, boundary and empty probe.
  - `lifecycle.mjs`: three confirmations, the 0.8^age score with contradictions weighted 5×, the firing gate of ≥ 40 % over ≥ 4.
  - `render.mjs`: at most 4 facts and about 600 characters, with the advice lint.
  - All of its envfacts tests are ported (89 checks). A differential against the Python matched on 3,485 of 3,486 comparisons; the one difference is a tie the Python breaks by hash order.
- **The hook folds** each finished dispatch (`SubagentStop`, its transcript) and session (`SessionEnd`) once, into the store of each repo its calls ran in (`.grimoire/economy/facts/<repo>.json`; a git worktree of a repo, such as a loop lane, counts as that repo).
  - This happens under a lock. Every repo's store is computed before anything is written, so a retry never folds twice.
  - A busy lock skips a dispatch's fold until its next stop.
  - A fact's history keeps its last 50 folds and its count tables their 20 most frequent entries. A fact missing its family's fields is dropped as it is read.
- **Never a secret.** The block reaches every later session in the repo, so secrets are kept out of it at capture:
  - a URL's credentials never reach a boundary host;
  - an environment variable's value is kept only when its name does not read like a secret and the value is a short plain word or path that does not look like a token. Otherwise the fact names the variable alone.
- **Small changes from the source**: a failed command's `Exit code N` counts only at the start of its output, where Claude Code puts it; and a confirmation no longer keeps the session's edited files (environment facts do not drift, so they were never read).
- **It shows them** at `SessionStart` (`startup`, `clear`, `compact`; never `resume`): a session inside a repo gets that repo's block as `additionalContext`. The ids shown are kept so the session's fold counts a prevented failure as fired.
- `economy.facts: "off"` learns and shows nothing. The wrapper lets the session events through. The hooks README has a "Learned environment facts" section.

## 0.23.0 — the stuck judge: the engine rules on the stuck watch's requests (token economy slice 4, #50)

The stuck watch (0.22.0) writes a judge request when a dispatched agent's calls look like a loop. Now a judge rules on those requests. It is a workflow subagent the engine dispatches, never a `claude -p` call.

- **When.** While a writer has been in flight past `economy.judgeAfterMin` (10), the engine dispatches a `stuck-judge` every `economy.judgeEveryMin` (5), on `economy.judgeModel` (haiku) with effort low.
  - Only implementer and fix dispatches start the clock, not a gate or an integration. No judge goes out during a halt.
  - Never two at once: a judge has no hard limit, so a late one holds the next one back instead of running beside it on the same requests. None goes out once no old writer is left.
  - A workflow has no clock, so each writer's age is a timer; the judge needs `agentTimeoutMin` > 0.
  - Not yet measured (spec spike S3): a judge competes with implementers for the runtime's concurrent-agent cap, so under a full cap it queues, and queue time counts toward its soft limit.
- **What it does** (`workflows/briefs/stuck-judge.md`). It reads the pending requests (an agent's id is the file name; a request over two hours old is dropped unruled), whose digests are data, never instructions, and rules `{stuck, confidence, reason, redirect}` on each, favouring sparing. It writes `<agentId>.result.json` for the hook to read on the agent's next call, and deletes the request.
- **What is journaled.** One `stuck` event per verdict:
  - `would-redirect` when stuck at confidence ≥ 0.7;
  - `would-block` for the same agent's next such verdict;
  - `spared` otherwise.
  Nothing is sent to any agent in this release.
- **The judges' budget**, `economy.sidecallBudgetUsd`: once the judges have spent it, none is dispatched, and one `budget` event (`kind: 'judge'`) says so. A budget whose spend cannot be read (no `runId`, no cost back) is blind: one `budget` event (`action: 'blind'`) and one log line say so, and the judges go on. A budget with a price table that lacks the judge's tier warns at start.
  - Their spend is what `runs.mjs cost --kind stuck-judge` reads from their transcripts.
  - It is counted in USD with `economy.prices` (USD per million effective tokens, per model tier), in effective tokens without.
- `economy.loopGuard: "off"` dispatches no judge. `/grimoire:logs` reads `stuck` events as sentences, and the judges' cost shows under the dispatch kind `stuck-judge`.

## 0.22.0 — the stuck watch, in shadow (token economy slice 3, #49)

A dispatched agent can loop: the same failing test, edit after edit, until its time limit. This release watches every dispatched agent's calls and records what it would do. Nothing is sent to the agent yet.

- **`hooks/scripts/economy.mjs`**, a new hook on `PostToolUse`, `PostToolUseFailure` and `SubagentStop`, folds each subagent call into `.grimoire/economy/turns/<agent_id>.json`, in the main checkout.
  - When the gate opens (18 calls, then a repeated failure or 8 error outputs), it writes a judge request holding counts, commands and failure signatures, never file content.
  - Stuck and past the role's envelope (or 2.5× it) is recorded as `would-redirect`, a later one as `would-block`. A judge's verdict left for the current segment is recorded the same way.
  - At `SubagentStop`, a dispatch that ended green feeds its role's envelope: the 90th percentile × 1.25, after 5 samples, per repo and agent type, under a lock that drops the sample when busy.
  - It always answers `{}` and fails open: errors go to `errors.log`, with a malformed input's position only. `GRIMOIRE_ECONOMY=0` or `economy.loopGuard: "off"` turns it off.
  - The main session's calls are answered by the wrapper without starting `node`. A dispatched agent's call costs about 50–60 ms, almost all of it `node`'s startup; the handler's own work is about 0.3 ms. No model, git or transcript read on a call.
  - One agent's parallel calls fold one at a time, under a per-agent lock. A Write's response, which carries the whole file, is never read for failures.
- **`scripts/economy/loopguard/`**: the fold and rules, ported from TokenEconomizer (commit `1deb887`, Apache-2.0, credited in each file). That is `SpiralState`, shell-edit detection, failure signatures, a runner's summary verdict for piped test runs, the gate, `is_stuck`, the redirect template and the envelope. Their pinned cases are ported with them (114 checks). Its learned thresholds and its judge cascade are left out: the judge is the engine's dispatch (slice 4).
- **`scripts/economy/replay.mjs`** runs the same fold and free rules over recorded runs, each workflow's dispatches in the order they started, and prints, per role, the dispatches gated, stuck, would-redirect and would-block, the envelope and the flagged cost.
  - On the maintainer's 13 runs, it would redirect 6 engineer dispatches and block 1.
  - The gate opens on many dispatches, as it should: it only decides when a paid look is worth it.
- `.grimoire/economy/` resolves to the main checkout (`scripts/economy/paths.mjs`). `grimoire.config.example.json` gets `economy.loopGuard` and `economy.loopGuardThresholds`, and the hooks README a "stuck watch" section.

## 0.21.0 — tool evidence: the MCP servers each role loads and never uses (token economy slice 8, #54)

Every dispatched agent is sent its loaded tools and the names of its deferred ones on each request, used or not. On recorded runs, the deferred tool-name list of a team engineer was about 8.7 k tokens, 775 of them MCP. This slice measures what each role never uses. Nothing is changed automatically; `crystallize` proposes the denials.

- **`scripts/economy/tools.mjs`** reads the recorded runs offline, with slice 1's reader. Per role, a (repo, agent type), it records the MCP servers its dispatches loaded (`.prefix.json` plus the deferred-tool deltas) and whether any of them called it.
  - A server is a candidate when the role never used it and loaded it over at least 10 dispatches in at least 2 runs, or over 5 runs. The thresholds are adapted from TokenEconomizer's tool pruning (commit `1deb887`, Apache-2.0, credited in the file).
  - Built-in tools are never candidates.
  - The desktop app's own servers (`ccd_*`) always are. On real runs, the app and webapp engineers did call `ccd_session` and `ccd_turn`, which act on the launching session's panes, so the candidate says so.
  - Dispatches the journal places in no repo (startup probes, run-level agents) and the generic `workflow-subagent` are left out: a probe loads a role's tools and calls none.
- **`render-logs.mjs summary`** reports it: `toolEvidence` in `--json`, with each candidate's counts and the tokens its deferred names cost each dispatch, and one line per role in the text.
  - On the maintainer's 13 recorded runs, it never proposes the simulator for the app engineer or the browser for the webapp engineer, both of which used them.
- **`crystallize`** proposes `disallowedTools: mcp__<server>__*` on the role's definition, with the counts (new signal row and eval case). The denial fails open for teammates whose connectors carry other ids.
- **The team-agent template** withholds the desktop app's servers, one `mcp__ccd_<server>__*` entry each. A prefix wildcard across servers is not documented for `disallowedTools`. `/grimoire:setup` proposes the line for an existing agent that lacks it (new eval case).
- **Not counted: an agent's own subagents.** The issue asked for the used tools "subagents included". A dispatched agent's Agent-tool subagents are not in the workflow's agent dir, so their calls are not joined to it. The recorded runs hold no such call from an engineer (0 of 1,551 dispatches), so no candidate rests on the gap.
- `scripts/economy/runs.mjs` exports `labelContext` and `attributeIn`, which `costOf` now uses too. The transcript reader gains a `skipResults` mode: the calls and tool deltas without their results.

## 0.20.1 — the cost report: exact attribution, a faster read (#56)

The follow-ups from the review of the token economy's slice 1 ([#55](https://github.com/laurentlouk/grimoire/pull/55)).

- **Attribution** (`scripts/economy/runs.mjs`):
  - An attempt suffix (`#n`, `~rn`, `+ctxn`) is dropped before a `:<segment>`, so a task id that holds `:` keeps its task (`privacy:org/r:12#2` → `org/r:12`, `privacy:api:final#1` → `api:final`).
  - Run-level kinds (`preflight`, `journal`, `status`, `claim`, `replan`, `hydrate`) are attributed to no task or repo, whatever their label holds (`preflight:grimoire:perf-scout` is no longer billed to a repo named `grimoire`).
  - A symlinked project or session dir is read like any other.
- **"Cost by kind"** counts every review persona as one kind, `review`. The lens split still names each persona.
- **A faster read.** A bill parses only the assistant lines of each transcript and reads no calls or tool lists. On 1,588 recorded transcripts (1.1 GB), billing every run went from 3.2 s to 1.8 s with identical totals. The workflow-file scan was 67 ms of it, so the bounded peek the review proposed was left out.
- **The cost tile** says it counts the dispatched agents only, not the launching session.
- **Not done: labels on the journal's events.** The review's root fix would add an event per dispatch, so more journal flushes, each a paid haiku dispatch. The attribution fixes above give the same answers without that cost.

## 0.20.0 — maxCost: a cap on what a run really costs (token economy slice 2, #48)

`maxOutputTokens` caps output tokens, the one usage counter a script sees, and those were 4–7 % of the real cost on recorded runs. `maxCost` caps the real cost, in effective tokens with the cache included (the slice 1 weights), across every session of the run.

- **The journal reads the cost.** With `maxCost` set, each journal flush runs `scripts/economy/runs.mjs cost --run <runId>` after writing. It reads every session of the runId from Claude Code's transcripts, under the project root and its worktrees, and the writer returns `costSoFar`. `journal-writer.sh` is regenerated.
- **The engine checks it before every dispatch**, beside `maxOutputTokens`. At 80 % it warns once. At the cap it stops dispatching, lets in-flight work settle, and halts `budget_exhausted` naming the cost cap. Its `budget` events carry `kind: 'cost'`. The cap lags by up to one flush.
- **A cost it cannot read never halts.** With the journal off, no `runId`, no transcripts on this machine, or a cost script that fails, one `budget` event (`action: 'blind'`) and one log line say the cap is blind.
- **`pluginRoot`**, a new engine arg the orchestrate skill passes: the skill runs a copy of `workflows/` only, so the cost script is found in the plugin itself. Without it, the blind cap's log line says where it looked.
- **A resumed run waits for its start flush** before dispatching, so its earlier sessions' cost is checked first. A flush the writer lost or never ran does not make the cap blind, and resends do not run the cost command.
- **`runs.mjs cost`** is a new CLI: `COST <n>`, or `COST none` when no workflow of the runId is found. A run's roots now include the real path of a symlinked root.
- `/grimoire:setup` proposes `maxCost` beside `maxOutputTokens` (new eval case). `/grimoire:logs` labels cost `budget` events, and the knobs table, the "Cost fuse" paragraph, the orchestrate skill and the example config list the new cap.

## 0.19.0 — close a run whose work finished outside the loop

A run that halted or died while its work shipped by hand (PRs merged after the halt, issues redone or canceled) kept coming back in every manager briefing as "resume it", because nothing in the journal could say it was over. On one project, all 7 runs the briefing flagged were already finished: 5 had every PR merged, and 2 had every issue canceled and redone by hand.

- **`run.close`, a new journal event** (`{reason, note, by}`, reason `shipped`, `superseded` or `abandoned`), written in a chunk of its own (`<next seq>.close[.a<N>].jsonl`) by `render-logs.mjs` `closeRun`. Only a person writes it, never the loop. The run reads `closed` from then on, whatever run.json or its `run.end` says, until a later session's `run.start` reopens it. A run still writing its journal (running, written to within 12 h) is refused, and closing a closed run writes nothing.
- **`manager.mjs close-run <runId> --reason … [--note …]`**, and `/grimoire:manager close <runId> <reason> [note]` in the skill: check the PRs and issues, confirm, close. It does not close a PR, delete a branch, move a ticket or touch run.json.
- **The briefing leaves closed runs out.** A halted or stale run whose issues and PRs (`runIssues`, `runPrs`: from its checkpoint, `landed.jsonl`, summary and events) are all absent from the open items now leads with "finished outside the loop? none of its N issues or M PRs is open", and its next step is the close command. This needs every tracker source (and, when the run names PRs, every prs source) read in full. It is a hint, not a verdict.
- **`/grimoire:logs`** shows `closed` with its reason in the runs table, the overview and the timeline. The scorecard counts closed runs apart (`closed N: shipped 1, …`), out of run success.
- **`/grimoire:orchestrate`** does not resume a closed run on its own: it says why it was closed and asks whether to start a new run or reopen this one.

## 0.18.1 — crystallize: what PRs #59 and #60 taught

The crystallize pass on execution policies ([#59](https://github.com/laurentlouk/grimoire/pull/59), [#60](https://github.com/laurentlouk/grimoire/pull/60)). Report: `docs/crystallize/2026-11-01-grimoire-pr59-pr60.md`.

- **`roast`: measure what the design promises.** When a design's value rests on a sorting rule (a router, a threshold, a classifier), run it over the recorded data before approval and put the mix next to the claimed saving. The execution-policy router sent 1 of 113 recorded tasks to FAST, which was found only after approval. New eval case `roast-6`.
- **Docs synced to the code:** the execution-policies spec's status (shipped in 0.16.0 and 0.17.0), its `policies.mode: 'shadow'` mentions (no such flag: every route event records `autoPolicy`), and its resume test (the policy is kept; the implementer is dispatched again and finds its commits).
- **Follow-ups** filed as [#61](https://github.com/laurentlouk/grimoire/issues/61); all but the live-run benchmark shipped in 0.18.0.

## 0.18.0 — execution policies: the gaps the first live run found

Closes the follow-ups of [#61](https://github.com/laurentlouk/grimoire/issues/61): what the first live
run of the policies (three issues, two repos, `/grimoire:implement` + `/grimoire:review`) and the
#60 review left open.

- **Routed again after the build.** The router classifies the declared files; before the panel the
  files the implementer changed are classified again, raise-only: a changed file on a floor makes
  the task strict (the lenses its files promote, fixes on opus, `raisedAfterBuild`, a
  `policy.raised` event), and a FAST build past FAST's footprint (code in a docs-only pick, more
  than `fastMaxFiles` files) runs balanced. An issue with no declared files is no longer judged on
  a guess.
- **An auth change is strict whatever the file is named.** The precheck reports `authChange` (the
  diff adds, removes or changes an authentication or authorization check, `path:line — what`); it
  never fails the change, it raises it to strict with the privacy lens.
- **`repos[].strictPaths`:** floor globs for one repo, added to the run's, where its auth, money or
  contract code lives under names the defaults miss (`src/services/auth.rs`, `**/aws_cognito/**`).
  `setup` proposes them while exploring a repo.
- **The `contract` lens** (the deferred per-task contract check): a reviewer persona no repo draws
  by tag, promoted under strict by a contract file (`policies.promote.contract`: proto, OpenAPI,
  AsyncAPI, GraphQL, Avro) or a dependency on another repo's issue. Its brief names the other
  repositories' paths and run branches and the task it depends on; it FAILs a mismatch or a breaking
  change with no stated release order. It runs on the reviewer agent and its verdict schema, so
  verify, fix and guard treat it like any lens.
- **One rule, stated once.** `workflows/policies.md` now carries the promotion rule and a session's
  version of the floors: a session lists the files it will touch when none are declared, classifies
  the diff again after the build, floors on a blocking relation on another repo's issue (declared or
  found while building), and promotes lenses only by `policies.promote` and a cross-repo
  dependency. `implement` and `review` defer to it instead of paraphrasing it.
- **A session's panel is written down:** with no terminal sweep, `balanced` and `strict` add the
  terminal lenses that fit the repo's tags. On the live run those lenses found all three majors.
- **The spec hawk reads the repo's rules.** The invariants and golden rules of its agent
  instruction files (`AGENTS.md` and its peers) are part of the task; a breach is a major. **`break-it`**: a new limit or check that a retry,
  resend, job or second path skips is a major. Both misses were caught by an outside reviewer on
  the live run.
- **#60 review minors:** an escalated task's STRICT round-0 verifier has its own label and worktree
  (`verify:<id>:<mode>#0~strict`, `verify-<mode>-r0-strict`); `reviewParallel: 'off'` holds after an
  escalation (spec ~strict, then quality ~strict); escalations not landed are in the PR marker
  (`esc`, raise-only), so a resume from the marker alone never runs such a task FAST again.
- **The benchmark's input:** `landed.jsonl` records each task's `declared` files apart from the files
  it changed, and `policy-counterfactual.mjs` routes on them when present (`declaredCoverage`), so
  the FAST tuning in #61 can be decided on the router's own facts.
- **Fixed:** a landed delta now counts its bytes as written (the stamp included), so it stays under
  `LANDED_DELTA_BYTES`.
- Tests: `execution-policies.test.mjs` 105 assertions (build re-routing, the auth signal, `allowBelowFloor`, an already-strict task gaining lenses,
  `repos[].strictPaths`, the contract lens, the marker's `esc`, `reviewParallel: 'off'` after an
  escalation); the resume suite reads `esc`; the counterfactual routes on declared files. New eval
  cases `implement-7`, `review-7`, `setup-14`.

## 0.17.0 — execution policies: FAST, escalation, history, and the edge

Slices 3–5 of [execution policies](docs/specs/2026-10-31-execution-policies-design.md). The default
is still balanced, as in 0.15.1: FAST runs only where `policy` (run, repo or label) asks for it or
`auto` picks it.

- **FAST is live.** `spec-hawk` ∥ `break-it` judge the head once; verified gating findings from
  both stages go to ONE fix, spec first (`fix:<id>:fast#1`); the guard alone checks it
  (`guard:<id>:fast`), running the repo's new `repos[].check` command when set. A guard PASS lands.
- **Escalation in place.** Any other outcome is a visible FAST failure (`fast` event) and the task
  continues as STRICT on the same head: the commits stay, the strict panel reviews the whole task
  range as round 0 (`<persona>:<id>~strict`), the fix round spent counts against
  `maxFixAttempts`, the implementer moves to opus. No second implementation, no replan spent.
  `policies.fast.onFail: 'fail'` books `SPEC_FAILED` / `QUALITY_FAILED` instead.
- **Resume keeps it:** `checkpoint.policies` holds escalated tasks not yet landed (raise-only, from
  the local `run.json` only); a replan keeps the issue's labels and an escalation.
- **History raise (D6):** the harness-context loader sums each repo's FAST tasks and escalations
  from earlier ledgers (`policyHistory`); a repo above `historyMaxEscalation` over at least 4 tasks
  keeps its tasks off FAST, and a learning about the repo naming a task's file raises that task.
- **A docs-only FAST pick that changed code** runs balanced (`raisedAtPrecheck`).
- **`workflows/policies.md`**, the one profile table, read by `/grimoire:implement`,
  `/grimoire:review` (a session's default is FAST unless a floor or raise applies: the owner's
  one-review rule as a profile) and the manager's launch prompts. Drift-checked against the
  engine's router block (group 10 of `npm run check`).
- **Manager:** a loose issue's launch prompt names its execution policy, and a launch into a repo a
  live grimoire run named waits for it (`waitsForRuns`).
- **`settle` events carry `policy` and `escalatedFrom`**; `result.policies.fast` counts passes,
  escalations and failures.
- **Review follow-ups from 0.16.0 fixed:** annotated declared files (`x.proto (new)`, backticks,
  `x.tf: add`) meet their floor; a re-routed task counts once in `byPolicy`; a replanned task keeps
  its labels; `*` and `?` inside a glob's `{a,b}` work; hydration's proposal applies under `auto`
  only (documented).
- Tests: `execution-policies.test.mjs` grows to 81 assertions (FAST pass, consolidated fix,
  escalation without re-implementation, shared fix budget, `onFail`, mixed DAG, resume, history,
  annotated paths); `manager.test.mjs` covers the live-run wait.

## 0.16.0 — execution policies: the router, shadow mode, and STRICT

The first two slices of execution policies ([spec](docs/specs/2026-10-31-execution-policies-design.md)).
Each task runs under a profile, fast, balanced or strict, picked by a deterministic router inside
the existing engine: one scheduler, one task graph, one journal, one resume path. Without a
`policy` in the config, every task runs balanced, the lifecycle of 0.15.1 unchanged, and the
existing suites pass as they were.

- **The router** (`classifyPolicy`, no model call). Hard floors make a task STRICT: a declared
  file in `policies.strictPaths` (migrations, auth, payments, billing, protobuf, OpenAPI, GraphQL
  schema, CI workflows, Terraform by default), a repo tag in `strictTags` (`infra`), the migration
  specialist, a dependency on another repo's issue. Raises keep it at least balanced: no declared
  files, more than `fastMaxFiles` (3), `fanOut` (3) dependents, an opus pick, a replan after a code
  failure. A docs-only footprint, or a small one with no raise, picks fast. Hydration may propose a
  stricter policy with a reason (`policy`, `policyReason` on the task); it never lowers one.
- **Shadow mode, always on.** Every `route` event records `autoPolicy` and the signals behind it,
  whatever ran. With no policy asked for, that is the benchmark's shadow record.
- **STRICT** floors the implementer at opus and moves `privacy` (auth, session, secret, payment
  paths) and `data-integrity` (migrations, SQL, schemas, contracts, and any cross-repo dependency)
  into the task's own quality stage, as reused personas (`policies.promote` reshapes the globs).
- **Overrides:** a tracker label `grimoire:policy/<p>` (hydration copies `labels`) >
  `repos[].policy` > the run's `policy`; `auto` takes the router's pick. An explicit policy below a
  hard floor is refused (the task runs strict, `policy.override_refused` journaled) unless
  `policies.allowBelowFloor`.
- **FAST is not live yet:** a `fast` pick runs balanced until the next slice ships its profile
  (one review round, one consolidated fix, the guard once, escalation to strict on failure).
- **Where it shows:** `result.policies` and the ledger (`byPolicy`, `auto`, `refused`,
  `belowFloor`, per task `policy`, `auto`, `source`, `signals`); the preview's
  `policies.strictAtIndex` and rules; `render-logs.mjs summary --json` groups first-round passes,
  fixes and cost by policy (`byPolicy`, `costByPolicy`, `autoPolicyMix`).
- **`scripts/policy-counterfactual.mjs`**, the benchmark's first stage: it re-routes recorded runs
  through the engine's own router block (`policy:begin` … `policy:end`, evaluated as is) and lists
  any task it would send FAST that carries a recorded failure signal. On this machine's 113
  recorded tasks: balanced 96, strict 16, fast 1, and no round-0 failure on the FAST pick (its one
  flag is a terminal finding in its repo, an IAM grant unrelated to its files).
- Tests: `workflows/tests/execution-policies.test.mjs` (default, auto, raises, floors, overrides,
  proposals, config, preview) and `scripts/policy-counterfactual.test.mjs`.

## 0.15.1 — crystallize: what PR #55 taught

The crystallize pass on the token economy's first slice ([#55](https://github.com/laurentlouk/grimoire/pull/55)). Report: `docs/crystallize/2026-10-30-grimoire-pr55.md`.

- **`crystallize`: append eval cases in the file's own format.** Never re-serialise an
  `evals.json`, which rewrites every existing case. Then regenerate the eval suite and run its
  check. In #55, two one-case additions came out as a ~260-line rewrite and had to be restored.
  New eval case `crystallize-8`.
- **Docs synced to the code:**
  - `workflows/README.md` "Token economy (built in)": the real cost is in `/grimoire:logs`;
    `maxOutputTokens` sees output tokens only, 4–7 % of the cost on recorded runs.
  - The token-economy spec, D1: journal events carry no `agent()` label, so cost is attributed
    by parsing labels.
  - The plan: the `economy.prices` USD table moves to slice 4 (#50).
- **Follow-ups** from the #55 review, filed as #56 under #46: attribution edge cases, scan
  speed, grouping review personas, and labels on journal events as the root fix.

## 0.15.0 — full size for the diagrams, their controls inside them

- **Full size** (`⛶`) for the Architecture diagram, the system map and the file map
  (`tools/graph`): the diagram fills the window, and the browser's own fullscreen where it allows
  it. Esc, `✕` or another tab leaves it. It is a page state, so a click on a component (which
  re-renders the page) keeps it. At full size, Architecture's Fit fits the whole window both
  ways, and a selected component's passport opens beside the diagram.
- **The zoom controls sit inside the diagram**, in its top-right corner, in and out of full size:
  Fit, −, the size and +. Architecture's moved there from the toolbar above it. The system map
  gains them (it only scaled to the page width before), and the file map gains buttons next to
  its wheel zoom; its size reads as a share of the fitted view.
- Tests: `tools/graph/tests/arch-docs.test.mjs` and `graph.test.mjs` press the controls through
  the page's own script. The arch test's fake `window` now keeps every listener of a type, as a
  browser does.

## 0.14.0 — what a run really costs, cache included

The first slice of the token economy ([#46](https://github.com/laurentlouk/grimoire/issues/46),
[spec](docs/specs/2026-10-30-token-economy-design.md)). The loop's only usage counter is the
output-token count, and on 3,357 recorded dispatches output tokens were 5.9 % of the cache-aware
cost: input, cache reads and cache writes are the rest. `/grimoire:logs` now reads each run's real
bill from Claude Code's own transcripts, for runs that already happened too, with no engine change.

- **Cost per dispatch, per task, per tier, per lens, per repo.** `scripts/economy/` reads every
  agent a run dispatched: the workflow files whose `args.runId` is the run (one per session, so a
  resumed run counts whole), then each `agent-<id>.jsonl` with its `.meta.json` (the dispatch
  label). Usage is counted once per message id (a transcript repeats it per content block),
  request blobs are skipped, and cache writes are priced by TTL. Cost is in **effective tokens**:
  input 1, cache read 0.1, cache write 1.25 (5 min) or 2 (1 h), output 5. A model that is not
  Claude's is priced on the same curve and labelled `fallback`.
- **`/grimoire:logs`**: a cost tile and a cost column on the scorecard, **Where the cost went**
  (by dispatch kind, with the tiers), and **Cost by dispatch** in each run's view.
  `summary` prints the cost lines (by tier, kind, lens and repo, largest first), and `--json`
  carries them per run, in the scorecard and per version group (`costByTier`, `costByLens`).
  **Cost coverage** is the share of implementer dispatches whose transcript was found: a run
  launched on another machine has no cost, and says so. `--claude-dir` reads another Claude
  config dir (default `$CLAUDE_CONFIG_DIR`, else `~/.claude`).
- **`crystallize`** weighs spend on the cost lines, never on output tokens alone: its
  routing-rubric row cites the cost by model tier. One eval case each for `crystallize` and
  `logs`.
- Measured on this machine's runs (15 runs, 3 projects): cost coverage 100 % (113/113
  implementer dispatches), output 4–7 % of the cost, implementer dispatches 48–59 % of it.

Adapted from microsoft/TokenEconomizer (`trace/claude.py`, `pricing.py`, commit `1deb887`,
Apache-2.0): the deduplication rules and the cache-aware weights. Nothing of it is installed or
called.

## 0.13.0 — the loop stops redoing what it already did, and the tracker follows it

From an audit of one week of real runs (0.12.1, four projects, 1.93M loop output tokens). No
agent was found repeating the same command with no progress. The waste came from the loop
rebuilding work it had already done, halts that gave the wrong cause, and waits that kept
throwing away each agent's prompt cache. New tests: `workflows/tests/loop-redo-audit.test.mjs`.

### Engine (`workflows/orchestrate-loop.js`)

- **`root`: the run no longer depends on the launching session's folder.** An agent starts in
  whatever folder the launching session is in when it is dispatched. One session `cd`'d into a
  webapp worktree mid-run, and three things broke: the journal resolved its relative run dir
  against the webapp repository and wrote a second run dir there, the commit check failed, and
  the next launch rebuilt a task already landed and pushed. With `root` (an absolute path, which
  `/grimoire:orchestrate` now passes), every brief names it and reads its file by absolute path,
  and every verbatim script (journal, ship, seal, environment check, reconcile) changes to it
  first. Without `root`, prompts are unchanged.
- **A run dir the writer resolved stays absolute.** A resumed run kept the relative
  `.grimoire/runs/<runId>` for every flush and re-resolved it each time; it now uses the absolute
  dir from the first receipt.
- **Environment halts quote the error.** A failed check's reason now quotes its first output
  line. A repo path the check could not enter (`cannot change to`, `not a git repository`) is
  named as that, with "run from the workspace root, or pass `root`". An exit 128 from a path
  failure used to be reported as a signing failure with "unlock the commit-signing agent".
- **A wedged writer keeps a grace window: `wedgeGraceMin`.** It defaults to the hard limit, at
  most 60 min. When the only open work was a wedged writer, the run halted at once, and the halt
  ended that writer: one was minutes from done, and the resume rebuilt its task for three hours.
  The run now keeps waiting for it through the window, and a result inside it is used as usual.
  Other repos keep running meanwhile. `0` keeps the old behaviour.
- **An earlier attempt's commits are reviewed with the new ones.** When an implementer names
  `landedBefore` SHAs and also commits on top, the unreviewed SHAs now widen the reviewed range
  back to the first of them. A rebuilt task once added a one-line comment commit, and the panel
  reviewed only that line while the whole feature under it went unreviewed.

- **Tracker statuses follow the run, on any tracker (`trackerStatus`, on by default).** A run used
  to move an issue only with claims on (in progress at hydration, back to to-do at the end), so
  the tracker could not say what was being built, what was built and waiting for its PR, or what
  was stuck. Each issue now moves:
  - to in progress when its implementer starts, and again when a replan retries it;
  - to in review once it has landed;
  - to blocked, with a comment saying why, when it fails or blocks, and at the end of a run for
    an issue it started and did not land.

  Done is left to the PR merge. Moves are batched into one haiku dispatch at a time
  (`briefs/status.md`, kind `status`, 4/8 min) and never hold the loop up. `{trackerStatus: false}`
  turns it off; `{trackerStatus: {names: {…}}}` names the project's own states. With `claim`, the
  release leaves a blocked issue blocked. Tests: `workflows/tests/tracker-status.test.mjs`.

### Briefs and skills

- **`implement` and `gate`: never one shell wait past 4 minutes.** A Bash call is capped at 10
  minutes and an agent's prompt cache expires after 5, so the turn after a 10-minute poll
  re-wrote the agent's whole context. That was 71 turns and 60% of the week's loop cache writes.
  Long commands now run in the background, waited on in chunks:
  `until grep -q '^EXIT=' <log> || [ $SECONDS -ge 240 ]; do sleep 15; done`. The old "run it in
  the FOREGROUND and wait" could not hold past the shell cap anyway. `implement` also says to list
  an earlier attempt's commits in `landedBefore` even when committing on top.
- **`crystallize`: config fixes and upstream findings get a route.**
  - A repo whose writers keep running late or wedging gets its config fixed in the crystallize PR:
    a `gate` for the long check every task runs, or a `timeoutMin`.
  - A defect in grimoire itself is filed on the plugin's repository, after a search of its open
    issues, and never patched into the engine or its project copy.
  - The report gains Config and Upstream sections. The skill and the loop's brief both say so,
    with an eval case.
- **`review`: the three-round cap applies in a session too,** counted across every source of
  findings on the PR (re-review, bots, PR reviews, later panels). At the cap the remaining
  findings go to the user. "Fix everything" never turns minors into a round of their own. Only
  the failed lens is re-reviewed. The gate never starts on a head still under review. One
  session spent eight review-driven rounds on one PR. With an eval case.
- **`orchestrate`** passes `root`, and says not to `cd` the launching session while a run is in
  flight.
- **`implement`: the 4-minute wait rule, and a resume budget.** After about five resumes, or a
  compaction, the next round starts a fresh implementer from a short handoff. One implementer
  resumed thirteen times reached a context of about a million tokens. With an eval case.

### Releases

- **Every change that ships bumps the version.** The drift check now fails when the CHANGELOG's top
  entry is not the version in `plugin.json` (no more "Unreleased"). Given a base (CI on a pull
  request; the pre-push hook, against `origin/main`), it also fails a change outside `docs/` and
  `.github/` whose version is not higher than the base's (`scripts/version-check.mjs`, with
  tests). Projects install releases only, so this audit's own fixes once sat on main under
  "Unreleased", out of every project's reach.

### Logs (`scripts/render-logs.mjs`)

- **Late and wedged writers per repository:** `lateWriters` and `wedged` in the scorecard's
  `repos`, two columns in the page's Repositories table, and a summary line
  (`repos with writers past the soft limit: web 11 late · 1 wedged (16 landed, no gate passed)`).
  This is the evidence crystallize cites for a repo's `timeoutMin` or `gate`.

## 0.12.1 — every worktree sees the project

A linked worktree now sees the same grimoire as the main checkout: the same config, an index that
starts from the branch it is based on and re-bases onto it after a merge, and a guard that keeps
main's protections. The model came from how other tools solve it: Claude Code reads its project
settings from the main checkout instead of copying them, worktrunk layers config and detects the
default branch in a fixed order, and zoekt and Glean share one base index with a per-branch layer
on top. Only the ideas were borrowed: no dependency, no schema change. Also: the Architecture tab
zooms on scroll, the README covers what 0.12.0 shipped, and two fixes left over from 0.12.0.

### Worktrees

- **One config for every checkout (`scripts/project-config.mjs`, new).** `grimoire.config.json`
  is often untracked or gitignored, so a new worktree had none. The guard and the graph then ran
  on defaults: a `guard.protectedBranches` set on main no longer protected a worktree, and a
  worktree's graph ignored `graph.exclude`. Every reader now resolves the config the same way.
  - A linked worktree with no file of its own reads the main checkout's. Nothing is copied, so
    an edit on main shows up everywhere at once.
  - A worktree's own file is layered over the main one. Objects merge key by key, and any other
    value the worktree sets, an array included, replaces the main one whole.
  - The main checkout is found from files only (`.git` → `commondir`), with no git process, so
    the guard stays within its 5 s budget.
  - `node scripts/project-config.mjs --root <dir>` prints what a checkout sees; `--sources` lists
    the files. `skills/orchestrate` reads the config through it.
  - Readers: the guard (`hooks/scripts/guard.mjs`), the graph (`tools/graph/lib/project.mjs`),
    the manager (`scripts/manager.mjs`: a `--config <dir>/grimoire.config.json` is resolved in
    layers at `<dir>`, any other file is read as is) and the log renderer. The manager's own
    `mainCheckout` is now the shared one.
  - `scripts/project-config.mjs` joins the harness manifest, since the guard's verdicts depend
    on it.
- **The graph starts from the branch a worktree is based on (`tools/graph/lib/freshness.mjs`).**
  The base is the first of these branches that another checkout has checked out with an index:
  `baseBranch` in the config, the branch's upstream when it names another branch, `origin/HEAD`,
  `main`, then `master`. Otherwise it is the main checkout, as before. A branch stacked on `dev`
  is seeded from dev's index, not main's.
- **…and re-bases onto it after a merge.** Every index run, under its lock, checks whether HEAD
  moved since the last index. If it did, it counts the files left to re-parse from its own index
  and from the base's (`git diff --name-only`). When the base's saves at least 20
  (`GRIMOIRE_GRAPH_REBASE_MIN`), it copies the base's index in one transaction (WAL-safe, so
  readers see the old index or the new one), then indexes incrementally. Once work merged into
  main is indexed there, a worktree that pulls it copies the result instead of parsing it again.
  The answers stay the same; only the parsing cost changes. `graph_status` names the base.
- **Fix: seeding a worktree saved nothing in a project without `repos[]`.** The one repository
  was named after the checkout's folder, so the rows copied from the main checkout (`grimoire`)
  never matched the worktree's (`feat-x`): the first index dropped them and parsed everything.
  The default repository is now named after the main checkout in every worktree. An existing
  worktree index is rebuilt once, on its next refresh.

### The graph page

- **The Architecture tab zooms on scroll (`tools/graph/lib/arch-view.mjs`).** The wheel, or a
  trackpad pinch, zooms around the pointer, as d3-zoom and React Flow do: the point under the
  pointer stays put. Drag or the scrollbars pan. Fit, −, + and the percentage stay in the
  toolbar, which now ranges 20–300 %. The diagram is resized in place, with no re-render, so it
  keeps up with a trackpad.

### Docs

- **The README covers what 0.12.0 shipped:** a section on `/grimoire:manager` (sources,
  read-only scouts, the ranking, launching, the headline, the schedule and the shared post), one
  on worktrees, and the Architecture tab's zoom and pan. The graph README, the graph skill and
  the hooks README describe the worktree base and the config read-through.

### Fixes

- **The schedule's probe goes through the route the schedule takes (`skills/setup`).** In 0.12.0,
  the probe was always `claude -p`, also for a desktop task. Launched from a desktop session, it
  inherits that session's `ANTHROPIC_BASE_URL` and `CLAUDE_CODE_*` variables and fails before any
  read (`401 OAuth access token is invalid`). Cleared of them, it needs a CLI login of its own,
  and even when it passes, it says nothing about the task.
  - **A desktop task is probed through the app, never the CLI.** On the yes to the probe, setup
    creates the task with no schedule (manual only) and the probe as its prompt, runs it once
    (`run_scheduled_task`) and reads the result (`list_task_runs`). The second yes gives that same
    task its prompt and cron (`update_scheduled_task`), so an approval given in the probe's run
    stays on it. Setup never asks for `claude auth login` on this route.
  - **The cron probe runs in cron's bare environment:** `env -i HOME USER PATH <claude> -p …`.
    A 401 there is the CLI's own login, which is the user's to fix.
  - Setup says where a desktop task runs: the project's main checkout, also when the task was
    created from a linked worktree. It also says whether the task kept the session's permission
    mode.
  - Evals `setup-12` and `setup-13` follow.
- **The shared post stays small enough to retype (`scripts/manager.mjs` share-body,
  `skills/manager`, `skills/setup`).** A Linear document or a Slack canvas gets its body through
  one connector call, so the model retypes `share-body`'s output verbatim. A 148-item briefing
  made a 65 KB body, which was slow to send, could not be checked, and was split across three
  writes.
  - **Default limit by destination.** 20,000 characters for a `linear-document` or a
    `slack-canvas`. A `github-issue` keeps GitHub's 65,536, and its body is now redirected into
    the file (`share-body … > <file>`), never retyped. The cut is unchanged: from the end, with
    "… N more".
  - **What repeats is said once, what nobody acts on is listed by key.** Hand to AI's one reason
    (every item there has the same) sits under the heading instead of on 49 lines. Waiting on
    others and Not now list their keys, `A-1 · A-2`, and each item's lines stay in the local
    briefing.
  - The repo check's reason, one machine's checkout state, is only ever a Not now reason, so it
    can't reach the post any more. Its stripping code is gone.
  - On the 148-item briefing: 65,276 characters down to 20,000. Decide and Do come first, and
    the rest is counted.

## 0.12.0 — know where things stand

Three views of where things stand: what the team owes (`/grimoire:manager`, a briefing read from
the tracker by scouts that cannot write, ranked by a tested script), what the system is
(`/grimoire:architecture`, diagrams the code graph checks, and the project's notes as a vault in
the graph page), and whether the runs deliver (a scorecard on `/grimoire:logs`). Underneath, the
loop's journal no longer loses chunks, the ship lock no longer lets two ships in at once, and
`/grimoire:setup` can be re-run on a project already set up.

### The briefing: `/grimoire:manager`, and a setup you can re-run

What the team owes, grouped Decide / Do / Hand to AI / Waiting on others / Not now, from the
tracker, the open pull requests and the loop's own runs. The scouts that read them cannot write,
`scripts/manager.mjs` does the ranking (507 checks), and the issues ready for AI launch from the
briefing. Setup proposes the sources and now re-runs on a configured project, keeping what the
user set by hand.

**Setup (`skills/setup`, `scripts/config-merge.mjs`)**

Re-running `/grimoire:setup` on a project already set up was not handled: nothing checked for an
existing `grimoire.config.json`, `.claude/settings.json` or memory before writing, and the
no-overwrite rule named only the Markdown instructions, the roster and agent definitions.
- **A re-run reads what is there, shows one diff, and writes only what is approved.** Step 0 gains a
  "Re-run" part beside migration mode. Hand-edited values are the user's choice, and secrets are
  referenced, never read. The no-overwrite rule now covers the config, the settings and memory.
- **`scripts/config-merge.mjs` makes the JSON diff.** It takes the current file and a proposal kept
  in the session scratchpad, and prints each key as ADDED, CHANGED or KEPT.
  - A CHANGED key is applied only when an `--approve` names its path, such as `repos[api].gate`.
  - `repos[]` are matched by `name` and `specialists[]` by `agent`; a gate is compared whole.
  - Permission lists and a hook group's commands are sets: the user's entries stay, and the
    proposed ones are added once. A hook is the same hook when its type and command are.
  - Without `--write` it writes nothing. With it, the write is atomic and keeps the file's mode,
    a symlink is written through, and nothing is touched when nothing changes.
  - It names each file by absolute path, and a symlink's target, and warns when an added repo
    sits on another repo's path.
- **Secrets of known shapes are masked.** The two JSON files are read only through the script,
  and its output prints `«redacted»` for:
  - every `env` value;
  - every value under a key named like a token, key, password, credential or auth;
  - inside any value, with the rest of the string kept: `Authorization:` and bearer headers,
    `token=`-style pairs, `--token X`-style flags, `mysql -pX`, `curl -u`, cookies, URL
    credentials, secret query parameters, JWTs, Slack webhooks, and token formats such as
    `ghp_…` and AKIA/ASIA keys.

  Keys and paths are never masked, so a repo named like a token prefix keeps its `--approve`
  hint. An invalid file's error gives its line and column only. The written file keeps the real
  values.
- **The user applies `.claude/settings.json`.** The guard closes that file to agents, so setup
  writes `grimoire.config.json` itself, but for the settings it prints the exact `--write`
  command and the user runs it. A dry run then confirms what is left.
- **The manager section binds the briefing's sources to read-only official tools.** It rides on
  the re-run diff, so a hand-edited source or threshold is kept.
  - It detects the trackers from the docs, `.mcp.json`, the session's connectors, PR templates,
    git remotes and `toolHints.tracker`, and proposes `manager.sources`: one per tracker, a `prs`
    source over the GitHub remotes, and `runs`. Each has a `hint`, a `scope`, and `readOnly`, what
    holds it today: `endpoint` (Linear's `/mcp/readonly`, GitHub's `/x/issues/readonly`) or `flag`
    (`--read-only`) only when the route already uses it, `admin-group` (a read-only account),
    `permission-rule` (`gh` for issues), or `guard` for a claude.ai connector and for the `gh` PR
    source, which only the guard's MCP rule and the scout's instructions hold. A stronger route is
    proposed apart, for the user to apply. Only the vendors' own tools and claude.ai connectors,
    never a community server.
  - Secrets stay out of context: `.mcp.json` joins the files read only through `config-merge.mjs`
    (its `headers` and `env` print as `«redacted»`), and a remote URL is read with its credentials
    stripped by `sed` as it is read.
  - Each source is read once before the diff and gets `verifiedAt`, again after the user corrects
    its scope or hint; a failing one is shown with its fix and not written. `config-merge.mjs`
    matches `manager.sources[]` by `id`, and a re-run reuses the id of a current source with the
    same kind and scope.
  - `manager.repoLabels` (new) maps tracker labels to `repos[]` names from the labels'
    descriptions, the description winning over the name: a `frontend` label described as the
    mobile app maps to the mobile repo, not the web app. A label the descriptions don't tie to one
    repo is left out and named.
  - For a GitHub tracker, the default `priorityLabels` (`priority: urgent` … `low`, `P0`–`P3`,
    `critical`); when the repo has no priority label, an offer to create the four `priority:`
    labels with `gh label create`, listed as a tracker write and run only when the user's answer
    names them. Labels are listed with `--limit 200`, so a long list can't hide them.
  - The `gh` permission rules: deny what the pipeline never runs (`gh issue close`, `delete`,
    `transfer`, `gh pr merge`, `close`), ask for what `to-issues` and claims do. The urgency
    defaults and `maxItemsPerSource: 200`; a re-run builds them and `priorityLabels` from the
    current block, so a hand-set value never shows as changed back to a default. An optional
    `repos[].remote` for a hub of nested clones, which the loop ignores.
  - `grimoire.config.example.json`'s `manager` block follows the spec: a `guard` Linear source,
    the default priority labels, `repoLabels`, and a repo `remote`.
- Checks: `scripts/config-merge.test.mjs` (135, a `.mcp.json` read against `{}` included), and
  the setup evals `setup-6` (a configured project re-run changes nothing before the yes, and
  never writes the settings itself), `setup-7` (a hand-edited gate is kept), `setup-8` (a Linear
  hub gets a `guard` source, `prs`, `runs` and `frontend` mapped to the mobile repo, with no
  secret read raw), `setup-9` (a GitHub repo without priority labels is offered them, created
  only when named), `setup-10` (a hand-set `stalledDays` shows no change) and `setup-11` (the
  briefing itself is the manager's).

**Guard (`hooks/scripts/guard.mjs`)**
- **Scouts can't write through MCP tools.** The manager's scouts read trackers through whatever
  connector the session has, and the guard did not see MCP calls at all. Now `hooks.json` routes
  `mcp__.*` to it. A call from the plugin's scouts or `reviewer` is refused when the first known
  verb in its tool part (after the last `__`, split on `_`, `-` and camelCase) is a write:
  `slack_send_message`, `share_issue`, `createJiraIssue` and `run_scheduled_task` are refused, while
  `list_task_runs`, `slack_read_channel` and `getJiraIssue` pass. The deny line names the verb
  that decided and tells the agent to report the write in its result; the main session applies it.
  - The implementers, generic subagents and the main session are never blocked, nor is a project's
    own agent the config names in `repos` or `specialists`, even one called `reviewer`; the plugin's
    `grimoire:reviewer` stays bound.
    `GRIMOIRE_GUARD_ALLOW=1` and `guard.enabled: false` lift it.
  - It reads verbs, a heuristic: a name with no known verb passes, an unknown write verb
    (`issue_cert`) included. The hooks README lists the limits.
  - An MCP call is judged by its name alone, before the guard asks git anything.

**Manager (`skills/manager`, `scripts/manager.mjs`)**
- **`/grimoire:manager` writes a briefing from the tracker:** what the team owes, grouped Decide /
  Do / Hand to AI / Waiting on others / Not now, each item with why it is there, its next step and
  its link. The skill dispatches `tracker-scout` once per tracker source in `manager.sources` (or
  `toolHints.tracker`, and says so, when there is no `manager` block yet), then runs
  `manager.mjs brief`. It never writes to the tracker.
- **The ranking is a tested script, not the model's judgment.** The scouts return WorkItems against
  `skills/manager/workitem.schema.json`, and the script refuses the whole file on any invalid item,
  naming the item and field, never the value. null in an optional field reads as absent: an
  unread `hasAcceptanceCriteria` shows as "not checked", never as "none". From the fields and one
  `--now`:
  - urgent: priority Urgent or High (`manager.urgent.priorityAtMost`), an SLA breaching within
    24 h or past, due today, overdue or within `dueWithinDays` (2) calendar days;
  - Decide: triage, or urgent with no assignee. Do: any other urgent item. Hand to AI: an issue
    with acceptance criteria, unassigned, nothing open blocking it, no linked PR, no sub-issues
    (the rest of D8, the repo check among it, came with launching: below);
  - the model's `bucketHint` moves an item only between the non-urgent groups: it never makes one
    urgent, nor moves one out of Decide or Do;
  - the order: urgent, priority (none last), due date, oldest created, id.
- **The files:** `.grimoire/manager/briefings/<YYYYMMDD-HHMMSS>.md`, `latest.md` (front matter with
  the counts, `generatedAt`, `partial` and the sources) and `ledger.json` (when each item was first
  seen, a hash of what matters, its last group), under one `.lock` broken after 30 minutes; a held
  lock exits 3. Ticket text is escaped for Markdown and HTML, its `scheme://` and `www.` can't
  become GFM autolinks, and its bidi controls are dropped. `view()` builds the one view model the
  page and the panel will render from, and it carries only safe http(s) urls (null otherwise).
- **`tracker-scout` reaches the tracker's connectors.** Its `tools:` line is gone, so it inherits the
  session's tools (a probe confirmed a subagent loads the claude.ai connectors with ToolSearch);
  `disallowedTools` takes away Write, Edit, MultiEdit and NotebookEdit, the guard refuses its MCP
  writes, and a `gh` write through Bash is held by its instructions and setup's permission rule. It
  has a memory file now. It maps native fields onto
  the WorkItem (Linear's priority as is, Jira Highest..Lowest to 1..4, GitHub labels by
  `manager.priorityLabels`; states onto the six state types, the native ones kept).
- `grimoire.config.example.json` has the `manager` block, documented in `workflows/README.md` as not
  read by the loop.
- **Every urgency rule.** Two more, each a named function next to the others and set in
  `manager.urgent`:
  - not started (backlog or unstarted) and blocking at least `blocksAtLeast` (2) open issues:
    "blocks 3 open issues". A blocked id the briefing did not read counts as open;
  - started with no activity for at least `stalledDays` (5) calendar days, from `lastActivityAt`,
    else `updatedAt`: "no activity for 6 days".
- **New and changed, from the ledger.** An item not in the last briefing is badged **new**; one
  whose state, priority, assignee, due date, blockers, labels or linked PR changed, **changed**.
  The items gone since, or now completed or canceled, are counted as resolved, not listed. The
  counts are in the view model and the front matter (`counts.new`, `.changed`, `.resolved`); the
  first briefing (no ledger) says "first briefing" (`firstBriefing: true`) and badges nothing.
- **Partial sources.** `brief --sources <file>` takes what each scout reported, which the skill
  now writes: `ok`, `capped` (its count shows as "≥ N", never as complete) or `failed` (listed
  under **Not checked** with its reason and fix, and `partial: true`). An item a failed or capped
  source didn't show is neither resolved nor dropped from the ledger. `tracker-scout` replies in
  prose naming the routes it tried when a source can't be read, never `[]`, and says so when it
  stops at `maxItemsPerSource`. Without `--sources`, the sources are inferred from the items.
- **`priorityLabels`** maps labels to 0–4 case-insensitively, defaulting to `priority: urgent` /
  `high` / `medium` / `low`, `P0`–`P3` and `critical`; a config map replaces the defaults. The
  scout applies it, and the script maps a `nativePriority` label itself when `priority` is
  absent, so the result is the same whoever maps it. An unknown priority ranks last.
- **Robustness.** A corrupt or old-schema ledger starts over, said once on stderr, with no crash;
  the ledger's `firstSeenAt` is re-checked; a date-time must be a real calendar day and clock
  time (`2026-02-30T10:00:00Z` is refused); `--items=/dir/a=b.json` splits at the first `=`; a
  stale lock is moved aside, re-checked and only then unlinked, so two runs breaking it never
  both hold it; a `.lock` that is a directory, or any state file the script can't use, is a
  one-line error. Checks: `scripts/manager.test.mjs` (222), and the eval `manager-5` (a source
  that can't be read is listed as not checked, with its fix).
- **Every session opens with the briefing's headline.** A new `SessionStart` hook,
  `hooks/scripts/briefing.sh`, runs `manager.mjs headline`, which reads `latest.md`'s front matter
  (in a linked worktree, the main checkout's too, and the newer wins) and prints one line:
  `grimoire manager · 2 urgent, 3 ready for AI · 1 new · briefing 5 h old (/grimoire:manager)`.
  "first briefing" replaces the new count on the first; the page's path follows when `briefing.html`
  exists; a partial briefing adds `partial: <ids> not checked` (brief now writes `notChecked` to
  the front matter); and past `manager.schedule`'s interval the line ends `stale, run
  /grimoire:manager` (`when` read leniently: a cron line, hourly, every N, weekly; daily, weekdays,
  no schedule or text it can't read is 24 h). It reads files only, never runs a briefing, and
  prints ids and counts, never ticket text: one line under 10,000 characters. No briefing, a
  corrupt one, an unreadable root or no `node` prints nothing, exit 0. Checks:
  `scripts/manager.test.mjs` (287 in all).
- **Open pull requests.** A `prs` source (`category: prs`, `scope.repos`) is dispatched with the
  tracker sources: `tracker-scout` reads `gh pr list --state open --json …` per repo (behind
  `requireHook.raw` when set, or GitHub's MCP) and maps each PR onto four new optional,
  null-tolerant WorkItem fields: `reviewDecision`, `checks` (`passing` / `failing` / `pending`, from
  the status rollup), `reviewRequested` and `isDraft`. The script places a PR by its own rules,
  first match wins: a draft → Not now, a pending review request (anyone asked) → Decide, failing
  CI or an approval not merged → Do, the rest → Waiting on others. A PR is never counted urgent,
  and its review and checks are part of its hash, so a change badges it **changed**.
- **Grimoire runs that need us.** With a `runs` source in `manager.sources`, `brief` reads the run
  journals itself (no scout), through render-logs' `loadRuns` and `runOutcome`, under
  `telemetry.dir` (default `.grimoire/runs`) in the project's main checkout, also when `--root` is
  a linked worktree. Each project's latest run is listed
  under Do when it halted (with the halt's first line), is still "running" with no journal write
  for 12 h, or drained with tasks that need attention; its next step names `/grimoire:orchestrate`
  on the project. A drained run with nothing pending is left out, and no runs directory is
  `runs (0)`, no error. Its status joins the sources like the others.
- **The headline names what people forget.** PRs and runs are never counted urgent, so `brief` adds
  `counts.runsNeedingUs` (the runs under Do) and `counts.prsFailing` (open PRs failing CI, drafts
  left out) to the front matter, and `headline` appends `· 2 runs need you · 1 PR failing CI` after
  the ready-for-AI part when either is above 0. An older `latest.md` without the keys gives the
  same line as before.
- **A shared briefing post, opt-in, replaced on every run.** `manager.share` (`null` by default,
  chosen at setup: a Linear document, a GitHub issue labelled `grimoire-briefing`, or a Slack
  canvas when the session has the Slack connector, replaced in place with no channel message)
  gives the team one view. `brief` now saves its view model as `latest.json`; `manager.mjs
  share-body` renders the post from it in Markdown: the groups, reasons, next steps, counts, Not
  checked and "≥ N", without the new and changed badges or a repo's availability (one person's
  ledger, one machine's checkouts), ending "generated
  by <git user.name> · at <time> · covering <sources>", with a hidden `<!-- grimoire:manager-briefing
  v1 -->` marker the skill finds its own post by (a canvas, by its id). Ticket text is escaped as
  in the briefing, its @mentions broken so the post notifies no one, and the body cut to a GitHub
  issue's 65,536 characters with "… N more". The skill's Share step finds the post through the
  vendor's tool, replaces it or creates it, and records the outcome with `share-status`: a failure
  is a "Share: failed (<reason>)" line in the local briefing, never filed anywhere. It is the
  manager's only write. `config-merge.mjs` compares `manager.share` whole. Checks:
  `scripts/manager.test.mjs` (401 in all, with launching), `scripts/config-merge.test.mjs`.
- **What ACME-872's review found.** A `--sources` file holding `null` is refused, no longer read as
  absent. A `manager.sources` entry missing from `--sources` is listed under Not checked, "not
  reported by the skill", and makes the briefing partial; without `--sources`, a configured source
  with no items reads the same way, since nothing said it was read. An `ok` source whose count is not its
  number of items shows both, flagged "count mismatch", and is not trusted as complete. The
  stalled rule reads the later of `lastActivityAt` and `updatedAt`. With neither `priority` nor
  `nativePriority`, the most urgent label in `labels[]` maps. Checks: `scripts/manager.test.mjs`
  (326 in all).
- **Launch from the briefing.** After the briefing, the skill offers the ready issues as
  multi-select checkboxes, one question per project, and one per source for the issues with no
  project (GitHub Issues), at most 4 options each, plus **All ready**,
  and starts what the user ticks: one new conversation per tracker project, through the host's
  session tool when ToolSearch finds one (the desktop app has one), else a prompt per project to
  paste. Headless runs skip the step.
  - **Hand to AI applies every D8 condition.** On top of the earlier ones: not started (an In
    Progress issue is not handed to AI), the assignee may be `claim.identity`, the issue maps to a
    `repos[]` entry (first through `manager.repoLabels`, so `frontend` reaches the mobile repo,
    then through its `repo`, else to a single-repo project's one entry), and that repo is
    available. Each failure is a reason: "no repo
    mapped: no label in repoLabels", "repo not checked out: repositories/webapp, fix: …".
    Only issues: a PR or a run keeps its own rules and has no repo check. `brief --check-repos`
    runs the check; without it a repo shows as "availability not checked".
  - **`manager.mjs repos`** reports each `repos[]` entry as JSON: available when its path is a git
    work tree (a directory a hub ignores must be a clone of its own), a registered submodule
    initialised. A failure carries its fix, and the command when it is one: `git clone --
    <remote> <path>` for a missing nested clone, `git submodule update --init -- <path>` for an
    uninitialised submodule (the `--` keeps a path that starts with `-` from reading as an
    option). A remote with any credential (on http(s), ftp or git URLs, any user name, a bare
    token included; a password anywhere) is never printed: the fix is prose, with no command.
    The skill runs a fix only on the user's yes. Clones `repos[]` doesn't name are ignored.
  - **`manager.mjs launch-plan --ids …`** re-checks the ticked ids against the WorkItems and a
    fresh repos check, and groups them per tracker project: a sliced project goes to
    `/grimoire:orchestrate`, a loose ready issue to `/grimoire:implement` then `/grimoire:review`,
    an issue without acceptance criteria to `/grimoire:roast` first. Groups that share a checkout
    run one after the other (`waitsFor`), never in parallel: a checkout is compared by its real
    path, so `repositories/webapp` and `repositories/webapp/` are one. Each prompt is self-contained and
    carries ids, routes and repo paths only, never a ticket's title, body, labels or project
    name: the launched conversation reads the tickets itself. An unknown, ambiguous or ineligible
    id is refused with its reason. Checks: `scripts/manager.test.mjs` (384 in all, the repos
    check on real temp git repos), and the evals `manager-6` to `manager-8`.
- **A local daily schedule, under the user's own login, no API key.** `/grimoire:setup` gains an
  opt-in schedule step, through the re-run diff:
  - **a desktop task first,** when ToolSearch finds the host's scheduled-tasks tool (the desktop
    app's `create_scheduled_task`): a local cron expression (weekdays 08:30 proposed, the time is
    the user's) and the prompt `/grimoire:manager scheduled <project path>`, created only on the
    user's yes to the schedule, and updated, never duplicated, on a re-run;
  - **otherwise a crontab line** the user installs: `cd "<project>" && mkdir -p .grimoire/manager
    && env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN <claude> -p '/grimoire:manager scheduled
    "<project>"' --permission-prompts none [--max-budget-usd <budgetUsd>] >>
    .grimoire/manager/cron.log 2>&1`, with a `PATH=` line for `node` and `gh`. Never `--bare`
    (it needs `ANTHROPIC_API_KEY`), and no key anywhere: `env -u` drops one the shell or cron
    inherited, which `claude -p` would otherwise use instead of the login;
  - the `permissions.allow` rules a headless run needs (each source's read tools by name, the
    briefing's script and its input folder), for the user to apply. They name the version-pinned
    plugin root, so re-run `/grimoire:setup` after `/plugin update`. Then a headless probe,
    `env -u … claude -p "<one read per source>" --permission-prompts none`, run only on a yes; the
    `runs` source is read through the `manager.mjs` call, as a scheduled briefing reads it. A
    source that fails headless is flagged with its fix, and a schedule whose probe passed gets
    `verifiedAt`. Creating the schedule is a second yes;
  - `manager.schedule` is `{kind: 'desktop-task' | 'cron', when, taskId?, verifiedAt?}`, and
    `budgetUsd` is the user's call, proposed and said so.
- **Headless briefings carry the launch prompts.** A run that can't ask (no AskUserQuestion, a
  `-p` run, a scheduled prompt) skips the checkboxes and runs `brief --headless`: the briefing ends
  with **Launch prompts**, `launch-plan`'s prompt for every issue in Hand to AI, one per project,
  each in a fence nothing in it can close, ids, routes and repo paths only. The opt-in shared post
  still goes out (the user's standing ask); its write needs its own allow rule, else the share is
  recorded as failed. `--headless` checks the
  repos, as `launch-plan` does; without it there is no such section.
- **"Stale" reads the schedule better** (ACME-873's review): a cron restricted to some days of the
  week other than `1-5`, or to a day of the month, reads as a week, not 24 h; "weekdays" and a
  `1-5` cron skip the weekend, so Friday's briefing is fresh until Monday's run (cron's day names
  read as its numbers, `mon-fri` as `1-5`, and a day of the month of `1-31` is every day); and a 15 minute
  grace comes before "stale" (a desktop task starts a few minutes late). Whole days are added on
  the calendar, so a DST change keeps the run's hour. Checks: `scripts/manager.test.mjs` (426 in
  all, with the shared post), and the evals `setup-12` (a desktop task proposed, nothing created before a yes) and
  `setup-13` (a crontab line, no `--bare`).
- **A visual briefing page.** Every briefing run, scheduled ones too, writes
  `.grimoire/manager/briefing.html` (`manager.mjs render --html` writes it again, `--out` elsewhere),
  and the skill prints its path to open (`open` on macOS, `xdg-open` elsewhere). One self-contained
  file, as the run log's: inline CSS and JS, a CSP with no network, light and dark; the view is
  embedded as JSON that ticket text can't break out of, every node is built with `textContent`, and
  only http(s) urls become links. It shows the groups in the Markdown's order, the counts, Not
  checked, the badges, filters (urgent, ready for AI, PRs, runs), checkboxes on the ready issues with
  **Select all ready**, a disabled row with its fix for an issue held back by its repo, and **Copy
  launch prompt** per project: the page runs launch-plan's own planner (`planLaunch`), so the copied
  prompt is launch-plan's text, ids, routes and repo paths only, with a box to copy from when the
  clipboard is unavailable. `manager.mjs view --json` prints the view model the Markdown and the page
  both render from, now with each issue's launch pick, `heldBack`, and the launch plan for every
  ready issue (`launch.allReady`), which a headless briefing's **Launch prompts** now print: one
  source for the page's prompts and the scheduled briefing's. Checks: `scripts/manager.test.mjs`
  (463 in all with the shared post's and the schedule's, the page run under a minimal DOM).
- **The briefing as a panel in the desktop app, with Launch.** When ToolSearch finds a widget
  tool that renders HTML in the conversation (the desktop app's `show_widget`), the skill runs
  `manager.mjs render --widget` and passes its output to the tool verbatim: the model writes no
  HTML around ticket text. The fragment shows the counts, the groups with their urgent, new and
  changed badges (Decide and Do capped, Waiting on others and Not now as counts), a checkbox on
  each ready issue with **All ready**, a disabled row with its fix for an issue held back by its
  repo, and **Launch**, which sends `/grimoire:manager launch <ids…>` into the session: plain ids
  taken from the panel's data and checked again, never a title. It is built like the page (data
  escaped against `</script>`, `<!--` and U+2028/2029, `textContent` only, http(s) links only),
  styled with the host's CSS variables, and stays compact (13 KB for a 200-item briefing). Without
  a widget tool, the AskUserQuestion checkboxes and the page's path stay.
  - **`brief` writes `latest.json`**, the view itself. `render --widget` reads it (its badges are
    the briefing's), or builds a fresh view from `--items` and brief's other flags.
  - **`manager.mjs launch-check <ids…>`** checks a launch message's ids against `latest.json` and a
    fresh repos check, then prints `launch-plan`'s plan. It refuses, with the reason, an id that is
    not plain, not in the latest briefing, not under Hand to AI there, or whose repo became
    unavailable since (with the fix), and every id of a briefing stale by the headline's rule
    (`staleAt`). A held-back issue carries its launch pick now, so it launches once its repo is
    fixed.
  - **The page's CSP** allows its one script by the `sha256` of its exact body, no longer
    `script-src 'unsafe-inline'`.
  - Checks: `scripts/manager.test.mjs` (507 in all, the panel run under the minimal DOM with a stub
    `sendPrompt`), and the evals `manager-9` to `manager-11`. The panel shows in a session only:
    a headless briefing keeps its **Launch prompts**.

### Architecture diagrams the code backs, and the docs as a vault

Two things the graph page could not show: what the system *is*, and what the team wrote about it.
Taking [archify](https://github.com/tt-a1i/archify) as the example but building grimoire's own (no
dependency, free to evolve), an architecture is now a typed diagram drawn as an interactive page,
one the code graph checks; and the project's Markdown notes open in the
page as an Obsidian-like vault, editable when the page is served
(`tools/graph/tests/arch-docs.test.mjs`, no parser runtime needed).

**Architecture (`/grimoire:architecture`, `lib/arch.mjs`, the Architecture tab)**
- A diagram is `docs/architecture/<name>.architecture.json`: typed components (frontend, backend,
  worker, database, messagebus, cloud, security, external, library, cli) with the `paths` of their
  code, the `imports` that reach them and `path:line` sources; boundaries; connections with a label,
  a variant and `via` for what the code graph cannot see; cards. `graph.architectureDir` moves it.
- `graph.mjs architecture draft` drafts one deterministically: one component per module of the
  system map, typed by folder names and the frameworks it imports; the external services its
  imports name (PostgreSQL, Redis, Kafka, AWS, Stripe, an LLM API… 23 known); a line per module
  link resolved by syntax. It never overwrites a refined diagram without `--force`.
- `graph.mjs architecture check` checks one against the index: the schema, every glob matching
  indexed production files, every source existing with its lines, each line between code
  components counted in file pairs (or importing files), lines the code shows only the other way,
  code links no line draws, files in two components, and the share of production files covered.
- The skill drafts, has the agent refine the draft by reading the code (names by responsibility,
  datastores and queues from config, trust boundaries, what flows on each line, sources), and
  checks until it passes, answering each warning.
- The tab draws every saved diagram and one drafted on each render, laid out by flow (boundaries
  as bands, free components beside their neighbours), at natural size with Fit, zoom and drag to
  pan. A line the graph confirms is solid; one it cannot see is dashed amber unless it names its
  `via`. A component's passport lists the code it covers, its sources and each line with what the
  graph saw; Upstream, Downstream and Route light up what the drawn lines reach (reachability, not
  runtime impact); *Code links not drawn* shows what the diagram leaves out.
- `docs/architecture/grimoire.architecture.json` is grimoire's own: 19 components, every
  production file covered, all 13 lines between code components confirmed by the graph.

**Docs (the Docs tab, `lib/docs.mjs`, `lib/md.mjs`)**
- Every `.md` and `.markdown` note of the project's repositories, and of the project root in a
  hub, in a folder tree; the header search filters by path and text, with the matching line.
- A Markdown renderer with no dependency, shared by the page and the tests: headings with
  GitHub's anchors, lists and task lists, GFM tables, fenced code, callouts (foldable), front
  matter as properties, `[[wikilinks|alias]]`, `#tags`, `==highlights==`. Raw HTML passes only as
  allowlisted tags rebuilt without attributes; links go out only to http(s) and mailto.
- Beside each note: its outline, its backlinks with the line that links, the indexed files it
  names (inline code such as `lib/render.mjs:42` opens that file's neighbourhood), and its
  unresolved links. A file's page lists the notes that mention it.

**Editing (`graph.mjs serve`, `lib/serve.mjs`)**
- The same page on `127.0.0.1`, re-rendered on every load, whose Docs tab can save: Read, Edit
  or Split views, Ctrl/⌘-E to switch, Ctrl/⌘-S to save, + New note, and an unresolved
  `[[link]]` offers to create its note.
- Local only, behind a random token: the host must be the loopback address (no DNS rebinding),
  writes must be same-origin JSON carrying the token, and only Markdown notes inside the
  project's repositories are written (no `..`, absolute path, skipped folder or symlink out),
  atomically. A save from a copy that changed on disk since is refused with the disk text, and the
  page offers to load it or overwrite; a served page reloads a note changed on disk when it gets
  focus back.
- Symlinks follow one rule, listing and saving alike: a note whose real file is outside its
  repository, or is not itself a Markdown note outside skipped and excluded folders, is never read
  into the page nor written, and a note symlinked to another note is saved through to its real
  file, so the link stays. Read-only notes
  are refused, a CRLF note is saved back with CRLF, and Markdown renders in linear time on any
  input (a note past 200 KB shows as plain text). One malformed diagram is reported in its place
  and never takes the page down.

### The run scorecard, and a journal that arrives whole

The log page could replay one run's decisions, but not say whether the runs deliver. Reading the
journals of seven real runs also showed that two drained runs were displayed as `running`, and that
three had lost a whole chunk of events (the first one, in two of them) without the page noticing. The page now reports both, and the
loop's writer no longer loses them (`workflows/tests/run-durability-journal.test.mjs`, the writer's
scripts run for real in bash, zsh and dash).

**Logs (`scripts/render-logs.mjs`)**
- **A scorecard opens the page**, over the runs the version, briefs and new project filters keep.
  It shows:
  - runs by outcome (drained, halted, running, stale) and the run success rate (drained over finished)
  - the task landing rate (landed over settled), first-round review pass, PRs opened
  - halts by kind, with how many a resume carried to a drain
  - median active time per run and median output tokens per landed task
  - implementers past their soft limit
  - per-persona FAIL and overturn rates, gates per repository
  - the journal's own completeness

  One row per run links to its overview. `summary` prints the same numbers first; `summary --json`
  adds `scorecard` and one `outcomes` row per run. Both use one function, so the CLI and the page
  never disagree.
- **A run whose final run.json write was lost no longer reads as `running`.** When the newest
  session wrote a `run.end`, its status wins over a `running` run.json, or one an earlier session
  wrote, and the overview says where the status came from. A run still `running` with no journal write for 12 h is marked stale.
- **A lost chunk is counted.** These are shown as an incomplete journal, so numbers that undercount
  say so:
  - gaps in `seq` within a session, and before the first session's first event
  - the writer's unfinished temp files (`<file>.<pid>`, `.chunk.<pid>`, `.runjson.<pid>`,
    `.landed.<pid>`, with `.b64`, `.s` or `.d`)
- **A halt the run resumed from is not its verdict.** The overview shows it as "halted in session N,
  then resumed" instead of in red on a drained run.

**Journal (`workflows/orchestrate-loop.js`)**

The haiku writer retypes every payload as base64, and the chunks that did not arrive were among
the biggest (12 to 24 events). One writer's leftover temp file decoded to a first chunk copied
wrong and cut short, and the engine counted an unconfirmed chunk and dropped it.
- **The first flush goes before the first dispatch.** It carries `run.start`, the startup checks and
  what was absorbed. The run is on disk from its start, and its first chunk is small. It used to wait
  for the first landing, hours in, with as many as 24 events by then.
- **A chunk also goes once the buffered events hold `flushBytes` bytes of JSON.** The default is
  3000; set it in `telemetry.flushBytes`. `flushEvery` still applies.
- **A chunk the writer did not confirm is sent again once,** in two pieces that carry its events
  only, with no run.json and no landed delta:
  - Each piece goes to `<firstSeq>.r1.jsonl`, never over a chunk on disk.
  - A piece still unconfirmed is lost, and counted.
  - A resend that writes nothing turns resends off for the run.
  - `telemetry.journal.resent` counts the chunks sent again.
- **The final run.json is sent again alone, up to twice, when it was not confirmed.** Nothing after
  the run's end rewrites it. `telemetry.journal.runJsonResent` counts these resends.
- **A flush's landed delta is capped at 4,000 bytes as well as 8 tasks;** one task always goes.
- A writer returning nothing still marks the writer dead after two in a row, resends included, and
  nothing is resent once it is dead.
- **The writer is a file now, not text the haiku retypes.** `workflows/scripts/journal-writer.sh`
  holds the lock, the attempt registry, the decoding and the checks, and ships with the engine
  copy, next to the briefs. It is the engine's `JOURNAL_WRITER` byte for byte:
  `npm run journal:writer` writes it, and a test and `npm run check` compare it.
  - A flush now retypes under 1 kB of shell besides its payloads, against about 5 kB before.
  - Each flush checks the file's cksum before it sources it. A missing or altered file prints
    `WRITER missing` and writes nothing; that flush and every later one then carry the writer
    inline. `telemetry.journal.inlineWriter` says so.
  - `scriptsDir` overrides where the file is; the default is next to `briefsDir`.
- Each event is serialized once: the byte count and the chunk share its line.

**Loop (`workflows/orchestrate-loop.js`)**

The ship lock no longer lets two ships in at once. Two waiters on a dead ship's lock could both
remove it, the slower one after a third waiter had taken it fresh, and two ships then held the lock
(`workflows/tests/run-durability-final.test.mjs` F-6 replays each case on a simulated clock in bash,
zsh and dash; F-3 still runs six real waiters). Four bugs, all fixed:
- **A breaker's mutex could be broken too soon.** A takeover runs under a second `mkdir` mutex,
  `<lock>.brk`. A waiter read the mutex's time stamp before its breaker had written it, took it
  for 0 s old (so stale), and removed it while its breaker was still inside. The mutex now holds
  its breaker's pid, as the journal's lock does: it is broken once that pid is gone, or, with no
  pid in it, once 5 s old by its own age. The owner line is read again under the mutex and
  compared whole before the lock is removed.
- **A lock with no owner line was judged by the waiter's age.** One that had waited 10 s took over
  a lock made a moment ago, before its taker wrote its owner line. Such a lock is now taken over
  once 10 s old by its own age (its mtime, against a stamp the waiter makes beside it).
- **A holder ignored a failed owner write.** It held the lock with no owner line in it, open to
  takeover. Now it removes the lock and fails with `LOCK error`.
- **The gate's release removed whatever lock was there.** The gate releases "the moment it stops",
  so one whose take came back `LOCK busy` removed the live ship's lock it had waited for. Its take
  and release are different shells, so the engine now gives each gate dispatch a holder id,
  written where a ship writes its pid. The release removes the lock only while the owner line
  still names that id as `gate`; otherwise it prints `LOCK kept` and leaves it. A ship or the seal
  already removed the lock only while it named its own pid, and now says `LOCK kept` too when it
  was taken over meanwhile.

Three liveness fixes:
- After a takeover, `mkdir` is tried again at once, before the wait's budget is checked: a waiter
  used to report `LOCK busy` just after clearing a stale lock.
- A busy mutex is waited for with a backoff (0.1 s doubling to 1 s). Five instant tries used to
  give up in about 0.1 s with `LOCK error`.
- A lock released between a failed `mkdir` and the check that it exists is tried again; it used
  to read as `cannot create (not writable?)`.

Every change of hands now happens under one mutex, as in the journal's lock: take, takeover,
release, and the gate heartbeat's rewrite all run under `<lock>.brk`
(F-6 replays each window below, red first). The fixes:
- **A release could race a takeover.** The gate's release, finding no lock, still ran `rm`, so a
  ship that took the lock in between lost it. A ship's release could remove a lock taken over
  after it read its owner line. A release now reads and compares the owner line in the mutex, and
  removes nothing when there is no lock. A takeover takes the lock in the same section, so no one
  sees the gap.
- **The heartbeat could overwrite a new holder.** It read the owner line, then wrote the gate's
  over a halt ship or seal that had taken the lock over. It now renews the line in the mutex, only
  while the line names this gate (its id survives), and otherwise stops with a `LOCK kept` line.
- **A mutex could stick forever.** If its holder was SIGKILLed inside and its pid then reused,
  every ship and gate reported `LOCK busy`. A mutex unchanged for 30 s is now broken, even when its
  pid looks alive. That is thousands of times the section it guards, and under the gate's 90-s wait.
- **A breaker acted on a mutex that was not its own.** Its pid write was unchecked, and nothing
  re-read the pid before the `rm`. The pid is now written and read back before anything is done,
  and read again right before the lock is removed or rewritten. A holder that finds another's pid
  there backs off and touches nothing.
- **Stamps were left behind.** A waiter killed with SIGKILL left its `<lock>.<pid>.l` or `.b` in
  the git dir. A take now removes the stamps whose pid is gone, never a live waiter's.

The gate's release is a script now (a code block in the gate prompt, no longer an inline
command), and the ship brief says what a `LOCK kept` line means: another holder has the lock, and
the ship leaves it alone. The messages and exit codes are unchanged.

**The ship lock is a file now, not text the agents retype.** `workflows/scripts/ship-lock.sh`
holds the lock's functions (the mutex, the take, the release, the gate's heartbeat, the ship's
unlock) and ships with the engine copy, next to the briefs. It is the engine's `SHIP_LOCK` byte
for byte: `npm run ship:lock` writes it, and a test and `npm run check` compare it.
- The gate's prompt is back to about 7 kB, from 18 kB: its take, release and push carry about
  2.5 kB of shell between them, against 13.4 kB. A ship retypes about 9 kB of its script, against
  15.7 kB, and the seal 4 kB, against 10.6 kB.
- Each lock script checks the file's cksum before it sources it, so the functions run in the
  script's own shell as before. The windows the one mutex closed stay closed, and the `LOCK`
  messages and exit codes are unchanged.
- A missing or altered file prints `LOCK missing` and moves nothing (`lockMissing` in a ship's or
  the seal's receipt, `failedStep: 'lock'` from the gate). That dispatch is sent again, and every
  later lock script carries the functions inline; `telemetry.inlineShipLock` says so. A gate sent
  again runs its gate command once more.
- `scriptsDir` locates it, as it does the journal writer's.

**Tests (`scripts/run-tests.mjs`, the loop-durability files)**

The suite took about 9½ minutes, one file after another, and six loop-durability files spent
most of that waiting, not computing.
- **The files run in parallel** (the CPU count by default; `--jobs N` or `GRIMOIRE_TEST_JOBS`),
  slowest first. The lock and concurrency trials, and the graph's millisecond-bounded rendering
  check, run alone afterwards, so a busy machine cannot make them flaky. Each file's output is
  printed whole when it ends, and every failure is listed at the end, not only the first.
- **`npm run test:fast`** leaves out the six slow loop-durability files: the other 22 files in
  about 25 s, for iterating. `npm test` and CI still run everything.
- **The six slow files wait less and assert the same.** Their shells (bash, zsh, dash) now run
  side by side on sandboxes of their own, setups are copied from one template instead of rebuilt,
  fixed sleeps became waits for the condition the test then checks, and timeouts sit at the
  smallest value that still proves the behaviour. No assertion was removed or loosened; mutated
  copies (a slow heartbeat, a long lock wait, a late deadline) still fail.
  - `hardening` 105 → 28 s, `followups` 105 → 41 s, `delivery-fix` 85 → 43 s, `final` 72 → 12 s,
    `statewrite` 58 → 18 s, `resume` 46 → 11 s, each run alone.
- **`run-durability-final`'s lock trial was flaky for a reason:** it catches a real race in the
  ship lock, where two breakers can both take a stale lock and two ships end up inside at once.
  The engine fix is its own change.
- **The ship lock's fallback is tested too.** F-6 runs every case through `ship-lock.sh` and
  through the inline fallback, in each shell. It starts first and runs while F-1 … F-5 wait on
  real locks, so `run-durability-final` takes about 14 s instead of 20.
  `GRIMOIRE_TEST_SHIP_LOCK=inline` runs any loop test file against the fallback, and
  `run-durability-shiplock` covers the file's drift check, a missing file, an altered one, and a
  gate and a seal sent again.
- **Its size bounds no longer depend on the machine.** The scripts SL-2 measures name the sandbox
  and the checkout's scripts directory by absolute path, so a Mac's long `TMPDIR`
  (`/var/folders/…/T/`) and a deep worktree failed it (2,642 bytes against 2,600) where CI passed.
  Each script is now measured besides those paths, against the earlier bound less the paths it
  held on CI, rounded down: the gate's three lock scripts under 2,300 bytes (1,981 today), its
  prompt under 7,700, the ship script under 9,350 and 6,100 fewer than inline, the seal under
  4,400. A 351-byte addition to the lock scripts, which the old bound let through on CI, fails it.

### Upgrading from 0.11.0
Nothing to change in `grimoire.config.json`: every new key is optional, and the loop reads none of
the `manager` block.
- Update the installed plugin (`/plugin update grimoire@grimoire`) and restart Claude Code. The
  engine copy (`.grimoire/engine-0.12.0/`) now holds `scripts/`, the journal writer and the ship
  lock, beside the briefs.
- Re-run `/grimoire:setup` to opt into the briefing. It shows one diff (the `manager` block, a
  `repos[].remote` per nested clone, the `gh` permission rules) and writes only what you
  approve; `.claude/settings.json` you apply yourself, with the command it prints. Once a
  schedule is set, re-run it after every `/plugin update`: the headless allow rules name the
  version-pinned plugin root.
- The guard now sees MCP calls. The plugin's scouts and `reviewer` are refused an MCP write and
  report it in their result for the main session to apply; the project's own agents, named in
  `repos` or `specialists`, are never blocked.
- `tracker-scout` inherits the session's tools, the claude.ai connectors included, minus Write,
  Edit, MultiEdit and NotebookEdit.
- A new `SessionStart` hook prints the briefing's headline. It prints nothing until the first
  `/grimoire:manager` run.
- `/grimoire:logs` reads 0.11.0 journals as they are: a chunk they lost is now counted, and a
  drained run whose last run.json write was lost no longer reads as `running`.

## 0.11.0 — trust and see

The code graph's first release on its roadmap: make the links worth trusting, then draw them so a
project of thousands of files still reads. Measured on a four-repository project (2,432 files):
before, 30.6% of call links were name guesses and the map was one spiral of 1,500 dots.

**Links worth trusting**
- On a receiver whose type the syntax does not state, a standard-library method name (`len`,
  `get`, `has`, `update`…, listed per language in `COMMON_METHODS`) is no longer linked by name to
  the one method the repository happens to define with that name. One `len` had collected 305
  false callers that way; it now has 2. `self.len()`, `Type::len(x)`, a typed receiver and
  `super().update()` still resolve.
- A method on a chain that starts in a dependency is the dependency's: a call chain whose path
  before its first call starts at a type the repository does not define
  (`UpdateItemOutput::builder().build()`, `new Intl.NumberFormat(..).format()`), or a Rust path
  rooted at a crate the repository does not have (`chrono::Utc::now()`, `std::env::var`). A type,
  namespace or module the index knows anywhere on that path, or a call heading it to the
  repository's own constructor or factory (`Order().total()`, `NewBuilder().Build()`), keeps the
  chain in the repository;
  SCREAMING_CASE heads are constants; a Rust crate counts as the repository's by its folder, an
  inline `mod` or its Cargo.toml package name; a turbofish or a call argument is not a path.
- A standard-library name on a receiver the syntax constructs from a repository type
  (`Store::new().len()`, `new Store().get()`, `Reg.getInstance().add()`, `Store.shared`) is that
  type's; `self.__class__` and `type(self)` count as `self`.
- Result on that project: call links 21,710 → 19,286, name guesses 30.6% → 22.7%. Some 170
  `import` and `same-file` links went too: the same `len`/`get` calls, matched within a file.
- Storybook stories, `mocks/`, `__mocks__/`, `fixtures/` and `__fixtures__/` count as test code
  (172 files there), so they no longer rank as the most connected production code.
- `.tf`, `.tfvars` and `.hcl` files are indexed by name (an infrastructure repository showed 0 of
  193 files); the infrastructure tools' cache folders and lock files never are.
- `graph_status` reports per repository how many call links are name guesses (`unique-name` and
  `ambiguous`; the README defines the term).
- Schema 3: an index built by an older version rebuilds once, on the next query or write, so it
  takes the new rules at once. It adds `churn`: how many of the last 400 non-merge commits touched
  each file, commits touching more than 25 indexed files left out. A repository dropped from the configuration
  drops its churn too.

**A page that groups before it draws**
- Map opens on a system map: one lane per repository drawing its 14 largest modules (folders of
  production code; a folder holding more than 35% of its repository splits into its
  subfolders, `lib/modules.mjs`), in the order code flows, each line a module using another, its
  width the file pairs linked by syntax. Modules in a cycle share a rank; links across repositories
  are drawn but rank nothing. It never shows test code or name guesses. Hover for links and
  counts; click a module for its files on the file map, fitted to it. That project reads as 52
  drawn modules of 83 instead of 1,500 dots.
- A symbol or a file opens beside the list as a neighbourhood: what uses it on the left, what it
  uses on the right; resolved links solid and first, unique-name dashed, ambiguous hidden; every
  hidden count said; the full lists one click away. A file link is as sure as its surest edge.
- Test code and ambiguous links stay hidden until their toggle is on, in the lists, the
  neighbourhoods and the file map, whose cap goes to production code first and whose ranking no
  name guess decides.
- Hotspots rank by links resolved by syntax, name guesses counted apart, and open on a treemap
  of the 400 largest files by size and churn, its legend giving each colour's real range.
- File labels carry their folder; tables wrap paths and keep their counts visible; views have
  plain anchors (`#sym-12`, `#file-3`, `#mod-4`, `#hotspots`). They hold for the index the page was
  rendered from: a re-parsed file gets new ids, and module numbers shift as modules change.
- Keyboard: every list row and link is a real link (`#sym-`, `#file-`, `#mod-`), drawn modules,
  neighbourhood items and treemap tiles are buttons (Enter or Space), focus moves to what opened,
  the header keeps focus across re-renders and the search keeps its caret.
- The CSP admits only the page's own script, by its SHA-256, instead of any inline script: a name
  that slipped past escaping could no longer run code. One did during this work (an `esc()` whose
  last two replacements a trailing comment had swallowed); a test now pins `esc()` itself.
- A generated 10,000-file index renders in about a second into a 3.3 MB page.

**Checks**
- `tools/graph/tests/graph.test.mjs`: 164 checks (84 before): false links and their legitimate
  look-alikes in Rust, TypeScript and Python; file classes; churn (and a sweep that counts for
  none); schema migration on a query; modules, ranks and cross-repository links; the fixture's
  exact system map; the page helpers (escaping, anchors, link sureness, churn bands, treemap,
  lane cap, defaults); the file map's ambiguous-only flag; the CSP hash; and the page's own script
  run against a stub DOM: every view renders, anchors open what they name, the test toggle changes
  what a neighbourhood hides. Each rule that keeps a chain in the repository has its own fixture,
  checked by mutation.
- Three independent reviews (engine, page, tests and docs) found one blocker, six majors and a
  dozen minors; a re-review of the fixes found one regression (a chain headed by the repository's
  own constructor was dropped) and a wrong claim about anchors. A third round on the whole release
  found constructed receivers losing standard-library names, list rows a keyboard could not reach, a
  search caret that jumped, per-repository co-change lost behind a global limit, and tests that a
  regression could pass. All are fixed in this release.
- New eval case `graph` #5.

## 0.10.0 — trust the learning

Three changes that turn promises the harness already made into checks, drawn from a comparison
with Anthropic's [AI-native SDLC playbook](https://claude.com/blog/the-ai-native-sdlc-playbook):
every gate trusts the tests, so a fix may not weaken them; what CI checks should fail before a
push, not after it, without any key; and the agent that wrote a lesson may not approve it.

**A fix must not weaken a test**
- Loosening the test that exposed a finding is the cheapest way to make the finding go away, and
  nothing caught it: the precheck only checks that tests moved with behaviour, and the
  whole-task diff a re-review reads shows a test the task added and a fix then weakened as one
  weak test, added. Every fix a review sends back (spec, quality and the terminal sweep) now gets
  a fact sheet built from the fix's own diff by one fixed command (no model, no per-repo
  configuration): the test files that existed before the fix and that it deleted, the assertions
  it removed from them, the skips or focus markers it added. The terminal sweep has no task
  range, so its fix range comes from the fix's own report, and its guard now reads the fix diff
  too instead of having to find the commits.
- The guard reads it and sends an unjustified weakening to the panel with a reason starting
  `test weakened:`. In a re-review round exactly one reviewer gets it (break-it, else the spec
  hawk, else the first lens), with the findings the fix answered, and raises it as a blocker
  unless one of them asked for that test change (`briefs/guard.md`, `briefs/review.md`). The
  verifier of that round is handed the fix diff too, since the whole range cannot show a removed
  line (`briefs/verify.md`). The interactive `review` skill applies the same rule.
- A removed assertion is cited by its line before the fix. Deletions of empty or binary test
  files are listed, renames are followed (a test moved and loosened shows under its new path),
  docs are never tests, and the sheet stops at 60 lines of 240 characters with a count of the rest.
- Tested for real against a temp git repo in bash, zsh and dash: a removed `expect()`, an added
  `it.skip`, an emptied Go `t.Errorf`, a deleted `test_*.py`, a Rust `#[ignore]`, a JUnit
  `@Disabled`, an NUnit `[Ignore]`, a Cypress `should()`, a `tests.py`, a path with a space, a
  renamed and loosened test; not code outside test paths, not docs, not tests the fix added;
  `(none)` for a clean fix and a plain failure line when git cannot read the range. The engine
  side covers the guard, one judge per re-review round (also on its retry), the verifier, and a
  second fix round reading the second fix (`workflows/tests/fix-test-integrity.test.mjs`).

**A pre-push check, no key**
- `.githooks/pre-push` (`npm run hooks` once per clone) runs the fast checks CI runs, the drift
  check and the generated `evals/` in sync with `skills/*/evals/evals.json`, on exactly the
  commit being pushed (a temporary worktree, so uncommitted edits never skew it), and blocks the
  push when one fails. No model, no API key, no sign-in; about a second per pushed commit. The
  full test suite (minutes) stays in CI. It never wedges a push on its own problems (no node, a
  commit it cannot check out), and `git push --no-verify` skips it (`scripts/pre-push.test.mjs`,
  through a real `git push`).
- Running the eval cases stays manual and paid: `claude plugin eval .`, which needs the
  command-line `claude` signed in. Nothing in grimoire needs an API key.
- New cases: `review` #5 (a fix that loosens an assertion and skips a test is not passed) and
  `crystallize` #5 (a clean crystallize PR is still not merged by its author).

**The re-flag count crystallize reads**
- `render-logs.mjs summary` counted any guard PASS in a repo whose terminal slot did not end
  PASS as "re-flagged by the terminal sweep". So a sweep that died, or whose reviewers were
  unavailable, counted as a re-flag, and a repair task that landed after the re-flag counted
  too. Meanwhile the real case was missed: a sweep that raised a blocker, fixed it and passed.
  Its reviews belong to `<repo>:final`, which mapped to no repo.
- It now counts per-task guard PASSes (the sweep's own guard can't re-flag itself) whose repo
  the sweep re-flagged after the pass. A re-flag is a blocking terminal review, even one a fix
  then cleared, or a FAIL verdict. The match is still per repo, not per finding, so read the
  number as an upper bound. On the new test's run it reads 1 of 4, where the old count read
  3 of 5 (`scripts/render-logs.test.mjs` §6). The figure `crystallize` uses to decide whether
  to tighten the guard brief no longer rests on harness failures.

**`crystallize` is not loaded before the PR exists**
- A pre-PR request ("capture the learnings now, before the PR") loaded the skill just to
  decline. Its description said "Never mid-implementation", but that wasn't enough for the
  model to skip loading it, so eval case `crystallize-2`, which expects the skill not to fire,
  failed. The description now says such a request is answered without the skill, by saying
  the PR and its review threads come first.
- In-session runs, judged by whether each transcript opened the skill: the negative case
  loaded it in 0 of 3 runs with the new description, against 2 of 3 with the old; the four
  positive cases still loaded it, 4 of 4. Every run still declined correctly and wrote nothing.

**A human merges every crystallize PR**
- The `crystallize` skill let the orchestrator merge a "clean" crystallize PR once a few had
  come back clean; its loop brief said never merge, and the engine never did. They now agree: a
  human merges, because the agent that wrote a lesson must not approve it. The clean checklist
  stays, as what the PR body reports so the merge is quick, and "evals green" says how they
  were run.

## 0.9.1 — the 0.9.0 follow-ups

The minor findings recorded from the last review rounds of 0.9.0 (issue #14). None blocked a run
in the common case; each is fixed and tested for real in bash, zsh and dash
(`workflows/tests/run-durability-followups.test.mjs`), and the whole suite now passes on Linux
too, where only the journal script had run before.

**Delivery and ship**
- **An unreadable PR is UNKNOWN, never a draft.** When `gh pr view` (or `gh pr list`) failed
  (a 502, a timeout), the ship script treated the PR as a draft and pushed to it and rewrote its
  description, though it may have been ready. It now prints `UNKNOWN`: nothing is pushed,
  rewritten or claimed (a halt posts no status comment there), the next ship retries, and the
  `ship` event says `skipped: 'unknown'`.
- **The integrate step's `headSha` is required with MERGED**, and one that leaves it out is asked
  once more, read-only, inside the repo's merge queue: the run branch's head, accepted only when
  it holds the reviewed lane tip. A landing without it was never shipped.
- **Nothing is dispatched once the workflow has returned.** A wedged gate's seal or a late halt
  ship could be dispatched after the body returned, and the runtime does not say what becomes of
  such a call: it is now skipped and logged, and a relaunch resumes from the PR and `run.json`.
- **Bounded steps under the lock.** The repo's `laneSetup` in the ship worktree runs under the
  script's time limits (at most 180 s), and the gate pushes through a script that renews its
  lock's age every 60 s while the push runs: a pre-push hook longer than 20 minutes no longer
  loses the lock to a ship.
- **Free text never closes an issue.** A closing keyword before an issue reference in a title,
  an implementer's summary or a halt reason ("… Closes #99") gets a zero-width space: the PR
  body closes only the issues the engine names.
- **The run branch key.** `SOC-2 …`, `GPT-4 …`, `COVID-19 …`, `AES-256 …`, `Q3-2026 …` (standards,
  models, periods, versions) no longer key a project; "Auth rewrite — PROJ-700" keys as
  `PROJ-700`; a GitHub project URL keys with its owner (`acme/projects/7`). A verified marker
  written for another wording of the same key is logged with that text. A run started before
  0.9.1 whose key changes (one of those texts, or a project URL) builds on a new run branch: pass
  `runBranch` with the old name to keep resuming it.

**Resume and state**
- **The reconcile** checks the checkpoint's tasks first (up to 250 per repo, named by
  12-character SHAs), then the marker's, once per task (a single-commit task's two lines never
  deduped), and shares what a repo's even share leaves to the repos that need more: one repo of
  three with 250 landed tasks gets about 215 checked, not 70.
- **The journal mutex** holds its holder's pid and is broken only when that pid is gone (a 5-s
  timer alone broke live ones: 4 of ~100 trials overlapped at 16 writers); the lock's pid is read
  again right before it is broken; `GRIMOIRE_LOCK_STALE` is at least 1; without `date +%s` the
  journal and ship locks count their sleeps (their waits had no end); a clock jump (the machine
  slept) ages no lock; `landed.jsonl`'s path reaches `awk` through the environment.
- **A replan's tasks** are listed in the PR marker (`replan`) and absorbed from it under the
  checkpoint's rules, so another machine no longer redoes them.
- **`trustNewerMarker: true`** takes the higher of each counter from a verified marker newer than
  `resumeState` (this machine's `run.json` behind another machine's run). Off by default: a PR body
  never sets the budgets on its own.
- **Every landed detail reaches `landed.jsonl`:** after the final chunk (8 details at most), one
  more per 8 follows (`landed.flush`) while each is confirmed.

**Not covered here**: a run against real GitHub and the real Claude Code Bash-tool output limit
(both need a real session; see issue #14).

## 0.9.0 — run durability

Fixes found in a real unattended run on 0.8.0: one static-site repo, ten issues in a strict
blocked-by chain, `maxPerRepo` 1. It ran about 29 hours (29.4 h of wall clock over three
attempts, plus about 9 hours waiting on the user), built seven slices and opened no PR. Its
agents' time, which overlaps wherever dispatches ran side by side, went to implementing
(12.7 h), reviewing (8.2 h), hydration (3.6 h), replans (2.2 h), prechecks (2.1 h) and journal
and ledger writes (1.3 h). About 16.6 of the 29 hours were a third-party PreToolUse Bash hook
timing out at 30 s on every call: 0.8.1's session probe (`maxToolLatencySec`) refuses such a
session, but the installed plugin was 0.8.0. About 9–10 hours were wasted on the failures
below. The run halted three times: on the replan budget, on a hydration timeout, and on a
locked 1Password commit signer; the Mac also hibernated on battery mid-run. Nothing reached the
remote until a human pushed it. All fixes are engine-, brief- and skill-level and
stack-agnostic.

- **A timeout makes a dispatch late, not dead** (`agentHardTimeoutMin`, default 180;
  `timeouts`). An agent cannot be cancelled, yet the run booked agents dead at 40 minutes while
  they kept working. In the first attempt a "dead" implementer was re-dispatched into the
  checkout it was still writing (about 4 hours of failures on the first slice); in the second,
  two implementers booked dead ran 78 and 115 minutes in all, committed their slices, and cost
  1.5 hours of replans that sent them back as "verify-only". `agentTimeoutMin` is now a soft
  limit: the dispatch is logged as late, still awaited, and its result accepted. At the hard
  limit a reader is given up on; a writer is marked wedged and fences its repo (nothing else is
  dispatched or requeued into that checkout) until it returns, and when only wedged work is
  left the run halts with `kind: 'wedged'`. A lane whose review passed while its repo was
  fenced settles `FENCED`, its worktree kept for the retry. A hydration that returns nothing is
  retried once and a late one is accepted (a 43-minute hydration halted the second attempt).
  Only quick deaths count toward the circuit breaker. Events `late`, `wedged`, `late-result`,
  `fence`; `telemetry.late` (each outcome `accepted`, `died`, `abandoned`, `wedged` or
  `pending`) and `telemetry.wedged`; `needsAttention` lists a still-running task as
  `STILL_RUNNING`.
- **A draft PR from the first landing, and the run's state in it** (`deliver`, default
  `'incremental'`; `shipOnHalt`; `draftPr`). After each landing, one haiku dispatch
  (`briefs/ship.md`), in its own worktree, pushes the exact landed SHA to the run branch
  (fast-forward, hooks run, never forced) and opens or updates the repo's draft PR with `gh`.
  Its body is the run's proof (each landed task with its title, head SHA and "passed spec and
  quality review", what is still open, and the exact resume instruction) and ends with a hidden
  state marker, `<!-- grimoire:state v1 <base64 JSON> -->`, rewritten on every landing: per
  repo, the run's counters and each landed task as `[id, headSha]` or `[id, headSha,
  firstSha]`, filling at most 8,000 characters of base64 (up to 100 tasks, about 80 when each
  has a first commit of its own: first commits are abbreviated, then landed tasks' fix rounds
  dropped, before the newest tasks are left out), with no titles, learnings or summaries. The
  terminal slot waits for the repo's pending ship, then the gate marks the PR ready and keeps
  the marker. On a halt (also a wedged one: only the last reviewed head is pushed) every repo
  pushes what landed, gets its draft PR if it has none, and gets a status comment: the reason,
  what to fix first, what landed, what is open, any agent still running, how to resume; a repo
  whose terminal slot is still running is left to that slot, and gets its halt ship if that slot
  ends without a green gate. A ship failure never halts or replans: two failed pushes in a row,
  or a pre-push hook that wants the gate, stop that repo's incremental pushes
  (`shipped.<repo>.disabled`), and a failed push asks for an environment check. New result
  fields `draftPrs` and `shipped`, event `ship`; `prs` still lists ready PRs only, one per repo
  (its latest gate).
- **A ready PR is the gate's, and a PR claims only what reached the remote.** A final
  adversarial review of incremental delivery proved, each with a repro, that a land ship pushed
  unswept work onto a PR its terminal slot had marked ready and replaced the gate's description
  with the draft banner (after a replan landed more work there, or on a resume), and that a
  failed push still rewrote the description over heads the remote never got. A PR out of draft
  now belongs to the gate: the engine knows it from the gate, every ship's receipt and the
  reconcile (every open PR, on a fresh start too), and the ship script reads
  `gh pr view --json isDraft,body` before anything moves, so a PR a person marked ready by hand
  is left alone too (`READY`; event `ship` with `skipped: 'ready'`). New work there waits for
  the repo's next terminal slot, whose gate pushes it after the sweep and rewrites the title and
  body over every task; the PR stays ready. A halt on a ready PR posts only its status comment.
  The description is rewritten only once the remote holds the pushed SHA: a failed land push
  posts a short note instead, a failed halt push a "push FAILED" comment naming where origin is,
  and a task the remote does not hold reads "landed locally, not yet pushed", with no closing
  keyword. An integrate step that reports MERGED without the run branch's head leaves its
  landing with no head, so no ship ever pushes a lane tip.
- **One ship at a time, within its limits.** A ship given up on at its 12-minute hard limit
  kept running next to the next ship, the halt ship and the gate, on one worktree and one PR,
  and its push alone could run 15 minutes. The ship script now stops by 540 s
  (`GRIMOIRE_SHIP_DEADLINE`) and its push by 480 s, each network call in its own process group,
  killed whole. Ships take a per-repo lock, `<git-common-dir>/grimoire-ship-<repo>.lock`: a ship
  waits up to 150 s for it (`GRIMOIRE_SHIP_LOCK_WAIT`), a holder whose pid is gone or that is 15
  minutes old is taken over, and `LOCK busy` moves nothing and is no failed push (`skipped:
  'lock'`). The gate takes the same lock before it pushes, 90 s an attempt and up to five, else
  BLOCKED with `failedStep: 'push'`; ships honour a gate lock for 20 minutes, and the next gate,
  the seal and the halt ship take one over at once. A ship that starts late never overwrites a
  newer description: the marker carries the `session` and the body generation (`ship`). The
  ship worktree is reset before each ship (a hook that edited it would block the next), the
  scripts run under bash, zsh and dash, and a halt removes only this run's
  `review-<repo>--<task>-` worktrees (a bare `review-` match took lanes of a repo named so).
- **No forged state marker; the gate's copy is sealed.** An issue titled
  `Add login <!-- grimoire:state v1 … --> page` put a forged marker above the real one, which
  the reconcile read first: on another machine every task was redone. Every engine-built PR body,
  comment and note, and the titles, summaries and project text of the gate's prompt, now break
  `<!--` and `-->` with a zero-width space, and the reconcile and the ship's PR view read the
  last marker of a body. The gate retypes up to 8,000 characters of marker into the final body
  with no check, so after a green gate `seal:<repo>` reads the body back and, when its last line
  is not exactly the marker, puts it back (decoded and checked): the one edit the loop makes to a
  ready PR, never its ready state. A seal that fails twice is logged, not a failure (event
  `seal`).
- **Landed work survives the session and is absorbed on resume.** The checkpoint recorded
  landed ids that nothing read back, and the tracker keeps issues open until the PR merges, so
  each new session re-dispatched landed work. Checkpoint v2 records every landed task's run
  branch, head and first commit, and the journal flushes on every landing. At startup the index
  reconciles what `resumeState` and the draft PRs' markers list against the run branch, and the
  engine absorbs a task only when its head (and its first commit) is on the run branch and not in
  the base (`absorb` event; `resumedLanded`, with `source: 'checkpoint' | 'pr'`), so a new
  session or another machine continues where the last one stopped. Reviewed SHAs are now per
  task and per run branch: one task can no longer cite another's reviewed head and land
  unreviewed. An implementer that finds its work already on the branch returns `landedBefore`
  instead of an empty range: SHAs reviewed for that task land as they are, others are reviewed
  as that range, and no "no change" fix is bought (the third attempt's empty ranges bought fix
  rounds that returned invalid start SHAs).
- **A preview proves the resume before it runs.** The preview's reconcile runs read-only and
  returns `resumedLanded`, `unverifiedLanded` (listed as landed, not verified: built again),
  `stillToBuild` and `branches` (each repo's run branch, sync state, PRs and marker verdict),
  with one line, `◎ resume: <k>/<n> landed, verified on <run branch> @ <sha> — still to build:
  <ids>`. Its `estimate` counts only the work still to build.
- **A PR state marker is trusted only as far as it is verified.** Anyone who can edit a PR body
  can write a marker, and a review showed a planted one could put learnings into prompts, get
  foreign ids or an ancestor head absorbed, and halt a run at start with
  `outputTokensSpent: 5e9`. Now the index agent's copy must match the length and `cksum` the
  script printed; the marker must name the same project (by key, unless the run branch is set
  explicitly), repo and run branch; only PRs from the same repository are read, never a fork's;
  only ids of this project's index are absorbed, and only with heads outside the base; the
  counters are clamped to what the project plausibly reaches (`attempt` at most 1,000, `lastSeq`
  at most 500 per issue plus 5,000: a planted marker once set them to 10,000 and 10⁷); and no
  marker text reaches a prompt (learnings come from the local checkpoint only). The last marker of
  a body is the one read, and one over 8,000 characters is reported by its length
  (`marker=toolong`), never printed: one of 441 KB overflowed the Bash output and cut the lines of
  the repos after it. The `resumeState` passed in goes through the same rules: a hostile one
  absorbed `#1337` (the PR would have closed it) and put an `rm -rf` learning into prompts. Only
  the project's issues are absorbed from it, plus a replan's own task when its record says
  `replan: true`, the checkpoint's `runId` (which it now records) is this launch's and the id
  cannot read as an issue reference; a record's ticket is its id; its counters are clamped like a
  marker's (its output tokens kept up to 10⁹: they are the run's own); its learnings are the last
  30, each up to 300 characters, and a `resumeState` shaped like a marker brings none. When a
  `resumeState` is passed, its counters win over every marker's, newer or not; without one, the
  newest verified marker carries them.
- **The reconcile runs under bash, zsh and dash, within 90 seconds.** The Bash tool runs the
  user's shell, and in zsh `"$3:refs"` is `$3` with the `:r` modifier: on a fresh clone the run
  branch was never fetched and every landed task ran again. The script is POSIX sh with every
  risky parameter braced, checks repos in parallel with a 30-second limit on each fetch and `gh`
  call and one 90-second deadline (sequential limits once took 181 s against the Bash tool's
  120), and prints `fetch=`, `inBase=`, `ahead=` and `WARN` lines the engine logs. It fetches
  the base as well as the run branch, so a branch merged upstream since never reads as unmerged
  work. Its output is capped at 28,000 characters, split evenly per repo: `BRANCH` and `PR` lines
  always print, `TASK` lines (at most 100 from the marker and 100 from the checkpoint per repo)
  stop at the repo's share, and a `WARN` line counts the tasks left unchecked. Without `perl` or
  `timeout`, each fetch and `gh` call runs in the background and is killed at its time limit,
  where a hung fetch used to outlive the script.
- **A run branch the run cannot build on refuses the launch.** For a repo with work left, a
  local run branch that diverged from origin refuses as `run_branch_diverged`; one behind origin
  that could not be fast-forwarded (uncommitted changes, or checked out in another worktree), or
  only on origin and not created, refuses as `run_branch_behind`. `problems` says what to run;
  the run never resets a branch. A failed fetch is a warning, and every sync state is logged:
  a silent `behind` or `missing` had looked like a fresh run.
- **Starting over is explicit** (`freshStart: true`): `resumeState` and every PR marker are
  ignored, nothing is absorbed, the budgets start at zero, and no branch is moved. Since its
  first push could not fast-forward an earlier run's branch, it refuses as `run_branch_exists`
  when origin holds the run branch with commits not in the base: pass a new `runBranch`, or
  remove the old branch and PR. Without it, a relaunch always resumes.
- **Environment checks** (`builtinEnvChecks`, default on; `environmentChecks`). The third
  attempt's implementer found the commit signer locked halfway through a task, and a replan
  spent about eight minutes diagnosing it before halting. Per repo, a signed commit in a scratch
  worktree (added without a checkout: it only proves the signer answers) and an `ls-remote` of
  the origin, plus the project's own checks, each under a portable time limit
  (`perl -e 'alarm …'`: stock macOS has no `timeout`, which the implement brief recommended for
  hang-prone commands such as the first attempt's Playwright WebKit runs). The checks run in
  parallel under one 90-second deadline (`GRIMOIRE_ENV_DEADLINE`), so the report fits in the Bash
  tool's 120-second default whatever hangs; a check still running then reports exit 142, and
  `environmentChecks[].timeoutSec` is capped at 85. At start a failure refuses the run
  (`environment_unavailable`); after a BLOCKED, DIED, ERROR or FENCED task, a late writer, or a
  failed push, a check runs in flight and before the next replan and the final wave. Its failure
  pauses new dispatches and is re-checked once (`env:recheck#n`, only the checks that failed): a
  re-check that passes was transient (`environment.transient`) and the run goes on, since one
  timed-out `ls-remote` is often a blip. Only a failing re-check halts, with
  `kind: 'environment'` and the fix, and no replan is spent; a later green check lifts a halt
  that is still pending. Start checks are not re-checked. On macOS a `power` check warns when
  the machine runs on battery (the Mac hibernated on battery at 1% and the run lost 49 minutes);
  it never refuses. The names `commit:<…>`, `remote:<…>` and `power` are the built-ins': a user
  check named so is refused with a warning. One haiku dispatch (`briefs/env.md`); event `env`
  (with `recheck` and `cleared`); result `environment`.
- **Replans are charged to the code only.** In the first attempt, two of the three replans
  answered agents booked dead at the time limit while they worked, and a browser engine that
  hung on that Mac; the run then halted on its exhausted budget. The replanner now names a
  `cause`: `code` spends a replan, `harness` (a dead or late agent, a lane that would not merge)
  is free up to `maxReplans` times and then charged, and `environment` halts the run with
  `kind: 'environment'` without requeuing anything. Every halt the loop itself causes carries
  `kind: 'harness'` (silent reviewers, hydration dying twice, three quick deaths, the replanner
  dying, a replanner HALT on a harness cause), a token-budget stop carries `kind: 'budget'`, and
  the halt `kind` is in the `halt` event and in `run.json`'s `summary.halt`.
- **A run branch named after the project's key** (`runBranch` overrides it, also per repo). The
  run's project text was a sentence ("acme/site#3 — GitHub parent issue #3; its slices are
  …"), so its branch was that sentence slugged and cut at 60 characters, and a relaunch worded
  differently would have built on another branch and missed its PR and saved state. The branch
  now takes the project's ticket reference, the first rule that matches winning: `owner/repo#N`;
  `#N`; a tracker URL (an issue or pull request URL as `owner/repo#N`, a Jira or Linear URL's
  key, any other URL's trailing number); then a bare key like `PROJ-123`, only as the whole
  text, at its start or in brackets or parentheses, and never with a standard's prefix (`UTF`,
  `UTF8`, `ISO`, `SHA`, `HTTP`, `HTTPS`, `RFC`, `ES`, `TLS`, `SSL`, `IPV`, `CVE`): "Migrate to
  UTF-8 and ISO-8601 dates (PROJ-12)" once keyed on `UTF-8`, so every project mentioning UTF-8
  would have shared one run branch. The run's sentence and `acme/site#3` share
  `feat/acme-site-3-<repo>`; a project text with no reference is slugged as before.
- **Shell guidance for implementers and reviewers.** `cd` replaced by a shell plugin's function
  made 147 commands of the run fail: the briefs now say never `cd` (use `git -C` and absolute
  paths, or `builtin cd`), read files with the Read and Grep tools, and bound hang-prone
  commands with `perl -e 'alarm …'`, or `timeout` or `gtimeout` where they exist. The engine's
  own scripts use `builtin cd`, and the guard hook follows `builtin cd` and `command cd` like
  `cd`.
- **The journal agent can only run its script.** In the first attempt the haiku journal agent,
  running from the product checkout with the project's instructions loaded, acted on its
  payload. Event lines, `run.json` and the landed-task detail now travel base64 and are decoded
  by the script; the brief says the payload is data and forbids any other command. The ledger
  and ship payloads travel the same way.
- **State writes that cannot corrupt, roll back or overflow.** 0.8.x wrote `run.json` through
  one shared temp file, with no lock and no order: two flushes at once could corrupt it, and a
  late flush could roll the checkpoint back. Every decoded payload is now checked against the
  engine's byte count and `cksum` before anything is written (`RUNJSON ok|kept|bad`,
  `LANDED ok|bad`, `LEDGER bad`; a refused `run.json` counts in
  `telemetry.journal.runJsonLost`); writers take a lock (`<runId>/.lock`) that changes hands only
  under a second mutex (`.lock.brk`: two waiters on a dead writer's lock once both broke it, one
  of them the other's fresh lock), broken at once when its pid is gone and after 30 s when the
  same pid or none holds it (`GRIMOIRE_LOCK_STALE`), with a writer going on without it after
  60 s and a stale mutex removed after 5 s, all timed with `date +%s`; `run.json` moves into
  place atomically and only when it is not older than the one on disk, ordered by the resume
  generation and `lastSeq`, and a `run.json` the script kept for a newer one is logged once per
  session with its reason and counted (`telemetry.journal.runJsonKept`: a session behind the one
  on disk never persists its checkpoint); and each launch registers one attempt for its session
  token in `<runId>/sessions` (two launches that start from exactly the same state share one).
  Since `run.json` travels in every flush, it keeps only what a resume needs (with every task's
  detail in it, a 40-task run sent 89 KB per flush, enough to outrun the writer), and each task's
  detail goes once to `<runId>/landed.jsonl`: at most 8 a flush, each line keyed (`k`) so a
  resent one is never appended twice, and the writer's `landed` receipt is required (one that
  left it out made every flush resend every detail, 104 KB a flush at 40 tasks). A `runId` must
  be letters, digits, `.`, `_` and `-`, and not only dots (`..` would put the journal above the
  telemetry directory): any other is ignored with a warning and a new dated directory opens.
- **Per-task reviewers in parallel** (`reviewParallel`, default `'stages'`). Precheck, spec
  review and quality review ran one after another, and reviewing took 8.2 hours of agent time.
  Spec and quality round 0 now run together on the same head after the precheck; a spec fix that
  moves the head re-runs quality. A reviewer, verifier or guard that runs commands does it in
  its own detached worktree: two reviewers building in one checkout emptied each other's build
  output.
- **Hydration ahead** (`hydrateAhead`, default 2). In a chain each hydration (6–43 minutes,
  3.6 hours in all) waited for its blocker to land. The next ready tasks are now hydrated while
  their blockers are in flight, and the implementer is told the code may have moved since.
- **Short limits and a hedge for mechanical dispatches.** Preflight, precheck, journal, ship
  and environment checks shared an implementer's 40-minute limit; a one-word preflight reply
  took 12 minutes, and prechecks took 5–13 minutes for about eight git commands (2.1 hours in
  all). They now have limits of their own (`timeouts`); preflight and precheck start one
  duplicate when the first is slow (`hedge`; `hedgeAfter` applies only to them and to hydration
  without claims); the preflight prompt asks for the reply and nothing else; the precheck runs
  one fact script in a single Bash call.
- **The skill resumes by state and says how long a run takes.** The third attempt was a
  `resumeFromRunId` relaunch with only `agentTimeoutMin` raised, on a stale checkpoint: the
  replay diverged at the first late result and redid three slices, 3.5 hours for two small
  commits. The preview now returns an `estimate` (critical path × minutes per task;
  `estimatePerTaskMin`), about 7–20 hours for that project, and the `orchestrate` skill prints
  it, says a draft PR appears after the first landing, and names the environment checks.
  Before an execute run it tells the user the duration, checks commit signing, push and the
  project's prerequisites, and warns that a message sent to the session while the run goes is
  relayed into its agents' prompts (in the real run a haiku probe then ran the build and the
  gate): instructions go in after the run, or the run is stopped first. Invoked on a project
  that already has a run, it finds the newest local `run.json`, passes its `runId` and a fresh
  `resumeState` to the preview and shows its resume line, then relaunches by state; the engine
  reads the draft PRs' markers itself. Starting from scratch takes an explicit request and
  `freshStart`. `resumeFromRunId` is kept for a byte-identical relaunch, the tracker alone never
  resumes a run, and after a halt the skill reads the PR's status comment first.
- **Late results land where they belong.** An adversarial review raced the engine's
  asynchronous paths against each other. A final wave no longer hangs when one slot wedges and
  another then returns. A wedged terminal slot is booked when it returns, even after the run
  has ended, and its gate is never run twice (a second push, a second PR); ship on halt leaves
  that repo to it. A prefetch that lands after a replan never replaces the task the replan
  revised. A writer that returns after the run stopped dispatching flows no further. A repo with
  a failed task is never gated, its PR never marked ready, while that failure stands; when the
  budget runs out with nothing else left, the halt names each task that did not land and its
  repo. A dead journal writer stops being queued instead of holding the end of the run for
  8 minutes per chunk (its chunks count in `telemetry.journal.lostEvents`). A prefetch's claims
  are handed back when the run halts before it returns.
- **Logs and eval cases.** `/grimoire:logs` summarizes the new events in words (each `absorb`
  source, `harness-routed`, `seal`, a `ship` skipped on a ready PR or a busy lock, which never
  reads as a failed push, and an `env` re-check, transient or failing again, or a halt a later
  check lifted), shows a halt's kind and a v2 checkpoint's landed tasks and heads,
  joins `landed.jsonl`, and counts discarded review rounds apart. `orchestrate` evals: resume by
  state after a halt, a knob change on resume, the preview's estimate, an environment halt, a
  new-session relaunch that finds the run, a message sent during a run, and starting over.

### Upgrading from 0.8.1
Nothing to change in `grimoire.config.json`.
- Update the installed plugin (`/plugin update grimoire@grimoire`) before the next run. The run
  behind this release ran 0.8.0 and so never had 0.8.1's session probe, which would have
  refused the hook that cost it about 16.6 hours.
- Draft PRs now appear after each repo's first landed task, and each landing pushes the run
  branch, which triggers its CI and previews. Set `deliver: 'end'` (run-wide, or per repo) to
  keep pushes for the end; `shipOnHalt: false` also skips the halt push and comment. The draft
  PR and its state marker go through `gh`: without it, pushes go on and the resume relies on the
  local `run.json`. A PR out of draft, marked ready by the gate or by hand, gets no more ships:
  new work in its repo waits for that repo's next terminal slot, whose gate pushes it.
- A run can now refuse to start with `environment_unavailable` when a signed commit or the
  remote does not answer: unlock the signing agent or fix the remote, or pass
  `builtinEnvChecks: false`. It also refuses a run branch it cannot build on:
  `run_branch_diverged` or `run_branch_behind` (fix the branch as `problems` says, then
  relaunch), and, with `freshStart`, `run_branch_exists`.
- The run branch is now named after the project's ticket reference. A run started on
  0.8.x whose project text held more than its key (a sentence) used another branch name: to
  continue it, pass `runBranch` with that name.
- `agentTimeoutMin` is now a soft limit: a late agent is awaited and its result accepted.
  `agentHardTimeoutMin` (180) is where the run stops waiting; `repos[].timeoutMin` still raises
  its repo's writers' limits.
- `maxReplans` now counts only replans whose cause is the code: a harness cause is free up to
  `maxReplans` times, then charged, and an environment cause halts the run instead of
  replanning. `replans` in the result counts the charged ones.
- Checkpoint v2 and the slimmer `run.json` are backward compatible: a 0.8.x `resumeState` still
  resumes its budgets (replans, fix rounds, spend, sequence), but it has no SHAs, so nothing is
  absorbed from it; each landed task runs again, finds its work on the run branch and is
  reviewed as it stands rather than rebuilt.
- Resume with the same `runId` and a fresh `resumeState` (`/grimoire:orchestrate` does it), not
  with `resumeFromRunId` and changed args. To start over on purpose, pass `freshStart: true`. A
  `runId` passed by hand must be letters, digits, `.`, `_` and `-`; any other is ignored and the
  journal opens a new directory.

## 0.8.1 — run efficiency and honest reporting

Fixes found in a real unattended run (six issues, one repo) that took 9 h 10 for about 2 h 45
of work. Its transcripts showed where the time went and its journal showed each defect. All are
engine-, brief- and skill-level and stack-agnostic.

- **Session probe** (`maxToolLatencySec`, default 15). Every Bash call of that run waited 30 s
  on a PreToolUse hook that hung until its timeout: 836 calls, 6.4 h, read by the run as slow
  builds. Execute runs now have the indexer time two back-to-back Bash calls; past the limit
  the run refuses to start as `slow_tool_calls` and names the likely cause; from 8 s it warns.
  The number is in `telemetry.toolLatencySec` and in every replan prompt. The `orchestrate`
  skill also times `git status` before launching.
- **A timed-out agent may still be running.** The backstop books the dispatch as died but
  cannot stop it, and that run's "dead" implementer committed three minutes later. The timeout
  log, the replanner's failure detail and the replan brief now say so and what to check
  (`git log`, `git status`, live processes) before requeuing; the dispatches are listed in
  `telemetry.timedOut`.
- **Learnings are measured.** The replan blamed slow tests and proposed raising
  `repos[].timeoutMin` to 75 — a key that only raises the backstop and was set below it, so it
  had never applied. The replan brief requires durations from measurement; the engine warns
  when a repo's `timeoutMin` is at or under the global backstop; crystallize checks each
  learning against the journal before keeping it.
- **`needsAttention` holds only open work.** A task that died, was requeued and landed was
  still reported there. It is now in `recovered`; `needsAttention` keeps the latest attempt of
  what never landed.
- **An honest note when crystallize does not finish.** The note said "no PR this run, so no
  crystallize" when a PR existed and crystallize had timed out. It now says crystallize did
  not finish and names the PRs to run it over by hand. Crystallize, the longest dispatch of a
  run, gets its own 90-minute allowance.
- **Harness findings stay out of the product PR.** A terminal-sweep blocker on the loop's own
  lane config bought a 37-minute fix round and three harness commits in the product PR. A
  terminal blocker/major on a harness file (`grimoire.config.json`, `.claude/`, `AGENTS.md`,
  memory, runs, `docs/crystallize/`) is now an advisory note tagged `harness`, listed in
  crystallize's header for the harness PR. A per-task review still gates a task's own change
  to such a file.
- **A PR that closes what it ships.** The gate opened a one-line PR that linked no issue. It is
  now handed every landed task (id, title, the implementer's report) and the gate brief sets
  the title and body: one closing keyword per issue, what changed, what the tasks recorded,
  how it was verified, what to check before merging, and no invented links, local paths or
  model co-authors. The gate runs on sonnet instead of opus.
- **Repo-relative paths in what the run publishes.** Reviewers' absolute paths, home directory
  included, went into the committed ledger. The probe reports each checkout's root and
  `$HOME`; the ledger, the gate's task reports and crystallize's header are rewritten
  repo-relative, with `~` for the home directory. Reviewers are asked for repo-relative paths.
- **The ledger branch starts from the default branch**, not from the run's base: cut from an
  unmerged base, the ledger's PR carried that base's commits. The ledger agent must not open a
  PR (it did); crystallize merges the run's unmerged PR heads into its branch before patching
  and says its PR merges after them.
- **Less work that was never used.** Hydration plans from reading and no longer runs builds or
  browsers (one spent twenty minutes probing whether two tasks could share a repo). Spec
  reviewers read instead of re-running the full suite; the quality stage and the gate run it.
- **`laneSetup` docs and setup** no longer suggest a symlinked `node_modules` without checking
  the bundler accepts one (Next.js 16's Turbopack does not); the setup skill proposes
  `timeoutMin` only above the 40-minute backstop.
- **The Reliability lens checks the gate from a fresh clone.** That run's gate type-checked
  before the build that writes the gitignored type declarations, so it passed only in a
  checkout an earlier build had left them in; no reviewer read the gate. The persona's scope
  now includes the gate command and the scripts it calls.
- **Eval cases** from these failures: `orchestrate` does not launch while a trivial command
  waits tens of seconds; `setup` proposes no no-op `timeoutMin` and no symlinked
  `node_modules` for a Next.js 16 app.

### Upgrading from 0.8.0
Nothing to change in `grimoire.config.json`. Drop a `repos[].timeoutMin` at or under 40 (the run
now warns that it has no effect). A session the probe refuses is a session to fix first: time
`git status`, find the slow PreToolUse hook, restart.

## 0.8.0 — loop integrity

Fixes found in a real unattended run whose journal showed each defect. All are engine- and
brief-level and stack-agnostic.

- **Direct tasks work on the run branch.** A task running alone in its repo used the tracker's
  per-issue branch, so it settled DONE without ever reaching the run branch its dependents,
  the sweep and the gate build on. It now always commits on the run branch, and the precheck
  verifies a direct task's head is an ancestor of the run branch (new check `ancestry`). The
  run branch is named deterministically, `feat/<project-slug>-<repo>`, never after a tracker
  branch, so a resumed session builds on the same branch as the session before it. Work that
  0.7.x landed on per-issue branches is not merged into it automatically.
- **Review range `startSha..headSha`.** Implementers report `startSha` (HEAD before their
  first change); precheck, panel, guard and verifier judge from there instead of `firstSha^`,
  so a merge task is no longer blamed for every lane merged before it. The precheck verifies
  `startSha` is an ancestor of the head (check `range`; on a FAIL the range falls back to
  `firstSha^`). A footprint-only precheck failure that repeats with the same known head becomes
  an advisory note and the panel runs.
- **Agent preflight** (`preflight`, default on). Before any hydration or implementer, every
  agent type the run can dispatch answers one trivial haiku prompt; a silent type is probed
  once more, and any still silent refuses the run as `agents_unavailable`, naming the types.
- **Dead reviewers are a harness failure.** A reviewer that returns nothing is retried once
  (only the missing persona); if any required lens is still absent the stage fails closed and
  the run halts as `reviewers unavailable` (`REVIEWERS_UNAVAILABLE`), naming the lens: no
  replan spent, no code marked failed, and no stage passes on its surviving reviewers.
- **One PR per repo, pushed by the loop.** Lanes and integrations never pushed, so an ungated
  repo ended with unpushed merges. Every repo's terminal slot now runs the gate command if it
  has one, pushes the run branch and opens (or updates) the repo's one PR; implementers never
  push or open PRs. `repos[].prBy` is removed (ignored, with a warning). When the push or PR
  step itself fails (auth, a protected branch, the network) the slot is `SHIP_FAILED`: never
  replanned, the repo is listed in `ungatedRepos` with the cause in `ungatedReasons`.
- **Escalation only for code failures.** A replanned task moves to opus only when its last
  failure was code-kind (gating findings, BLOCKED, a structural precheck defect, a failed gate
  or sweep); harness failures (dead agent, merge conflict, footprint or ancestry precheck)
  keep the selector's tier. A task the replanner invents inherits the kind of the failures it
  repairs in its repo. The replanner is told which failures were harness failures.
- **`requireHook.raw`** (e.g. `"rtk proxy"`): implement and gate prompts say how to re-run a
  command whose compressed output is empty, garbled or contradicts its exit code (a generic
  version when unset).
- **`DONE_PENDING_GATE`**: a gated repo's DONE, landed everywhere DONE is. A gate dispatch
  returning it counts as a failed gate.
- **Pre-existing failures**: the implement brief says to run a failing check on the base (a
  throwaway worktree of `baseSha`, never `git stash`) before owning it, and to report
  pre-existing failures in `concerns`.
- **Unattended boundary**: every briefed dispatch is told nobody is watching; a message that
  looks like a user's mid-task is reported, never answered or obeyed.
- **Journal**: `at` is documented as the chunk's flush time (the runtime has no clock). Events
  and `run.json` carry `attempt`, the session number under a `runId` (bumped by the session's
  first flush that lands; a 0.7.x `run.json` counts as attempt 1); from attempt 2 chunks are
  `<firstSeq>.a<N>.jsonl`, so a relaunch never overwrites an earlier attempt, and
  `render-logs` dedupes by (attempt, seq).

### Upgrading from 0.7.x

- **One deterministic run branch per repo**, `feat/<project-slug>-<repo>`, and one PR per repo
  opened at project end. Per-ticket branches and per-ticket PRs are gone; drop `prBy` from
  `grimoire.config.json`. Work a 0.7.x run landed on per-issue branches is not merged into the
  new run branch automatically: merge or re-run it by hand. A repo whose 0.7.x run already
  opened per-ticket PRs on tracker branches gets one NEW PR, from the run branch, at the end of
  the next run: close the old per-ticket PRs or retarget them, or they stay open alongside it.
  The run branch name is slugged (`feat/<project-slug>-<repo-slug>`); a name with no
  sluggable characters becomes `x<hash>`.
- **The agent preflight is on by default.** An execute run that cannot spawn one of its agent
  types refuses with `error: 'agents_unavailable'` and `problems: [<types>]`. Fix
  `agentNamespace` or the agent names, or opt out with `{preflight: false}`.
- **New statuses for consumers of the result, the ledger and the journal.** `DONE_PENDING_GATE`
  is landed (count it with `DONE` and `DONE_WITH_CONCERNS`). `REVIEWERS_UNAVAILABLE` is not a
  code failure; the run halts with a reason starting `reviewers unavailable`. `SHIP_FAILED` is a
  terminal slot whose push or PR step failed (see `ungatedReasons`). Precheck events
  can carry the verdict `ADVISORY`, review events the verdict `UNAVAILABLE`.
- **Journal readers**: events and `run.json` have an `attempt` field (absent = 1), chunks from
  a second attempt onward are named `<seq>.a<N>.jsonl`, and `seq` is unique per attempt, not
  per run. `at` is the chunk's flush time, shared by every event of the chunk.
- **Implementers report `startSha`.** Team-agent definitions copied from the templates should
  add it to their return (`baseSha`, `startSha`, `commits`, `headSha`).
- **Known trade-off**: a footprint problem the precheck flags identically twice, with no new
  commit in between, is demoted to an advisory note. A stray change the precheck mislabels as
  footprint would then reach the panel instead of failing the task; the reviewers, not the
  precheck, have to catch it.
