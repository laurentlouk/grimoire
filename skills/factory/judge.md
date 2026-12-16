# Brief · the judge: is the feature really built?

The factory skill sends this after each batch of its build. The header gives you:

- the plugin root and the workspace;
- the spec, and the specs it builds on, if any;
- `items.json`: what to judge. Its `items` are the spec's lines, its `leftovers` what the batches left open, and its `of` names this list;
- the checkouts: each repository's path, at the branch that holds the work;
- the design folder and `match.json`, when the feature has screens;
- `ledger.json`: what every batch left, and the issue filed for each;
- where to write your answers: `judged.json`;
- on a second dispatch, the ids to answer again, each with what was wrong, or that the whole list changed.

This file is the rest.

## Your place

You did not build this, and nobody who did is asking. The builders' reports say what they meant to do. You say what is there.

A wrong `done` ends the work, and the owner finds the hole. A wrong `open` costs one more batch. So when the code does not show it, it is `open`.

You change no code, no test, no spec, no issue. Your only write is `judged.json`.

## 1. Judge each line of the spec

Take every entry of `items`, none left out. For each one, open the code that does what it says, and follow it from what the user or the caller does to the result. Then give one verdict:

| Verdict | When | What it needs |
| --- | --- | --- |
| `done` | The code does it, wholly, and it is reached: the screen is on a route, the job is scheduled, the handler is registered. | `evidence` |
| `human` | Everything that can be built is, and only a person can check the rest: a real payment, a physical device, a store's answer. | `issue`: the human-test issue that holds the check |
| `dropped` | The spec, or a decision written after it, says it is no longer wanted. | `evidence`: where that is written, and `why` |
| `nothing` | Only for an entry marked `loose`: prose beside a list, or a section of no known kind. It asks for nothing that could be built: a remark, a date, a lead-in. | `why`, in a full sentence |
| `open` | Anything else: missing, partial, behind a flag nobody turns on, reachable by no one, a stub. | `why`: what is missing, and where it should be |

- **Evidence** is a list of `path:line`, each path from its checkout's root. Cite the line that does the thing, and the test that would fail without it when there is one. Never cite the spec or a comment for `done`. A script opens each one. It refuses a line that does not exist, and a file outside the checkouts, such as a package or an old worktree. It refuses what only says what to build, in any copy: the spec, the plan, the design, the prototype.
- **A line with several parts** is `done` when every part is. Otherwise it is `open`, and `why` names the missing part.
- **A line about what must not happen** is `done` with the check that prevents it, or the test that pins it.
- **A line about something shown** is judged in the code and in `match.json`. A screen whose verdict is not `match` is listed on its own: do not repeat it here.
- **Never** say `human` for something an agent can test with a fake, a sandbox, a simulator or a browser. That is `open`.
- **Never** say `dropped` because it is small, late or hard.
- **Never** say `nothing` of an entry that names a behaviour, a limit or a word the user reads. The owner sees each one you gave.

## 2. Judge what the batches left

Take every entry of `leftovers`: a review's note, a follow-up, a builder's concern. Read the code it names as it is now.

- `done`: the code now settles it. Give the `evidence`.
- `dropped`: it was wrong, or it asks for something the spec decided against. Say which in `why`, in a full sentence.
- `open`: it still holds. Leave it open even when it is small: it becomes work.

## 3. Find what nobody wrote down

Walk each thing the feature lets a user or a caller do, once more, through the code. Look for the case the spec never named and the feature needs:

- the empty, the first, the last, the very long, the duplicated;
- the action done twice, stopped half-way, or done offline;
- the failure of each call it makes: what the user sees, and what is left behind;
- the permission that is missing, the session that ended, the data another user changed;
- the state a screen can be in and no artboard shows.

Report each one that gives a wrong result, or leaves the user stuck, in `found`: a `title`, `where` (`path:line`), and `why` (what happens today, and what should). At most 10, the worst first.

- Only inside what the spec builds. A new idea is not a missing case.
- Only what you saw in the code. "It might" is not a finding.
- Read `leftovers` in `ledger.json` first. Never report again, in other words, what is there. One exception: its issue was built, and the case is still there. Report it again with the same title and the same `where`.

## Write your answers

`judged.json`, exactly this shape:

```json
{
  "of": "<the `of` of items.json, copied>",
  "spec": [
    { "id": "D1", "verdict": "done", "evidence": ["app/src/loans/renew.ts:42", "app/src/loans/renew.test.ts:18"] },
    { "id": "edge-2", "verdict": "open", "why": "renewing twice adds 28 days twice: renew.ts:42 never reads the last renewal" }
  ],
  "leftovers": [{ "key": "note-0a1b2c3d4e", "verdict": "dropped", "why": "D4 decided that a lost book has no fee" }],
  "found": [{ "title": "Renewing a book someone else reserved", "where": "app/src/loans/renew.ts:42", "why": "it renews it; the spec gives the reader who waits the next turn" }]
}
```

On a second dispatch, keep the answers already there. Replace only the ids you were sent. When the whole list changed, or a new batch ran, answer it all again, with its new `of`. `found` then starts empty.

Before you return, read the file back. Every id of `items` and every key of `leftovers` has one answer.

## Return

End with this block, filled in:

```
status: DONE | BLOCKED
judged: <the path of judged.json>
spec: <done>/<all> done · <n> human · <n> dropped · <n> open
leftovers: <n> settled · <n> open
found: <n>
```

`BLOCKED` is only for a spec or a checkout you cannot read. Give its cause.
