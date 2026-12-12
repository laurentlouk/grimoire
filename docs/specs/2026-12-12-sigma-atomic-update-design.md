# Sigma update: only what changed, corrected in place

Status: approved by the owner on 2026-12-12. Builds on `2026-12-10-sigma-canvas-design.md` (the canvas) and `2026-12-11-sigma-init-to-the-end-design.md` (the chain).

## Problem

The owner asked two things of Sigma:

1. `sigma init` does the whole job from the start: capture, draw, copy, publish, clean.
2. An update is atomic. When a button changes colour, that button's colour changes in the design, and nothing else is captured or drawn again.

The first held since 0.124.0. The second did not. Read in the code and measured on an app of 891 stories:

| What an update did | What it cost |
| --- | --- |
| A state whose tree changed was drawn again by a model, whole, even for one colour. | One agent's turn per state. |
| The states to capture were found by file: a folder's index ties a file to all it exports. | A button's edit: 270 states, 73 of which do not show it. A comment in that file: 270. |
| The next step after a merge was `recapture`, and stayed `recapture` after it ran. | The chain never ended. |
| It started from the capture folder, which git ignores. | On another machine, or once the folder was deleted: the app captured whole. |
| A recapture refused right after `sigma init`: "its board is not built". | A step the status never named. |
| A new, deleted or renamed story was not seen by a recapture. | The canvas drifted from the code without a word. |
| A file tied to no state (`package.json`, at each release) captured the app whole in a refresh. | 891 stories for a version number. |
| A change of an icon's colour or shape was in no tree. | The drawing stayed wrong, and nothing said so. |

## Decisions

**D1. The canvas keeps the trees it was drawn from.** The app's design folder holds `trees/<state>.json`, a state's captured tree with one element a line, and `trees.json`: each story's record, each CDN image's copy, and where each state lives in the code. Both are in git, and neither is published. A tree reads back as it was, to the last value, so its hash is the same.

- Rejected: the capture folder as the starting point. One machine holds it, and `--cleanup` empties it.
- Rejected: one file for every tree. A colour's change would be a diff nobody can read.

**D2. `sigma update` brings a canvas to main's code.** Per app, on main with a clean tree, under the gate's lock:

1. It starts from the kept trees, at the commit the canvas stands for: `upTo` in `sigma.json`, else `commit`.
2. It selects the states the change shows (D4), the new ones, and those that leave.
3. It captures those alone, on the platform the canvas is drawn from.
4. It corrects each drawing it can (D3). Only the rest goes to the model pass.
5. It records `upTo`, changed or not, so the chain goes on.

It never captures an app whole by itself. A changed file tied to no state stops it, named, before any capture: the session reads it, then runs again with `--accept <file>`, or `sigma init`. A file where only the app's version changed is noted and stops nothing.

It leaves the files uncommitted: committing the design folder is the session's, as after init.

- Rejected: capturing whole when reach cannot decide, as the gate does. The gate proves a PR; an update only follows main, and an hour of captures needs a person's word.

**D3. A changed drawing is corrected, then checked.** The old tree and the new one are walked side by side. Each difference is written into the drawn element that states it, found by its `data-sigma-ref`: a colour (as a token when the system has it), a text, an image, a gradient's stop, an icon's colour, a size or a place, a renamed owner. Nothing else in the file changes.

The corrected frame is then drawn offline beside the old one. It is kept only when each element is as near its new box as it was near its old one, its texts are in place and in colour, and it looks as the new screenshot shows it where the change is.

What cannot be corrected, or does not pass, goes to a model, starting from the correction (`seed.html`): an element added or removed, a value the drawing does not state, a shadow, a text split in several runs, an icon with another outline. The report says why, per state.

Every rewrite corrects this way: `update`, `recapture`, `canvas --write`, `baseline --refresh`.

- Rejected: correcting with no check. A drawing may state a value another way (`calc()`, a percentage), and a wrong frame would pass for right.
- Rejected: a model that edits the one value. It costs the same turn as a drawing, and may touch the rest.

**D4. An update follows names, not files.** Of a changed file, only the top-level declarations whose text differs are touched, and those that mention one. Of a file that imports it, only what mentions a touched name. A comment or a type touches nothing. A statement that runs when its file loads reaches every file that loads it. What does not parse counts whole. It only ever narrows the file reach: it adds no state.

The gate keeps the file reach: it certifies a PR, and a state too many costs seconds where one missed costs a wrong stamp.

- Rejected: narrowing further by the owners in the kept trees (197 states to 139 on the button). A component can render nothing in one tree and something after the change.

**D5. The trees say what an icon draws.** Each svg element carries its `fill` and `stroke`, and a short digest of its outline. A tree hash is the tree's as before, then `+` and the svg part's. A canvas captured before has the first part alone, and matches: nothing is captured or drawn again for this. The first update that reads a state's icons names it, since a change made before then does not show.

## Migration

A canvas written before has no kept trees. The status sends it to `update`, which writes them from the capture folder when that still holds the very trees the canvas was drawn from. Otherwise it says to run `sigma init` once: every drawing whose tree did not change is kept.

## Limits

- A colour written by name in an icon (`white`), or drawn through `currentColor`, is left to a model.
- A shadow is left to a model: the two platforms and CSS state it in different units.
- One side of a border written for all four (`border: 1px solid …`), and an ellipse's radius, are left to a model.
- On the web, what a page draws with `::before`, `::after`, a `<canvas>` or a video is in no tree: a change of it alone changes no drawing.
- A state that shows the app's version keeps the old one until its own code changes.
- The colour a web page draws behind a component is in the component's frame, and in no tree of its own: a page whose background alone changes leaves the component's frame with the old one behind it, until the component changes.
- An update needs a browser to correct in. With none, each changed state is left to the model pass.

## Edge cases

- **A token renamed or given another value:** each kept drawing that used the old one keeps its colour: the new name, or the value itself.
- **A capture that stops:** the canvas is untouched, still at its last commit. The next update goes on from the states taken.
- **The canvas's commit was a branch's, gone since:** the commit it was first written from is used.
- **A state that ends failed:** noted on the canvas in place of its drawing, and named with the command that takes it again.
- **A published document whose live version moved** (its page saves its index when opened): the publish goes on from the live version. See the skill's publish section.
- **The Finder's `.DS_Store`:** a dot file in the design folder is never published, counted or deleted.

## Measured

On the app of 891 stories, states an update would capture:

| Change | By file | By name |
| --- | --- | --- |
| The button's secondary colour | 270 | 197 |
| A comment in the button's file | 270 | 0 |
| A constant nothing reads, in the colours file | 578 | 0 |
| One gradient stop in the colours file | 578 | 405 |
| A new export in the components' index | 270 | 135 |
