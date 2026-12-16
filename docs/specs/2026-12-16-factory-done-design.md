# The factory is done when everything is done

Date: 2026-12-16. Version: 0.130.0. Delta: `docs/specs/2026-12-16-factory-done.delta.json`.

## Problem

A factory run of 0.84 built its six tickets, marked its pull request ready and made its video. The owner then finished the feature by hand. Three things went wrong.

- **It stopped early.** "Drained" means that the tickets of one launch landed. Nobody asked whether the spec was built. Left open: a ticket the review had added, two pages the spec named and no ticket covered, and nine review notes.
- **The screens were not the ones designed.** The engine and its briefs never name the design folder. Only the interactive skills (`implement`, `review`) read it. The pick itself had no design folder, and `prototype.mjs check` let that pass. Nothing compares a built screen with its drawing.
- **A human step held the rest.** A ticket with one step only a person can do is `deferred`, and every ticket behind it stays blocked.

The video was then made on the run as it stood.

## Goals

- The build receives the drawn screens, and each built screen is compared with its drawing, pixel by pixel.
- What appears during the build (edge cases, review notes, concerns, missing pieces) becomes work, and is built in a further batch.
- A script says whether the feature is done: every issue, every line of the spec, every designed screen.
- Only a person's test may stay open. It has its own issue and blocks nothing.
- Video out refuses to run before that script says done.
- The whole chain is tested in seconds, in its own CI job.

## Non-goals

- Making a merge wait for a person. Nothing here holds a merge.
- Capturing screens inside the loop: several lanes cannot share one simulator.
- Judging the quality of a design.

## Decisions

| | Decision | Rejected, and why |
| --- | --- | --- |
| D1 | The engine takes `designPath`, by default the `.design` folder beside the spec. The index says whether it exists, the hydration gives each task its `screens`, and the implementer's and spec reviewer's briefs name them | Writing "look at the design" in each issue: it depends on whoever wrote the issue |
| D2 | A `designPath` given by name and not found refuses the run | Going on without it: that is how the design was lost |
| D3 | `design.mjs match` compares each artboard's picture with the app's capture, and gives each one a verdict and the regions that differ | A model looking at two pictures: it misses two points of padding. Sigma's `compare-artboard`: it compares the app canvas, and refuses the components a design mounts |
| D4 | A pixel differs when its colour is outside its neighbours' range in the other picture, both ways. A region fails from 40 of them | A plain difference with a share of the screen: text drawn by two engines differs at every glyph, and a lost icon is 0.1% of a screen |
| D5 | What the app does not control (a map, a photo, a live number) is named in `design.json` as an `ignore` box with its reason | A verdict the factory can overrule by itself |
| D6 | The artboard is drawn at the captured device's size, and `check --hub` warns when it is not | Scaling one onto the other: the layout is what changes with the size |
| D7 | `scripts/done.mjs` decides. It reads files in the run's `done/` folder, and recomputes the list of what must be judged | A skill's prose: a model under way to the video reads it as done |
| D8 | A model other than the builder judges the spec's lines and its delta's planned changes, each with a `path:line` the script opens | The script alone cannot read intent; the builder would judge its own work |
| D9 | A review note, a follow-up, a concern or a missed edge case stays open until an issue for it is done, or the judge closes it with evidence | Listing them in the report, as before |
| D10 | The factory files an issue for each gap without asking, and launches the loop again on the same project | One more question to the owner per batch |
| D11 | A gap that survives two batches is stuck. The owner is asked when only stuck gaps are left | No limit: the same failure bought again and again |
| D12 | From the fourth batch on, a new minor note or a newly found edge case is reported, and holds nothing | No limit either: a review always finds one more nit |
| D13 | A step only a person can do becomes `humanChecks`. The rest of the issue is built, and what depends on it goes on | `deferred`, which blocks its dependents |
| D14 | `to-issues` puts every such step in one last issue, labelled `grimoire:human-test`, which blocks nothing. The loop never takes it | One per slice: a person tests the whole feature once |
| D15 | `reel facts out` refuses a factory run whose `done.json` is missing, open or older than the run. `--unfinished` lifts it, on the owner's word | A line in the skill |
| D16 | An open issue whose work landed in a ready pull request counts as done, waiting for its merge | Waiting for the merge: it would make the factory wait for a person |
| D17 | `prototype.mjs check` refuses a prototype with no design, unless `noScreens` in `decisions.json` says why no screen changes | Warning: nobody reads it in an unattended run |

