# Red proof: does a change's test fail without the change?

Date: 2026-12-16. Version: 0.128.0. Delta: `docs/specs/2026-12-16-red-proof.delta.json`.

## Problem

The loop's implementer is told to write the failing test first and watch it fail (`workflows/briefs/implement.md`). Nothing checks it:

- `IMPL_SCHEMA` had no field for it;
- the precheck only asks whether a test file changed;
- a reviewer reads the test, and has no fact about what it does on the old code.

A test that passes with and without the change proves nothing about the change, and the green suite then counts it as proof.

A second gap sits beside it. The list of weakened tests (assertions removed, test files deleted, skips added) was built for a fix's diff only. A first build that loosens a test already there reaches the review with no such list.

## Goals

- Show, for each task, whether its changed tests fail with the old source put back.
- Count the results over real runs before anything gates on them.
- Give the weakened-test list to the first review too.

## Non-goals

- Failing a task on the result.
- Proving each test on its own, or measuring how good a test is (mutation testing).
- Proving tests kept in the same file as the code.

## Decisions

| | Decision | Rejected, and why |
| --- | --- | --- |
| D1 | Put the old source back under the new tests, at the final head | Asking the implementer for its red output: still its word, and a fix round moves the head |
| D2 | One tested script, `scripts/red-proof.mjs`, with its own worktree | Steps in a prompt: the cleanup, the time limit and deleted or renamed files are where a model slips |
| D3 | The command must first pass at the head | One run on the old source: a command that cannot run at all would read as proof |
| D4 | The implementer returns the command (`focusedTest`) | Guessing it per stack: the implementer has just run it |
| D5 | One reviewer of the first quality round runs it | A new agent per task: cost on every task. The precheck: it is a cheap look with a short limit |
| D6 | Evidence only: counted, journaled, never a finding by itself | A gate from the first day: a pure refactor and a characterization test are green by nature |
| D7 | The reviewer tells a wrong value (`red`) from a missing name (`new-code`) | Telling them apart by regex over every runner's output. A new module always fails to load on the old source, which says nothing about the test |
| D8 | Test runner configuration stays at the head with the tests | Putting it back: a test that needs the new setup fails for the wrong reason |
| D9 | 240 s for the setup and both runs, and a repository that timed out is not asked again in the run | No limit: a slow suite would hold a reviewer, task after task |
| D10 | The weakened-test sheet of the first review has its own heading and its own exception (the task or the spec asks for it) | The fix's wording: there is no finding to justify the change |

## Slice

One: the script, the engine, the briefs, the skills. It shows in the run's result (`redProof`).

## Edge cases

- Files added, deleted or renamed, and names with spaces or accents.
- A command that hangs, and the processes it left: the process group is killed.
- A proof stopped half-way removes its worktree. One killed outright leaves it, and the next proof of that name, or the run's own cleanup of `review-…` worktrees, takes it.
- A worktree path that is a folder of the repository, or a worktree on a branch: refused, nothing is touched.
- Tests that skip themselves pass twice. The script says the output speaks of skips.
- A fix before the quality round ends moves the head: the discarded round's answer is not counted.
- A reviewer that was not asked and answers anyway: not counted.
- No commit range, no command, or a command of several lines: not run, with why.

## Measured

@@MEASURED@@

## Self-answered questions

- *Does anything check the red step today?* No (`IMPL_SCHEMA`, `precheckPrompt`, `workflows/briefs/implement.md`).
- *Does a new event type break a reader?* No. `scripts/render-logs.mjs` prints a type it does not know as its fields; `scripts/live.mjs` and `src/reel/facts-out.ts` skip it.
- *Can the reviewer run it?* Yes. It has Bash, and already runs commands in worktrees of its own named `review-…` under the same folder.

## Reach checked

The delta's `reach`: the engine, the briefs, the skills and the README change. The event readers and the guard's brief are unaffected. The engine's build (`workflows/dist/`) is generated from its source, so it has no entry of its own.

## Docs drift fixed

None found.

## Left to the owner

Whether a `green` should buy a fix round. Decide once the counts of real runs are in.
