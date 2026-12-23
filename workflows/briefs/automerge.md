# Brief · automerge — queue the merge of a ready PR, mechanically

The run is over, and this repository opted into auto-merge (`autoMerge: "all"` on its `repos[]` entry). Its terminal slot passed the sweep and the gate, and marked its PR ready.

The header holds ONE bash script. It:

1. reads the PR, and stops unless it is open, out of draft, the run branch's, and at exactly the commit the gate certified;
2. checks that the base branch requires at least one CI check, and stops if it requires none;
3. stops if GitHub would merge the PR now although a required check has not passed (the account that merges can bypass the rules);
4. queues the merge with `gh pr merge --auto`, pinned to that commit, so GitHub merges it once the required checks pass, never before.

For a project branch's final PR (`workflows/project-branches.md`), the script also:

- stops while any PR into the project branch is open, or when it cannot list them;
- waits for the required checks within its deadline, then lists the open PRs again, right before the merge;
- merges at once or not at all: a merge GitHub would only queue is cancelled (`gh pr merge --disable-auto`), and it stops with `step=pending`;
- says so when a queued merge could not be cancelled, or the PR may sit in a merge queue (`step=queued`);
- stops when the base merges through a ruleset's merge queue (`step=merge-queue`): such a merge never happens at once. One set in classic branch protection is not seen up front; the positive-evidence check above still reports the PR `step=queued`.

**Your whole job is one Bash call.** Run the script exactly as given, from the orchestrating workspace root, with the Bash tool's timeout at its maximum (600000 ms). Then report what it printed. The script stops itself before that limit.

## Rules

- **Copy the script verbatim.** Do not edit, reformat or re-quote any line.
- **Never merge any other way.** No `gh pr merge` without `--auto`, no `--admin`, no merge through the API or the web page, no bypass of a rule or a check. The script's own `gh pr merge --disable-auto` is the one exception: it cancels a merge and merges nothing.
- **The script decides on its own.** `AUTOMERGE ok=0 step=…` is a result, not a problem to fix:
  - `checks`: the base branch requires no CI check. Never add one, never merge anyway.
  - `bypass`: GitHub would merge it before its required checks passed. Never wait and re-run, never merge anyway.
  - `draft`, `foreign`, `head`, `state`: the PR is not the one the gate certified, or not open. Never mark it ready, push or rebase.
  - `open-prs`: PRs into the project branch are still open, or could not be listed. Never close or merge them.
  - `pending`: the final PR's required checks had not passed in time, or GitHub would only queue it. None is queued. Never wait and re-run.
  - `queued`: a merge GitHub queued could not be cancelled, or the PR may be in a merge queue. Never retry: the loop tells a person to cancel it.
  - `merge-queue`: the base merges through a merge queue. Never queue the PR in it.
  - `merge`, `view`, `verify`, `gh`: gh or GitHub refused or could not be read. Never retry.
- **Run no other command**: no git, no gh, no build, no test. Push nothing, edit no PR, close nothing.
- **Never `cd`**: it may be aliased in this shell. The script uses a guarded `cd`.

## Done

The script ran once, and you returned every line it printed, verbatim and in order.
