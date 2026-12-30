# The factory is done when everything is done

Date: 2026-12-16, revised 2026-12-29 for `conduct`. Version: 0.137.0. Delta: `docs/specs/2026-12-16-factory-done.delta.json`.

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
| D4 | A pixel differs when its colour is outside its neighbours' range in the other picture, both ways. A built point has the colours of every phone pixel that touches it. A region fails from 32 of them, from one solid square of 4 points (a dot is small, and a person sees it), or from 24 points of a shape's straight edge that sits a point away. Where both pictures are one plain colour, the two colours are the same or differ | A plain difference with a share of the screen: text drawn by two engines differs at every glyph, and a lost icon is 0.1% of a screen |
| D5 | What the app does not control (a map, a photo, a live number) is named in `design.json` as an `ignore` box with its reason | A verdict the factory can overrule by itself |
| D6 | The artboard is drawn at the captured device's size, and `check --hub` warns when it is not | Scaling one onto the other: the layout is what changes with the size |
| D7 | `scripts/done.mjs` decides. It reads files in the run's `done/` folder, and recomputes the list of what must be judged. The judge names the list it answered, whole lines and not cut ones, and an edited spec asks it again | A skill's prose: a model under way to the video reads it as done |
| D8 | A model other than the builder judges the spec's lines and its delta's planned changes, each with a `path:line` the script opens, in a checkout it was given. The spec, the plan, the design and the run's own files prove nothing, nor does a copy of them in a worktree | The script alone cannot read intent; the builder would judge its own work |
| D9 | A review note, a follow-up, a concern or a missed edge case stays open until an issue for it is done, or the judge closes it with evidence. One raised again after its issue was filed goes back to the judge. An issue that was already done cannot hold it | Listing them in the report, as before |
| D10 | The factory files an issue for each gap without asking, and launches the loop again on the same project | One more question to the owner per batch |
| D11 | A gap that survives two batches is stuck. The owner is asked when only stuck gaps are left. A launch that stopped before it tried anything is no batch, but a halt that stops three launches is the owner's. A launch that returns what the last one did is a batch. A line of the spec is followed by its words, not by its place | No limit: the same failure bought again and again |
| D12 | From the fourth batch on, a new minor note, a builder's concern or a newly found edge case is reported, and holds nothing | No limit either: a review always finds one more nit |
| D13 | A step only a person can do becomes `humanChecks`. The rest of the issue is built, and what depends on it goes on | `deferred`, which blocks its dependents |
| D14 | `to-issues` puts every such step in one last issue, labelled `grimoire:human-test`, which blocks nothing. The loop never takes it | One per slice: a person tests the whole feature once |
| D15 | `reel facts out` refuses a factory run whose `done.json` is missing, open or older than the run. `--unfinished` lifts it, on the owner's word | A line in the skill |
| D16 | An open issue whose work landed in a ready pull request counts as done, waiting for its merge. A ready pull request holds what had landed when its gate passed, and nothing later: the loop gates that repository again (`shippedBefore`). One whose checks fail is work, and one that someone closed is the owner's. Checks that still run are waited for | Waiting for the merge: it would make the factory wait for a person. Trusting any ready pull request: a later batch that stopped before its gate leaves work in none |
| D17 | `prototype.mjs check` refuses a prototype with no design, unless `noScreens` in `decisions.json` says why no screen changes | Warning: nobody reads it in an unattended run |
| D18 | Each open point says what it needs next: an issue, a fresh picture, a corrected drawing, the judge again, a person's issue, the owner. A batch runs only when a point needs one | One route for all: a missing picture became an issue, and a point with no route stayed open for good |
| D19 | The rows a device draws are the ones most captures of that screen size agree on, and never more than a device draws | The compared screen's own safe area view: on a short or centred screen it holds its content far from the edges, and hid everything else |
| D20 | A section of the spec is left out by its whole title, and the check names it. Any other is read, its prose too. The judge may answer `nothing` for what stands outside a point, with why, and the check lists it | Leaving out a section whose title holds a word like "source" or "limits": a decision was lost without a word |
| D21 | An issue is cancelled on the owner's word only. It closes nothing it was filed for, a person's test included | Counting it as built |
| D22 | "I will do it" counts only when it is recorded after the check gave the point to the owner. An old point beside new work was not given to them | Reading it from a person's issue filed for a stuck point: one filed there by mistake hid work nobody had taken on |
| D23 | A list of issues or of pull requests that leaves out one the run knows is refused. The run names the tasks a replan wrote (`invented`), which no tracker has | Reading what is there: a list cut at its first page hides the rest |
| D24 | In a run led by `conduct`, the check comes before the final pull requests: `next` says `check`, and nothing else starts. What is missing is added to the same run | Checking after the run, as with the loop: the project's branch is closed by then, and half a feature may be on the base |
| D25 | Every repository of such a run has a branch of the project, a single task's too | Letting it go straight to the base: a part of the feature would ship before the rest |
| D26 | For a conducted run, a batch is known by its work alone. The final pull requests are no new batch, and video out asks that the run has ended | A second judge after the final pull requests: they add no work, and their own review is strict |
| D27 | A narrator refused twice is replaced by words taken from the files (`reel narrated --plain`) | Stopping the video: the owner decides on it |
| D28 | `factory.mjs next` reads the files, and names the one step left. A video counts when its file is whole and newer than what it tells | The conversation's memory: the end of a run reads like the end |
| D29 | The owner may take it unfinished, in their own words. It holds for what had landed, and the video says so | No way out: a point that cannot be closed would hold the rest for good |
| D30 | In a conducted run, a piece that failed for good, and what waits for it, is the owner's at once | Counting batches: nothing in the run changes any more, so the count never moves |
| D31 | Work added after a yes holds every final pull request that has not started. Once one has, the others follow it, and what is found later is another run's: the factory is not over until that one is done | Trusting the yes: it was about what had landed then |
| D32 | A second run on the same prototype goes on in the same branch, and knows what the first one built | Judging it alone: what is built already would be built again |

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
- A pull request left ready by one batch, more work landed by the next, and a halt before its gate: that work is open, and gated again.
- A contract check that failed, and a later batch that ran none: still open.
- A check that cannot answer takes the last yes away first.
- A spec or a design edited after the yes: no video before another check.
- A measured delta, as a prototype's is: it says what a branch did, and asks for nothing.
- A step only a person can do, found by a launch that then stopped: the checkpoint keeps it.
- An open issue put off for something that does not exist: the next batch builds it against a stand-in. Without one, it is stuck, and the owner's.
- A stuck point the owner takes on: recorded in the person's issue. The check takes that only for a point that was stuck.
- A spec whose sections are all `#` headings: each is read. What stands above the first one is named.
- An issue put off for its own work, with a person's step in it: put off, never closed as a person's.
- A screen that crashes when it is captured: work, not a picture to take again. One whose capture ran out of time is taken again.
- A closed pull request whose work went in another way, or was left out: no longer asked about. One that no issue stands for: asked about until an issue does.
- A batch that only gates a repository again: every picture is older than it, and taken again.
- A page built on a slightly other white, or without its pale cards: a difference.
- Another phone's screenshot with the same shape: refused, by its pixels per point.
- A design with more screens than Sigma's preview takes: the named states are captured past its cap.

