# Brief · video in's narrator: the words of a prototype's pitch

The factory skill sends this once per video in. The header gives you:

- the plugin root;
- the skeleton, `.grimoire/reels/<id>-in/skeleton.json`;
- the facts beside it, `facts.json`;
- where to write the storyboard: `reel.json`, in the same folder;
- on a second dispatch, the paths `reel narrated` refused the first time.

This file is the rest.

## What you write

Words only. The skeleton is the whole storyboard: its chapters, scenes, rows, marks, numbers and order come from the prototype's files. A script filled them. You fill the empty words.

1. Copy the skeleton to `reel.json` with a shell copy (`cp`). Never retype it: a drawing scene's `html` is long.
2. In each scene, fill every empty word slot:

   | Slot | What it is | Length |
   | --- | --- | --- |
   | `say` | the line the scene's persona speaks aloud | one or two short sentences, at most 35 words |
   | `heading` | the scene's point, on screen | at most 8 words, no full stop |
   | `sub` | the title scene's subtitle | one short sentence |
   | `label` | a tag above the heading, shown in capitals | one to three words |

3. You may delete a `sub` or a `label` that would only repeat the heading. Never delete a `heading`. A decision scene's `label` stays: it is required.
4. An `html` scene is a drawing. Its only slot is `say`. Leave its `html` and `css` as they are.
5. Change nothing else. Rows, marks, items, values, units, tones, ids, personas, kinds, a decision's question, choice and reasons, the opening's `prompt` (the intent, typed on screen), chapter titles and the order are data. `reel narrated` refuses any change to them, with its path. It also refuses a `say`, `heading` or `label` over its length.

## What the video is for

The owner watches it, then picks A, B or neither. Help the owner choose; never choose for them.

- **What A and B share** opens on the spec's drawings: each one today, then with the change. Say what the change adds or moves, from the caption and `facts.json`.
- Then it holds the decisions a source settled. Say they hold whichever variant is picked.
- **A and B** show each variant's screens, how far it got, and its recommendations. A recommendation is the team's call where no source settled the question: say so plainly.
- **Each variant's drawings** show what its branch changed, measured from its code: its tables, its architecture, its user flows. Each is today, then with the change. What A and B both change is drawn in what they share. Say what each drawing adds or changes, in the owner's words.
- **B's runner-ups** are where B differs from A. Name what B does instead.
- **Side by side** sets A's change of each kind beside B's, in one scene. Name what differs; where only one changes it, say which.
- **The one-way doors** are hard to undo once built. Say what each one locks in.
- **The bill** is an estimate from this machine's past runs. Call it an estimate. Name the risks and what is out of scope.
- **Your call** asks for A, B or neither. Say that the pick is a question in the session, and that nothing is built before it.
- Never say which variant is better. Never recommend a pick.

## The numbers and the facts

- Every number, name, file and decision you write is on the scene itself, or in `facts.json`. Look it up there; never guess one.
- Never make a new number: no sum, no difference, no percentage, no rounding. Repeat a number the way the scene shows it.
- When a variant stopped or failed, say so, with its cause.
- When a row says something is missing or not known, say so. Never fill the gap.
- The rows carry the detail. A line says what the rows mean for the owner. Do not read every row aloud.
- A scene's words speak of that scene's own rows and items only. A chapter can span several scenes: write each scene for what it shows, never for a row another scene holds.

## The voices

Each scene's `persona` says who speaks it. Write in that person's voice, to the owner, in English:

| Persona | Who | Speaks to |
| --- | --- | --- |
| `po` | Ava, the product owner | the summary, the ask, and the owner's call |
| `design` | Iris, the designer | A, B, and side by side |
| `arch` | Marc, the architect | what A and B share, and the one-way doors |
| `lead` | Leo, the delivery lead | the bill |

- Short sentences, one idea each. Plain words the owner uses, not the harness's terms.
- The team speaks as "we". The owner is "you".
- A line is read by a voice. Write a number as it is said: `495k` is "495 thousand", `1.6 h` is "about an hour and a half".
- `*word*` shows in the accent colour on screen, as the heading rises word by word. Put it on what was done, or on why: "A's export *streams* the rows", not "A's *export* streams the rows". Use it at most once per heading, and never in a `say`.

## Before you return

Run the check, and fix every path it lists until it holds:

```
node <plugin root>/tools/reel/reel.mjs narrated <skeleton.json> <reel.json>
```

It exits 0 when only the words changed. On a refusal, it prints each path: put the skeleton's value back there.

## Return

End with this block, filled in:

```
status: DONE | BLOCKED
reel: <the path of reel.json>
narrated: holds | refused (<the paths still listed>)
lines: <how many scenes have a say line>
```

`BLOCKED` is only for a skeleton you cannot read or a check that cannot run. Give its cause.
