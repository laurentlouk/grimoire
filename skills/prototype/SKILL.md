---
name: prototype
description: Answer a design's questions from what the project already knows, then build two throwaway prototypes, A and B, for the owner to pick from. Use when the user says "prototype this", "build me a prototype of", "show me A and B", "try two versions of", or "/grimoire:prototype <intent>". It asks nothing while it runs. Each answer names its source (a doc, the code, a past decision, memory, a note, a past conversation) or is marked as a recommendation, and B differs from A on the least sure recommendations. Run alone, it stops at A, B and the decision log. Not for a design review with the owner (roast), and not for building the real feature (to-plan, implement, orchestrate).
---

# Prototype

Turn an intent into two runnable prototypes, A and B, without asking the owner anything. The skill roasts the design itself, from what the project already knows, and writes down where each answer comes from. Where nothing settles a question, it recommends, and it marks the answer as a recommendation.

Run alone, it stops at A, B and the decision log: no video, no pick question, no build of the real feature.

## What it leaves

`<id>` is `<date>-<topic>`, such as `2026-12-05-csv-export`. A round after the owner picked neither adds `-2`.

| Where | What |
| --- | --- |
| `docs/prototypes/<id>/decisions.json` | The decision log: every question, its answer and its source. |
| `docs/prototypes/<id>/a-design.md`, `b-design.md` | Each variant's spec, in the roast's format, with its marker. |
| `docs/prototypes/<id>/prototype.json` | The intent, the cap, each variant's branch and how far it got. |
| `docs/prototypes/<id>/a.design/`, `b.design/` | Each variant's screens: a Claude Design canvas kept in git. None only when `noScreens` says why. |
| `docs/prototypes/<id>/a.delta.json`, `b.delta.json` | What each variant's branch changed against the base: its data, architecture and flows, measured by the code graph. |
| `proto/<id>-a`, `proto/<id>-b` | The two local branches, each in its own worktree. |

Both JSON files follow `skills/prototype/decisions.schema.json`. `scripts/prototype.mjs check` enforces it. It also checks each variant's delta and design (below).

## Steps

1. **Read the cap and the opt-in.** Run `node <plugin root>/scripts/project-config.mjs --root <project>` and read its `prototype` key.

   | Key | Default | Meaning |
   | --- | --- | --- |
   | `maxMinutes` | `60` | The wall-clock cap of each variant. |
   | `maxOutputTokens` | `500000` | The output-token cap of each variant. |
   | `conversations` | `false` | Whether past conversations are a source (rung 4). |

   A missing key takes its default.
2. **Roast yourself.** List the questions a roast of the intent would ask: its branches, its edge cases, its data, its slices. Answer each one on the ladder below. Ask the owner nothing.
3. **Write the decision log** to `docs/prototypes/<id>/decisions.json` (next sections).
4. **Pick where B differs.** Run `node <plugin root>/scripts/prototype.mjs variants docs/prototypes/<id>`. It checks the log first. Fix every refusal and run it again.
5. **Write the specs.**
   - `a-design.md` takes every answer of the log.
   - `b-design.md` takes the same answers, except the runner-up on each decision `variants` printed.
   - Each is in the roast's format, with its vertical slices, smallest first.
   - Each starts with its marker: `<!-- grimoire:prototype <id> a -->` or `<!-- grimoire:prototype <id> b -->`.
   - With no B, write `a-design.md` only.
6. **Design the screens,** once per variant (below), as the roast skill's "Design the screens" says. They are what the build is compared with. Only an intent that changes nothing a user sees has none: then say why in one line, in `decisions.json`'s `noScreens`.
7. **Check the folder.** Run `node <plugin root>/scripts/prototype.mjs check docs/prototypes/<id>`. Never build on a refused folder: fix every problem and run it again.
8. **Build A and B** (below).
9. **Measure each variant** (below).
10. **Check again, report, and stop.** Run `check` once more, now with `prototype.json` and the deltas. Then report (Output) and stop.

