---
name: factory
description: The dark factory, end to end. From an intent to a built feature, the owner decides twice, on two videos. Use when the user says "/grimoire:factory <intent>", "run the factory on", "pitch me A and B, then build the one I pick", "make video in for this prototype", "is this run done", "finish this run", or "video out for run <runId>". It prototypes A and B, makes video in, asks the owner to pick A, B or neither, plans and launches the build on the picked spec, builds again until every issue, every line of the spec and every designed screen is done, and only then makes video out and opens the review page. Not for a prototype alone (prototype), a design review with the owner (roast), or a build from a spec and plan that already exist (orchestrate).
---

# Factory

A thin skill that chains the steps grimoire already has. The owner decides twice:

- **the pick**, after video in: A, B or neither;
- **the notes**, after video out, on the review page.

Everything between runs without a question. The pick is the go.

The end of a build run is not the end of the work. The factory builds in batches until a script says that everything is done ([Is it done?](#6-is-it-done)). Video out comes after that, never before.

## The chain

| Step | What runs | Section |
| --- | --- | --- |
| 1 | The prototype skill: the decision log, then A and B | [Prototype](#1-prototype) |
| 2 | Sigma's preview in each variant's worktree, over main's baseline | [The screens](#2-the-screens) |
| 3 | Video in: facts, narrator, render, review page | [Video in](#3-video-in) |
| 4 | The pick question; a hook records the answer | [The pick](#4-the-pick) |
| 5 | `to-plan`, `to-issues` and `orchestrate` on the picked spec: the first batch | [Build the pick](#5-build-the-pick) |
| 6 | The check: issues, spec, screens, leftovers. Each gap becomes an issue, and the next batch builds it | [Is it done?](#6-is-it-done) |
| 7 | Video out, once the check says done | [Video out](#7-video-out) |
| 8 | The review page; notes routed by size | [Review](#8-review) |

"Is this run done", "finish this run" and "video out for run `<runId>`" start at step 6, for any finished run.

## 1. Prototype

1. Run the `prototype` skill with the owner's intent. It asks nothing, and returns its report to this skill.
2. Its folder is `docs/prototypes/<id>/`: `prototype.json`, `decisions.json`, `a-design.md` and, when there is a B, `b-design.md`.
3. Read `prototype.json`. A variant failed when its `stoppedBy` is `failed`, or when it built no slice.
4. **Both failed** (or A failed and there is no B): stop. Report each variant's `reason`. Make no video in, and ask no pick question.

## 2. The screens

Skip this step when the workspace's `grimoire.config.json` has no `sigma` block. Video in then says that no hub was given.

Sigma takes a preview here, as the `sigma` skill says: what shows the variant's change first, at most a dozen states on one device. With main's baseline, it never captures an app whole.

For each variant that built something:

1. Its hub is the workspace's hub as it sits in the variant's worktree. When the variant's repository is the workspace, that is the worktree itself.
2. For each app of the hub's `sigma` block, recapture a preview over main's baseline:

   ```
   node <plugin root>/tools/sigma/sigma.mjs recapture --hub <variant hub> --app <name> --preview --baseline <workspace> --since <prototype base>
   ```

   - `<prototype base>` is `prototype.json`'s `base`. Video in asks for the same preview.
   - The variant's board starts from the baseline the workspace recorded (`sigma baseline`). So its before is main's.
   - A state main changed after the baseline's commit keeps the baseline's tree. Compare the record's `baseline.commit` (`<capture>/recaptures/latest.json`) with the prototype base, and say so when they differ.
   - Run one capture at a time on the machine: React Native captures share the simulators.
   - An app of kind `none` has no capture. Video in says why.
3. **No baseline.** The recapture then prints `skipped: no baseline of <app> is recorded`. Capture that app on the preview platform only, then build the board:

   ```
   node <plugin root>/tools/sigma/sigma.mjs capture --hub <variant hub> --app <app root> --config <capture config> --platform <preview platform>
   node <plugin root>/tools/sigma/sigma.mjs build --hub <variant hub>
   ```

   - The preview platform is the hub's `sigma.preview.platform`, `ios` by default. A web app's capture takes no `--platform`.
   - A preview needs a board to start from, so this first capture is whole on one platform.
   - Tell the owner: a baseline recorded once on main (the `sigma` skill's gate section) makes the next factory run take minutes, and gives video in a before.
4. Report each variant's Sigma minutes: the recapture record's `timing.runSeconds` (`<capture>/recaptures/latest.json`), or the manifest's after a capture.
5. Record the hubs in `prototype.json`, then check the folder again with `node <plugin root>/scripts/prototype.mjs check docs/prototypes/<id>`:

   ```json
   "sigma": { "hub": "<workspace>", "a": { "hub": "<A's hub>", "at": "<ISO time>" }, "b": { "hub": "<B's hub>", "at": "<ISO time>" } }
   ```

   With no B, `"b": null`.

## 3. Video in

1. Make the facts:

   ```
   node <plugin root>/tools/reel/reel.mjs facts in --prototype docs/prototypes/<id> [--sigma <workspace>] [--review <before.json>]
   ```

   - Give `--sigma` when step 2 ran. It reads each variant's preview from its worktree (`sigma states --preview`), and never captures.
   - It writes `facts.json`, `skeleton.json` and `cards.json` to `<workspace>/.grimoire/reels/<id>-in/`. Call that folder `<dir>`.
   - The chapters follow D8: the summary, the ask, what A and B share, A, B, side by side, the one-way doors, the bill, and your call.
   - What A and B share opens on the drawings of the spec's change review: `.grimoire/changes/<id>/before.json`, or the one `--review` names. Each is two beats: today, then with the change. With no review, it has none.
   - The bill is the median task of this machine's run journals, times each variant's slices. It prints what it lacks.
   - It draws each variant's measured delta (`a.delta.json`, `b.delta.json`) under `<dir>/drawings/`, as the review's are: today, then with the change. What both change goes to what they share; the rest to each variant, and side by side.
   - It lists each variant's designed screens from `a.design/` and `b.design/`, where they exist.
2. Dispatch the narrator once, as one Agent call:
   - `subagent_type: "general-purpose"`, `model: "sonnet"`;
   - the prompt: a header naming the plugin root, `<dir>/skeleton.json`, `<dir>/facts.json` and `<dir>/reel.json`, then `<plugin root>/skills/factory/narrate.md`, verbatim.
3. Run `node <plugin root>/tools/reel/reel.mjs narrated <dir>/skeleton.json <dir>/reel.json`.

   | Exit | Next |
   | --- | --- |
   | 0 | Go on. |
   | 1 | The narration changed more than the words, or a slot is over its length. Send the narrator again, once, with the paths it printed. |
   | 2 | `reel.json` is missing or not JSON. Send the narrator again, once, with the message. |

   A second exit 1 or 2 stops video in. Report why, and ask the pick question all the same: the owner can read `cards.json` on the review page.
4. Run `node <plugin root>/tools/reel/reel.mjs render <dir>/reel.json <dir>/video-in.mp4` in the background. It first waits while a lock in `REEL_WAIT_LOCKS` is held.
5. Start the review page in the background: `node <plugin root>/tools/reel/reel.mjs serve --root <workspace>`. Give the owner its URL and the MP4's path.

## 4. The pick

### Say first whether the build will merge by itself

The owner is here now, and may not be at the end of the run. So report, before the question, what will become of the build's PRs.

1. **The repositories:** each one A's spec or B's spec says it changes. A single-repository project has one. The plan is written after the pick and may add another: step 5 reports that one.
2. **The opt-in:** each one's `autoMerge` in the workspace's `grimoire.config.json` (`repos[]`).
3. **The required check:** whether GitHub requires a CI check on its base branch. `<base>` is the `baseBranch` the run will be launched with (`origin/main` by default), without its `origin/` and with each `/` in it written `%2F`. Run both from the repository's checkout. A number over 0 from either one is a yes:

   ```bash
   gh api "repos/{owner}/{repo}/rules/branches/<base>" --jq '[.[] | select(.type == "required_status_checks") | (.parameters.required_status_checks // [])[] | .context] | unique | length'
   gh api "repos/{owner}/{repo}/branches/<base>/protection/required_status_checks" --jq '((.contexts // []) + [(.checks // [])[] | .context]) | unique | length'
   ```

   The second one answers 404 on a branch without that protection: that is a no. Any other failure (no `gh`, no access, no network) is not an answer.

Give one line per repository, above the pick:

| `autoMerge` | Required check | The line |
| --- | --- | --- |
| `"all"` | yes | `<repo>: set to merge by itself. The run queues the merge at its end, and GitHub merges once CI is green` |
| `"all"` | no | `<repo>: will stop at its PR. <base> requires no CI check on GitHub, and the loop refuses to merge without one` |
| anything else | yes | `<repo>: will stop at its PR. To let it merge by itself, set "autoMerge": "all" on it in grimoire.config.json` |
| anything else | no | `<repo>: will stop at its PR. To let it merge by itself, set "autoMerge": "all" on it in grimoire.config.json, and require a CI check on <base> on GitHub` |
| any | no answer | `<repo>: not known whether it can merge by itself (<the error>)`, with the `autoMerge` it has |

- It is a report, never a question, and never a reason to wait. The pick goes on as it is.
- Set to merge is not merged. The loop still holds a repository with open work or a failed cross-repo check, and refuses when its account could merge past the checks. Its `autoMerge` result says so at the end.
- Change `autoMerge` only when the owner asks, and before step 5: the run takes its configuration at launch. The required check is theirs to add on GitHub, any time before the run ends.

### Ask

Ask with AskUserQuestion, exactly this way. The pick hook records the answer only from this form.

| Field | Value |
| --- | --- |
| `header` | `Factory pick` |
| `question` | `Which prototype do we build? (docs/prototypes/<id>)`. The text must name the folder. |
| `options` | labels `A`, `B` and `Neither`, each with a one-line description from video in. With no B: `A` and `Neither`. |
| `multiSelect` | `false` |

Then read `docs/prototypes/<id>/pick.json`:

| `pick.json` | Next |
| --- | --- |
| `"pick": "a"` or `"b"` | Step 5, on that variant's spec. |
| `"pick": "neither"` | A new round: see below. |
| missing, or the hook said `no pick recorded` | Ask again, the same way. |

- **Never write `pick.json` yourself.** The guard refuses every tool's write to it, and no setting lifts that. Only the hook writes it, from the owner's answer.
- **Neither:** run the `prototype` skill again, with the intent and the owner's notes.
  - Each note is a source of kind `note`, with today's date.
  - The new folder is `<id>-2`, then `<id>-3`.
  - Then make a new video in, and ask again.

## 5. Build the pick

1. **The design first.** The picked variant's screens are in `docs/prototypes/<id>/<variant>.design/`. They are what the build must match, pixel by pixel.
   - When its `design.json` names a `canvas`, the owner may have edited it. Pull it, as the roast skill's "Pull before any further edit" says, and commit.
   - With no such folder, `decisions.json` says why in `noScreens`. When it does not, draw the screens now, as the prototype skill's "Each variant's design" says.
2. Run `to-plan` on the picked spec, `docs/prototypes/<id>/<variant>-design.md`. The prototype's code is a reference, not the base. When the plan changes a repository the pick's report did not name, give its line then, the same way, and go on.
3. Run `to-issues` on that plan. The pick is its sign-off. Each issue names the artboards it builds. What only a person can test goes in one last issue, labelled `grimoire:human-test`, that blocks nothing.
4. Run `orchestrate` on the spec and the plan, with `designPath: "docs/prototypes/<id>/<variant>.design"`. A folder that is not there then refuses the launch, instead of being lost. Its preview runs first and is saved, as always.
5. Compare the two estimates, in minutes:
   - the preview's: the middle of `hours.low` and `hours.high`, times 60;
   - video in's: `bill.<variant>.minutes` in `<dir>/facts.json`.
6. Decide:

   | The preview's estimate | Next |
   | --- | --- |
   | at most 1.5 times video in's | Execute, with no second question. The pick is the clear yes (orchestrate's "Preview first, execute on a clear yes"). |
   | over 1.5 times video in's | Stop. Show both estimates, and ask the owner whether to execute. |
   | video in has no estimate (no run journal) | Stop and ask: there is nothing to compare. |

- The pick gate checks every launch on a prototype's spec. A refusal names the missing pick: go back to step 4.
- Never launch on a variant the owner did not pick.

## 6. Is it done?

A run that ended says only that the tickets of one launch landed. This step asks the rest, after every batch, and builds what is missing. Do its steps in this order: the next batch overwrites what they read.

`<run>` is the run's folder, `<telemetry.dir>/<runId>`.

### The check

1. **Read the batch back.** Follow orchestrate's "Read the result back": save `<run>/result.json`, then the recap. Two parts of it wait: file no follow-up there, and make no video out.
2. **Keep what it left:**

   ```
   node <plugin root>/scripts/done.mjs items --run <run> --root <workspace> > <run>/done/items.json
   ```

   Make the folder `<run>/done` first. It lists what must be judged: each line of the spec and of its delta, and the notes, follow-ups and concerns of every batch. When the picked spec builds on an earlier one that is not finished either, add `--also <that spec>`.
3. **Compare the screens,** when the feature has a design folder. They are compared as they are after this batch, so capture them again.
   - Check out the branch that holds the work: the run's branch, or the base once its PR merged.
   - `node <plugin root>/scripts/design.mjs pair <folder> --hub <workspace>` lists the states to capture, in `states`. A new artboard is found by its `route`. When it says that it names no state or route, put the story the build added in its `state`, in `design.json`.
   - Capture them: `sigma recapture --hub <workspace> --app <name> --preview --states <those ids>`, one capture at a time on the machine.
   - Compare them: `node <plugin root>/scripts/design.mjs match <folder> <run>/done/screens --hub <workspace>`.
   - With no Sigma in the project, take each screen's picture yourself, in the simulator or the browser, at the artboard's size and with its data. Save each as `<shots>/<Name>.png`, and give `--shots <shots>` in place of `--hub`. For a phone, add `--insets <top>,<bottom>`: the rows of the status bar and of the home indicator.
4. **List the issues** in `<run>/done/issues.json`: every issue of the project as the tracker has it now, the closed ones and the person's tests included.

   ```json
   [{ "id": "LIB-12", "title": "Renew a loan", "state": "open", "labels": [], "blocks": ["LIB-14"] }]
   ```

   `state` is `open`, `done` or `canceled`. `blocks` lists the issues linked as blocked by this one.
5. **Send the judge,** as one Agent call:
   - `subagent_type: "general-purpose"`, `model: "opus"`;
   - the prompt: a header naming the plugin root, the workspace, the spec (and each `--also`), `<run>/done/items.json`, each checkout with its branch, the design folder, `<run>/done/screens/match.json`, `<run>/done/ledger.json` and `<run>/done/judged.json`, then `<plugin root>/skills/factory/judge.md`, verbatim.

   Say nothing in the header about what you think is done.
6. **Ask the script:**

   ```
   node <plugin root>/scripts/done.mjs check --run <run> --root <workspace> --code <checkout> [--code <checkout>]… [--design <folder>]
   ```

   | Exit | It means | Next |
   | --- | --- | --- |
   | 0 | Done: every issue, every line of the spec, every designed screen, every leftover. | Step 7. |
   | 1 | Not yet. Each open point is listed with its key. | The next batch, below. Ask nothing. |
   | 2 | It cannot say: a file is missing, or older than the batch. It names the step to run. | Run that step, then check again. |
   | 3 | Only stuck points are left: each one survived two batches. | Ask the owner, below. |

The script decides, never you. Do not write `judged.json` or `done.json` yourself.

### The next batch

Every open point becomes work. File it without asking: the pick covers it.

1. **First, the judge's own slips.** A point that says the judge did not answer, or that its evidence does not exist, is no gap yet. Send the judge again, once, with those ids. Then check again.
2. **Take each point by its key:**

   | Its key | What to do |
   | --- | --- |
   | `issue-…`, `task-…`, `ungated-…` | Nothing to file: the next launch builds it. |
   | `halt` | Settle what the halt names first, as orchestrate's "How to read a halt's `kind`" says. |
   | `spec-…`, `screen-…`, `note-…`, `followup-…`, `concern-…`, `found-…` | An issue in the run's project. |
   | `contract` | An issue for the side that is wrong. |
   | `human-…`, or a spec line only a person can check | A step in the project's one `grimoire:human-test` issue. Create it when there is none. |
   | `blocks-…` | Remove that link in the tracker. |

3. **Write each issue** as `to-issues` says: what is missing and where (`path:line`), the line of the spec or the artboard, what success looks like, its files, its blockers, and the next slice number.
   - Look for an open issue that already says it, and use that one.
   - Points that touch the same files go in one issue, when it stays small enough for one task.
   - A `screen-…` issue names the artboard, its state, and each part that differs, from `<run>/done/screens/match.json`.
4. **Record each one,** so the point closes with its issue: `node <plugin root>/scripts/done.mjs filed --run <run> <key> <issue id>`.
5. **An edge case the judge found joins the spec,** as a last line of its "Edge cases" section. It is then judged like every other line. When it needs a decision the spec does not hold, settle it on the prototype skill's ladder, and write the answer and its source beside it.
6. **A gap too big for a few issues** (a new screen, a change to stored data, a part of the spec no slice covered) is a batch of its own. Run `to-plan` on that part of the spec, then `to-issues`, in the same project.
7. **Launch again,** with `orchestrate`, on the same spec, plan, project and `designPath`:
   - the same `runId`, with the `resumeState` read fresh from `<run>/run.json`, so only the new issues are built;
   - `maxReplans` set to the checkpoint's `replansUsed` plus 3, so a batch does not start with its replans spent;
   - the preview first, saved. Say its estimate in one line and go on: the 1.5 times rule is for the first batch only.

   What to do with each repository's pull request:

   | Its PR | Next batch |
   | --- | --- |
   | open, not queued | The same branch. The loop adds the new work to the PR at its gate. |
   | queued to merge | Never push to it. GitHub merges it when CI is green: wait for that, then read the next row. When its CI fails, the failure is work of this batch. |
   | merged | Close its issues in the tracker first, as done. Then give that repository a new branch: `repos[].runBranch` set to the last one with `-2`, then `-3`. |

   Never wait for a person to merge.
8. **When the batch ends, start this step again** from "The check".

From the fourth batch on, a new minor note or a new edge case holds nothing: the check lists it "for later", and the report names it.

### When only stuck points are left

Two batches tried, and each point is still there. Another one would buy the same failure. Ask the owner once, with AskUserQuestion, one question per point (at most four at a time): what it is, what was tried, and your recommendation. The answers are:

- **Build it another way:** write what the owner says in its issue, and run the next batch.
- **Leave it out:** write it in the spec's "Non-goals", with the date. For a screen, correct the artboard. Then check again: the judge finds it there.
- **I will do it:** it is a step of the `grimoire:human-test` issue.

A halt of kind `budget` is the owner's too: the cap is theirs. Say what is left and what it would cost.

### What never counts as done

- An issue closed or cancelled to empty the list. Close one only when its work is in the code, or merged.
- An `ignore` box added so that a screen matches. Only what the app does not control has one.
- A check nobody could run. Say what stopped it, and fix that.

## 7. Video out

Only once step 6 says done. `reel facts out` asks `done.json` itself, and refuses a factory's run that is not done, or that went on since its last check. Then go back to step 6, never around it. `--unfinished` is for an owner who asks, in words, to see the run as it stands. The video's last chapter then says first that it is not finished.

Follow orchestrate's "Last, video out" section. The picked spec carries the marker `<!-- grimoire:prototype <id> <variant> -->`, so orchestrate makes video out without asking.

For "video out for run `<runId>`", run step 6 on that run first when it is a factory's, then that section on its folder, `<telemetry.dir>/<runId>`.

- With Sigma, give facts out `--design docs/prototypes/<id>/<variant>.design`, the picked variant's design folder.
- Facts out then writes the changes canvas into it, under `changes/`. Each changed screen has main's drawing, the branch's, and what changed outlined.
- The branch's changed frames are left to draw. Run the model pass on the frames it prints, then facts out with `--drawn`, as that section says. Do it before the narrator.
- The video's frames are drawn from that canvas while it renders. No picture is kept.
- Publish `changes/` only when the owner asks, as in "show me the changes". Then follow roast's "Publish it, only when the owner asks" on that folder, and give the link. Never publish it unasked.

## 8. Review

1. Start `reel serve --root <workspace>` in the background, if it is not running. Give the owner its URL.
2. The owner watches by chapter and leaves notes. They save to `.grimoire/reels/<runId>-out/notes.json`.
3. Route each note by its size:

   | Note | Route |
   | --- | --- |
   | Cosmetic: copy, colour, spacing | An issue in the run's project, linked to the run's pull request. |
   | Functional: behaviour inside the design | The same. |
   | Architectural: a decision, a data shape, a one-way door | An interactive `roast` on the note, then a new video in. |
   | An item under "What was added", marked keep | Nothing to do. |
   | An item under "What was added", marked remove | An issue to remove it, as for a functional note. |

   - Show the issues you would file, and file them on the owner's yes. That yes covers building them: they are the next batch (step 6), then a new video out.
   - A note that fits no row is the owner's call: ask.
   - In a repo with `autoMerge: "all"`, the run queued its PR's merge (orchestrate's `autoMerge` result). It may have merged before the owner watches. The notes are then follow-up issues on what shipped; say which PRs merged.

## Rules

- Ask the owner only four things: the pick, an estimate over 1.5 times video in's, what to do with points two batches could not close, and the issues to file from the review.
- **Never say that the feature is done,** and make no video out, before `done.mjs check` exits 0. "The run drained", "every ticket landed" and "the PR is ready" are not done.
- Never stop between two batches. A report goes to the owner in a line or two, and the next batch starts.
- Nothing waits for a person but the person's own tests, in their own issue, which holds nothing.
- Explore before asking; don't guess. A fact in the docs, the code or the files is looked up, never asked.
- The prototype branches are never merged, never pushed, and deleted only on the owner's yes.
- Never edit the pick hooks, the guard, or `pick.json`.

## Output

```
Factory: <intent>
Prototype: docs/prototypes/<id> · A <built>/<slices> · B <built>/<slices> | no B
Video in: <dir>/video-in.mp4 · review page <URL>
Pick: a | b | neither (<notes>) | not yet
Build: run <runId> · estimate <preview> vs video in <minutes> min · <n> batches | stopped: <why>
Done: yes: <n> issues, <n> lines of the spec, <n> screens match | not yet: <n> points open (<why each is>)
For you to test: <the human-test issue and its steps> | nothing
For later: <the minor notes left after the third batch> | none · Not compared: <each ignore box and why> | none
Merge: <repo> merged | queued | refused, failed or held: <why> | its PR waits for a person (autoMerge off) | not run yet
Video out: <path> | not yet
Notes: <n> routed (<issues> issues, <roasts> roasts) | none
```
