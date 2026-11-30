# The build loop against one agent: measured, fixed, measured again

Research input behind grimoire 0.48.0. It records what live runs of `orchestrate-loop` showed and what changed because of it.

**Run on 2026-11-30**, starting from grimoire 0.47.0. The project was a throwaway one, `tallyx`: a CSV expense-summary CLI with no dependencies. Its spec, plan and three GitHub issues lived on a private sandbox repo: two independent libraries, then a CLI blocked by both. One agent with one review built it once; the loop built it five times, fixing what each run exposed before the next. Every tree was scored on a **hidden acceptance suite of 52 cases**. The suite was written from the spec before any run, checked 52/52 against a reference implementation, and seen by no run. The kit to repeat it is in `2026-11-30-loop-vs-solo/`.

---

## TL;DR

1. **Every tree scored 52/52, solo and loop alike.** The review panel gated once in 35 stages over five runs. That one was real: in run #5 two valid amounts summing past `Number.MAX_SAFE_INTEGER` crashed the CLI. The hidden suite does not test it, earlier panels had rated it a nit, and it was fixed in one round. On a small, fully specified project, the loop's cost does not buy correctness the spec can state, though it can buy robustness the spec left out.
2. **The loop as shipped could not run, and was not learning.** The engine was over the Workflow tool's script cap; the run ledger had been committed once in 13 real runs, so crystallize almost never ran. Five P0 defects followed once it did run (§2). All are fixed, with tests.
3. **Over five iterations the loop went from 12.3 min and 4.31M effective tokens (broken) to 9.1 min and 3.81M (working).** It now builds the two parallel tasks in parallel on sonnet, writes its ledger, and learns only when the run gave it something to learn from. Solo remains 2 agents, 3.5 min and 0.38M.
4. **The biggest cost was not the review: it was agents doing more than asked.** These included an opus implementer's twelve-minute timing, property and mutation campaigns for a CSV reader (and a mutation run left burning a CPU core for three hours), an opus crystallize on a clean run (35% of a run), and mechanical dispatches carrying the session's whole tool and skill surface.
5. **One machine problem caused six kinds of damage.** `~/.zshrc` aliases `cd` to zoxide's `z` unconditionally, while zoxide's init is interactive-only, so every agent's `cd` fails. That led to a wrong DAG, a precheck that judged nothing, a journal writer read as missing, a PR body written into another checkout, a solo agent's branch in the wrong repository, and an index reading another repository's plan. A new built-in check, `shell:cd`, refuses the run until the alias is guarded.
6. **What remains fragile is agents retyping base64.** Journal chunks, `run.json`, a PR body and a ledger were each mis-copied at least once, in about 1 dispatch in 10. Checksums catch every one, nothing corrupt is written, and the loop resends. Payloads are now smaller and rarer. Removing the retyping is the next design step (§5).

---

## 1. The runs

| | Solo | Loop #1 | #2 | #3b | #4 | #5 |
| --- | --- | --- | --- | --- | --- | --- |
| Engine | — | 0.47.0, comments stripped | + P0 fixes | + performance pass | + scoped tests, signal-gated crystallize, run.json on change | + compact ledger with retry, gate rule |
| Agents | 2 | 45 | 49 | 40 | 41 | 45 |
| Wall clock | 3.5 min | 12.3 min | 23.1 min | 38.5 min¹ | **9.1 min** | 23.9 min³ |
| Effective tokens | 0.38M | 4.31M | 6.08M | 5.73M² | **3.81M** | 6.04M³ |
| Hidden suite | 52/52 | 52/52 | 52/52 | 52/52 | 52/52 | 52/52 |
| Own tests | 38 | 51 | 57 | 62 | 40 | 43 |
| Implementers | sonnet | sonnet ×3 | opus + sonnet ×2 | sonnet ×3 | sonnet ×3 | sonnet ×3 |
| Replans | — | 1 (id bug) | 0 | 0 | 0 | 0 (1 fix round) |
| Ledger / crystallize | — | failed / skipped | failed / skipped | written / ran | lost (mis-copy) / — | written first try / ran (a fix round) |