## Each variant's design

Each variant gets its own design: `docs/prototypes/<id>/a.design/`, and `b.design/` for B. `prototype.mjs check` refuses a prototype with none, unless `noScreens` says why. Each is written as the roast skill's "Design the screens" says, with these differences:

- `design.json`'s `spec` is the variant's own spec: `docs/prototypes/<id>/a-design.md` or `b-design.md`.
- Both share the same `today` artboards: run `design.mjs today` in each folder. B's `new` and `changed` artboards differ from A's only where B differs.
- Run `node <plugin root>/scripts/design.mjs check` on each folder before the build. Fix every fault.
- Draw every screen and every state the intent adds or changes: the normal one, the empty one, the loading one, the error. A state nobody drew is one nobody compares.
- Design both variants. `prototype.mjs check` runs the same design check, and names a missing design.
- Publish nothing. The skill asks the owner nothing, so a canvas is published only when the owner asks for it afterwards, or the factory's session does.

## The ladder

Answer each question from the first rung that settles it. This is the roast's ladder, with the owner's rung replaced by a recommendation.

| Rung | Look in | `source.kind` | `source.ref` |
| --- | --- | --- | --- |
| 1 | The docs and the memory: the README, `docs/`, ADRs, runbooks, the memory stores | `doc`, `memory` | `path:line` |
| 2 | The code, schemas, contracts, config and git history | `code` | `path:line`, or a commit |
| 3 | Past decisions: the specs' decisions and owner-answered questions, crystallize reports, past prototypes' picks and the owner's notes | `decision`, `note` | `path:line`; a note with its date |
| 4 | Past conversations, only when `prototype.conversations` is `true` | `conversation` | the session and its date |
| 5 | Nothing settles it | `recommendation` | none: list what was checked in `source.checked` |

- Send the existing scouts for a wide search: `codebase-scout` for where and how, `contract-checker`, `security-scout` and `perf-scout` by the question's shape. There is no new agent.
- When the code graph exists, map with it first, then read the code it points to. The graph says where to look; the code says what is true.
- When a doc and the code disagree, the code wins. Cite the code.
- A question only the owner could answer (a cost, a vendor, a priority) is still never asked. A past decision may settle it. Else it is a recommendation with `owner: true`.

### Past conversations

Only when `prototype.conversations` is `true`. It stays off until the owner turns it on.

- Send one read-only `codebase-scout` with the open questions.
- It searches only this project's own Claude Code sessions under `~/.claude/projects/`. A folder's name encodes a path: `/Users/me/shop` is `-Users-me-shop`. Two kinds of folder count, matched exactly:
  - the folder named the project's encoded path, and nothing longer;
  - its worktrees' folders: the encoded path, then `--claude-worktrees-`, then the worktree's name.
- A folder that only starts with the encoded path is another project's, such as `-Users-me-shop-admin`. It is never read.
- It reads them locally and returns each answer with its session and its date.
- It quotes no more than the answer. It never copies a key, a token or a password.

## The decision log

```json
{
  "schema": 1,
  "prototype": "<id>",
  "intent": "<the owner's intent, as given>",
  "noScreens": null,
  "decisions": [
    {
      "id": "d1",
      "question": "Which encoding does the export write?",
      "answer": "UTF-8 with a header row",
      "options": [{ "option": "Latin-1", "rejected": "the importer reads UTF-8 only" }],
      "source": { "kind": "code", "ref": "src/import/read.ts:14" },
      "oneWay": false
    },
    {
      "id": "d2",
      "question": "Does the export run in the request or in a job?",
      "answer": "In the request, under 10,000 rows",
      "options": [{ "option": "A background job", "rejected": "no job runner in the stack yet" }],
      "source": { "kind": "recommendation", "checked": ["docs/: silent on export size", "src/jobs/: absent", "docs/specs/: no decision"] },
      "confidence": "low",
      "oneWay": true,
      "owner": true
    }
  ]
}
```