## Slices

1. **The design reaches the build.** `designPath`, `screens`, the two briefs, `prototype.mjs check`.
2. **Built beside designed, in pixels.** `design.mjs match`, `ignore`, the size warning.
3. **Human tests apart.** `humanTest`, `humanChecks`, the label, `to-issues` and `to-plan`.
4. **Done or not.** `scripts/done.mjs`, the judge's brief, the factory's batches, the video's refusal.
5. **In CI.** `npm run test:factory` and its job.

## Edge cases

- The run folder has no result, or a preview: a wrong call, never "done".
- A file the check reads is older than the last batch: refused, with the step to run again.
- A spec in a format the script does not know: every list item and table row outside the sections that promise nothing is an item.
- The judge leaves a line out: that line is open.
- The judge cites a file or a line that does not exist: that line is open.
- A human-test issue that blocks another issue, or a person's check with no such issue: open.
- A repository whose pull request merged in an earlier batch: the next batch takes a new branch.
- The same note comes back in a later batch: one gap, not two.
- An artboard that could not be drawn, a screen that was not captured, a capture older than the last landing: open, never a match.
- A screen captured on another device size: its own verdict, with both sizes.
- A design whose picture ignores the whole screen: refused by `check`.
- A design with only `today` artboards: it draws no change, so the prototype's check refuses it.
- A spec that builds on an unfinished one: `--also` adds that one's lines, for every batch after.
- An issue that holds only a person's steps: put off, and what depends on it runs.
- A design with more screens than Sigma's preview takes: the named states are captured past its cap.

## Measured

Two screens of the Sigma fixtures, drawn by Chrome, against the phone's own screenshots of the same two. The status bar and the home indicator are left out.

| What was changed in the drawing | Largest region | Verdict at 40 |
| --- | --- | --- |
| Nothing: a form | 12 | match |
| Nothing: a page of dense text | 35 | match |
| A corner radius of 8 instead of 16 | 43 | differs |
| Everything 1 point lower | 50 | differs |
| An icon 2 points to the right | 108 | differs |
| One word | 293 | differs |
| An icon missing | 380 | differs |
| A title of weight 500 instead of 700 | 1239 | differs |
| A button's blue, slightly off | 2472 | differs |

So the limit sits between the two engines' own difference (35) and the smallest change tried (43).

## Self-answered questions

- *Can an implementer look at the drawing?* Yes: `design.mjs render` needs Chrome only, and the artboard's HTML holds every size, colour and word.
- *Does a relaunch build only the new issues?* Yes, with the same `runId` and a fresh `resumeState` (`workflows/README.md`, "Resume").
- *Does a dependency outside the project block?* No (`depsMet`). So a human-test issue left out of the project's set blocks nothing.
- *Who reads `result.deferred`?* The run's note, `change-review.mjs` and the skill. Its shape is kept.

## Reach checked

The delta's `reach`. The journal's readers skip an event field they do not know. `pairDesign` is read by `match` and not changed. The engine's build and the built `.mjs` files are generated, so they have no entry.

## Docs drift fixed

`skills/review/SKILL.md` said that size is not a finding in a designed screen. It is: the script measures it, and the reviewer reads what it found.

## Left to the owner

Nothing to decide before the build. Two limits are choices that can change later: three batches for new minor notes (D12), and two batches before a gap is stuck (D11).
