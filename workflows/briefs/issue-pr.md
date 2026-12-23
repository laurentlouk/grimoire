# Brief · issue-pr — land a reviewed lane through its issue PR into the project branch

A lane has passed the full review panel, in a repository that lands its issues as PRs into the project's branch (`workflows/project-branches.md`). Your job: run the lane's targeted gate, open its issue PR into the run branch, wait until it merges, then bring the run branch of the shared checkout up to origin's.

Issue PRs are serialized per repo, and implementers work in their own worktrees, so the shared checkout is free for you. The header gives the exact commands, names and limits, in order.

**Scripts run as given.** Run each command the header gives as written. Never put a `cd` before one; `builtin cd` is in the header where one is needed.

## Steps

1. **The run branch on origin.** Cut it when origin has none, as the header says. This is the project branch's first push.
   - Only `ls-remote`'s exit 2 means there is none. Any other failure (the network, the credentials) is **ERROR**: never cut a branch you could not read.
2. **Already merged?** When the lane's tip is already in origin's run branch (an earlier attempt merged it before the run stopped), look up its merged PR as the header says, and skip to the fast-forward. Nothing is opened or merged twice.
3. **The targeted gate**, when the header says it applies.
   - Run it ONCE, in the lane's worktree, exactly as the header gives it.
   - A run longer than the shell's 10-minute cap starts in the background, logging to a file. Wait in chunks of at most 4 minutes, `until grep -q '^EXIT=' <log> || [ $SECONDS -ge 240 ]; do sleep 15; done`, reading only the log's new lines.
   - It fails → return **GATE_FAILED** with the failing tests and the relevant output. Open no PR.
   - Never change code to make it pass, and never write its stamp by hand.
4. **Push the lane, then its PR.**
   - Push the lane branch: fast-forward only, never `--force`, never `--no-verify`.
   - Reuse the PR already open for the lane into the run branch. Otherwise open it, from the lane's worktree, with the header's `gh pr create` command exactly as quoted. The title is tracker text: never retype it, unquote it or build a command around it.
   - Its body starts with the header's `Part of <KEY>` line, then says in a few lines what the change does. **Never a closing keyword** (close, fix, resolve and their forms): the project's final PR closes the issue.
5. **Wait for its checks, then queue the merge.**
   - Wait for every check on the PR to finish, in chunks of at most 4 minutes. Read `gh pr checks <url>`.
   - End each chunk's Bash call with a status line, never a failing exit: `gh pr checks <url>; echo "checks exit=$?"`. `gh pr checks` exits non-zero while checks are pending, and a run of failing calls reads as a stuck agent.
   - No check has appeared 3 minutes after the push: the repository runs none on this PR. Go on.
   - A check fails → return **CHECKS_FAILED** with the failing checks' names and what their logs say (`gh run view <run id> --log-failed`, the last lines). Never re-run a check hoping it passes.
   - Every check passed → queue the merge with the header's `gh pr merge … --auto --merge --match-head-commit …`, with the lane tip's full SHA. GitHub merges it now, or once what it still requires is met.
   - `gh` refuses `--auto` because auto-merge is off in the repository's settings → return **NOT_MERGED**, naming that setting.
   - Then wait until the PR reads `MERGED` (`gh pr view <url> --json state,mergeStateStatus`).
   - Past the header's limit for this step, it has not merged → return **NOT_MERGED** with its `mergeStateStatus` and what it still waits for (a review, a check, the base's rules). The PR stays open: a retry of the task resumes it.
   - **Once the merge is queued, cancel it before any return but MERGED:** `gh pr merge <url> --disable-auto`. A PR left open must never merge by itself. When the project's final PR merges, the project branch is deleted, GitHub moves every PR still open into it onto the base, and a queued merge would follow it there.
   - GitHub reports it conflicting with the run branch → return **CONFLICT** with the paths.
6. **Fast-forward the run branch** of the shared checkout to origin's, as the header gives it. A fast-forward that is refused means the checkout's run branch holds commits origin lacks: return **ERROR** with what git said. Never merge, rebase or reset it.
7. **Clean up, then return.** Remove the lane's worktree and local branch, as the header gives it. Return **MERGED** with `headSha` and the PR's URL. `headSha` is required: a landing without it is never shipped.

## Hard rules

- **Never resolve a conflict, and never edit a file.** This diff passed review as it is. Rewriting it here would ship unreviewed code.
- **Never merge the PR by hand,** with a squash, or around a failing check. The merge is GitHub's, with a merge commit, once the checks pass.
- **Never push the run branch** except to cut it in step 1. The issue PR's merge is what moves it.
- **Leave everything in place on any return but MERGED:** the lane's worktree, its branch and the PR, its queued merge cancelled. A retry of the same task resumes them.
- **Never babysit a command.** Wait in chunks of at most 4 minutes, never in a loop with no end.

## What to return

| Status | When | `detail` |
| --- | --- | --- |
| `MERGED` | the PR merged and the checkout's run branch is at origin's | — |
| `GATE_FAILED` | the targeted gate failed | the failing tests, the output |
| `CHECKS_FAILED` | a check on the PR failed | the checks, what their logs say |
| `NOT_MERGED` | it did not merge within the limit, or auto-merge is off | what it waits for |
| `CONFLICT` | the PR conflicts with the run branch | the paths |
| `ERROR` | anything else failed | what failed, as printed |

`prUrl` is the PR's URL whenever the PR exists, whatever the status.
