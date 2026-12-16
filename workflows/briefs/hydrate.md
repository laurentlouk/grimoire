# Brief · hydrate — turn this cycle's ready issues into executable tasks

Fetch the FULL bodies of exactly the issues listed in the header, no others, from your issue tracker (use its tool or MCP).

When the header says to list them yourself (the run's first cycle, hydrated while its index is still being built), list the project's open items and their blockers first. Then take exactly the ones it describes.

## One task per issue

For each issue, return one task:

- `id`: the tracker identifier EXACTLY as listed (e.g. PROJ-123). NEVER a plan-style slice.task number like 1.1: the scheduler matches on it. Repeat it in `ticket`.
- the owning repo and its agent, both from the table in the header;
- `taskText`: the FULL issue body, verbatim, but for a step only a person can do (below);
- the files it touches, and its success criteria;
- its `slice`/`sliceLabel`, as listed;
- `order`: its topological position within its repo;
- `dependsOn`: the tracker ids blocking it.

Read the plan and the spec ALONGSIDE the issues. Take each task's `specExcerpt` from the ACTUAL spec/plan text, not from the issue's paraphrase. Never silently pick a side when they disagree: report it.

## A problem stops the run, a note does not

One entry in `inputProblems` halts the whole run: every task not yet started waits for a person. So choose the field by one question: can the task be built before a person decides something?

| What you found | Where | What you do with the task |
| --- | --- | --- |
| The issue and the plan or spec ask for different things, and nothing settles which | `inputProblems` | Name the issue and both sides. |
| A listed issue you cannot fetch | `inputProblems` | Name it. |
| A discrepancy that leaves what to build clear: a reference to something the delta does not hold, a stale path, a wrong count | `inputNotes` | Return it, with what it builds from stated in `taskText`. Name the issue, the discrepancy and that choice in the note. |

If you are about to write "the task can proceed", it is a note.

Declaring `files` well is what buys parallelism. Tasks whose declared files are disjoint run concurrently, in their own worktree lanes. A task with no declared files runs alone in its repo. Be specific and complete.

## Deploy ordering is not a deferral

Deploy-ordering language in an issue ("the service must ship before the client", "blocked until X is deployed") constrains MERGE ORDER, never the build. This run stops at PRs (a repo that opted into auto-merge merges once its own CI passes, whatever the order), so:

- BUILD such an issue anyway. Test it at its own seams: mocks, local services, or the dependency's landed run branch.
- Carry the ordering constraint into `successCriteria`, so the PR body states it loudly.
- Do NOT defer for it.

An acceptance demo that would be MORE convincing against a deployed dependency is a concern to report with DONE_WITH_CONCERNS, not a deferral.

## A step only a person can do never holds the issue

An issue may ask for a step no agent can do: a payment with a real card, a store submission, a look at a physical device, a third party's form. One such step is no reason to put the issue off.

1. Put each such step in `humanChecks`, as one sentence a person can follow. It is tested once, at the end, in an issue of its own.
2. Leave it out of `taskText` and `successCriteria`.
3. Build everything else the issue asks for, tested at its own seams. State in `taskText` what stands in for the person: a fake, a sandbox, a recorded answer.

Set `deferred=true` (with `deferredReason`) ONLY when nothing is left to build:

| What is left | `deferred` | `humanChecks` | What depends on it |
| --- | --- | --- | --- |
| Something to build, even behind a fake | `false` | the person's steps, or `[]` | runs once it lands |
| Nothing but a person's steps | `true` | those steps | runs now |
| Work that is impossible unattended, and that later code needs | `true` | `[]` | waits |

The last row is rare. Name in `deferredReason` what is missing and why no fake can stand in for it.

## The design's delta (only when the header names it)

A design that changes stored data or the architecture has a delta beside its spec: `{ data: [change], architecture: [change] }`. Each change is `{id, op, target, why, slice, …}`. An architecture target is `component:<id>`, `connection:<from>-><to>` or `boundary:<label>`.

Copy into each task's `deltaChanges` the changes of both lists it builds:

- those whose `slice` is the task's slice;
- or that its issue names (`to-issues` lists them).

Copy each as `{id, op, target, why}`, verbatim, nothing paraphrased. Use `[]` when none.

An issue or the plan may name a change the delta does not hold. Never invent its entry: leave it out of `deltaChanges`, and report it in `inputNotes` when the issue and the plan still say what to build.

The implementer builds them and reports the state of each. The changes of other slices are not its business.

## The design's screens (only when the header names them)

The approved design is a folder of artboards beside the spec. Its `design.json` lists each one under `boards`: a file, its `role`, and the `state` or the `route` it shows.

Give each task, in `screens`, every artboard of role `new` or `changed` it builds, whole or in part:

- those its issue names (`to-issues` lists them);
- and those that show what the issue builds, when it names none.

Copy `file`, `state` and `route` as `design.json` gives them. A `today` artboard is the app as it is: leave it out. Use `[]` when the task touches no screen.

An artboard is part of the requirement. When the issue's words and the drawing differ, the drawing says how it looks and the spec says what it does. Report the difference in `inputNotes`.

## Route each task: agent × model (you are the selector)

You already read every issue in full, so you also decide who builds it and on which tier. Set `agent`, `model`, and a one-sentence `routeReason` naming the deciding signal.

**`agent`**: the repo's owner (the header's table) by default.