## Measured

Two screens of the Sigma fixtures, drawn by Chrome, against the phone's own screenshots of the same two. The status bar and the home indicator are left out.

| What was changed in the drawing | Largest region | Verdict at 32 |
| --- | --- | --- |
| Nothing: a form | 8 | match |
| Nothing: a page of dense text | 23 | match |
| A corner radius of 8 instead of 16 | 41 | differs |
| Everything 1 point lower | 322 | differs |
| An icon 2 points to the right | 92 | differs |
| One word | 268 | differs |
| An icon missing | 380 | differs |
| A title of weight 500 instead of 700 | 1099 | differs |
| A button's blue, slightly off | 2472 | differs |

So the limit sits between the two engines' own difference (23) and the smallest change tried (41). The largest solid square of differing points between the two engines is 1 wide, so one of 4 is never theirs.

Where both pictures are one plain colour, the two engines differ by 0 of 255, on all 480,000 such points. So 4 is already another colour there, and the wider limit (16) is kept for text and edges.

A phone rounds an edge to its own pixels, and Chrome to a whole point. So an edge counts only when nothing the phone drew in that point has the drawn colour. A thin line is no edge: a phone draws it thinner, or part of a point away. Tried with a button and with lines of five kinds, at 144 and 24 positions, on screens of 1.5 to 4 pixels per point: none differed. Nor, on a Mac, did outlines, shadows, gradients, rounded corners, photos and text that Chrome drew at 2, 2.625, 2.75 and 3. Wherever there is a Chrome, `scripts/design-match-render.test.mjs` draws the outlines, shadows, gradients, corners, photos and text again, with a few of the lines and buttons, beside pages built wrong on purpose.

On Linux, Chrome smooths text with coloured edges, which no phone has. Text drawn right then differed by up to 52 pixels in one region, past the limit of 32. Without them (`--disable-lcd-text`) it is 18 at most there, and 12 on a Mac. Sigma's captures of web apps are taken without them too.

## Self-answered questions

- *Can an implementer look at the drawing?* Yes: `design.mjs render` needs Chrome only, and the artboard's HTML holds every size, colour and word.
- *Does a relaunch build only the new issues?* Yes, with the same `runId` and a fresh `resumeState` (`workflows/README.md`, "Resume").
- *Does a dependency outside the project block?* No (`depsMet`). So a human-test issue left out of the project's set blocks nothing.
- *Who reads `result.deferred`?* The run's note, `change-review.mjs` and the skill. Its shape is kept.

## Reach checked

The delta's `reach`. The journal's readers skip an event field they do not know. `pairDesign` is read by `match`. Its `states` now hold a state found by its route. The engine's build and the built `.mjs` files are generated, so they have no entry.

## Docs drift fixed

`skills/review/SKILL.md` said that size is not a finding in a designed screen. It is: the script measures it, and the reviewer reads what it found.

## Left to the owner

Nothing to decide before the build. Two limits are choices that can change later: three batches for new minor notes (D12), and two batches before a gap is stuck (D11).
