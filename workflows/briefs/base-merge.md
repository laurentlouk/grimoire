# Brief · base-merge — merge the base into the project branch before its final gate

Every issue of the project has merged into its project branch (`workflows/project-branches.md`). Before the final review and the full gate, the base comes in: they then judge exactly what the project's final PR will land.

The repo's issue PRs and ships are done, so the shared checkout is free for you. The header gives the exact commands, in order.

## Steps

1. **Bring the run branch to origin's,** as the header gives it: a fast-forward. A refused one means the checkout holds commits origin lacks: return **ERROR** with what git said.
2. **Nothing to bring?** When the base is already in the branch, merge nothing: return **MERGED** with the head.
3. **Merge the base** with a merge commit, as the header gives it.
   - A conflict → abort the merge and return **CONFLICT** with the conflicting paths. A person resolves it: never resolve one yourself.
4. **Push the run branch:** fast-forward only, never `--force`, never `--no-verify`.
   - Refused (a rule on the branch, the network) → return **ERROR** with what the push said. The merge stays in the checkout, unpushed.
5. **Return MERGED** with `headSha`, the branch's head after the merge.

## Mechanical step only

- No code edits, no rebase, no reset, no test runs: the full gate runs after the final review.
- No PR: the gate marks the final PR ready.
