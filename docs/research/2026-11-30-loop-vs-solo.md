# The build loop against one agent: measured, fixed, measured again

Research input behind grimoire 0.48.0 to 0.53.0. It records what live runs of `orchestrate-loop` showed and what changed because of it.

**Run on 2026-11-30**, starting from grimoire 0.47.0. The project was a throwaway one, `tallyx`: a CSV expense-summary CLI with no dependencies. Its spec, plan and three GitHub issues lived on a private sandbox repo: two independent libraries, then a CLI blocked by both. One agent with one review built it once; the loop built it five times, fixing what each run exposed before the next. Every tree was scored on a **hidden acceptance suite of 52 cases**. The suite was written from the spec before any run, checked 52/52 against a reference implementation, and seen by no run. The kit to repeat it is in `2026-11-30-loop-vs-solo/`.

---

## TL;DR

1. **Every tree scored 52/52, solo and loop alike.** The review panel gated once in 35 stages over five runs. That one was real: in run #5 two valid amounts summing past `Number.MAX_SAFE_INTEGER` crashed the CLI. The hidden suite does not test it, earlier panels had rated it a nit, and it was fixed in one round. On a small, fully specified project, the loop's cost does not buy correctness the spec can state, though it can buy robustness the spec left out.
2. **The loop as shipped could not run, and was not learning.** The engine was over the Workflow tool's script cap; the run ledger had been committed once in 13 real runs, so crystallize almost never ran. Five P0 defects followed once it did run (§2). All are fixed, with tests.
3. **Over five iterations the loop went from 12.3 min and 4.31M effective tokens (broken) to 9.1 min and 3.81M (working).** It now builds the two parallel tasks in parallel on sonnet, writes its ledger, and learns only when the run gave it something to learn from. Solo remains 2 agents, 3.5 min and 0.38M.
4. **The biggest cost was not the review: it was agents doing more than asked.** These included an opus implementer's twelve-minute timing, property and mutation campaigns for a CSV reader (and a mutation run left burning a CPU core for three hours), an opus crystallize on a clean run (35% of a run), and mechanical dispatches carrying the session's whole tool and skill surface.
5. **One machine problem caused six kinds of damage.** `~/.zshrc` aliases `cd` to zoxide's `z` unconditionally, while zoxide's init is interactive-only, so every agent's `cd` fails. That led to a wrong DAG, a precheck that judged nothing, a journal writer read as missing, a PR body written into another checkout, a solo agent's branch in the wrong repository, and an index reading another repository's plan. A new built-in check, `shell:cd`, refuses the run until the alias is guarded.
6. **Agents no longer retype their scripts** (round two, §6). Mis-copied base64 had lost a write in about 1 dispatch in 10. Each mechanical step now takes its whole script from the agent's saved transcript and checks it, so journal output fell from 246k to 59k tokens and no write was lost in runs #7 and #8.
7. **Round two (§6): 8.4–9.8 min and 3.36–3.46M tokens with up to two real fix rounds, learning moved after the run (58 s instead of 13.8 min).** The largest cost left is the start-up of agents that inherit the whole session: the narrow agents that address it ship in 0.49.0 and wait on a session that loads them.
8. **Round three (§7): the narrow agents, live, then what they still paid.** With 0.49.0's agents loaded, run #9 cost 2.06M in 6.5 min, against 3.36M in 9.0 min for run #8. The start-up reads moved to the planner, and mechanical steps lost their first-turn brief Read. Runs #10 and #11 then cost 1.90M each, with a fix round apiece (about 1.73M without it). Dropping the brief exposed a scribe mapping its output onto fields wrongly, 6 receipts in 13. Mechanical steps now reply with their printed lines and the engine reads them: 13 of 13 right on run #11.
9. **Round four (§8): the start-up halved, and the best run so far.** The index stopped retyping its two scripts, the harness context became one command, and the first cycle is hydrated beside the index. Launch to first implementer went from 99 s (run #11) to 42–48 s. Run #14 built the project in 5.7 min for 1.52M effective tokens with no fix round, against 1.73M for run #11 without its own. Run #13 halted on the environment: Claude Code refused an agent's edit in another git worktree. The loop now probes for that at start.
10. **Round five (§9): corrections become checks, and the app is run.** An agent exploring run #14's build like a user (89k tokens) reproduced a crash the hidden suite and three panels had missed: a total past 2^53 cents. On run #15 the new runtime verifier caught the same crash before the PR, for about 3% of the run. Reviewers now name each finding's class and the check that would have caught it. With one name per kind of defect, runs #15 and #16 surface exactly the two defects the panel kept rating differently, and the learning step turned them into proposed tests instead of prose. Architecture rules catch a forbidden import in under a second with no model call. On grimoire's own history, 0 of 94 merged PRs were reverted and 15 (16%) were fixed forward. Without their fix rounds, runs #15 and #16 cost about what run #14 did (1.54M and 1.57M against 1.52M).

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

Updated after round two (§6); struck items are done.

- ~~**The narrow agents, measured live.**~~ Runs #9 to #11 (§7): the kinds that moved went from 2.14M to 1.08M, a third of run #8, as estimated.
- **The panel's severity varies on the same defect class** (§7): unescaped terminal output gated in runs #7, #8 and #10, and passed as minor in runs #9 and #11; a guard passed an escaping fix that is not injective.
- ~~**Retyped base64.**~~ The fast path (§6): no write lost in runs #7 and #8.
- **The review panel on small, well-specified work.** Over eight runs, 52 of 56 review stages passed first round. All four that gated found something real: the adversarial lens twice (amounts past the safe-integer range), the new security lens twice (unescaped terminal output). The spec stage never gated; whether it earns its dispatch on fully specified tasks is still open.
- ~~**`scribe` savings** wait on a plugin update.~~ Folded into the first item.
- ~~**Crystallize synced the spec to the code.**~~ The design spec and the plan are design artifacts: the learning step reports a disagreement and leaves them as they are.
- ~~**Fixes can be shallower than their finding.**~~ Every reviewer of a re-review now sees the findings the fix answered and must try another input the same defect would reach.

## 6. Round two (2026-12-01): what a run starts with, what it retypes, when it learns

Three more live runs on fresh issues, each scored on the same hidden suite. Every change is in 0.49.0.

| | #6 | #7 | #8 |
| --- | --- | --- | --- |
| Engine | learning after the run, parallel start and tail, GitHub states known, preflight without built-ins | + fast path (its first version), security lens | + the whole script pulled, sweep fix on its tasks' tier, seal beside the ledger |
| Dispatches | 34 | 38 | 41 |
| Wall clock | **8.4 min** | 9.8 min | 9.0 min |
| Effective tokens | 3.46M | 3.46M | **3.36M** |
| Hidden suite | 52/52 | 52/52 | 52/52 |
| Own tests | 39 | 50 | 66 |
| Fix rounds | 0 | 1 | 2 |
| Learning step | skipped (clean run) | after the run: 58 s, 8 tool calls, 91k tokens | handed back |

Runs #7 and #8 each bought fix rounds the earlier runs did not, and stayed at or under run #6's cost. Without its fix round, run #7 is about 3.1M.

**What a dispatch starts with.** A default subagent's first request held 66–76k tokens before its task: the session's tool schemas (~115 kB), its skills listing (~77 kB, most of it from one installed plugin's skills) and its deferred-tool list (~43 kB). The plugin's reviewer, which declares `tools: Read, Grep, Glob, Bash`, starts with 10–14k. That start-up was 60% of run #4's tokens. 0.49.0 gives every loop role a narrow agent: `scribe` (scripts), `planner` (hydrations and replans over a CLI tracker), the team-agent template's allowlist, and the specialists'. Claude Code loads agent definitions only when a session starts, so these runs used the logged fallback; the reviewer's start-up is the measured proxy for them.

**What an agent retypes.** On run #6 the journal was 879k tokens over 8 flushes, a quarter of the run, and two writes were lost to mis-copies (a PR body, a run.json). The fast path takes the whole script from the agent's own saved transcript, checks its `cksum` and runs it:

| | run #6 | run #7 | run #8 |
| --- | ---: | ---: | ---: |
| Journal, output tokens (×5) | 246k | 94k | 59k |
| Journal, total | 879k | 645k | 571k |
| Ledger, total | 201k | 140k | 126k |
| A journal flush | 22–33 s | 11–15 s | 10–14 s |
| Mis-copied writes | 2 | 0 | 0 |

Its first live try printed `PULL missing` every time: the Workflow harness saves the task indented by two spaces, which the tests' fake transcript did not. The test now builds the transcript as the harness does.

**When it learns.** Inside run #5, crystallize took 13.8 minutes and 2.07M tokens on opus, 80 tool calls of it re-deriving costs from transcripts. Handed back and launched after run #7 from the run's logs, on sonnet, it took 58 seconds and 91k tokens. It reported nothing durable to patch, the security lens working as written, and one gap in the design: ledger fields were never said to be untrusted for terminal output.

**The tail.** After the gate, run #6 spent 82 s on seal, then ledger and journal. Run #8 spent 26 s, with seal, ledger and the last chunk side by side. The sweep's fix had defaulted to opus (118 s, 284k tokens for an escaping fix in run #7). It now runs on the tier its tasks needed: 41 s on sonnet in run #8.

**What the new lens caught.** The security lens gated in runs #7 and #8: ledger text reached the terminal unescaped, a crafted category could write escape sequences, and an error message echoed raw field content. An outside security review had flagged the same thing on run #6's tree. Run #8's quality panel also gated an amount parsed past 2^53 that came out silently wrong. The hidden suite tests neither.

**A defect the runs exposed.** In run #8 the first journal writer printed the right run directory, then copied it into its reply with a path segment missing. The engine trusted the reply, and every later flush wrote beside the real directory. With a root, flushes now keep the relative directory; a reported absolute one is used only once two writers agree.

## 7. Round three (2026-12-01): the narrow agents, live

Run #9 was the first in a session that loads 0.49.0's agent definitions. It used `scribe` for the mechanical steps, `planner` for the hydration, the allowlisted team agent `tallyx-engineer` to implement, integrate and gate, and the plugin's reviewer. The preflight saw all four answer, and all 13 fast paths printed `PULL ok`: 8 journal flushes, 3 ships, the seal and the ledger. Runs #10 and #11 added this round's engine changes (below). The issues were fresh each time, and each tree was scored on the same hidden suite.

| | #8 | #9 | #10 | #11 |
| --- | --- | --- | --- | --- |
| Engine | 0.49.0, agents on the default subagent (fallback) | 0.49.0, its narrow agents | + start-up reads on the planner, fast path before the brief, `push:<repo>` | + the printed lines as the reply, PR URLs checked |
| Dispatches | 41 | 38 | 40 | 40 |
| Wall clock | 9.0 min | **6.5 min** | 7.1 min | 7.6 min |
| Effective tokens | 3.36M | 2.06M | **1.90M** | **1.90M** |
| Without its fix round | 2.95M | 2.06M | 1.74M | 1.73M |
| Hidden suite | 52/52 | 52/52 | 52/52 | 52/52 |
| Own tests | 66 | 49 | 45 | 44 |
| Fix rounds | 2 | 0 | 1 (terminal, security) | 1 (mid-run, amount precision) |
| Mechanical receipts right | — | 13/13 | **7/13** | 13/13 |

Run #8 spent 0.41M on its two fix rounds (the fixes, the verifiers, the guard, a second adversarial review), runs #10 and #11 about 0.16M each. Like for like, without them, run #9 cost 30% less than run #8, and runs #10 and #11 cost 16% less than run #9. Against run #6, the last clean run before this round (3.46M), that is half. Wall clock moved less than tokens: runs #10 and #11 each had a fix round on the critical path (about 60 s), and their start-up (launch to first implementer) was 93 s and 106 s against 111 s for run #9.

**What each agent type starts with** (its first request: cache write plus read):

| Agent | Tools | First request |
| --- | --- | ---: |
| Default subagent (the index and the harness context in run #9) | the session's | 65–76k |
| `tallyx-engineer` (team-agent template) | allowlist + code graph | 21–26k |
| `planner` | Read, Grep, Glob, Bash + code graph | 20–22k |
| `reviewer` | Read, Grep, Glob, Bash | 11–14k |
| `scribe` | Read, Bash | 6–15k, of which 4k is shared by the dispatches of one kind |

**By kind, run #8 → run #9** (effective tokens):

| Kind | #8 | #9 | |
| --- | ---: | ---: | ---: |
| Implementers (3) | 496k | 316k | −36% |
| Journal (8 flushes) | 571k | 285k | −50% |
| Ships (3) | 345k | 136k | −61% |
| Integrate (2) | 181k | 91k | −50% |
| Gate | 157k | 96k | −39% |
| Hydrate | 156k | 71k | −55% |
| Ledger | 126k | 46k | −64% |
| Seal | 111k | 41k | −63% |
| Index (default in both) | 197k | 225k | |
| Harness context (default in both) | 113k | 132k | |
| Preflight | 14k (1 probe) | 76k (4 probes) | |

The kinds that moved to a narrow agent went from 2.14M to 1.08M. That saving is a third of run #8, as estimated.

**What every agent still pays after its first tool call.** The transcripts show two attachments arriving after the first tool result, in every dispatch:
- The session's MCP server instructions, about 12.6k characters, for servers the agent has no tool for.
- When that first tool was a Read under a folder with an `AGENTS.md`, that file. Here it was grimoire's own 10.9k-character roster, because the sandbox sits inside a grimoire worktree; in a project laid out normally, the briefs sit under its `.grimoire/`.

Claude Code ignores `mcpServers` in a plugin agent's definition, and no field turns either attachment off per agent. So the loop's lever is the first Read:
- A mechanical step behind a fast path now runs the fast path first, and reads its brief only on `PULL missing`. With `PULL ok`, the reply comes from the printed lines, which the reply's fields describe.
- On run #9 that Read was a whole turn of each of the 13 scribe dispatches: about 3 s, the brief, and the injections above. The cost came to 7–11k effective tokens per dispatch.

**What the brief was doing: the receipts.** Run #10 dropped that Read, and the scribe got 6 of 13 receipts wrong. Every copied value (SHAs, URLs, run directories) was right; what went wrong was the mapping of printed lines onto per-step fields, which only the briefs spelled out:
- `failedStep: "pr"` for a ship that printed `PR ok=1`. The engine then stopped updating the run's PR until the gate.
- A DELTA receipt for each of the three ships, none of which had a DELTA step.
- `landed: 1` for three journal flushes that printed no `LANDED` line.

So every mechanical step now replies with one shape, `output`: the lines its script printed, verbatim. The engine reads the receipt from them itself, into the same objects as before. Run #11 got 13 of 13 right. The only line a scribe ever left out was `PULL ok`, which the instruction allows. The 13 mechanical dispatches cost 509k on run #9 and 343k on run #11. The shared reply shape also gives them one cached start-up instead of one per step.

**The start-up reads left on the default subagent.** The index and the harness context cost 357k in run #9, 17% of the run, and each started at 65–76k. The preflight needs the index (it probes the agents of the repos in play), so the two reads could not wait for it. They now go to the planner at once. Its first reply is its probe, and a planner that returns nothing has the same step sent again on the default subagent. The index uses the planner only when the tracker hint names a CLI; the harness context reads files only. A planner that answered is not probed again. Measured: the index went from 225k to 128–142k, the harness context from 132k to 67–81k, and the preflight from 76k to 51k (three probes).

**Shared scribe start-up (item 2 of the handoff).**
- One reply shape for every mechanical step shares the scribe's 4.1–4.4k-token prefix across kinds. On its own that was worth about 1% of a run (3–4 writes of ~4k). It shipped for the receipts above, not for the cache.
- A 1-hour cache TTL (`experimental.cacheTtl: 1h`, which plugin agents honour) writes at 2× instead of 1.25×. Scribe dispatches come every 30–60 s, so the 5-minute cache never goes cold, and a 1-hour TTL would cost more than it saves.

**The review panel.** The same two defect classes came back in every run, and the panel's severity for them did not hold:
- In run #9 the security lens found the unescaped terminal output that gated runs #7 and #8, and the adversarial lens found the safe-integer sum. Both were rated minor, so neither gated.
- In run #10 the security lens gated on the output. The fix escaped control characters but not the backslash, so the escaping is not injective. The guard passed that fix without a panel re-run.
- In run #11 it gated on amount precision instead, and passed the output again.
- After each run, an outside security review flagged the unescaped output on the pushed tree.

The findings are stable, and their severity is not.

**Friction a narrow agent met.**
- The team agent's template says to read its memory file first, and the loop already pastes that file into the brief. In run #9 every implementer, integrate and gate spent a turn reading a file that did not exist yet. The template and the plugin's specialists and reviewer now say that a pasted block is the file.
- Plugin agents load from the installed plugin when a session starts, so this change shows only after the next plugin update.
- No narrow agent lacked a tool it needed.
- Three dispatches retried a Bash call because auto mode's classifier gave no verdict on a command the rtk hook had rewritten. That comes from the machine, not the loop.

## 8. Round four (2026-12-01): the start-up, what ships are handed, the engine's size

Three runs on 0.51.0's engine, each with fresh issues and scored on the same hidden suite. Runs #12 and #13 used the sandbox inside another git worktree, as runs #9 to #11 had. Run #14 used a clone inside the launching session's own worktree (below).

| | #11 | #12 | #13 | #14 |
| --- | --- | --- | --- | --- |
| Engine | 0.50.0 | + index fast paths, harness-context command, early hydration | + ship and seal checks, the reconcile stage | the same as #13 |
| Dispatches | 40 | 40 | 38 (halted) | 37 |
| Launch to first implementer | 99 s | **48 s** | 47 s | **42 s** |
| Wall clock | 7.6 min | 6.8 min | 10.8 min (halted) | **5.7 min** |
| Effective tokens | 1.90M | 1.74M | 2.15M | **1.52M** |
| Without its fix round | 1.73M | 1.58M | — | 1.52M (none) |
| Hidden suite | 52/52 | 52/52 | — | 52/52 |
| Own tests | 44 | 40 | — | 46 |
| Fix rounds | 1 | 1 (terminal, security) | 2, then halted | 0 |

**Where the start-up went.** On run #11 the first implementer waited 99 s: the index 62 s, the agent preflight 3 s, then the first hydration 27 s.
- The index's planner retyped its two scripts, the environment check (1.5k output tokens) and the reconcile (5.5k): about 30 s of its 62. The fast path now wraps every long script of a prompt, each with its own nonce, and the index still reads its brief first. On run #12 both printed `PULL ok`. The index took 40 s and 3.8k output tokens, and 35–39 s on runs #13 and #14.
- The harness context followed four steps by hand: 31 s, 81k effective tokens. It read `memory/` relative to the session's folder (the grimoire worktree), not the run's root, so the sandbox's memory was never read on runs #9 to #11. `scripts/harness-context.mjs` does the same from the root in one command: 5–8 s, 37–38k.
- The first hydration needs nothing from the index but its list of issues. It now starts as soon as the harness context is in, lists the project's open items itself, and hydrates the first cycle and its ride-alongs. It took 26–37 s, beside the index, and finished before it on runs #13 and #14. The loop takes its tasks before its first cycle, checked against the index.
- What is left on the critical path is the index (35–40 s, several sequential turns: the probe's two calls, the two fast paths, the blocker listing) and the preflight (2–4 s). The index and the early hydration now finish within a few seconds of each other, so shaving either one alone buys little.

**What run #12 also showed: the probe looked in the wrong folder.** Its `git -C .` ran where the agent started, the session's own checkout, so the run's checkout roots (and every path it scrubs from what it publishes) were the grimoire worktree's. The probe now names each repo under the root.

**Run #13: an edit refused in another worktree.** Claude Code refuses an agent's Edit and Write on a file of another git worktree than the one a worktree session runs in ("belongs to a different worktree"). Bash is not checked. The sandbox sat inside the worktree of the session that set it up, and this session ran in another one.
- In runs #12 and #13 every implementer happened to write through Bash (heredocs, `sed`), and landed.
- Run #13's second fix round ran on opus, as escalation makes it. Its first Edit was refused, and it stopped rather than work around the guard.
- The replan spent 197 s and 361k effective tokens on the diagnosis, then halted the run as an environment failure, with the fix: launch from the session whose worktree holds the root, or put the root inside the launching session's worktree.
- The run cost 2.15M, and its #70 was left with one open finding.
- The session probe now also prints the checkout the session runs in. When the root or a checkout lies outside it, every agent type that edits files writes one file there with its Write tool in its preflight. A refusal stops the run before any implementer (`write_refused`). Run #14 cloned the sandbox inside this session's worktree and ran clean.

**Run #14, clean.** All 7 review stages passed first round, with 8 advisory findings and no fix round, so the run gave its learning step nothing to learn from and none ran. Like for like, without their fix rounds, run #14 cost 12% less than run #11 and 4% less than run #12.

**What ships and seals are handed.**
- A landed head that is not on the local run branch is never pushed (`PUSH ok=0 step=head`). A head from another branch that descends from the run branch is a fast-forward, and went through before.
- The ship's PR read now carries the PR's head branch. A known URL that names another branch's PR (a number retyped one digit off when the fast path is missing) is left untouched (`FOREIGN`), and the run branch's own PR is looked up instead. The seal checks the same before it puts the state marker back. No live run met either case: the tests run the real scripts against a fake `gh`.

**The engine's size.** The build was 446,860 bytes of the Workflow tool's 524,288, growing about 8 KB a round.
- A nested `workflow()` shares nothing with its parent but its arguments and its return value. The engine's stages share its closures (the dispatch limits, the journal, the ship state), so moving one would mean rebuilding those in the child.
- The reconcile script generator is a pure function of the configuration, called once before any dispatch. It moved to `workflows/stages/reconcile.js` (built as `dist/reconcile.js`). The engine runs it through `workflow({scriptPath}, args)` and refuses to start when it cannot (`engine_incomplete`).
- The build is now 439,678 bytes. Runs #13 and #14 ran the stage in the real runtime.
- Leading whitespace is 22 KB of the build, much of it inside prompts and scripts, so minifying would buy little.

**The panel's severity, again.** Run #12's terminal security lens gated on unescaped terminal output, and its fix escaped control characters without escaping the backslash. Run #13's adversarial lens gated twice on sums past the safe-integer range: first a total that crashed the CLI, then, after the fix, running sums that leave the range and come back. Run #14 passed both classes as advisory. After runs #12 and #14 an outside security review flagged both on the pushed tree. The findings are stable and their severity is not, as in §7.

**Also seen.**
- The run #12 learning step wrote its one memory entry to `memory/agents/general-purpose.md`, the file of the agent runs #1 to #8 used, while this run's implementer was `tallyx-engineer`.
- A tracker status move on run #13's halt ran on the default subagent: 121k effective tokens for one GitHub comment.

## 9. Round five (2026-12-01): corrections become checks, the app is run, merged PRs are followed

The question came from a conference talk (Lauren Tan, "All code is slop (except mine)"). That team ships 11,000 agent PRs a month with about 0.5% reverted. Its thesis: every correction an agent needs becomes a deterministic check (a lint rule, a type, a test, a better API) before it becomes prose. Verification that runs the app is the review, and what happens after merge is the measure. Grimoire 0.52.0 adds eight things for that. Each was tested here, on real data where it existed and on two live runs (#15 and #16, fresh issues, the same kit) where it did not.

| | #14 (0.51.0) | #15 | #16 |
| --- | --- | --- | --- |
| Engine | 0.51.0 | + classes, silenced checks, runtime verifier (`runnable`), feature map | + one name per kind of defect |
| Dispatches | 37 | 44 | 44 |
| Wall clock | 5.7 min | 7.5 min | 10.6 min |
| Effective tokens | 1.52M | 1.82M | 2.14M |
| Without its fix rounds | 1.52M (none) | ~1.54M | ~1.57M |
| Fix rounds | 0 | 2 (quality: exact cents; terminal: escaping and the 2^53 total) | 2 on one task (the 2^53 total, then its running sum), the second on opus |
| Hidden suite | 52/52 | 51/52 | 52/52 |
| A month whose total passes 2^53 cents | crashes: stack trace, exit 1; `--json` prints an inexact total | `error: total out of range`, exit 65 | `error: total exceeds the safe amount range`, exit 2 |

Run #15's one hidden failure (an amount with blanks around it, `'  4.20 '`, which the spec says to trim) was in its implementer's first version of the parser, before any fix. No lens caught it. It is the implementer's variance, not the new checks.

**What each change bought, measured.**
- **Exploring a release (the `explore` skill).** One sonnet agent followed the skill on run #14's build, the one that had passed the hidden suite 52/52 and the whole panel. In about 55 CLI runs and 89k tokens it reproduced two defects. A month whose total passes 2^53 cents crashed with a stack trace and exit 1, outside the spec's exit codes, while `--json` printed an inexact total. And an amount within the spec's grammar but past the safe range was reported as `invalid amount`, which is misleading. I reproduced both by hand. Neither the hidden suite nor any panel of runs #12 to #14 had stopped the first.
- **The runtime verifier (`runnable`).** On run #15 it ran the feature map's `try` case "amounts whose total passes 2^53 cents" and gated on the same crash. In the same sweep the reliability lens rated that defect a minor. The verifier confirmed it, a fix landed and the guard passed it. Its summary reached the PR's "How it was verified" (the gate condensed it rather than quoting it). On run #16 the adversarial lens had already gated the defect at the task, and the verifier found the totals right. It filed unescaped category output as a minor. Cost: 65k and 57k effective tokens, about 3% of a run.
- **Classes and check candidates.** Run #15 showed the risk. One defect, a sum past the safe-integer range, was named four ways by four lenses (`unsafe-integer-sum`, `unsafe-integer-arithmetic`, `unbounded-sum-overflow`, `unsafe-integer-overflow`). Counted as one it was a candidate (3 occurrences in one run); split four ways, it was none. The brief now gives a shared starter vocabulary, and each reviewer sees the names its run has used. On run #16 every finding of that kind was `unsafe-integer-sum`. Over the two runs the summary lists exactly two check candidates, the two defects the panel has argued about since run #12: `unsafe-integer-sum → test` (4 findings in 2 runs, 2 gating) and `unescaped-terminal-output → test` (3 findings in 2 runs, 1 gating). Run #16's learning step, following the new crystallize route, turned both into proposed tests in 93k tokens. Each has an issue ready to file, the input that shows it (a running sum that passes 2^53 and comes back; a category holding an ESC byte), the fix for the cause and its evidence. It added both to `docs/phasing-out.md` and wrote no memory line and no skill sentence for either (sandbox PR #87). One slip: it lists run #16's sum as still left, though that run's second fix already sums in BigInt. It read the journal, not the final code.
- **Architecture rules.** Three layering rules on the sandbox (the parser and the summary never reach the CLI, the parser never reaches the summary) hold on all 14 earlier run branches. A forbidden import added on purpose was caught at `src/summary.js:1` with its message, exit 1, in 0.4 s to index and 0.4 s to check, with no model call.
- **Silenced checks and workaround comments.** Run over the 14 earlier run branches, the command first flagged 6 lines, all `process.exit(…)`, matched by the Jasmine pattern `xit(`. Fixed, it flags none: on this project the implementers added no suppression and no workaround comment, so here it prevents rather than catches. Run #15's reliability lens skipped the command, and run #16's ran an equivalent grep. The brief now asks for it before the verdict, with its count in the summary.
- **What merged PRs became (`scripts/outcomes.mjs`).** On grimoire's own `main`: 94 merged PRs, none reverted, 15 fixed forward within 14 days (16%), among them a same-day fix to `hooks.json` after 0.3.0 and a security fix to the SQLite replay. The first heuristic (a fix-titled commit sharing a file) said 81%, mostly release files every PR touches. Matching only lines `git blame` gives to the PR's own commits brought it to 16%, and the remaining matches read as real. The sandbox's run PRs are never merged, so they give no outcome yet.

**What it says.** On a small, fully specified project the loop already scores 52/52. The new checks do not raise the score; they catch what the score does not measure. A user-visible crash that three panels and the hidden suite missed was found by running the app, once by the explorer after the fact and once by the runtime verifier before the PR. The defects the panel kept rating differently from run to run now surface as two named check candidates. A test in the project would settle each for good, where severity calls have not. The added cost is about 3% for the verifier. The fix rounds it triggers are the price of shipping the fix instead of the crash. Two runs are not a distribution: the fix rounds of #15 and #16 are where most of their extra cost went, as in §7 and §8.

**Also seen.**
- Outside security reviews flagged the escaping of run #15's and run #16's pushed CLI again: incomplete for bidi and format characters, and absent from error messages. The same class, again outside the panel's gate. The check candidate is the answer the harness can give; the severity call stays the user's.
- The installed plugin is still 0.49.0, so the learning step had to be pointed at this branch's crystallize skill by path.

## 10. Round six (2026-12-01): the product from the user's side, replayed on three builds

0.53.0 adds user flows maps: the states a user sees, the steps between them, and rules checked with the shortest path that breaks each one. A map for `tallyx`, written from its spec (`docs/architecture/tallyx.flows.json`: one start, seven outcomes, the spec's exit codes 0, 2, 64 and 66, a "stack trace shown" state a `never` rule forbids), passes `graph.mjs flows check` with no warning. Its paths were then replayed on the shipped head of runs #14, #15 and #16, one command per step, each outcome read as a state of the map:

| path | run #14 (0.51.0) | run #15 (0.52.0) | run #16 (0.52.0) |
| --- | --- | --- | --- |
| summary, a normal month | exit 0, table | exit 0, table | exit 0, table |
| summary, a month past 2^53 cents | exit 1, **stack trace**: the never rule breaks | exit **65**: an outcome the map does not have | exit 2, "too large" |
| the same with `--json` | exit **0**, a wrong total: the map says exit 2 | exit **65** | exit 2 |
| a file that cannot be read | exit 66 | exit 66 | exit 66 |
| a bad month | exit 64 | exit 64 | exit 64 |

Three defects across two shipped builds, each found as an outcome the map does not allow, with no model call. Run #15's exit 65 shipped: the runtime verifier of 0.52.0 had found the crash, the fix round replaced it with an exit code the spec does not list, and neither the hidden suite (51/52, its one failure elsewhere) nor the panel caught it. A feature map lists what to try; a flows map also says which outcomes are allowed, so "an exit code the spec does not list" stops being a judgement call. The runtime verifier now gets `flows touched` with the paths to walk and the rule to try to break: the spec's exit-code table becomes states a replay is held to. The replay here was a script following the map; in a run it is the verifier's own walk, so how often it finds these unaided is still to be measured on a live run.

Change reviews (`scripts/change-review.mjs`) were tested on a real repository: a delta of three flows changes in two slices, `before` lists them pending per batch with now → planned; a branch that builds one as planned, one with another label and not the third, plus a state nobody planned, gives a recap whose drift names each (built differently with planned → built, not built, two unplanned), the task that did not land, and acknowledgements written into the delta with the change's hash. The grimoire-live pane that pops them up was tested on the terminal and desktop surfaces (22 tests): it opens once per new review, lists the drift and each change with its button, and an acknowledgement runs the script and redraws.

## Probes

- Kit (seed, issues, hidden suite, reference implementation, tools): `2026-11-30-loop-vs-solo/`. Hidden suite: `TALLYX_DIR=<tree> node --test hidden.test.mjs`.
- Cost: `scripts/economy/runs.mjs` and `transcript.mjs`/`pricing.mjs` over each workflow's agent transcripts, in effective tokens.
- Engine strip and proof: `scripts/build-engine.mjs`.