- `noScreens` is `null`, or the one line that says why nothing a user sees changes ("a nightly job, with no screen").
- `options` lists the options not taken, best first, each with why it was rejected.
- **A recommendation** has `source.kind: "recommendation"`, a `confidence` (`low`, `medium` or `high`), and `source.checked`, each place checked and found silent. Its first option is the runner-up that B may take.
- `oneWay` is `true` when the choice is hard to undo once built: a stored format, a public interface, a vendor.
- `owner` is `true` when only the owner could have settled it.
- A conversation's or a note's `ref` carries its date (`YYYY-MM-DD`).

## Where A and B differ

- **A** takes every recommendation.
- **B** takes the runner-up on the one to three recommendations `variants` picks: the least sure first, one-way doors first among equals.
- They never differ on what a source settled.
- **No recommendation, no B.** Build A alone. The pick is then A or neither.

## Build A and B

1. **Write `prototype.json`** before the first dispatch. Every field below is required:

   ```json
   {
     "schema": 1,
     "prototype": "<id>",
     "intent": "<the owner's intent, as given>",
     "repo": "api",
     "base": "<the commit both branches start from>",
     "caps": { "maxMinutes": 60, "maxOutputTokens": 500000 },
     "variants": {
       "a": { "branch": "proto/<id>-a", "spec": "a-design.md", "worktree": "<repo>/.worktrees/proto-<id>-a", "slices": 3, "built": 0, "stoppedBy": null, "minutes": 0, "outputTokens": 0, "smoke": "not-run" },
       "b": { "branch": "proto/<id>-b", "spec": "b-design.md", "worktree": "<repo>/.worktrees/proto-<id>-b", "slices": 3, "built": 0, "stoppedBy": null, "minutes": 0, "outputTokens": 0, "smoke": "not-run", "differsOn": ["d2"] }
     },
     "sigma": null
   }
   ```

   - `stoppedBy` is `null` while the variant builds, never left out. A stopped variant also gets a one-line `reason`.
   - When the build ends, `check` holds two rules. A variant short of its slices names what stopped it. A variant that built every slice was not stopped by its cap, so its `stoppedBy` is `null`, or `failed` when its smoke check then failed twice.
   - `differsOn` lists the ids `variants` printed, in its order.
   - With no B, `"b": null`. For a single-repository project, `"repo": null`.
2. **Make the worktrees.** In the repository the intent touches, from its current `HEAD` (the base), run `git -C <repo> worktree add -b proto/<id>-a <repo>/.worktrees/proto-<id>-a <base>`, and the same for `b`.
   - If the project does not ignore `.worktrees/` yet (`git -C <repo> check-ignore -q .worktrees` fails), add `.worktrees/` to the file `git -C <repo> rev-parse --git-path info/exclude` names.
   - Keep them inside the session's checkout: an agent's Edit and Write can be refused in a checkout outside it.
   - An intent across several repositories builds in the one whose screens the owner will try. The build brief's stand-ins cover the rest.
3. **Who builds.**
   - Dispatch the repository's owning team agent from `AGENTS.md`, through `launch-agent`, with its memory pasted in.
   - Its brief is `skills/prototype/build.md`, plus the header that file lists.
   - It runs on the `fast` policy, with the smoke check only: no review panel and no tracker issues.
   - Never two agents on one worktree.
4. **Build in rounds.** Each round builds the next slice of each variant, A and B in parallel: two dispatches in one message, one per worktree.
   - Before each round, check each variant's cap (below). A variant that reached it starts no more slices.
   - When one variant stops (its cap, a failure, or its last slice), the other goes on alone in the next rounds.
   - After each round, update each variant in `prototype.json`: `built`, `minutes`, `outputTokens`, `smoke`, and `stoppedBy` once it stops.
5. **Answer what comes back.**

   | Status | What to do |
   | --- | --- |
   | `DONE`, `DONE_WITH_CONCERNS` | Record it. The variant's next slice goes in the next round. |
   | `NEEDS_CONTEXT` | A scout answers the question, then dispatch the same slice again with the answer. |
   | `BLOCKED`, or a smoke check that fails twice | Stop this variant: `stoppedBy: "failed"`, with its `reason`. The other variant goes on. |

