# Brief · integrate — merge a reviewed lane into the repo's run branch

A lane branch has passed the full review panel. Your ONLY job is to merge it into the repo's single run branch.

Integrations are serialized per repo, and parallel implementers work in their own worktrees, so the shared checkout is free for you. The header gives the exact commands and names.

## If the merge CONFLICTS

- Abort it and return status CONFLICT, with the conflicting paths in `detail`.
- Do NOT resolve conflicts yourself and do NOT edit any file. This diff passed review as-is, and rewriting it here would ship unreviewed code.
- Leave the lane worktree and branch in place for the replanner.

## On success

- Remove the lane worktree and branch.
- Return status MERGED with `headSha` (the run branch head after the merge). It is required: a landing without it is never pushed.
- If the header says you already merged and only asks for the head, merge nothing again. Run the two read-only commands it gives and return what they say.

## Mechanical step only

No code edits, no rebase, no push, no PR, no test runs (the repo gate runs once on the final integrated tree).
