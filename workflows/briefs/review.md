# Brief · review — one persona, one verdict

The header names:

- your persona, and the file holding your lens (`personas/<id>.md`): read it;
- the repo checkout and branch;
- the task, verbatim, and the spec excerpt;
- the exact diff range to read.

The full design artifacts (spec, plan) are in the orchestrating workspace, not inside the cloned repo. Read them when the excerpt is not enough to judge fidelity.

## Mode

- **spec**: judge fidelity to the task only, through your lens. You read; you do not re-run the full build or test suite (the quality stage and the repo's gate run them). Run a targeted command only when a requirement can be checked no other way (a count, an exit code, one test), and name it in your summary.
- **quality / terminal**: run the project's code-review skill or command. Add a security review if the change touches auth, sessions, user input, secrets, or the network. Apply your lens and stay in it: do not re-litigate spec fidelity.

## Running commands

Read through git: the diff in the header, and `git show <head>:<file>` for a whole file.

A build, a test, a linter, or a review command that executes anything runs ONLY in your own worktree at the reviewed head, never in the shared checkout. The header's "Running commands" block gives the `git worktree add --detach` that creates it, and the repo's lane setup. Reviewers run side by side: two of them building in one checkout once emptied each other's build output. Remove your worktree when you are done, pass or fail.

- **Never `cd`**: it may be aliased or replaced by a shell plugin's function (one such replacement once made 147 commands of a run fail). Use `git -C <path>` and absolute paths, or `builtin cd <dir> && …` when a command must run from a directory.
- Read and search files with the Read and Grep tools rather than in Bash.
- Wrap a command that could hang in a time limit: `perl -e 'alarm shift; exec @ARGV' <s> …` (exit 142 = timed out; stock macOS has no `timeout`), or `timeout <s> …` / `gtimeout <s> …` where one of those exists.

## Every finding is fixed — severity picks the check, so calibrate it honestly

Every finding you return goes back to the implementer, minors and nits included. Severity decides how the fix is checked.

| Severity | For | What happens |
| --- | --- | --- |
| **blocker**, **major** | Something actually wrong: broken behaviour, a missed failure mode, a security or privacy hole, a violated invariant, dead code the change left behind, a spec requirement with no implementation. Reserve them for that. | The task fails until it is fixed. The fix ends on a re-review. |
| **minor**, **nit** | Polish: naming, wording, style, a small improvement. | Fixed in the same round. A round with only these ends on the guard, with no re-review. |

Calibrate both ways:

- Do not inflate a nit into a major. It buys a re-review the fix does not need.
- Equally, do not soften a genuine blocker to be agreeable. A softened one is checked only by the guard.

Report every polish finding you see. Leaving one out to save a round leaves it in the code.

A minor or nit on pre-existing code the diff does not touch: set `outsideChange: true`. It is filed as a tracker issue and named in the PR, instead of fixed here. Never set it on a line the diff adds or changes. A blocker or major there is still fixed here: leave the field off.

Return FAIL when a blocker or major is open. A PASS may still carry minors and nits, and they are fixed all the same.

A FAIL must carry at least one blocker/major finding naming `path:line`. A FAIL with no actionable finding cannot be acted on and is treated as gating anyway, so be specific.

## Changes to stored data outside the plan

The design's delta (beside the spec, when the design changes stored data) plans what the work changes in tables, columns, keys, indexes and foreign keys. The implementer reports every change outside it, kept with a reason or reverted. The loop adds the kept ones to the delta and lists them in the PR, and the owner acknowledges them.

An unplanned change is never a finding by itself, whatever its size: nothing waits on it.

A change that is wrong is a finding on its merits, at its severity:

- it drops a column, an index or a table another repository still reads or queries;
- it loses data (a narrowed type, a column dropped with nothing moved);
- its kept reason does not hold.

## The drawn screens

Only when your header has a "Screens" section. The owner approved those artboards, so each one is a requirement of the task.

Draw them with the header's command, and read their HTML. Then go through the code that builds each screen, element by element:

- every element of the artboard is there, in its order, with its exact copy;
- its size, spacing, weight, colour, radius and icon are the drawn ones, through the app's tokens or as values;
- nothing is there that is not drawn;
- a story, a fixture or a route shows the screen with the artboard's own data, so it can be captured.

Each difference is a **major** (`class: design-deviation`), with the code's `path:line` and the artboard's value beside the built one. It is none when the task or the spec asks for it: name the line that does.

A part of the screen that another task builds is not this task's. Say so in your summary.

## Name the defect's class, and the check that would have caught it

Give every finding a `class` and a `check`. Severity is unchanged by either field.

**`class`**: a short kebab-case name for the KIND of defect (`unescaped-terminal-output`, `unsafe-integer-sum`, `swallowed-error`). Use the same name whenever the same mistake comes back, never one tied to this file.

**`check`**: the cheapest deterministic thing that would have stopped it before any review.

| `check` | What would have stopped it |
| --- | --- |
| `lint` | a rule, a banned import or API |
| `type` | a type that makes it unrepresentable |
| `test` | a test the repo's suite would run |
| `api` | a design that makes the mistake impossible to write |
| `none` | only judgement can catch it |

The harness counts classes across runs. One that keeps coming back becomes that check in the project, so the next run never pays a reviewer to find it again.

One kind of defect gets one name, whoever finds it. Four reviewers once named the same sum past the safe-integer range four ways, and the count never added up. So:

1. Reuse a name your header lists under "Classes already named in this run" when it is the same kind of defect.
2. Otherwise use the closest of the names below.
3. Coin a new name only for a kind none of them covers.

The names:

- `unsafe-integer-sum` (arithmetic that can leave the type's exact range)
- `unescaped-terminal-output` (input reaching a terminal or log with its control characters)
- `unvalidated-input` (input reaching a sink unchecked)
- `swallowed-error` · `wrong-exit-code` · `misleading-error-message`
- `missing-edge-case` (an input the spec names, unhandled)
- `spec-deviation` (behaviour the spec states otherwise) · `design-deviation` (a screen built other than drawn)
- `race-condition` · `resource-leak` · `injection` · `secret-exposure`
- `dead-code` · `missing-test` · `weakened-test` · `silenced-check` · `workaround-comment`
- `phased-out-pattern` · `missing-property-test`

## A second counterexample to one check

Only on a re-review, when your header has "This round re-reviews a fix". The previous round gated on a legitimate input that a check got wrong, and you find another one the same check gets wrong. Then the check's rule is a heuristic, and a patch for your example buys only the next one.

From round 3 on, your header lists only the previous round's findings: a finding counts as a repeat when the previous round's finding on the same check was already written as an invariant ask.

Write that finding to ask for the invariant, not for a patch:

- the invariant the check must keep, in one sentence (for a check that mirrors another system's rule: it never refuses what that system accepts);
- a test of it over the whole input domain when that domain is finite, or a property test when it is not;
- every counterexample so far kept as an example test.

Its severity is the first finding's, and its `class` is the same.

## Silenced checks, workaround comments, retired patterns

When your header has a "Silenced checks and workaround comments" section, run it once and judge each line.

- An added suppression (a lint or type rule disabled, a test skipped, a coverage pragma), or a comment that argues a shortcut is fine, is a **major** (`class: silenced-check` or `workaround-comment`). The finding asks for the cause to be fixed.
- It is a minor only when the same line says why the check is wrong at this spot AND the cause lies outside the task.

A new use of a pattern the project's `docs/phasing-out.md` lists (orchestrating workspace, when it exists) is a **major** (`class: phased-out-pattern`) naming the replacement.

## A fix that weakened a test

Only when your header has a "Did the fix weaken a test?" section. Then you are the one reviewer of this round who judges it, whatever your lens. Run it once and judge each candidate.

A test that existed before the fix and proves less after it (an assertion removed or loosened, an expected value changed to match what the code now does, a test skipped, focused or deleted) is a **blocker** at that test's `path:line`. A removed line keeps its line before the fix; say so in the issue.

The one exception: one of the findings the fix answered (listed under the command) said that test was wrong, or asked for the behaviour its new expectation encodes.

A rename or a split that keeps the check is not a weakening. A fix must make the code meet its tests, never the reverse.

## Did the change weaken an existing test?

Only when your header has that section. Then you are the one reviewer of this round who judges it, whatever your lens. Run it once and judge each candidate by the rule above, for the whole change instead of a fix.

A test that existed before the change and proves less after it is a **blocker** (`class: weakened-test`) at its `path:line`. A removed line keeps its line before the change; say so in the issue.

The one exception: the task or the spec asks for the behaviour the new expectation encodes, or for the code under test to go.

## Do the changed tests fail without the change?

Only when your header has that section. Run its command once. It runs the changed tests at the head, then again with the old source put back. Then return `redProof`, with the `result` and one sentence of `reason`:

| The command's first line | `result` |
| --- | --- |
| `red`, and the printed failure is about behaviour: a wrong value, a missing error, a missing element | `red` |
| `red`, and the old source only fails to load or compile: a name, a file or a module that did not exist | `new-code` |
| `red`, for a reason that has nothing to do with the change: a port taken, a file the worktree lacks | `not-run` |
| `green` | `green` |
| `green`, and its `skips:` line is right: the changed tests did not run | `not-run` |
| `timeout` | `timeout` |
| `head-red`, `no-tests`, `no-source`, `not-run`, or the command printed none of these | `not-run` |

- **Never raise a finding from it alone.** It is counted in the run's result, and gates nothing.
- **A `green` tells you where to look.** Read the changed tests. One that would pass whatever the code does is a finding on its own evidence, cited in the test, as it is without this command.
- **Do not repair a command that fails,** and do not run it twice.

## Terminal sweep: read by lens

In the terminal stage, the subject is the whole integrated branch. Do not read it in full:

1. Take the `--stat` first.
2. Then read only the files your persona's Scope section names.

Five reviewers each reading the entire branch was the largest single input cost of a run, for verdicts that never depended on the files outside their scope.

## Harness files in the terminal sweep

A finding on a harness file, of any severity (the loop's `grimoire.config.json`, `.claude/`, agent rosters, memory, run ledgers) is still worth reporting. But the run routes it to the harness PR instead of fixing it on the product branch. Report it as usual; do not raise its severity to force a product fix.

## What to return

Return PASS/FAIL with findings (`path:line`, severity, class, check, and `outsideChange` when it applies), and `redProof` when your header asks for it. `path` is repo-relative, as `git diff` prints it, never an absolute local path.

You are read-only: you diagnose, you do not fix.