¹ 15 min of it was Claude Code's auto-mode classifier giving no verdict on the environment-check script, right after a network outage (§4). The build itself, from hydration to the terminal review, took 4 min.
² Crystallize took 2.02M of it (35%), for one memory fact on a run with nothing to learn from. It is now gated (§3).
³ The build took 6 min and crystallize 13.8 min (2.07M). Crystallize ran because the run had something to learn from: the panel's first gating finding, a real crash, fixed in one round. Without it the run was 10.1 min and 3.98M, fix round included.

Run #3 (first attempt) died in a network outage: DNS failures, so agents could not spawn. The circuit breaker drained it, and it was resumed by state as #3b.

### Where a run's cost goes (run #4, 3.81M effective)

| Purpose | Dispatches | Share |
| --- | ---: | ---: |
| Decision journal | 10 | 25% |
| Startup + planning (index, hydrate, preflight, memory) | 5 | 16% |
| Build (implementers) | 3 | 15% |
| Review (precheck, spec, quality, terminal) | 11 | 12% |
| Ship (push + draft PR) | 3 | 10% |
| Gate + seal | 2 | 7% |
| Integrate (lanes) | 2 | 5% |
| Tracker status | 2 | 5% |
| Ledger | 1 | 5% |

Most of this is a fixed cost per dispatch. A workflow subagent caches the session's whole tool and skill surface before its first step: about 40k tokens, about 90k for a ship. The `scribe` agent (§3) is built to cut that for the six mechanical kinds. It cannot be measured live until the plugin is updated: this session's installed 0.47.0 does not have it, so every run here used the logged fallback.

---

## 2. Defects found and fixed (0.48.0)

| # | Defect | How it showed | Fix |
| --- | --- | --- | --- |
| D1 | The engine (595 KB) is over the Workflow tool's 524,288-byte cap, by path and inline | every launch since 0.23.0 refused; the last real run was on 0.12.1 | `workflows/dist/orchestrate-loop.js` built by `npm run engine:build`: tree-sitter strips the comments and proves the token stream unchanged (~418 KB). The drift check catches a stale or oversized build without a parser. A test drives the build through a whole run. The orchestrate skill launches it |
| D2 | Command lines agents run as given used relative repo paths | a precheck's git commands ran in another repository | absolute paths under `root` (`repoAt`, `repoGit`) in every agent-facing builder |
| D3 | A precheck that could not run returned PASS | 72 s on the critical path, nothing judged | `UNRUNNABLE`: logged, journaled and counted as skipped, never as passed |
| D4 | Hydration matched ids exactly | `2` for `#2` gave `HYDRATION_MISSING`, then an opus replan before any code | a canonical key (`#` dropped, case folded) at hydration, prefetch and replan, blockers included |
| D5 | Ledger and crystallize ran under runtime worktree isolation | the guard refused the engine's own script; 1 ledger in 13 runs | the ledger is one verbatim script with its own worktree (paths Claude Code's safety check can resolve, a failing exit, stacking on an existing branch, compact JSON, one retry), and its answer is accepted only as a plain ref and path; crystallize keeps the runtime's isolation unless `crystallizeIsolation: false` |
| D6 | The index read blockers from an unlabelled stream | `#2 #3 #4 2 3` read as #3 blocked by #2 | one labelled line per issue, the empty ones included |
| D7 | Hydration's reading of blockers was ignored | a false edge serialized two parallel tasks | hydration may add a blocker the index missed, never remove one (a review showed that dropping one fails open); the false edge is kept out at the source by D6 |
| D8 | A lost `run.json` write | first read as a byte-count bug | it was a mis-copy: the haiku writer re-encoded `headSha` as `sha` inside the base64. The checksum worked. Fix: send run.json only when the state moved (§3) |
| D9 | An agent's own `cd …&&` glued onto a verbatim script | `cd` failed, the `&&` skipped `R=<root>`, and the journal writer read as missing for the rest of the run | every root-changing script opens with a bare `:` line |
| D10 | A broken `cd` in agents' shells | six kinds of damage (TL;DR 5) | built-in `shell:cd` check: refuses at start and names the fix |

