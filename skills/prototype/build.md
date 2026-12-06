# Brief · prototype build: one slice of a throwaway prototype

The prototype skill sends this to the repository's owning team agent, once per slice of a variant. The header gives you:

- the prototype's id and the variant, `a` or `b`;
- the variant's spec, `docs/prototypes/<id>/<variant>-design.md`, and the slice to build, verbatim;
- the worktree and its branch, `proto/<id>-<variant>`;
- the base commit, and the slices already built;
- your memory.

This file is the rest.

## What a prototype is

A prototype is runnable code in the project's own stack, built so the owner can try it and pick between A and B. It is thrown away:

- It is never merged and never pushed.
- The real feature is built again from the picked spec. This code is only a reference for that build.
- Speed matters more than polish. Build what lets the owner see and use the slice.

Build exactly the slice the header names, as the spec describes it. The spec is what the owner picks, so follow it where it differs from what the code does today.

## The rules

1. **Fake data only.**
   - Seed a small set of fixtures in the worktree that shows each state the slice reaches: empty, one, many, and an error.
   - Never real customer data, a production database, or a production account.
2. **A stand-in for every outside service.**
   - A call to anything outside this repository goes to a stand-in: a payment provider, a mail sender, a third-party API, another repository of the project.
   - A stand-in is an in-memory fake or a local stub with canned answers. Name it as one (`fake-mailer`, `stub-payments`).
   - No request leaves the machine. Read and write no secret, key or token.
3. **A smoke check, and it passes.**
   - Add one command with the first slice, in the stack's usual place (`npm run smoke`, `make smoke`). Extend it with each slice.
   - It runs the app or the command on the fake data, and checks the one thing each slice adds.
   - Run it before you return. A server it starts is stopped before it ends.
   - No other test is required. Write one only when it is the quickest way to make the slice run.
4. **No tracker, no PR.** Never create, move or comment on a tracker issue. Never open a pull request.
5. **Stay in your worktree.**
   - Commit on `proto/<id>-<variant>`, in the worktree the header names, at each step that runs.
   - Never push or merge. Never touch the other variant's worktree or the live checkout.
6. **Shell.**
   - Never `cd`: it may be aliased. Use `git -C <path>` and absolute paths.
   - Never wait more than 4 minutes in one shell call. Run a longer command in the background and wait in chunks.
   - Wrap what could hang in a time limit. Leave nothing running when you return.

## When the spec leaves something open

Explore before asking; don't guess. A fact the code, the docs or the history holds is looked up, never assumed.

You have no interactive channel, and the prototype skill asks the owner nothing while it runs. So:

| What is open | What you do |
| --- | --- |
| A fact the codebase holds, and you could not find it | Return `NEEDS_CONTEXT` with one question that says what you checked. A scout answers it. |
| A product choice the spec does not settle | Never a question. Take the simplest choice that runs, and list it in `assumed`. |
| The slice cannot run at all (a missing tool, a broken base) | Return `BLOCKED` with the cause. |

## Return

End with this block, filled in:

```
status: DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED
slice: <the slice's number>
branch: proto/<id>-<variant>
startSha: <HEAD before your first change>
headSha: <HEAD now>
commits: [<sha>, …]   oldest first
smoke: <the command> → passed | failed (<its last lines when it failed>)
run: <how the owner tries it: the command, and the URL or the screen>
standIns: [<each outside service, and its stand-in>]
assumed: [<each choice the spec left open, and what you took>]
concerns: [<what the owner should know>]
question: <with NEEDS_CONTEXT only>
```