6. **Leave the branches.** They are never merged and never pushed. Delete a branch or a worktree only on the owner's yes.

## Measure each variant

Each variant that built a slice gets its delta, measured from its branch: `docs/prototypes/<id>/a.delta.json`, and `b.delta.json` for B. Video in draws A against B from them.

1. Run the code graph's `changes` in the variant's worktree, against `prototype.json`'s `base`, and write what it prints to the delta:

   ```
   node <plugin root>/tools/graph/graph.mjs changes --base <base> --json --spec docs/prototypes/<id>/a-design.md --root <A's worktree> > docs/prototypes/<id>/a.delta.json
   ```

   - In a hub, run it from the hub with `--checkout <repo>=<A's worktree>` in place of `--root`.
   - The same for B, with `b-design.md`, B's worktree and `b.delta.json`.
2. It prints a delta whose every change has `origin: "measured"`: the tables, diagrams and user flows the branch changed. Its `measured` block names the base, and what the delta's words cannot state.
3. Never edit a delta by hand, and never acknowledge its changes. A branch with no change gives an empty delta: keep it.
4. When it fails, it prints why on stderr, writes no JSON and exits 1. It fails with no index yet, a base that does not resolve, a refresh that fails, another index running, or a base with no merge base (an orphan branch, a shallow clone).
   - With no index yet, run `node <plugin root>/tools/graph/graph.mjs index --root <A's worktree>` once, then measure again.
   - With another index running, measure again once it has finished.
   - Any other failure: delete the empty file, and say why in the report. `check` then names the missing delta.
5. A variant that built nothing has nothing to measure.

## The cap

Each variant has its own cap: `prototype.maxMinutes` and `prototype.maxOutputTokens`.

- **Time** runs from the variant's first dispatch. Note the time then (`date +%s`), and compare it before each round.
- **Output tokens** are the sum of the variant's dispatch results' usage: the output tokens each result reports. A result that reports only a total counts its total, so the cap stops early, never late.
- **Before each round**, compare both with the variant's cap. Once either is reached, the variant starts no more slices.
  - Record `stoppedBy`: `maxMinutes` or `maxOutputTokens`.
  - Record how far it got: `built` out of `slices`.
- A slice already running finishes. The cap is checked between rounds, so a variant can pass it by one slice.

## Output

Report in this form, then stop:

```
Prototype <id>: <intent>
Decision log: docs/prototypes/<id>/decisions.json
  <n> decisions: <s> sourced (<count per kind>), <r> recommendations (<low> low, <medium> medium, <high> high), <o> one-way
Recommendations, least sure first:
  <id> · <confidence> · one-way|two-way[ · owner]: <question> → <answer>
A: proto/<id>-a in <worktree>: <built>/<slices> slices, <minutes> min, <tokens> output tokens, smoke <passed|failed|not-run>[, stopped by <stoppedBy>]
   run it: <how the owner tries it>
B: proto/<id>-b in <worktree>: the same, differs on <ids>
   | none: no recommendation, so no B
Measured: a.delta.json <n> changes (<data>, <architecture>, <flows>)[, b.delta.json <n> changes]
   | <variant>: not measured, and why
Next: try A and B, then to-plan on the spec you pick.
```

When the factory called this skill, return this report to the factory instead of stopping.

## Rules

- It asks the owner nothing while it runs.
- Explore before asking; don't guess. Every answer has a source, or it is marked as a recommendation with what was checked.
- Run alone, it stops at A, B and the decision log: no video, no pick question, no `to-plan`, no tracker issue.
- A and B are throwaway code. `to-plan` starts from the picked variant's spec, never from the prototype's code.
- Never push, merge or delete a `proto/` branch without the owner's yes.

**Next:** `to-plan`, on the spec of the variant the owner picks.
