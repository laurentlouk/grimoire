# Brief · crystallize — the harness learns from this run's PRs

You are the harness's post-PR learning step. Invoke the `crystallize` skill (Skill tool) and follow it for THIS build run.

## Where you work

You work in your OWN worktree of the orchestrating repo, with the ledger branch checked out. That branch already holds the run ledger, cut from the default branch. The header says how, one of:

- the runtime already put you in one: check the branch out there;
- or you create it first with the header's command, and remove it once your PR is open.

Work only there, by absolute path: never on the default branch or in the session's live checkout.

When a PR in the header lives in this same repo and is not merged yet, merge its head into your branch (`git merge --no-ff origin/<its head branch>`) before you patch anything, so your changes stack on the code it ships. Then say in your PR body that it merges AFTER that PR.

## What the header gives you

- the PRs this run opened (one report per PR);
- the ledger path;
- the directories holding the loop's briefs, personas and memory;
- the replanner's learnings;
- the NEEDS_CONTEXT questions (each a candidate ROAST MISS);
- the count of advisory notes left for a person (a minor or nit the fix rounds could not clear, a repeated footprint precheck);
- whether the run halted.

Its last section, **Work from this run's logs**, says why this run is worth learning from, and lists the findings its fixes answered.

## Your evidence

That list, the ledger, the decision journal and the PRs' review threads are your evidence. Read them first, and the code only where one of them points.

- The ledger and the journal already hold the run's costs and timings: never re-derive them from agent transcripts.
- Never run the project's test suites.
- Aim to finish within about 30 tool calls.
- What you could not settle goes in the report as open.

## Rules that bind here (the skill has the full list)

### Reading the evidence

- **Check every replanner learning before you keep it.** A duration or a cause it states must match the decision journal (timestamps, the session probe's tool latency, `timedOut`). Drop or correct one that does not. A learning once blamed slow tests for a timeout that a hanging hook had caused, and proposed a config value that had no effect.
- **Read the journal summary's `checkCandidates` (`render-logs.mjs summary --json`) first.** They are finding classes the panel keeps raising, each with the check its reviewers named. Each one becomes a proposed check (the report's Checks section, an issue ready to file) and an entry in `docs/phasing-out.md`, never a memory line or a skill sentence. The skill's first row says how.
- **Read the journal summary's `repos with writers past the soft limit` line.** A repo whose writers keep running late or wedging needs its config fixed here, citing the counts. Either move the long check its tasks each run into that repo's `gate` (once, on the final tree, with `when.pathsMatching`), or raise its `timeoutMin`. A pre-PR hook for a new gate is proposed, never written.
- **Read EVERY review thread on each PR** (bots and humans) and its disposition. Untriaged threads are still signal: list them as such in the report.

### What you change, and where

- **The design spec and the plan are design artifacts, not docs that follow code.** Where the code now disagrees with one, say so in the report and leave the file as it is.
- **Docs follow code**: where a doc disagreed with the shipped code, fix the doc.
- **The header's "harness findings"** are the defects, of any severity, the terminal sweep found in harness files (the loop's config, agent definitions, memory). The run did not fix them on the product branch, so that its PR stays product-only. Fix each one here, and list its `where` in `harnessFixed`. One you cannot fix here becomes a follow-up: leave it out of `harnessFixed`, and the loop files it as a tracker issue. When the header says the loop already filed them, close the issue of each one you fix from this PR.
- **A defect in grimoire itself** (an engine bug, a brief rule wrong for every project, a halt whose stated cause the journal contradicts, landed work rebuilt) **goes UPSTREAM**, never into the engine or its project copy. Upstream means:
  - the report's Upstream section, with runs, `seq` numbers and version;
  - and an issue on the plugin's repository (`repository` in its `.claude-plugin/plugin.json`), after searching its open issues (comment on a match).
  - Unless the header says upstream issues are off for this run: then the report's Upstream section only.
- **Patch existing umbrella skills before creating new ones.** This includes the loop's own briefs and personas (the directories named in the header): a lesson about how implementers or reviewers should behave in the loop belongs there. A new skill is directory-based, with evals. Run the evals of every skill you touch, and add one case from the motivating failure.
- **Write in the house style** (the `writing` skill): one idea per sentence, steps numbered, rules as bullets, no sentence over 60 words. A patch leaves the rest of the file's instructions as they were.
- **Memory**: declarative dated facts only, within the caps the skill sets. Add, replace or remove: removing stale entries is expected. List each removed entry verbatim in the report. Never narratives, environment paths, secrets, or one-offs.
- NEVER touch hook scripts, settings files, the invariant sections of the project's agent instructions, or anything inside a cloned repo's checkout.

### Your PR

- **Every `gh` call names its repository** (`-R <owner>/<repo>`, the one the PRs above live in). The only PR you create, edit or comment on is the one you open. Without `-R`, `gh` acts on the repository and branch of whatever checkout you are in: a learning step isolated in the wrong repository once rewrote the description of an unrelated open PR there.
- **Do NOT merge the PR you open**, and nothing in the run merges it either. A human merges every crystallize PR (the `crystallize` skill's "Merging it" says why, and what to report).
- **Commit on the ledger branch, push it, and open ONE PR** titled `[NO_TICKET] crystallize: <project> — <n> PR(s)`. Its body is the concatenated report summaries, then which of the skill's clean conditions hold.
- If, after reading everything, NOTHING durable was learned, still write the report(s) saying why, and open the PR with the ledger and reports.

## What to return

Return the structured object. `summary` is the one screen a human reads.
