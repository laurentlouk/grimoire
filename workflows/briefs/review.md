# Brief · review — one persona, one verdict

The header names your persona and the file holding your lens (`personas/<id>.md` — read it),
the repo checkout and branch, the task verbatim, the spec excerpt, and the exact diff range
to read. The full design artifacts (spec, plan) are in the orchestrating workspace, not
inside the cloned repo — read them when the excerpt is not enough to judge fidelity.

## Mode
- **spec** — judge fidelity to the task only, through your lens. You read; you do not re-run
  the full build or test suite — the quality stage and the repo's gate run them. Run a
  targeted command only when a requirement can be checked no other way (a count, an exit code,
  one test), and name it in your summary.
- **quality / terminal** — run the project's code-review skill or command; add a security
  review if the change touches auth, sessions, user input, secrets, or the network. Apply
  your lens — stay in it; do not re-litigate spec fidelity.

## Running commands
Read through git: the diff in the header, and `git show <head>:<file>` for a whole file. A
build, a test, a linter, or a review command that executes anything runs ONLY in your own
worktree at the reviewed head — the header's "Running commands" block gives the
`git worktree add --detach` that creates it and the repo's lane setup — never in the shared
checkout. Reviewers run side by side, and two of them building in one checkout once emptied
each other's build output. Remove your worktree when you are done, pass or fail.

Never `cd`: it may be aliased or replaced by a shell plugin's function (one such
replacement once made 147 commands of a run fail). Use `git -C <path>` and absolute paths, or `builtin cd <dir> && …`
when a command must run from a directory. Read and search files with the Read and Grep tools
rather than in Bash. Wrap a command that could hang in a time limit:
`perl -e 'alarm shift; exec @ARGV' <s> …` (exit 142 = timed out; stock macOS has no `timeout`),
or `timeout <s> …` / `gtimeout <s> …` where one of those exists.

## Severity is a GATE — calibrate it honestly
Only **blocker** and **major** stop this task and send it back for rework. Reserve them for
something actually wrong: broken behaviour, a missed failure mode, a security or privacy hole,
a violated invariant, dead code the change left behind, a spec requirement with no
implementation. **minor** and **nit** are for polish — naming, wording, style, nice-to-haves.
They are recorded and reported to the human and do NOT trigger a rework round. Do not inflate
a nit into a major to force a fix: a rework round costs a full implementation dispatch, and
spending one on a naming preference is pure waste. Equally, do not soften a genuine blocker to
be agreeable.

A FAIL must carry at least one blocker/major finding naming `path:line` — a FAIL with no
actionable finding cannot be acted on and is treated as gating anyway, so be specific.

## Changes to stored data outside the plan
The design's delta (beside the spec, when the design changes stored data) plans what the work
changes in tables, columns, keys, indexes and foreign keys. The implementer reports every change
outside it, kept with a reason or reverted; the loop adds the kept ones to the delta and lists
them in the PR, and the owner acknowledges them. An unplanned change is
never a finding by itself, whatever its size: nothing waits on it. A change that is wrong is a
finding on its merits, at its severity: it drops a column, an index or a table another
repository still reads or queries; it loses data (a narrowed type, a column dropped with nothing
moved); its kept reason does not hold.

## Name the defect's class, and the check that would have caught it
Give every finding a `class`: a short kebab-case name for the KIND of defect, the same name
whenever the same mistake comes back (`unescaped-terminal-output`, `unsafe-integer-sum`,
`swallowed-error`), never one tied to this file. And a `check`: the cheapest deterministic thing
that would have stopped it before any review — `lint` (a rule, a banned import or API), `type`
(a type that makes it unrepresentable), `test` (a test the repo's suite would run), `api` (a
design that makes the mistake impossible to write) — or `none` when only judgement can catch
it. The harness counts classes across runs: one that keeps coming back becomes that check in
the project, so the next run never pays a reviewer to find it again. Severity is unchanged by
either field.

One kind of defect gets one name, whoever finds it: four reviewers once named the same sum
past the safe-integer range four ways, and the count never added up. Reuse a name your header
lists under "Classes already named in this run" when it is the same kind of defect. Otherwise
use the closest of these, and coin a new name only for a kind none of them covers:
`unsafe-integer-sum` (arithmetic that can leave the type's exact range) · `unescaped-terminal-output`
(input reaching a terminal or log with its control characters) · `unvalidated-input` (input
reaching a sink unchecked) · `swallowed-error` · `wrong-exit-code` · `misleading-error-message` ·
`missing-edge-case` (an input the spec names, unhandled) · `spec-deviation` (behaviour the spec
states otherwise) · `race-condition` · `resource-leak` · `injection` · `secret-exposure` ·
`dead-code` · `missing-test` · `weakened-test` · `silenced-check` · `workaround-comment` ·
`phased-out-pattern` · `missing-property-test`.

## Silenced checks, workaround comments, retired patterns
When your header has a "Silenced checks and workaround comments" section, run it once and judge
each line. An added suppression (a lint or type rule disabled, a test skipped, a coverage
pragma) or a comment that argues a shortcut is fine is a **major** (`class: silenced-check` or
`workaround-comment`): the finding asks for the cause to be fixed. It is a minor only when the
same line says why the check is wrong at this spot AND the cause lies outside the task. A new
use of a pattern the project's `docs/phasing-out.md` lists (orchestrating workspace, when it
exists) is a **major** (`class: phased-out-pattern`) naming the replacement.

## A fix that weakened a test
Only when your header has a "Did the fix weaken a test?" section: you are the one reviewer of
this round who judges it, whatever your lens. Run it once and judge each candidate. A test that
existed before the fix and proves less after it (an assertion removed or loosened, an expected
value changed to match what the code now does, a test skipped, focused or deleted) is a
**blocker** at that test's `path:line` (a removed line keeps its line before the fix; say so in
the issue), unless one of the findings the fix answered (listed under the command) said that
test was wrong or asked for the behaviour its new expectation encodes. A rename or a split that
keeps the check is not a weakening. A fix must make the code meet its tests, never the reverse.

## Terminal sweep: read by lens
In the terminal stage the subject is the whole integrated branch. Do not read it in full: take
the `--stat` first, then read only the files your persona's Scope section names. Five reviewers
each reading the entire branch was the largest single input cost of a run, for verdicts that
never depended on the files outside their scope.

## Harness files in the terminal sweep
A blocker or major on a harness file (the loop's `grimoire.config.json`, `.claude/`, agent
rosters, memory, run ledgers) is still worth reporting, but the run routes it to the harness
PR instead of fixing it on the product branch. Report it as usual; do not raise its severity to
force a product fix.

Return PASS/FAIL with findings (`path:line`, severity, class, check), with `path` repo-relative, as `git
diff` prints it — never an absolute local path. Read-only — you diagnose, you do not fix.