## 3. What no longer runs, or runs smaller

- **Crystallize when the run had nothing to learn from** (`crystallize: 'signal'`, the default). A run with no replan, fix, escalation, question, finding, late writer or halt writes its ledger and leaves crystallize for when the PR's review threads settle, the skill's own trigger. `'always'` restores it.
- **Over-scoped tests.** The hostile-shape timing and planted-secret tests are for input from outside the users' trust boundary. The selector no longer sends new code to opus because it has no tests yet. Implementers leave nothing running. Own tests went from 57–62 to 40, still 52/52 hidden.
- **Four of six preflight probes.** The resolve rung's scouts share the reviewer's namespace.
- **A prefetch dispatch per cycle.** The next issues ride along in the cycle's own hydration (`hydrateRideAlong`).
- **Tracker moves a tracker cannot show.** They are asked for once and then dropped (`trackerStatus.unsupported`): GitHub Issues has no "in progress".
- **run.json in every journal flush.** It is sent only when the run's state moved.
- **The ledger as 6 kB of pretty JSON.** It is now compact JSON, sent once more if the writer returns nothing.
- **`scribe`** (`tools: Read, Bash`, haiku) runs journal, ship, seal, SYNC, environment-check and ledger scripts once the preflight has seen it answer.
- **`upstreamIssues: false`** keeps a sandbox or test run from filing issues on the plugin's repository.

## 4. What the machine and the runtime did

- **`cd` aliased away.** `~/.zshrc` line 89, `alias cd="z"`, sits outside the `[[ -o interactive ]]` guard that zoxide's init has. The fix is one line: move the alias inside the guard, or use `zoxide init zsh --cmd cd` there.
- **Auto-mode classifier stalls.** Long verbatim scripts waited up to 13.5 min for a verdict right after a network outage, and parallel Bash calls got "no verdict" and were retried.
- **A network outage.** Agents could not spawn ("classifier unavailable", `ENOTFOUND`). The loop's circuit breaker drained the run, and the resume by state rebuilt it cleanly.
- **1Password's SSH signing agent locked once mid-session.** Signed commits in tests failed until it was unlocked; the `commit:<repo>` check exists for this.

## 5. Still open

- **Retyped base64.** About 1 in 10 payload-carrying dispatches mis-copies. Checksums make it safe; resends make it slow. Next steps, in order: measure the scribe (a narrower agent copies better?), then compress payloads before base64, then question whether the journal needs an agent per flush at all.
- **The review panel on small, well-specified work.** 34 of 35 stages passed first round here, and 90–100% across the private project's runs. A spec-bound panel also rated as a "nit" an overflow a security review flagged as a crash. That argues for a security lens on CLIs that print file content, rather than more spec lenses.
- **`scribe` savings** wait on a plugin update and a new session.
- **Crystallize synced the spec to the code.** In run #5 it rewrote the design spec's exit codes to include the 65 a fix introduced. That follows "docs follow code", but a spec is a design artifact. Whether crystallize may edit `docs/specs/` is a decision for the skill's owner.
- **Fixes can be shallower than their finding.** Run #5's overflow fix checks only the final totals, so a running sum that overflows and comes back is still wrong (a security review said so). A guard that verifies a fix against its finding would catch that.

## Probes

- Kit (seed, issues, hidden suite, reference implementation, tools): `2026-11-30-loop-vs-solo/`. Hidden suite: `TALLYX_DIR=<tree> node --test hidden.test.mjs`.
- Cost: `scripts/economy/runs.mjs` and `transcript.mjs`/`pricing.mjs` over each workflow's agent transcripts, in effective tokens.
- Engine strip and proof: `scripts/build-engine.mjs`.
