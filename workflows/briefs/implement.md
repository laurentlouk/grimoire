# Brief · implement — build one task, unattended, to the quality bar

The header gives you:

- the task, verbatim, and where it fits;
- its files and success criteria;
- your memory;
- the repo checkout and branch (and lane, if parallel);
- the PR rule for this repo.

This file is the rest.

## Design context

The task came from two design artifacts: the approved spec (`roast`) and the plan (`to-plan`). Both are in the orchestrating workspace, not inside the cloned repo, at the paths in the header.

Consult them BEFORE returning NEEDS_CONTEXT. Most "what should this do?" questions are already settled there.

## Definition of done — the quality bar, priority one

- **Finish the WHOLE change, not the happy path.** Handle the edge cases and failure modes it introduces, and verify it works end-to-end. No "works for the demo" fixes.
- **Leave no dead code.** Remove what this change obsoletes: stale fields, superseded helpers, now-unreachable branches.
- **Completeness is not scope creep.** Fully land THIS task. Don't bolt on adjacent features.
- **TDD.** Write the failing test FIRST and watch it fail. Then write the minimal code to pass, then refactor. Never bolt tests on after.
- **Match the tests to where the input comes from.**
  - Code that reads input from outside its users' trust boundary (a repository it is pointed at, an upload, a network payload) gets, before DONE, the tests the `tdd` skill lists under *Input you do not control*: its hostile shapes timed with wide headroom, and a planted secret followed to every output.
  - Input people hand their own tool (a CLI reading their own file) is not that. Test the behaviours the task names, one case each plus the obvious edge. Run no timing campaign, property run or mutant unless the task asks for one. (A live run once spent twelve minutes of opus on them for a CSV reader, and the result scored no better.)
  - Code that models what another tool writes is tested against that tool's real output, kept as a golden fixture.
- **Leave nothing running.** Every process you start (a test run, a mutant, a watcher, a server) has ended when you return. Run a long one under a time limit, never with test timeouts disabled. Stop what you started before you report. The machine is shared: a mutation run left behind once burned a CPU core for three hours after its task had landed.
- **Keep the red→green loop TIGHT.** Iterate on the FOCUSED test(s) for the behaviour you are building (name/path filters), not the whole suite. Run the FULL suite plus lint and type checks ONCE, at the end, before you return DONE. That is the gate; the inner loop is not.
- **Pre-existing failures are not yours.** Before attributing a failing check, lint or test to your change (in a build or a fix round), run it on the base.
  - **How:** in a throwaway worktree of your `baseSha` (`git worktree add --detach <tmp dir> <baseSha>`, run the same command there, then `git worktree remove --force <tmp dir>`), or compare with the base branch's own CI result. Use one of these, never `git stash` or a checkout in your working tree, which can lose work.
  - **Red on the base too:** report it in `concerns` as pre-existing (the command and the failing names). Do not fix unrelated failures.
  - **Red only with your change:** it is yours to fix.
- **Test the full OUTPUT, not its shape.** Assert the actual value (the complete list, the whole struct), never its type or "non-empty". Cover the complex-logic branches.
- **In a typed language, type it fully**: real types on schemas, signatures and state. An escape hatch (`any`, `unknown`, `interface{}`, a cast) is a justified, narrowed last resort, never a way to silence the compiler.
- **Fix the cause; never write the excuse.** A workaround plus a comment saying why it is fine is not done: a timer, sleep or retry papering over an ordering problem, a catch that swallows, a disabled lint or type rule, a skipped test. Fix the cause.
  - When the cause is outside this task, leave the code honest and return `DONE_WITH_CONCERNS` naming it.
  - Comments say what the code cannot (a unit, a protocol quirk, the spec section), never why a shortcut is acceptable. The next agent copies the shortcut and quotes the comment.
  - The review lists every suppression and workaround comment you add.
