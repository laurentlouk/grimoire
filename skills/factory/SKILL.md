---
name: factory
description: The dark factory, end to end. From an intent to a built feature, the owner decides twice, on two videos. Use when the user says "/grimoire:factory <intent>", "run the factory on", "pitch me A and B, then build the one I pick", "make video in for this prototype", or "video out for run <runId>". It prototypes A and B, makes video in, asks the owner to pick A, B or neither, plans and launches the build on the picked spec, then makes video out and opens the review page. Not for a prototype alone (prototype), a design review with the owner (roast), or a build from a spec and plan that already exist (conduct).
---

# Factory

A thin skill that chains the steps grimoire already has. The owner decides twice:

- **the pick**, after video in: A, B or neither;
- **the notes**, after video out, on the review page.

Everything between runs without a question. The pick is the go.

## The chain

| Step | What runs | Section |
| --- | --- | --- |
| 1 | The prototype skill: the decision log, then A and B | [Prototype](#1-prototype) |
| 2 | Sigma's preview in each variant's worktree, over main's baseline | [The screens](#2-the-screens) |
| 3 | Video in: facts, narrator, render, review page | [Video in](#3-video-in) |
| 4 | The pick question; a hook records the answer | [The pick](#4-the-pick) |
| 5 | `to-plan`, `to-issues` and `conduct` on the picked spec | [Build the pick](#5-build-the-pick) |
| 6 | Video out, after the recap | [Video out](#6-video-out) |
| 7 | The review page; notes routed by size | [Review](#7-review) |

"Video out for run `<runId>`" starts at step 6, for any finished run.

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

1. Run `to-plan` on the picked spec, `docs/prototypes/<id>/<variant>-design.md`. The prototype's code is a reference, not the base. When the plan changes a repository the pick's report did not name, give its line then, the same way, and go on.
2. Run `to-issues` on that plan.
3. Run `conduct` on the spec and the plan, in `factory` mode: `conduct.mjs init … --mode factory --spec <the picked spec>`. This conversation is the conductor. Each issue is built and reviewed in a conversation of its own.
   - The pick is the clear yes. Ask nothing more before it starts, unless the machine check of `init` fails: the owner is here to fix it now, and will not be tonight.
   - Say how long `init` expects it to take, beside video in's own figure (`bill.<variant>.minutes` in `<dir>/facts.json`).
   - Start every conversation the first `next` gives in this same turn, while the owner is here.
   - Tell the owner they can open any of them, talk to it, or change the plan. Nothing waits for that.
4. Go on until `conduct.mjs next` says `finished`, then end the run. Its run id is the one video out takes.

- `conduct.mjs init` checks the pick, as the pick gate does. A refusal names the missing pick: go back to step 4.
- Never launch on a variant the owner did not pick.
- A question only the owner can answer, or a task that failed three times, reaches them. The rest of the build goes on.

## 6. Video out

Write the recap first, as `conduct`'s "End" says: over a worktree of each branch that was built, given with `--checkout`, and with `--delta` when the picked spec has one.

Then follow orchestrate's "Last, video out" section, which reads any run's folder. Make it without asking. For its Sigma step, put each app's repository on the branch the run built (`runBranch` in `landed.jsonl`), when its checkout is clean and nothing else uses it. Otherwise leave `--sigma` out, and say so.

For "video out for run `<runId>`", run that section on the run's folder, `<telemetry.dir>/<runId>`.

- With Sigma, give facts out `--design docs/prototypes/<id>/<variant>.design`, the picked variant's design folder.
- Facts out then writes the changes canvas into it, under `changes/`. Each changed screen has main's drawing, the branch's, and what changed outlined.
- The branch's changed frames are left to draw. Run the model pass on the frames it prints, then facts out with `--drawn`, as that section says. Do it before the narrator.
- The video's frames are drawn from that canvas while it renders. No picture is kept.
- Publish `changes/` only when the owner asks, as in "show me the changes". Then follow roast's "Publish it, only when the owner asks" on that folder, and give the link. Never publish it unasked.

## 7. Review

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

   - Show the issues you would file, and file them on the owner's yes.
   - A note that fits no row is the owner's call: ask.
   - In a repo with `autoMerge: "all"`, the run queued its PR's merge (the conductor's, under `review`'s rules). It may have merged before the owner watches. The notes are then follow-up issues on what shipped; say which PRs merged.

## Rules

- Ask the owner only three things: the pick, what a conversation cannot decide or finish without them, and the issues to file from the review.
- Explore before asking; don't guess. A fact in the docs, the code or the files is looked up, never asked.
- The prototype branches are never merged, never pushed, and deleted only on the owner's yes.
- Never edit the pick hooks, the guard, or `pick.json`.

## Output

```
Factory: <intent>
Prototype: docs/prototypes/<id> · A <built>/<slices> · B <built>/<slices> | no B
Video in: <dir>/video-in.mp4 · review page <URL>
Pick: a | b | neither (<notes>) | not yet
Build: run <runId> · <landed>/<tasks> landed · running | finished | halted: <why>
Merge: <repo> merged | queued | refused, failed or held: <why> | its PR waits for a person (autoMerge off) | not run yet
Video out: <path> | not yet
Notes: <n> routed (<issues> issues, <roasts> roasts) | none
```