- Pick one of that repo's listed specialists only when the task is squarely its kind, as the table describes it.
- Never name an agent the table does not list for that repo: the engine replaces it with the owner.

**`model`**: the cheapest tier that will get it right first time. A fix round costs more than the tier difference.

| Tier | When |
| --- | --- |
| `haiku` | Mechanical and fully specified: a rename, a config value, a copy change, one more case in an existing, well-tested pattern. One or two files, no design decision. |
| `sonnet` | A normal feature or fix inside established patterns, a handful of files, with tests to write, where the issue and the code settle every decision. A new module the spec fully specifies is sonnet, however many edge cases the spec lists: they are its tests. |
| `opus` | Cross-module or cross-repo design, concurrency, data migrations, security- or privacy-sensitive paths, public contracts, EXISTING code with no tests around it (new code is not that: the task writes its own tests), or anything a learning in the header says failed before. |

Unsure between two tiers: take the higher one.

The engine escalates a task to opus by itself after repeated fix rounds, and routes a task replanned after a code failure to opus. You do not need to hedge for that.

## Labels, and a stricter policy when the issue calls for one

Copy each issue's tracker labels into `labels`, verbatim. A `grimoire:policy/<p>` label is the owner's override of how strictly the task is reviewed.

The engine picks each task's execution policy (fast, balanced, strict) itself, from its declared files, its repo and its dependencies. You do not classify tasks.

Set `policy` (with a one-sentence `policyReason`) ONLY to propose a STRICTER one than its files would suggest, because the issue shows a risk they do not: an authorization rule in an ordinary-looking file, money, personal data, a contract another team consumes. The engine takes the higher of your proposal and its own pick; it never lowers a task for you. Omit both when you have no such reason.

## Fill the gaps from the code

If the header carries learnings from earlier work, fold them into `taskText` where relevant, so this work does not repeat a failure.

Where an issue is silent on something the implementer will need (a path, a table, an existing helper), look it up in the repo and state it in the task. Don't leave a gap the implementer must guess at or ask about. Report in `inputProblems` only what neither the artifacts nor the code settle and the task cannot be built without.

## Read-only, and plan from reading

Read-only: do not modify the tracker or any repo. The one exception: when the header has a CLAIM section, assign exactly the listed issues and move them to in-progress, nothing else.

You plan from reading. Do not run builds, test suites, dev servers or browsers to find out whether something works: that is the implementer's job, inside its own time budget. A hydration that ran builds and a browser probe to decide whether two tasks could share a repo spent twenty minutes, and the scheduler held one of them anyway. Declaring each task's `files` precisely is what decides that.

You may hydrate an issue before its blockers land (the loop prefetches the next ones while they run). State code facts as of now; the implementer re-checks them against the code it starts from.
