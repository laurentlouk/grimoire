---
name: factory
description: The dark factory, end to end. From an intent to a built feature, the owner decides twice, on two videos. Use when the user says "/grimoire:factory <intent>", "run the factory on", "pitch me A and B, then build the one I pick", "make video in for this prototype", "is this run done", "finish this run", or "video out for run <runId>". It prototypes A and B, makes video in, asks the owner to pick A, B or neither, plans and launches the build on the picked spec, builds again until every issue, every line of the spec and every designed screen is done, and only then makes video out and opens the review page. Not for a prototype alone (prototype), a design review with the owner (roast), or a build from a spec and plan that already exist (conduct).
---

# Factory

A thin skill that chains the steps grimoire already has. The owner decides twice:

- **the pick**, after video in: A, B or neither;
- **the notes**, after video out, on the review page.

Everything between runs without a question. The pick is the go.

The end of a ticket is not the end of the work. The factory builds in batches until a script says that everything is done ([Is it done?](#6-is-it-done)). The final pull requests and video out come after that, never before.

**Where it stands** is a script's answer too, never your memory:

```
node <plugin root>/scripts/factory.mjs next --prototype docs/prototypes/<id>
```

It reads the files and names the next step. Run it after each step, before you end a turn, and when you pick a factory up in a new conversation.

| Exit | It means |
| --- | --- |
| 0 | Over: everything is built, and both videos are made. Only then tell the owner that it is finished. |
| 1 | Something is left. Do the step it names now. When conversations are at work, that is what `conduct.mjs next` says: end your turn, and their reports wake you. |
| 3 | Only the owner can go on: the pick, or two prototypes that failed. |
| 2 | It cannot say. Fix what it names. |

## The chain

| Step | What runs | Section |
| --- | --- | --- |
| 1 | The prototype skill: the decision log, then A and B | [Prototype](#1-prototype) |
| 2 | Sigma's preview in each variant's worktree, over main's baseline | [The screens](#2-the-screens) |
| 3 | Video in: facts, narrator, render, review page | [Video in](#3-video-in) |
| 4 | The pick question; a hook records the answer | [The pick](#4-the-pick) |
| 5 | `to-plan`, `to-issues` and `conduct` on the picked spec: the first batch | [Build the pick](#5-build-the-pick) |
| 6 | The check: issues, spec, screens, leftovers. Each gap becomes an issue, and the next batch builds it. Then the final pull requests | [Is it done?](#6-is-it-done) |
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

Sigma takes a preview here, as the `sigma` skill says: what shows the variant's change first, at most a dozen states on one device. It never captures an app whole: only a person can ask for that (the `sigma` skill, "A full capture").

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
3. **No baseline.** The recapture then prints `skipped: no baseline of <app> is recorded`. Take the first of these that works:
   1. Run the same command without `--baseline`. With no capture folder, it starts from the trees the app's canvas keeps in git.
   2. It prints `it has no capture yet`. Capture only the stories of what the variant changed, a dozen at most, then build the board:

      ```
      node <plugin root>/tools/sigma/sigma.mjs capture --hub <variant hub> --app <app root> --config <capture config> --only '^(<story id prefix>|<story id prefix>)--' --platform <preview platform>
      node <plugin root>/tools/sigma/sigma.mjs build --hub <variant hub>
      ```

   - A story id prefix is the story file's title as words: `Atoms/Button` is `atoms-button`.
   - The preview platform is the hub's `sigma.preview.platform`, `ios` by default. A web app's capture takes no `--platform`.
   - Tell the owner: a baseline of main (the `sigma` skill's gate section) gives video in a before. It takes one full capture, which is theirs to ask for.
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

   **A second exit 1 or 2 never stops the video.** Write it with plain words, taken from the files, and go on: `node <plugin root>/tools/reel/reel.mjs narrated --plain <dir>/skeleton.json <dir>/reel.json`. Say in your report that the narration is the plain one, and why.
4. Run `node <plugin root>/tools/reel/reel.mjs render <dir>/reel.json <dir>/video-in.mp4` in the background. It first waits while a lock in `REEL_WAIT_LOCKS` is held.
   - The pick waits for this video. When the render fails, read its error, fix the cause, and render again: a missing Chrome or FFmpeg, a full disk, a picture that does not load.
   - `factory.mjs next` says when the file is whole. A cut one is no video.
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
| `"all"` | yes | `<repo>: set to merge by itself. The conductor queues the merge once the review passed, and GitHub merges once CI is green` |
| `"all"` | no | `<repo>: will stop at its PR. <base> requires no CI check on GitHub, and nothing merges by itself without one` |
| anything else | yes | `<repo>: will stop at its PR. To let it merge by itself, set "autoMerge": "all" on it in grimoire.config.json` |
| anything else | no | `<repo>: will stop at its PR. To let it merge by itself, set "autoMerge": "all" on it in grimoire.config.json, and require a CI check on <base> on GitHub` |
| any | no answer | `<repo>: not known whether it can merge by itself (<the error>)`, with the `autoMerge` it has |

- It is a report, never a question, and never a reason to wait. The pick goes on as it is.
- Set to merge is not merged. The conductor still checks the pull request, and never queues it when its account could merge past the checks.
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
4. Run `conduct` on the spec and the plan, in `factory` mode: `conduct.mjs init … --mode factory --spec <the picked spec> --plan <the plan>`. This conversation is the conductor. Each issue is built and reviewed in a conversation of its own.
   - The design folder beside the spec is found by itself. When the variant has one, give it all the same, `--design docs/prototypes/<id>/<variant>.design`: a folder that is not there then refuses the run, instead of being lost.
   - Each task names the artboards its issue builds, in `screens`.
   - Leave the `grimoire:human-test` issue out of the tasks.
   - The pick is the clear yes. Ask nothing more before it starts, unless the machine check of `init` fails: the owner is here to fix it now, and will not be tonight.
   - Say how long `init` expects it to take, beside video in's own figure (`bill.<variant>.minutes` in `<dir>/facts.json`).
   - Start every conversation the first `next` gives in this same turn, while the owner is here.
   - Tell the owner they can open any of them, talk to it, or change the plan. Nothing waits for that.
5. Go on as `conduct` says, until `next` says `check`: all the work there is has landed in the project's branches. That is step 6.

- `conduct.mjs init` checks the pick, as the pick gate does. A refusal names the missing pick: go back to step 4 of the chain.
- Never launch on a variant the owner did not pick.
- A question only the owner can answer, or a task that failed for good, reaches them. The rest of the build goes on.
- Every repository gets a branch of the project, and its final pull request waits for step 6. So nothing reaches the base before all of it is built.

## 6. Is it done?

Tickets that landed say only that those tickets are built. This step asks the rest, each time `conduct.mjs next` says `check`, and builds what is missing. Do its steps in this order: the next batch overwrites what they read.

`<run>` is the run's folder, `<telemetry.dir>/<runId>`.

### The check

1. **Take the batch:** `conduct.mjs batch`. It writes what landed to `<run>/result.json`. The run stays open. For one that has ended, name it with `--run <id>`. (For a run built with `orchestrate`, follow that skill's "Read the result back" instead: save the result, and make no video yet.)
2. **List the issues** in `<run>/done/issues.json`: every issue of the project as the tracker has it now, the closed ones and the person's tests included. Make the folder `<run>/done` first.

   ```json
   [{ "id": "LIB-12", "title": "Renew a loan", "state": "open", "labels": [], "blocks": ["LIB-14"] }]
   ```

   `state` is `open`, `done` or `canceled`. `blocks` lists the issues linked as blocked by this one: an empty list when there are none. Read the tracker to its last page: the check refuses a list that leaves out an issue the run knows.
3. **List what must be judged:**

   ```
   node <plugin root>/scripts/done.mjs items --run <run> --root <workspace> > <run>/done/items.json
   ```

   - It holds each line of the spec and of its delta, and the notes, follow-ups and concerns of every batch that no issue holds.
   - `skipped` names the sections of the spec it read as nothing to build. When one of them does ask for something, give it a title that says so, and run this again.
   - When the picked spec builds on an earlier one that is not finished either, add `--also <that spec>`. `--no-also` takes back one named by mistake.
   - Between two batches, never reword a line of the spec without cause. A line is known by its words, and a new one starts again.
4. **List its pull requests** in `<run>/done/prs.json`: each one that `prs` names in `items.json`, as it stands now. Skip this when `prs` is empty.

   ```json
   [{ "repo": "web", "pr": "https://github.com/acme/web/pull/9", "state": "open", "checks": "failed", "why": "lint" }]
   ```

   - `state` is `open`, `merged` or `closed`, as `gh pr view <pr> --json state` says.
   - `checks` is `passed`, `failed`, `pending` or `none`, as `gh pr checks <pr> --required` says. When the branch requires none, read them without `--required`. `why` names those that failed or still run.
   - A check that waits for a person, such as a deployment to approve, is not `pending`: leave it out.
5. **Compare the screens,** when the feature has a design folder. They are compared as they are after this batch, so capture them again.
   - Take a worktree of the branch that holds the work: the project's branch, after a fetch. It is also the checkout you give the judge and the script.
   - `node <plugin root>/scripts/design.mjs pair <folder> --hub <workspace>` lists the states to capture, in `states`, those it found by a `route` included. When a board says that it names no state or route, put the story the build added in its `state`, in `design.json`. Then run `pair` again.
   - Capture them: `sigma recapture --hub <workspace> --app <name> --preview --states <those ids>`, one capture at a time on the machine.
   - Compare them: `node <plugin root>/scripts/design.mjs match <folder> <run>/done/screens --hub <workspace>`.
   - With no Sigma in the project, take each screen's picture yourself, in the simulator or the browser, with its data. Take it on the device size the artboard is drawn for, at its full size. Save each as `<shots>/<Name>.png`, in the artboard's own subfolder when it has one, and give `--shots <shots>` in place of `--hub`. For a phone, add `--insets <top>,<bottom>`: the rows of the status bar and of the home indicator.
6. **Send the judge,** as one Agent call:
   - `subagent_type: "general-purpose"`, `model: "opus"`;
   - the prompt: a header naming the plugin root, the workspace, the spec (and each `--also`), `<run>/done/items.json`, each checkout with its branch, the design folder, `<run>/done/screens/match.json`, `<run>/done/ledger.json` and `<run>/done/judged.json`, then `<plugin root>/skills/factory/judge.md`, verbatim.

   Say nothing in the header about what you think is done.

   To send it again for a few ids, name them and what was wrong with each. When `items` was run again since, say that the list changed: it then answers the whole list.
7. **Ask the script:**

   ```
   node <plugin root>/scripts/done.mjs check --run <run> --root <workspace> --code <checkout> [--code <checkout>]… [--design <folder>]
   ```

   `--design` only when the feature has a design folder.

   | Exit | It means | Next |
   | --- | --- | --- |
   | 0 | Done: every issue, every line of the spec, every designed screen, every leftover. | `conduct.mjs next` now gives the final pull requests. See "Once it is done". |
   | 1 | Not yet. Each open point is listed with its key, under what it needs next. | What is open, below. Ask nothing. |
   | 2 | It cannot say: a file is missing, older than the batch, or leaves something out. It names the step to run. | Run that step, then check again. |
   | 3 | Only the owner can settle what is left: a piece that failed for good, points that survived two batches, a halt three launches stopped on, an issue someone else has started, or a pull request someone closed. | Ask the owner, below. |

The script decides, never you. Do not write `judged.json` or `done.json` yourself.

### What is open

Take each point by its `next`, in this order. The check prints it above the points, and writes it in `<run>/done/done.json`.

| `next` | What to do |
| --- | --- |
| `halt` | The run was stopped. Settle why, then `conduct.mjs reopen --run <id>`. When the fix is the owner's (a missing input, a locked account), ask for it now. |
| `judge` | The judge did not answer, or its proof does not hold. It is no gap yet: send it again for these ids. When a second judge slips on the same id, take it as open and file it. |
| `capture` | Capture that screen again, and compare. File an issue when the app has no story or route that shows it, or when a second capture gives no picture either. |
| `design` | The drawing is at fault: its size, or it does not draw. Correct the artboard, and compare. |
| `human` | A step in the project's one `grimoire:human-test` issue. Create it when there is none. It blocks nothing. |
| `close` | Only a person's steps are left in that issue. Write them in the `grimoire:human-test` issue, then close this one, saying where they went. |
| `unlink` | Remove that link in the tracker. |
| `wait` | Checks still run on a pull request. Wait for them in the background, write `prs.json` again, then check. Nothing here waits for a person. |
| `file` | An issue in the run's project. A `contract` one is for the side that is wrong. A `checks-…` one holds the failing check and the end of its log. Run that check once more first, when its log shows a failure of the machine. |
| `build` | Nothing to file: the next batch builds it. When the run does not have the issue yet, add it. A task that failed for good is under `owner`, with what waits for it. |
| `owner` | Leave it for the end: go on with the rest. |

Then, when a point was `halt`, `file` or `build`, run the next batch. When none was, no batch is needed: run the check again.

### The next batch

Every gap becomes work. File it without asking: the pick covers it.

1. **Write each issue** as `to-issues` says: what is missing and where (`path:line`), the line of the spec or the artboard, what success looks like, its files, its blockers, and the next slice number.
   - Look for an open issue that already says it, and use that one.
   - Points that touch the same files go in one issue, when it stays small enough for one task.
   - A `screen-…` issue names the artboard, its state, and each part that differs, from `<run>/done/screens/match.json`.
   - A `screen-…` point whose screen cannot be shown names the story or the route to add.
2. **Record each one,** so the point closes when its issue is built: `node <plugin root>/scripts/done.mjs filed --run <run> --root <workspace> <key> <issue id>`. Record a person's step the same way, with the `grimoire:human-test` issue. The script refuses an issue that is already done or built: a gap found now needs one of its own.
3. **An edge case the judge found joins the spec,** as a last line of its "Edge cases" section. It is then judged like every other line. When it needs a decision the spec does not hold, settle it on the prototype skill's ladder, and write the answer and its source beside it.
4. **An issue that waits for something that does not exist yet,** such as an API or an account: write in it what stands in for that, a fake, a sandbox, a recorded answer. A person's step goes to the `grimoire:human-test` issue.
5. **A gap too big for a few issues** (a new screen, a change to stored data, a part of the spec no slice covered) is a batch of its own. Run `to-plan` on that part of the spec, then `to-issues`, in the same project.
6. **Give the new issues to the run:** `conduct.mjs add --tasks <file>`, with their files, blockers and `screens`. Then `next` gives them out, as any other. Say in one line what the batch builds, and go on: ask nothing. (A run built with `orchestrate` is launched again instead: the same `runId`, a `resumeState` read fresh from its `run.json`, the same `designPath`, and a new `runBranch` for a repository whose pull request merged.)
7. **When `next` says `check` again,** start this step again from "The check".

From the fourth batch on, a new minor note, concern or edge case holds nothing: the check lists it "for later", and the report names it.

### When only the owner can settle it

A piece failed for good, or two batches tried and the point is still there. Another one would buy the same failure. Ask the owner once, with AskUserQuestion, one question per point (at most four at a time): what it is, what was tried, and your recommendation. The answers are:

- **Build it another way:** write what the owner says in its issue. When its task is stopped: `conduct.mjs retry <task> --note "<what the owner said>"`. When it has no task: `add`.
- **Leave it out:** write it in the spec's "Non-goals", with the date and the owner's words. Cancel its issue, naming that line. When it has a task, take it out too: `conduct.mjs drop <task> --reason "<the owner's words>"`, after those that wait for it. For a screen, correct the artboard.
- **I will do it:** it is a step of the `grimoire:human-test` issue. Record it there (`filed`, with that issue), and cancel its own issue, naming that one. When it has a task, `drop` it, as for "Leave it out". The check takes it only for a point the last check gave to the owner, so record it after the answer, never before.

After "Leave it out", send the judge again for the spec's line and its leftover: it finds the Non-goal, and answers `dropped`. Then check again. Those two answers are the only reasons to cancel an issue.

- **An issue someone else has started:** ask whether to wait for it, to take it over (`retry`), or to leave it out (`drop`). Nothing else waits meanwhile.
- **Take it as it is:** the owner may want the build before all of it is done. Only on their own words, `conduct.mjs approve unfinished`: what has not landed is left out, the final pull requests go, and the video says first that it is not finished. Hand back the issues left out, as `conduct`'s "End" says.

### Once it is done

1. `conduct.mjs next` gives out the final pull requests, one per repository: the base merged in, the full gate, the last review. Go on as `conduct` says until it says `finished`.
2. Something found there is fixed there. New work cannot join a run whose final pull request has started. File its issue, let the final pull requests finish, and end this run. Then start another on the same spec, with the same `--key`: it goes on in the same branch, and knows what this one built.
3. End the run, as `conduct`'s "End" says: `conduct.mjs end`, the recap, the learning step. It refuses to end before the check has said yes.
4. Go to step 7 in the same turn. The run has ended, and the factory has not.

### What never counts as done

- An issue closed or cancelled to empty the list. Close one only when its work is in the code or merged, or when only a person's steps were left in it and the `grimoire:human-test` issue now holds them. The report names every cancelled issue.
- A judge's `nothing` on a line that asks for something. The check lists each one: read that list.
- An `ignore` box added so that a screen matches. Only what the app does not control has one.
- A check nobody could run. Say what stopped it, and fix that.

## 7. Video out

Make it in the turn the run ends, without asking. `reel facts out` asks step 6's answer itself. It refuses a run that is not done, or whose work, spec or design changed since its last check. Then go back to step 6, never around it. `--unfinished` is for an owner who asks, in words, to see the run as it stands, or who took it as it is. The video's last chapter then says first that it is not finished.

Write the recap first, as `conduct`'s "End" says: over a worktree of each branch that was built, given with `--checkout`, and with `--delta` when the picked spec has one. Then follow orchestrate's "Last, video out" section, which reads any run's folder. For its Sigma step, put each app's repository on the branch the run built (`runBranch` in `landed.jsonl`), when its checkout is clean and nothing else uses it. Otherwise leave `--sigma` out, and say so.

**There is always a video.** A narrator that fails twice is replaced by `reel narrated --plain`, as for video in. A render that fails is fixed and run again. What cannot be shown (no recap, no clip, no Sigma) is left out, and the video says so. `factory.mjs next` says when the file is whole.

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

   - Show the issues you would file, and file them on the owner's yes. That yes covers building them: a new `conduct` run on the same spec, with the same `--key`, then a new video out.
   - A note that fits no row is the owner's call: ask.
   - In a repo with `autoMerge: "all"`, the run queued its PR's merge (the conductor's, under `review`'s rules). It may have merged before the owner watches. The notes are then follow-up issues on what shipped; say which PRs merged.

## Rules

- Ask the owner only four things: the pick, what only they can settle (exit 3, or a conversation's own question), a fix that is theirs (a missing input, a locked account), and the issues to file from the review.
- **Never say that the feature is done** before `factory.mjs next` exits 0. "Every ticket landed", "the run ended" and "the PR is ready" are not done.
- **Two videos, every time.** No pick before video in, no end before video out.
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
Build: run <runId> · <landed>/<tasks> landed · batch <n> · running | ended | halted: <why>
Done: yes: <n> issues, <n> lines of the spec, <n> screens match | not yet: <n> points open (<why each is>)
For you to test: <the human-test issue and its steps> | nothing
For later: <the minor notes left after the third batch> | none · Not compared: <each ignore box and why> | none
Merge: <repo> merged | queued | refused, failed or held: <why> | its PR waits for a person (autoMerge off) | not run yet
Video out: <path> | not yet
Notes: <n> routed (<issues> issues, <roasts> roasts) | none
```
