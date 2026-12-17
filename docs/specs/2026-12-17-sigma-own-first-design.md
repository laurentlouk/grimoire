# Sigma checks what changed first, then what the AI picks

Status: asked for by the owner on 2026-12-17, and approved ("Build it, not only for the button: for everything"). Builds on the gate (`2026-12-04-sigma-design.md`, D12) and on the reach by name (`2026-12-12-sigma-atomic-update-design.md`, D4).

## Problem

The gate captured every story whose imports reach a changed file. One button's edit reached most of an app: on an app of 891 stories, 270 states, 73 of which do not show it. The more a piece of code is used, the more the gate captured, whether or not it looked any different.

## The steps

```text
the PR's changed code
   │  by name: a comment, a type or an untouched neighbour shows nothing
   ▼
1. its own states            the changed component's variants, the changed screen's states,
   captured                  the changed story file's stories
   │
   ├─ none changed ────────► done: what uses it is not captured
   ▼
2. the states at risk        each state that shows a changed file whose own states changed,
   listed, not captured      or a file with no state of its own (a hook, a helper, a token file)
   │
   ▼
3. the AI picks              it reads what changed and the code that uses it: 12 at most, or none, with why
   captured
   │
   ▼
   stamp                     says what was checked, what was not, and why
```

It never goes one step further: a picked state that changed lists nothing more.

## Decisions

**D1. A changed file's own states come first.** For any kind of file: a component's variants, a screen's states, a story file's stories; on the web, one page per look of the component. They are captured with no question: their number follows what the PR changed, not what uses it.

- A file with no state of its own has nothing to compare. What shows it is at risk at once.
- Storybook's preview and a token file are such files: every state shows them, so the AI picks among them all. They no longer ask for a full capture.
- When the PR changes the own code of every story, its own states are every story. That is still a full capture, which only a person asks for (`2026-12-04`, D12).

**D2. Changed means the tree changed,** against main's baseline, as everywhere else in Sigma. A state with no before counts as changed. A new story does not: nothing used it.

**D3. The AI picks, not a script.** The gate stops with no stamp and lists the states at risk, the nearest first, with what changed in each own state, value by value. The agent reads that and the code that uses it, then runs the gate again: `--check <state>,<state> --why "<one line>"`, or `--check none --why "<one line>"`.

- At most `sigma.preview.max` states (12 by default): the number the owner set as what may be captured at any time.
- The choice is taken only for the code it was made for. A new commit that still puts states at risk lists them again.
- The own states are not captured again for the second run.
- Rejected: **a rule that picks** (the nearest, one per screen). It cannot read that a colour breaks nothing and a height breaks a tight row.
- Rejected: **stamping with no choice.** Nobody would know what was not looked at.

**D4. What was not checked is said.** The stamp, the gate's note and the record of before and after name the choice: how many states were at risk, which were checked, why, and that nobody looked at the rest.

**D5. The baseline's refresh does step 1 alone.** It takes again the own states of what main changed. The states at risk keep their capture, and the baseline marks each with the commit it is of (`not-checked.json`). The refresh says how many. `--check <state>,…` takes some again, at any time.

- A later PR whose before is such a state is told so: what main changed since shows in it too.
- The canvas keeps standing for the commit before while a state is marked, so `sigma update`, which draws each state that shows a change, still finds it.

## What can be missed

A look that no own state shows is not compared: a size, a prop or a theme with no story. The own states stay the same, and what uses that look is not listed. The gate's note says how many states use the code and were not captured. The skill tells the agent to add a story for the case it changes.

A state at risk that the AI did not pick can break unseen. It is in the list of what was not checked, with why. The owner accepted this on 2026-12-17: the alternative is the capture of everything that uses the code.
