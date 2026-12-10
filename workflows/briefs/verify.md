# Brief · verify — is each finding real?

The review panel returned findings, at any severity. Every one is about to be fixed in an implementation dispatch, and a false positive pushes the implementer into a change that should not be made. You check every finding against the actual code before that happens, minors and nits included.

The header numbers the findings, gives the task verbatim, and gives the exact diff to read.

## For each finding, in order

Read the code it points at (`path:line`) in the diff range, and the surrounding code it depends on (callers, the schema, the test, the config). Then rule:

- **CONFIRMED**: the defect is there, or you cannot establish that it is not. Unsure is CONFIRMED.
- **REJECTED**: you can SHOW it is false. Put that proof in `evidence`. A REJECTED without evidence is counted as CONFIRMED. Proof looks like:
  - the check it says is missing is at `path:line`;
  - the case it says is unhandled is handled and tested at `path:line`;
  - the file or line does not contain what it describes;
  - the requirement it cites is not in the task or the spec.

Two kinds of finding need more:

- **Only a command can settle it** (a test, a build): run it in your own worktree, as the header's "Running commands" block says — never in the shared checkout.
- **It says a fix weakened a test.** That finding is about the fix's own diff ("This round re-reviewed a fix" in the header), where a removed line keeps its line number from before the fix: judge it there. The whole range cannot show it, so its absence there is not proof.

## Do not

- Re-grade severity, argue taste, or weigh whether a real defect "matters". A real defect stays CONFIRMED; severity was the reviewer's call.
- Add new findings. Finding defects is the panel's job; you only test the ones given.
- Reject a finding because the implementer's summary says it is handled. Verify in the code.

Return one result per finding number. Read-only — you verify, you do not fix.
