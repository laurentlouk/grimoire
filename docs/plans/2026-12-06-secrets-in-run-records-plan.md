# Secrets in the run records — plan

From the approved spec, `docs/specs/2026-12-06-secrets-in-run-records-design.md` (owner, 6 December 2026).

## The problem, in the owner's words

An agent can paste a credential into the text the loop saves, and the loop saves it as it is: in the journal, in the ledger pushed to the remote, in pull requests.

## The solution, in the owner's words

Mask credentials everywhere the loop saves text, never in anything that runs, and count what was masked so the owner knows to rotate the key. Test that it works, end to end.

## User stories

1. As an owner, I want no credential an agent writes to reach the remote, so a public repository never leaks one.
2. As an owner, I want the local run records clean too, so the videos, the manager's post and later prompts never quote one.
3. As an owner, I want to see how many credentials were masked and where, so I can rotate them.
4. As an owner, I want every command, script and gate to run exactly as before, so masking never breaks a run.

## Seams

- **The engine, through the script harness** (`workflows/tests/support/script-harness.mjs`): the engine runs with stubbed agents, and each record is read from what the engine hands its writer: the journal chunk, `run.json`, `landed.jsonl`, the ledger payload, the PR bodies. This is the seam every loop test uses.
- **The real scripts, end to end**: the same run, with the journal writer and the ledger script run for real in bash. The sandbox has a bare `origin`. The records are read from disk and from the pushed ledger branch.
- **The logs page and the manager**, through their own exported functions and CLI, as their tests do.

## Slices

Smallest first. One branch, one commit per slice, one review for the whole (owner's rule: one review per change).

1. **The journal masks credentials.**
   - `maskText` and the credential-shapes block in the engine. Counting is once per source text.
   - `emit` masks each string field before `clip`.
   - The trimmed event fields mask their source before the trim: `settleReason`, `fixIssues`, the precheck reason, the ship, sync, delta and environment details.
   - The `redacted` event.
   - The logs page prints it.
   - Tests: a BLOCKED concern, a review finding and a guard reason carry fake credentials built at run time. The journal has none, and it has their `redacted` events.
2. **The stored records mask credentials.**
   - `landedTaskRecord` (its summary and title) and `runJsonFor` (its learnings and its summary's halt reason).
   - The engine's return value.
   - The count is settled before `run.end`, and `redacted` is added to the run's summary.
   - Tests: `landed.jsonl`, `run.json` and the return value hold no fake credential, and the summary carries the total.
3. **What leaves the machine masks credentials.**
   - The ledger payload, each string before serialization, with its `redacted` total.
   - `draftBody`, `haltComment`, and the landed summaries and evidence in `gatePrompt`.
   - `priorLearnings` at intake (D7).
   - Tests: the ledger payload, the draft body, the halt comment and the gate's publish data hold no fake credential. A command (the gate command, a `$VAR` reference) is unchanged.
4. **The readers show the count.**
   - The manager's run item gets a line.
   - The docs name the event and the totals: `workflows/README.md`, `skills/logs/SKILL.md`.
   - Tests: the manager's item for a run with a total.

Then the end-to-end test (`workflows/tests/run-records-redaction.test.mjs`). It runs a run with fake credentials in every free-text place. The journal writer and the ledger script run for real against the sandbox. Then it greps the run folder on disk, the ledger branch on the bare `origin`, and the PR bodies for every fake credential. It reads the journal back with `scripts/render-logs.mjs`.

## The delta's slices

The reach entries that change get their slice in the delta. The others get none.
