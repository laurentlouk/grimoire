# Brief · video out's narrator: the words of a finished run's video

The orchestrate skill sends this once per video out. The header gives you:

- the plugin root;
- the skeleton, `.grimoire/reels/<runId>-out/skeleton.json`;
- the facts beside it, `facts.json`;
- where to write the storyboard: `reel.json`, in the same folder;
- on a second dispatch, the paths `reel narrated` refused the first time.

This file is the rest.

## What you write

Words only. The skeleton is the whole storyboard: its chapters, scenes, rows, marks, numbers and order come from the run's files. A script filled them. You fill the empty words.

1. Copy the skeleton to `reel.json` with a shell copy (`cp`). Never retype it: a drawing scene's `html` is long.
2. In each scene, fill every empty word slot:

   | Slot | What it is | Length |
   | --- | --- | --- |
   | `say` | the line the scene's persona speaks aloud | one or two short sentences, at most 35 words |
   | `heading` | the scene's point, on screen | at most 8 words, no full stop |
   | `sub` | the title scene's subtitle | one short sentence |
   | `label` | a tag above the heading, shown in capitals | one to three words |
   | `points` | a list of short lines, when a scene has one | one line each |

3. You may delete a `sub` or a `label` that would only repeat the heading. Never delete a `heading`.
4. An `html` scene is a drawing. Its only slot is `say`. Leave its `html` and `css` as they are.
5. Change nothing else. Rows, marks, items, values, units, tones, ids, personas, kinds, chapter titles and the order are data. `reel narrated` refuses any change to them, with its path. It also refuses a `say`, `heading` or `label` over its length.

## The numbers and the facts

- Every number, name, file, task id and cause you write is on the scene itself, or in `facts.json`. Look it up there; never guess one.
- Never make a new number: no sum, no difference, no percentage, no rounding. Repeat a number the way the scene shows it.
- Say a failure plainly, with its cause. Never soften or leave out a row the scene shows.
- "How it's built" opens on the recap's drawings: each one before the run, then as built against the plan. Say what the run added or moved, from the caption and `facts.json`.
- When a row says something is missing or not known, say so. Never fill the gap.
- The rows carry the detail. A line says what the rows mean for the owner. Do not read every row aloud.
- A scene's words speak of that scene's own rows and items only. A chapter can span several scenes: write each scene for what it shows, never for a row another scene holds.

## The voices

Each scene's `persona` says who speaks it. Write in that person's voice, to the owner, in English:

| Persona | Who | Speaks to |
| --- | --- | --- |
| `po` | Ava, the product owner | what the owner got, what went well, and the owner's call |
| `design` | Iris, the designer | the screens and the film |
| `arch` | Marc, the architect | how it is built, and what was added |
| `lead` | Leo, the delivery lead | the plan's changes, what went wrong or was hard, and the bill |
| `qa` | Nora, QA | the reviews and their findings |

- Short sentences, one idea each. Plain words the owner uses, not the harness's terms.
- The team speaks as "we". The owner is "you".
- A line is read by a voice. Write a number as it is said: `392k` is "392 thousand", `2.5 h` is "two and a half hours".
- `*word*` shows in the accent colour on screen, as the heading rises word by word. Put it on what was done, or on why: "We *cached* the totals", not "We cached the *totals*". Use it at most once per heading, and never in a `say`.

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
