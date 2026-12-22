# grimoire-live

A live view of grimoire in Claude Code's interface. It is optional: grimoire works the same without it.

| Where | What |
| --- | --- |
| **A pane, "grimoire run"** | The build loop's run as it goes: its status, tasks done of total, who works on what (task, step, agent, model, round, for how long), the latest decisions, the cost against its cap, the stuck watch's flags. It opens with `/grimoire-run`. With no run, it shows the manager briefing's line. A toast says when a run starts; the mod never opens a pane unasked. |
| **The status line** | The running run: `grimoire <run> · 5/12 tasks · 2 active · cost 84%`. |
| **graph_diff's row** | Its risk (high, medium, low) and what it reaches: files changed, files reaching them, test files to run. It is a card on the desktop and mobile apps, and a line under the row in a terminal. |
| **A pane, "grimoire changes"** | A change review, written by orchestrate and implement before and after each run (`scripts/change-review.mjs`), with its diagrams and a button to acknowledge each change. See "The changes pane" below. |
| **graph_changes' row** | With a design's delta: the plan against the code, summed over the data model, the architecture and the user flows (built as planned, pending, built differently, not in the plan, to acknowledge), while the agent works. A card on the desktop and mobile apps, a line under the row in a terminal. |
| **Toasts** | When a run starts, halts or ends, is replaced by another, reaches 80% of its cost cap, or goes 15 minutes without an event. When the stuck watch flags an agent. A session's first snapshot is a baseline, so nothing old is toasted when a session opens. |

It draws nothing above the prompt. That space is left to other mods, such as [grimoire-voice](../grimoire-voice/README.md)'s band, which shows when Claude listens or speaks.

The manager briefing is in `/grimoire:manager`, and in the run pane while no run is going.

## The changes pane

It shows a change review, written by orchestrate and implement before and after each run (`scripts/change-review.mjs`). The review is one of two kinds:

- **Before it runs**: what the plan changes in the data model, the architecture and the user flows, each with what is there now.
- **Once it ran**: what drifted. That is a planned change not built or built another way, a change nobody planned, a broken user flows rule, or a task that did not land.

**Diagrams.** It draws the review's diagrams, standalone SVG files `change-review.mjs` writes beside the report:

- the user flows map with the plan or the result over it (proposed states and steps as ghosts, built as planned, built differently, not in the plan);
- the tables the review touches, with each planned column marked (to add, built, still to build, built differently, not in the plan);
- the architecture, when the plan changes it.

The desktop app draws each one as a picture, as wide as the pane at most. The terminal shows each one's description.

Under each diagram:

- **Zoom in**, **Zoom out** and **Fit**. Zoomed in, the pane draws the part that shows across its whole width, sharp at any zoom.
- **←**, **→**, **↑** and **↓** move what shows by half of it, while the diagram has more that way.
- **Open the data model**, **Open the architecture** or **Open the user flows** opens the review's page on that tab, in the browser. The tab draws the whole model with the plan over it. There, the wheel zooms, a drag pans, and a click on a table or a component shows its details. The page's first tab draws the same diagrams, each change's note in its tooltip.

The pane zooms in steps because the desktop app sizes a picture by itself. An interactive drawing would get a frame of 300 by 150 pixels, sized by nothing but a `width` and a `height` in pixels, which a pane cannot know.

**Drift.** The drift is Markdown, each kind with what it means and what to do. The repository's text is escaped, so none of it becomes a link.

**Acknowledging.** Each planned change has an **Acknowledge** button. The review has an **Acknowledge all**, and a button that opens its page (`before.html` or `recap.html`). Opening runs `change-review.mjs open`, which hands the page to the system's opener, since the desktop app draws a `file:` link as plain text. A grimoire older than that command gets the page itself, on its first tab. They run `change-review.mjs ack`, which writes the acknowledgement into the design's delta (who, when, the change's hash, as the graph page does) and into the review's `ack.json`.

**When it opens.** It is the one pane the mod opens unasked: once per new review (on a session's start, only one written in the last 2 hours). `/grimoire-changes` opens it any time.

## How it works

The mod decides nothing. Every 5 seconds it runs grimoire's `scripts/live.mjs --root <project>`, which prints one JSON snapshot. The snapshot is built from the files grimoire already writes:
- the decision journal, `.grimoire/runs/`;
- the manager briefing, `.grimoire/manager/`;
- the stuck watch, `.grimoire/economy/`;
- the change reviews, `.grimoire/changes/`.

The mod draws that snapshot. Like the briefing headline, it holds ids, counts, verdicts and models, and never a ticket's text.

The mod finds the script through `.grimoire/live/plugin-root`, which grimoire's SessionStart hook writes in the project. In a linked git worktree, the main checkout's file is read too.

A repository could ship that file pointing at a script of its own, so the mod follows the pointer only when it names an installed grimoire:
- an absolute path, with no `.` or `..` segment;
- outside the project and its main checkout;
- holding a `plugin.json` named `grimoire` and a `scripts/live.mjs`.

Until grimoire has run once in a project, the pane says why and the rest stays empty. When the snapshot stops coming (the script fails, the pointer goes), the status line is cleared and the pane says why, so nothing stale stays on screen.

## Install

At the prompt of a terminal session, with grimoire installed:

```
/plugin install grimoire-live@grimoire
```

## Develop

From this folder:

```bash
claude plugin validate --strict .
```

```bash
claude plugin test .
```

`--strict` fails on a type error, where plain `validate` only warns. grimoire's pre-push hook runs both on every pushed commit, since CI has no Claude binary to run them (see the repository's README).

What lives where:

- `hooks/view.ts` holds what the drawings say, as plain functions.
- `hooks/register.tsx` holds the hooks.
- `types/index.d.ts` holds the snapshot's contract (version 1) and the values the mod keeps for the session.
