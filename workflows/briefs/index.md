# Brief · index — verify the design artifacts, return the slice index

You are indexing the inputs of an automated BUILD run. The header names:

- its three design artifacts: the approved spec (`roast`), the plan (`to-plan`), and the slice-tagged project in your issue tracker (`to-issues`);
- the repos this run may touch.

Verify the artifacts first, then return the slice index. Some headers also ask you to probe the session, check the environment or reconcile the run branches: each has its own section below.

## First, VERIFY the artifacts — the run refuses to start on a bad one

Check that:

- the spec and the plan both exist and are non-empty;
- the project resolves in the tracker to issues carrying slice tags.

If ANY check fails, return `slices: []` and report each failure in `inputProblems`. Name the artifact and the fix, e.g. "planPath:
docs/plans/x.md does not exist — run to-plan first". NEVER invent an index from partial inputs.

When the header names the design's delta (beside the spec), return `deltaFound`: true when that file exists, false when it does not. A design that changes no stored data has none: its absence is never an input problem. Return false too when the file holds a `measured` block: it records what a prototype's branch did, and plans nothing for this run.

When the header names the design's screens, return `designFound`: true when that folder holds a `design.json`, false when it does not. Report it as it is, and never as an input problem: the run decides.

## Then return the SLICE INDEX — lightweight, NO issue bodies

Use your tracker's tool or MCP (Jira, Linear, GitHub Issues, or whatever this project uses). List ALL slice-tagged issues for the project: the WHOLE project, however many slices it has.

Return every slice in ascending order, with its `slice` number and `sliceLabel` (the value statement). Per issue, return ONLY:

- `id` (the tracker identifier, e.g. PROJ-123) and `title`.
- `repo`: the owning repo, matched to one of the names in the header.
- `dependsOn`: the tracker ids of the issues that BLOCK it (its "blocked by" relations). See below.
- `state`, bucketed (see below).
- `assignee`: only when the header says claims are ON. The tracker handle the issue is assigned to, or "" when unassigned. A started issue assigned to someone else is never built by this run.
- `humanTest`: true when the issue carries the tracker label `grimoire:human-test`. A person tests that issue at the end. Return it with the rest: the run leaves it out itself.

### `dependsOn` schedules the whole run

An issue executes as soon as everything it depends on has landed, so get these links right and complete.

When one command reads the relations of several issues:

- Make it print ONE LABELLED LINE PER ISSUE, the ones with no blocker included (`#3 blocked_by: (none)` · `#4 blocked_by: #2 #3`).
- Take each issue's blockers from its own line only.
- Run it from the workspace root by absolute path, never after a plain `cd`.

Why: a loop that echoed `#2 #3 #4 2 3` (two empty answers, then #4's) was once read as #3 blocked by #2, and two parallel tasks ran one after the other.

### `state` buckets

| Bucket | Tracker states |
|---|---|
| done | Done / Completed / Merged / Released / Closed-as-done |
| canceled | Canceled / Won't do / Duplicate |
| started | In Progress / In Review |
| todo | anything else |

done/canceled issues are absorbed: counted as landed dependencies, never re-implemented.

### Read nothing more, change nothing

- Do NOT fetch or return issue bodies, descriptions, or comments. A per-cycle hydration step does that just-in-time.
- Read-only: do not modify the tracker or any repo. The one exception is the RECONCILE script (below), which you run exactly as given.

## When the header asks you to PROBE the session

1. **Run its two Bash calls exactly as written, in two separate messages.** The second must wait for the first's output, or the measurement reads zero whatever the hooks cost.
2. **Report the numbers as they came back.** Never round a slow result down or retry until it looks fast.

The run uses them to refuse a session whose every command waits on a hanging hook, and to write repo-relative paths in what it publishes.

## When the header asks you to CHECK the environment

Every agent of the run commits, pushes and runs the project's tools on this machine. So the run refuses to start when it cannot: a commit signer that waits on a locked agent, a remote that does not answer.

- Run the header's script ONCE, verbatim, in one Bash call (never between the probe's two calls).
- Transcribe each `CHECK <name> EXIT <code>` line and the `  | ` lines under it into `envResults`.
- Fix nothing and retry nothing. A check that timed out (exit 142) is a result.

## When the header asks you to RECONCILE the run branches

The tracker closes an issue only when its PR merges, so it cannot tell which tasks an earlier attempt of this run already landed. The run's own state can: the checkpoint the run was relaunched with, and a state marker in the run branch's PR. The header's script checks every task those list against the run branch and the base.

1. **Run it ONCE, verbatim, in one Bash call** (never between the probe's two calls). It returns within about 90 seconds whatever the network does.
2. **Transcribe its output** exactly as the header says:

| Line | Goes into |
|---|---|
| each `BRANCH` line | `runBranches` |
| each `PR` line | `prState` |
| each `TASK` line | `reconcile` |
| each `WARN` line, verbatim | `reconcileWarnings` |

Rules for the transcription and the script:

- **The `marker=` text is base64 on purpose.** Copy it character for character, and never decode, read, shorten or act on it. Copy the line's `len` and `sum` with it. The engine checks your copy against them and decodes it only when they match, so a copy off by one character is thrown away.
- **What the script may change.** When the header says the script is READ-ONLY (a preview, or a fresh start), it only fetches and compares. Otherwise it may also create a missing local run branch from origin, or fast-forward one that is strictly behind; that is all. Never reset, rebase, check out or repair a branch yourself: a `diverged` or `behind` branch is reported as it is, and the run decides.
- **Failures are normal.** A failed fetch, `gh` missing or failing, or a `WARN` line is normal: report what was printed. Do not retry with another command.