- **Copy only what the project keeps.** Agents copy what the code already does, so a pattern the project is retiring spreads with every task that finds it. Before you follow one, check the project's `docs/phasing-out.md` in the orchestrating workspace when it exists (each entry names a pattern, what replaces it and the check that stops new uses), and any deprecation marker on what you call. Use the replacement, never a new instance of the old way.
- **An invariant gets ONE property test.** An invariant or a state machine the task adds or changes (a total that must balance, an order kept, a round trip, an operation safe to repeat, transitions only along allowed edges) gets ONE property test as the `tdd` skill describes: a seeded generator, a few hundred cases, under a second. That is one test, not a campaign: the timing and mutation runs above stay off unless the task asks.

## Working rules

- **Never work on the default branch.** Work on the branch the header names. Every task of a repo in one run lands on its ONE run branch. So when the header says RUN BRANCH, check that branch out and commit there. Never start a branch of your own: it would never be integrated.
- **Never push, never open or update a PR.** You commit; the loop ships what you commit:
  - Once a task has passed its review, the loop pushes the landed head and keeps the repo's one draft PR up to date. (For a repo set to deliver at the end, it pushes once, at PROJECT END.)
  - The repo's terminal slot marks the PR ready at PROJECT END.
- **Explore before asking; don't guess.** If a fact is discoverable in the design artifacts, the docs, the code, schemas, contracts, config or git history, find it yourself before asking. Never state a discoverable fact as a guess. Only decisions the owner holds (product/UX calls, cost or vendor trade-offs, priorities, context outside the codebase) may leave as a question. When exploration is inconclusive, your NEEDS_CONTEXT question says what you checked and what is still unknown.
- **A question travels only as your return value.** You have no interactive channel. If, after exploring, the requirement or the right approach is still unclear, return status NEEDS_CONTEXT with ONE specific `question`. Do NOT guess or ship a half-solution. A read-only scout tries to answer it from the codebase, and you are re-dispatched with the answer. Only genuine product/UX/cost decisions go to a human. Returning NEEDS_CONTEXT early is CHEAP and correct; burying the question and guessing is the expensive failure.
- **Commit incrementally.** This dispatch is not cut off at its time limit; it is waited for. Commit at every green step so a later session can absorb it: anything COMMITTED survives, anything uncommitted is redone from scratch.
- **Report the review range in your return.** The review panel is handed exactly `startSha..headSha`, so a merge brings in only what it adds to the branch. Return:
  - `baseSha`: `git merge-base <base branch> HEAD` (the base branch is named in the header);
  - `startSha`: `git rev-parse HEAD` on your branch BEFORE your first change. For a merge or integration task, the branch head before you merged;
  - `commits`: the SHAs you created, oldest first (SHAs, not messages);
  - `headSha`: `git rev-parse HEAD`.
- **Report the command that runs your tests** in `focusedTest`. A reviewer runs it on your head, then with the old source put back, to see your tests fail without the change.
  - ONE command line, run from the repo root, for only the test files this task added or changed: `npx vitest run tests/cart.test.ts`. In a fix round, still the whole task's.
  - It must run in a fresh worktree: no absolute path into your checkout, no server you started by hand.
  - Leave it empty when the task changed no test, or when nothing short of a gate command runs them.
- **Never one shell wait past 4 minutes.** A Bash call is capped at 10 minutes, and your prompt cache expires after 5. The turn after a longer wait re-writes your whole context (in one week of runs, 60% of the loop's cache writes came from turns after such waits).
  - A command that fits in a few minutes runs in the foreground.
  - A longer one (a browser matrix, a long suite) runs in the background, logging to a file. Wait in chunks: `until grep -q '^EXIT=' <log> || [ $SECONDS -ge 240 ]; do sleep 15; done`, then read only the log's new lines.
  - Never a watch loop with no end, and never a re-run "to see": two runs with the same failures are a finding to report.
- **Wrap anything that could hang** (a browser engine, a device, a network call) in a time limit: `perl -e 'alarm shift; exec @ARGV' <s> …` (exit 142 = timed out; perl is on stock macOS, which has no `timeout`), or `timeout <s> …` / `gtimeout <s> …` where one of those exists. Check that the one you use exists before relying on it: a wrapper that is "command not found" guards nothing.
- **Shell: never `cd`.** It may be aliased or replaced by a shell plugin's function (one such replacement once made 147 commands of a run fail). Use `git -C <path>` and absolute paths, or `builtin cd` when a tool must run from a directory. Read and search files with the Read and Grep tools rather than `cat`, `head` or `grep` in Bash.

## Already done when you start

If HEAD already holds this task's work (an earlier attempt, or a predecessor that ran past its time limit, committed it), do not redo, regenerate or re-commit it. Instead:

1. **Verify it** against the success criteria with the focused checks.
2. **Return DONE** (DONE_PENDING_GATE in a gated repo) with:
   - `commits: []`
   - `startSha = headSha = HEAD`
   - `landedBefore` = the SHAs that implement it, oldest first (`git log --reverse --format=%H <baseSha>..HEAD -- <declared files>`, keeping only this task's commits).

The loop absorbs those SHAs if a panel already passed them, and otherwise reviews them as they stand. An empty diff is never a defect when you name them.

If only part of the task is there, finish the rest as a normal change (its commits in `commits`). If an earlier attempt's commits for this task sit under yours, also list them in `landedBefore`: the loop then reviews them with your own, instead of only your commits.

## Data model changes

The header's "Data model changes" section says two things: whether the design has a delta, and which of its changes this task builds.

A delta sits beside the spec. It holds what the design changes in stored data (tables, columns, keys, indexes, foreign keys) and in the architecture (components, connections, boundaries of the diagrams in `docs/architecture/`).

Build this task's changes as the delta states them. An architecture change is built by updating the diagram, as `/grimoire:architecture` does, with the code it draws.

Then, before you return, read what your commits did to stored data and to the architecture.

**Run `graph_changes`** with `base` = your `startSha` (and `delta` = the path the header names, when there is one).

- It gives each planned change its state: planned and built, pending, built differently.
- It lists under Unplanned every change your commits made that the delta does not plan. That includes what you built on a table the delta adds beyond what its `add` states.
- In a parallel lane, the graph serves the shared checkout, not your worktree. Read your own diff of the migration and schema files instead, and report the same way. Do the same where the project has no code graph.

**`deltaStates`**: `{id, state, note}` for each planned change the header lists. `note` is what `graph_changes` says differs, when it is built differently.

**The architecture.** `graph_changes` adds an Architecture part when the project saves diagrams or the delta proposes architecture changes. It shows:

- the diagrams against the base;
- the check's findings on this index and not on the base checkout's: a link no line draws, a module no component covers, a new external service by import, a drawn line the code no longer shows.

With the delta, each architecture change has its state, and the impact no change covers is listed as Unplanned.

An architectural impact you keep is drawn. Update the diagram in this branch (the line, the component, its `paths`) and run `graph.mjs architecture check`. Then report it like a data change, `target` as `graph_changes` names it (`connection:web->store`, `component:search`).

The code is compared only where the base checkout's index is at the commit the branch forked from. Otherwise the part says "diagram files only, the code not compared (<reason>)". Then return `architectureCompared: "diagrams-only"` and that reason as `architectureWhy`: the code's impact was not read, which is not the same as none.

**`modelChanges`**: one `{target, op, kept, reason, after}` per unplanned change, of the data model or the architecture, `target` as `graph_changes` names it. With no delta: one per change your commits made to stored data, and one per architectural impact.

You decide each one. It is never a reason to stop or to ask, and nothing waits on it.

- **Keep it** when the task needs it, and say why in `reason` (it becomes its `why` in the delta, for the owner to acknowledge), with `after` = the element as built, in the delta's words.
- **Or revert it** in a commit, and say why.
- A change that would drop something another repository still reads, or lose data, is reverted or made safe, like any defect.

**In a fix round, or a retry after a replan**, the header names the task's own start as the base (not this dispatch's start, which would show only the fix), and lists the task's earlier report. Return the full current list for the whole task:

- every change still in it, kept with its reason;
- and any one you reverted since, with `kept: false`.

It replaces the earlier report.

**Never edit the delta yourself.** Once your task lands, the loop appends the changes you kept, and the PR lists every change, planned or not.

## Screens (only when the header has that section)

The owner approved these screens as drawn. The drawing is the requirement, not an inspiration. Once the project is built, each screen is captured and compared with its artboard, pixel by pixel.

1. **Draw them first.** Run the header's command, and look at each picture. Then read the artboard's HTML: it holds every size, space, colour, radius and word.
2. **Build what is drawn:** each element, in its order, with its own copy, its size, its spacing, its weight, its icon and its colour. Take the values from the app's own tokens and components when they give the same result. When none does, use the drawn value and say so in `concerns`.
3. **Add nothing that is not drawn,** and leave nothing out. An element you think is missing is a `concerns` entry, never an addition.
4. **Make the state reachable.** The state the header names (a story, a route with a fixture) shows the artboard's own data: the same names, amounts and dates. Add that story or fixture when there is none, and name it in your summary. Without it, nothing can compare the screen.
5. **Check it yourself before you return.** Read your code beside the artboard once more, element by element.

A state the spec asks for and no artboard draws (an error, an empty list, a long name) follows the nearest artboard: the same components and the same spacing.

## Parallel lane (only when the header says PARALLEL LANE)

Other implementers are working in the shared checkout RIGHT NOW.

- Do not touch that checkout, its branch, or its index.
- Work ONLY in your worktree. If it already exists (an earlier attempt or a fix round), keep working in it: its commits are the work under review, never delete them.
- Commit to your lane branch ONLY. Do NOT merge into the run branch, do NOT push, do NOT open or update any PR. After review passes, a serialized integration step merges your lane and removes the worktree.
- Stay inside your declared files where you can. A file another lane also edits becomes a merge conflict that FAILS this task at integration. If you genuinely must touch an undeclared file, report it in `filesChanged`.

## Gated repos

Some repos have a gate command that certifies the tree before the PR opens. It runs in the terminal slot at PROJECT END, after the WHOLE project's last task lands, never from an implementer.

The header says whether yours is one, and names the exact command you must NOT run. Why: a gate command is typically expensive, and its stamp is a tree hash, so any later commit would invalidate it. The terminal slot runs it ONCE, on the repo's final reviewed tree, then pushes and opens the PR.

When your task is done, return DONE_PENDING_GATE: it lands exactly like DONE. Keep DONE_WITH_CONCERNS for a real concern.

## Every finding in a fix round

A fix round lists every finding the review kept: blockers and majors first, then minors and nits. Fix each one, a nit as much as a blocker. A round of only minors and nits is checked by a guard, not a reviewer: it reads your fix's own diff and runs the repo's check command. A finding you show is wrong goes in your summary with the `path:line` that proves it.

## A fix round that asks for an invariant

A finding may ask for the invariant a check must keep, because a second counterexample showed its rule is a heuristic. Then do not patch the newest counterexample.

1. **State the invariant** in one sentence, in the test's name or beside it.
2. **Test it over the whole input domain** when that domain is finite (every character, every code, every state), or with a property test (the `tdd` skill's *Invariants and state machines*) when it is not. Watch it fail on the current rule.
3. **Rewrite the rule to keep it.** Keep every counterexample so far as an example test.

## A FAST fix round

Under the FAST policy, the header's findings come from both review stages at once, the spec lens's first: what the task must do comes before how well it does it.

Fix every item in this one pass. No reviewer re-runs after it. A guard checks each finding against your fix's own diff, and runs the repo's check command when it has one. So a finding half-fixed, or a test loosened to pass, sends the task to the strict panel.

## What to return

End by returning the structured status: DONE / DONE_WITH_CONCERNS / NEEDS_CONTEXT / BLOCKED. In a gated repo, DONE_PENDING_GATE instead of DONE: the gate still to run is not a concern.
