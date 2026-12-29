# orchestrate-loop — the unattended build loop

`roast` → `to-plan` → `to-issues` is the design half of the pipeline. This is the build
half, codified as a [dynamic workflow](https://code.claude.com/docs/en/workflows) script. It
takes the three artifacts the design half produced and runs the whole project to PRs on its
own:

- it implements each issue;
- it reviews each one through a diverse-lens panel;
- it pushes each landed task to one draft PR per repo;
- it gates the final tree and marks that PR ready;
- it learns from what happened.

It is stack-agnostic. Every repo, agent, checkout path, gate command, tracker and directory
arrives through `args`. Nothing about a language, framework, CI system or product is baked
into the script.

The prose every dispatched agent reads lives next to the script, in `briefs/*.md` and
`personas/*.md`. So you can edit the behaviour without touching the engine.

## Install

1. **Copy the engine.** Drop `workflows/dist/orchestrate-loop.js` into `.claude/workflows/`
   (project) or `~/.claude/workflows/` (personal).
2. **Place the prose.** Put `briefs/` and `personas/` where you like. Then tell the script
   where they are with `{briefsDir, personasDir}`.
3. **Bring the stages.** The engine runs its **stages** (scripts it calls through the
   runtime's `workflow()`: the reconcile) from `dist/` beside the briefs
   (`<briefsDir>/../dist/`). So copy `dist/` whole, or name its directory with `{stagesDir}`.
   A stage it cannot run refuses the run before anything is dispatched (`engine_incomplete`).
4. **Run it** as `/orchestrate-loop`.

**Run the build, never the source.** Edit the source, then rebuild. Never edit the build.

| File | What it is |
| ---- | ---------- |
| `workflows/orchestrate-loop.js` | The commented source the tests drive. It is over the Workflow tool's 524,288-byte script limit, which refuses it by path and inline alike. |
| `workflows/port.js` | Another workflow, apart from the loop: a change its tests can judge alone, launched on the fly by the `port` skill. Run as it is, no build. |
| `workflows/dist/orchestrate-loop.js` | The same code without its comments. Built by `npm run engine:build` (tree-sitter, the code graph's parser: `npm ci --prefix tools/graph`), which proves the token stream unchanged before it writes. |

The build's last line stamps the source's hash. With it, the drift check (`npm run check`)
fails a stale or oversized build without needing the parser. And
`workflows/tests/engine-build.test.mjs` runs the build itself through a whole run.

**Stages.** A stage is a script of its own, built into `workflows/dist/` beside the engine.

- The engine runs it with `workflow({scriptPath}, args)`.
- It shares nothing with the engine but its arguments and its return value, and it
  dispatches no agent.
- The reconcile script (what earlier attempts of a run landed) moved there in 0.51.0: about
  11 KB the engine's build no longer carries.
- Both sides check one `api` number. So a stale copy of either refuses the run, instead of
  building a script from mismatched arguments.
- A stage in JavaScript sits in `workflows/stages/`. `npm run engine:build` builds it, and it is
  checked the same way.
- A stage in TypeScript sits in `src/workflows/stages/`. `npm run build` merges its modules
  into the one file the runtime reads (`src/README.md`). The drift check checks it too.
- The reconcile stage is TypeScript since 0.59.0 (`src/workflows/stages/reconcile/`). Its
  arguments are a type (`contract.ts`) the engine can import once it is TypeScript too.

## Invoke

```js
/orchestrate-loop {
  specPath: 'docs/specs/2026-09-17-checkout-rework.md',   // from roast
  planPath: 'docs/plans/2026-09-17-checkout-rework.md',   // from to-plan
  project:  'PROJ-600',                                   // from to-issues
  repos: [
    { name: 'api',    agent: 'backend-engineer', tags: ['backend'],
      gate: { kind: 'command', run: 'make e2e ARGS=--wait', stamp: 'tests/e2e/.green' },
      timeoutMin: 60 },
    { name: 'mobile', agent: 'app-engineer',     tags: ['mobile'],
      gate: { kind: 'command', run: 'npm run smoke', stamp: 'native/.smoke-green',
              note: 'rebuild the vendored native artifacts and commit them first',
              when: { pathsMatching: ['native/', 'modules/native-bridge/'] } } },
    { name: 'infra',  agent: 'infra-engineer',   tags: ['infra'], gate: null },
  ],
  execute: true,   // omit for a preview — the default
}
```

**Previews by default.** Without `{execute:true}`, the run stops after the index and returns:

- the dependency DAG;
- which issues are startable;
- the review panel each repo would draw;
- the resolved repo config;
- the resume proof;
- a wall-clock `estimate`.

Nothing else is dispatched, and no branch is touched: the index's reconcile runs read-only.
So a forgotten or malformed flag fails safe.

**The resume proof** is what an execute run would take from the run's saved state ("Resume"
below), checked the same way:

- `resumedLanded`: each task verified on its run branch, with its `headSha` and `source`,
  `checkpoint` or `pr`.
- `unverifiedLanded`: listed as landed but not verified. These are built again.
- `stillToBuild`.
- `branches`: per repo `{runBranch, sync, fetch, local, remote, ahead, verified, prs}`, each
  PR with its marker's verdict (`verified`, `ignored: <why>`, `none`, or `unread (freshStart)`).

It is also one log line, `◎ resume: 2/3 landed, verified on feat/proj-700-api @ bbbbbbb (checkpoint+pr) — still to build: PROJ-3`,
and `freshStart: true` when that is set.

**The `estimate`** covers only what is still to build. Verified landed tasks are not counted,
and `basis` says so. Its shape:

`{tasks, criticalPath, repoSerial, largestRepo, perTaskMin, terminalMin, startupMin, hours: {low, high}, basis}`

The critical path is the longest `dependsOn` chain inside the project. A strict blocked-by
chain runs one task at a time, whatever `maxPerRepo` is. The two bounds:

- `low` = (startup + max(critical path, ⌈largest repo ÷ maxPerRepo⌉) × per-task low +
  terminal low) ÷ 60
- `high` = (startup + max(critical path, largest repo) × per-task high + terminal high) ÷ 60,
  because declared files are unknown at index level.

The defaults come from measured 0.8.x runs: 40–110 min per task, 30–90 min for the terminal
review and gate, and 10 min startup. `estimatePerTaskMin` overrides the per-task bounds.

A 10-issue chain in one repo comes out at about 7–20 h. The real 0.8.0 run of that shape took
about 29 h of run time over three attempts. Of that:

- about 16.6 h went to a PreToolUse hook that timed out on every Bash call, which the session
  probe (`maxToolLatencySec`, 0.8.1) now refuses;
- 9–10 h went to the failures 0.9.0 removes ("Run durability").

The two overlap.

## Inputs

| Input | Required | What it is |
| ----- | -------- | ---------- |
| `specPath` | yes | the approved spec from `roast` (its delta, when the design changes stored data, sits beside it: `deltaPath`) |
| `planPath` | yes | the plan from `to-plan` |
| `project` | yes | the slice-tagged project or parent ticket from `to-issues` (an opaque id — Jira, Linear, GitHub Issues, or other) |
| `repos` | yes | the repo table; see below |
| `execute` | — | `true` to dispatch; default is a preview |

| When | Result |
| ---- | ------ |
| any of the four is missing | `missing_pipeline_inputs`, nothing dispatched |
| the index agent's verification fails (spec or plan absent/empty, no slice-tagged issues) | `invalid_pipeline_inputs` via `inputProblems` |

There are no fallback sources: a pre-extracted task list would bypass `roast`, which is the
point of requiring the artifacts.

### `repos[]`

| Field | Default | Meaning |
| ----- | ------- | ------- |
| `name` | — | the repo name the tracker issues use |
| `agent` | — | the subagent type that owns this repo's implementation |
| `path` | `repositories/<name>` | the checkout every command runs against |
| `tags` | `[]` | drives **persona selection** (below) |
| `gate` | `null` | the command that certifies the final tree; see below |
| `timeoutMin` | the global `agentTimeoutMin` | a longer limit for this repo's writers (a gate that queues for a shared lock); below |
| `deliver` | the run's `deliver` | `'end'` keeps this repo's pushes for the terminal slot (below) |
| `runBranch` | the run's `runBranch`, else derived | this repo's run branch, verbatim (two repos that share one checkout, a branch an earlier run used) |
| `remote` | — | not read by the loop (below) |
| `policy` | the run's `policy` | `auto \| fast \| balanced \| strict` for this repo's tasks; a tracker label `grimoire:policy/<p>` on an issue wins over it. See "Execution policies" |
| `strictPaths` | — | floor globs for this repo only, added to `policies.strictPaths` (below) |
| `check` | — | a quick command (`npm test -- --changed`) the FAST guard runs (below) |
| `laneSetup` | — | a shell line run when a parallel lane's worktree is created (below) |
| `autoMerge` | `false` | `'all'`: at the run's end, queue `gh pr merge --auto` on this repo's ready PR (below). `'explore'` is the `review` skill's: the loop queues nothing for it |
| `mergeMethod` | `'squash'` | `merge \| squash \| rebase`: the method the auto-merge queues (`merge` under `branchModel: 'project'`, whatever is set) |
| `branchModel` | — | `'project'`: each task lands as its own issue PR into the run branch, the project branch, and only the final PR runs the full gate ("Project branches" below). Absent: as before |
| `runBranchPrefix` | `'feat/'`, `'project/'` under `branchModel` | the derived run branch's prefix |
| `mergeWaitMin` | `30` | under `branchModel`: how long an issue PR's step waits for its checks and its merge |

More on some fields:

- **`tags`**: `backend`, `mobile`, `web`, `infra`, `cli`, `runnable`, or your own. With
  `runnable`, the runtime verifier runs the features the branch touched, from the repo's
  `docs/features.json`, at the terminal sweep. Its evidence goes into the PR's "How it was
  verified".
- **`timeoutMin`**: it raises the writers' soft limit and lifts their hard limit to at least
  twice its value. It only RAISES the global value: one at or under it has no effect, and the
  run logs so.
- **`deliver: 'end'`**: for a pre-push hook that demands the gate, or CI and previews too
  costly to run on every landing.
- **`remote`**: the repo's `origin` URL, without credentials. `/grimoire:setup` records it for
  a hub whose repos are nested clones, so the manager's fix for a missing clone can name it.
- **`strictPaths`**: use it where this repo's auth, money or contract code lives under names
  the defaults miss (`src/services/auth.rs`, `**/aws_cognito/**`). A declared or changed file
  matching one makes the task strict.
- **`check`**: the FAST guard runs it in its own worktree, after a FAST task's one fix.
  Non-zero is RE_REVIEW. It is trusted like `gate.run`.
- **`autoMerge: 'all'`**: the loop queues the merge at the run's end, in one scripted step per
  repo (`briefs/automerge.md`), after its seal. GitHub then merges once the base branch's required
  checks pass, never before. Held, with why, while the repo has open work, when the cross-repo
  check that names it did not pass, or without a ready PR. The script itself refuses when the base
  branch requires no CI check (a ruleset's or classic protection's), when the PR is a draft or
  another branch's, or when its head is not exactly the commit the gate certified (a short sha is
  resolved in the checkout first). It also refuses when GitHub would merge the PR at once although
  a required check has not passed: `gh pr merge --auto` merges directly a PR GitHub calls
  mergeable, and an account that can bypass the rules sees it so. It pins the merge to that commit
  (`--match-head-commit`). PRs then merge in the order their CI finishes: a merge-order
  constraint between repos (a service before its client) must be a required check, or the repo
  stays off. An unknown value is logged and read as off; an unknown `mergeMethod` as `squash`.
- **`laneSetup`**: `<lane>` is substituted with the worktree path (e.g. giving the lane its
  dependencies). Some bundlers refuse a symlinked `node_modules` that points outside the
  project root (Next.js 16's Turbopack does). Clone it instead (`cp -cR`, copy-on-write on
  APFS).

### `repos[].gate`

```js
gate: {
  kind: 'command',
  run: 'make e2e ARGS=--wait',        // run ONCE, on the final reviewed tree
  stamp: 'tests/e2e/.green',          // optional: a tree-hash stamp file the command writes
  note: 'rebuild X and commit first', // optional: extra instruction for the gate dispatch
  when: { pathsMatching: ['native/'] }, // optional: only gate when the RUN touched a match
}
```

`gate.targeted` (`{ run, stamp?, note?, when? }`, shaped like the gate) is the gate before each issue PR under `branchModel: 'project'`. Its `when.pathsMatching` is matched against what that one task touched. `gate.revertExempt` is read by `scripts/revert-check.mjs`, never by the loop (`workflows/project-branches.md`).

`when.pathsMatching` is evaluated against everything the run touched **in that repo**:
planned `files`, plus the `filesChanged` every implementer and every review fix reported.
That is because a pre-PR hook's unit is the whole branch, not one task.

- Absent means the gate always runs.
- Matching is substring containment, and deliberately loose. A false positive costs one gate
  run. A false negative gets the PR blocked by your own hook.

`gate: null` means no gate command. Either way, implementers never push or open PRs.

- With `deliver: 'incremental'` (the default), the loop pushes each landed head to the repo's
  run branch. It keeps ONE draft PR per repo up to date as tasks land ("Run durability"
  below).
- At project end, after the quality sweep, the repo's terminal slot pushes the final head and
  marks that PR ready (or opens it, under `deliver: 'end'`).

`prBy` was removed in 0.8.0 and is ignored, with a warning.

### Optional knobs

Grouped by what they control.

#### Concurrency, fixes and replans

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `maxPerRepo` | `3` | tasks in flight per repo (`1` restores strict serialization) |
| `maxFixAttempts` | `3` | fix rounds per review stage before it returns FAIL |
| `maxReplans` | `3` | replans charged to the run before it halts (below). `0` turns replanning off |
| `maxContextResolves` | `2` | scout-answered `NEEDS_CONTEXT` questions per dispatch (`0` escalates immediately) |

The replanner names a `cause`, and the cause decides what a replan costs:

| `cause` | Cost |
| ------- | ---- |
| `code` (or none) | spends one |
| `harness` (an agent that died or ran late, a lane that would not merge) | free up to `maxReplans` times, then spends one |
| `environment` | halts the run with `kind: 'environment'` and spends none |

#### Time limits

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `agentTimeoutMin` | `40` | the SOFT limit per dispatch, in minutes (`0` disables every limit) |
| `agentHardTimeoutMin` | `180` | where waiting ends. `0`: writers never wedge |
| `wedgeGraceMin` | the hard limit, at most `60` | how long a wedged writer is still waited for once it is the only work left. `0`: halt as soon as only wedged work is left |
| `timeouts` | — | per dispatch kind, `{<kind>: {soft, hard, hedgeAfter}}` in minutes |

**`agentTimeoutMin`.** Past it, the dispatch is logged as late (event `late`,
`telemetry.late`) and still awaited. A result that arrives later is accepted. An agent cannot
be stopped, so a limit only decides how long the run waits. Mechanical kinds have shorter
limits of their own (`timeouts`); `crystallize` has 90 minutes.

**`agentHardTimeoutMin`.** Readers and writers are treated differently:

- A reader (reviewer, verifier, guard, replanner, …) is given up on at twice its soft limit,
  capped by this value (`telemetry.timedOut`).
- A writer (implementer, fix, integrate, gate) is never settled while it may still be
  running. It is marked wedged, and its repo is fenced: nothing else is dispatched into that
  checkout, and no replan requeues into it. Its result is still taken when it arrives.
- When only wedged work is left, the run waits out each wedged writer's grace window
  (`wedgeGraceMin`), then halts with `kind: 'wedged'`.

**`wedgeGraceMin`.** Halting ends the run's agents, the wedged writer with them. One was
minutes from done when its run halted, and the resume rebuilt its task for three hours. Other
repos keep running meanwhile. A result that arrives inside the window is used as usual.

**`timeouts`.** The defaults per kind (soft/hard, in minutes):

| Kind | Default |
| ---- | ------- |
| `writer` | soft `agentTimeoutMin`, hard `agentHardTimeoutMin` |
| `reader` | hard 2 × soft, capped by the hard limit |
| `hydrate` | hard 90 |
| `preflight` | 2/6 (hedge at 2) |
| `precheck` | 6/15 (hedge at 6) |
| `journal` | 4/8 |
| `ship` | 5/12 (the seal and the SYNC too; the ship script stops itself by 540 s) |
| `env` | 2/4 |
| `status` | 4/8 |
| `crystallize` | 90/180 |

- `hedgeAfter` starts one duplicate of a side-effect-free dispatch and takes the first
  non-empty reply.
- It applies to `preflight`, `precheck`, and `hydrate` when `claim` is off (no default for
  hydrate). It is ignored with a warning for any other kind.
- Unknown kinds are ignored with a warning.

#### Review rungs

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `reviewParallel` | `'stages'` | `'stages' \| 'all' \| 'off'` (below) |
| `precheck` | `true` | the haiku structural check between implementer and panel (`false` disables) |
| `maxPrecheckFixes` | `1` | fix dispatches a precheck FAIL may buy before the task fails as `PRECHECK_FAILED` |
| `verifyFindings` | `true` | verify each gating finding against the code before a fix is bought (`false` disables) |
| `redProof` | `true` | one reviewer runs the changed tests again with the old source put back, and the result is counted, never gated (`false` disables) |
| `finalCheck` | `null` | `{repos:[…], prompt, agentType?}` — one read-only cross-repo check when every named repo landed work (e.g. API-contract drift between a client and its server) |

**`reviewParallel`** values:

- `'stages'`: the precheck first, then spec and quality round 0 together on the same head.
  When a spec fix moves the head, the stale quality verdict is discarded and quality re-runs
  as `<persona>:<id>~h1`.
- `'all'`: the precheck runs alongside the reviewers too. A precheck FAIL discards both
  rounds, and the stages then run in order.
- `'off'`: one after the other, as in 0.8.x.

An unknown value warns and falls back to `'stages'`. Discarded rounds are journaled with
`discarded: true` and a `reason`, and never count as a verdict.

#### Hydration

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `hydrateAhead` | `2` | how many ready-next tasks are hydrated while their blockers are still in flight (`0`: just in time only) |
| `hydrateRideAlong` | `true` | the issues waiting only on a cycle's picks (up to `hydrateAhead`) are hydrated in that cycle's own dispatch (below) |
| `hydrateEarly` | `true` | execute runs: the first cycle is hydrated beside the index, once the harness context is in (below). See "Hydration ahead" |

**`hydrateRideAlong`.** A hydration that fails with the ride-along issues aboard is sent again
without them, before anything halts. `false` hydrates them in prefetches of their own, one
dispatch each.

**`hydrateEarly`.** One hydration lists the project's open items itself. It hydrates the
unblocked ones (at most `maxPerRepo` a repo), and up to `hydrateAhead` blocked only by them.
The loop takes its tasks before its first cycle, checked against the index. An issue it left
out is hydrated by the cycle. Not with claims or a `resumeState`.

#### Routing and agents

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `policy` | balanced | `auto \| fast \| balanced \| strict`: the execution policy of every task, unless its repo's `policy` or its tracker label says otherwise. Absent, every task runs balanced (the lifecycle of 0.15.1) and the router's `auto` pick is journaled only. See "Execution policies" |
| `policies` | see "Execution policies" | the router's rules: `{strictPaths, strictTags, docsPaths, fastMaxFiles, fanOut, historyMaxEscalation, allowBelowFloor, promote, fast: {onFail}}`, each key over its default (`workflows/policies.md` lists them); a malformed key keeps its default, with a warning |
| `escalateAtFixRound` | `2` | from this fix round on, the implementer runs on opus whatever tier was chosen (`0` disables) |
| `models` | the table of `AGENTS.md`, "Models and effort" | read by `conduct`, not by this loop: `{code, strict, complex, other}`, each `{model, effort}` over its default. `model` is a family (`opus`, `sonnet`, `fable`), `effort` is `medium`, `high` or `xhigh`; anything else is refused |
| `tidy` | — | read by the `tidy` skill, not by this loop: `{builds: [<folder name>]}`, the folders this project's build makes again (`dist`, `build`), beside those it knows. They go with a finished worktree |
| `machine` | — | read by `conduct.mjs heavy` and `take`, not by this loop: `{shares: {"<name>": <n>}}`, how many may use a shared thing at once (`e2e:api`, `port:8080`). One, when it is not named |
| `specialists` | `[]` | `[{agent, repos: ['*'] \| [names], use}]` — implementers the selector may route a repo's tasks to instead of its owner |
| `agentNamespace` | `'grimoire'` | the prefix of the plugin-shipped agents (`agents/*.md`); see below |
| `toolHints` | — | `{<capability>: <hint>}`, free-form and all optional (below) |

**`agentNamespace`.**

- The reviewer, the scouts, the `finalCheck` default and plugin specialists dispatch as
  `<ns>:<name>` (`grimoire:reviewer`).
- `''` keeps bare names, for a project that copied `agents/` into its own `.claude/agents/`.
- Repo/team agents, project-defined specialists and names that already contain `:` are used
  as given.
- Memory stays at `agents/<bare name>.md`.

**`toolHints`.** For example:

`{tracker: 'mcp__<server-id>__* (Linear, claude.ai connector)', design: 'mcp__<id>__* (Figma)', errors: '<error-tracker> CLI, already authenticated'}`

It is pasted as a `## Tool hints` block into every dispatch header. It is the first route of
the shared tool-unavailable fallback, which is every brief's preamble:

1. the configured hint;
2. another server/connector with the same capability via ToolSearch;
3. an already-authenticated CLI/API;
4. report every route tried.

The older `tracker: {kind?, tools, note?}` still works and becomes `toolHints.tracker`.

#### Branches and delivery

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `baseBranch` | `origin/main` | the integration branch lanes branch from and reviews/sweeps diff against (`origin/master`, `origin/trunk`, …) |
| `runBranch` | derived from the project's key | the run branch, verbatim, in every repo (per repo: `repos[].runBranch`). Derived, it is `feat/<key>-<repo>`, where the key is the ticket reference `project` names, by the rule in "Parallelism comes from declared files" |
| `deliver` | `'incremental'` | `'incremental'`: after each landing, push the landed SHA to the repo's run branch (fast-forward only, from a ship worktree, hooks never bypassed) and open or update its draft PR. `'end'`: nothing reaches the remote before the terminal slot. Per repo: `repos[].deliver` |
| `shipOnHalt` | `true` | on a halt, push what landed, open the draft PR if it is missing, and post a status comment on it (the reason, what landed, what is open, what to fix, how to resume), even under `deliver: 'end'` |
| `draftPr` | `true` | open the repo's PR as a draft after its first landing; `false` pushes without opening a PR before the terminal slot |

#### Start-up checks and the preview

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `preflight` | `true` | execute runs: before any hydration or implementer, every agent type the run can dispatch answers one trivial haiku prompt (below); `false` skips it |
| `requireHook` | `null` | `{name, check, fix?, raw?}` — refuse to execute unless a tool hook is installed and registered in this session (below) |
| `skipHookCheck` | `false` | explicit, logged escape hatch for `requireHook` |
| `maxToolLatencySec` | `15` | execute runs: the session probe refuses to start when a trivial Bash call waits this long before it runs (a PreToolUse hook hanging until its timeout, paid on every command of the run); from 8 s it warns. `0` never refuses |
| `environmentChecks` | `[]` | `[{name, run, timeoutSec: 30, when: ['start', 'stall'], fix}]`: the project's own prerequisites (below) |
| `builtinEnvChecks` | `true` | the built-in checks, listed below. See "Environment checks" |
| `estimatePerTaskMin` | `{low: 40, high: 110}` | preview only: the minutes per task the wall-clock `estimate` assumes; a number sets both bounds |

**`preflight`.** Before any hydration or implementer, every agent type the run can dispatch
answers one trivial haiku prompt, in parallel. That is each project repo's owner, its enabled
specialists, the reviewer, the resolve-rung scouts, and the `finalCheck` agent.

- A silent type is probed once more. Any still silent refuses the run as
  `agents_unavailable`, naming the types.
- When the root or a checkout lies outside the checkout the session runs in (the session
  probe's `SESSION` line), each agent type that edits files also writes one file there with
  its Write tool, and deletes it. Those are the repo owners, built-in ones included, and the
  specialists. Claude Code refuses an agent's edits outside the worktree a worktree session
  runs in. So a refusal stops the run as `write_refused`, before any implementer.

**`requireHook`.** `raw` (e.g. `'rtk proxy'`) is the prefix that runs a command with its
output uncompressed. Implement and gate prompts tell the agent to re-run a command as
`<raw> <cmd>` when its output is empty, garbled or contradicts its exit code. Without `raw`,
they carry the same rule without a command.

**`environmentChecks`.** The project's own prerequisites, such as a browser the tests drive or
a local service, checked like the built-ins.

- `fix` is what the refusal or halt tells the user to do.
- `run` is shell from config, trusted like `gate.run`.
- `timeoutSec` is capped at 85 (the checks share one 90-second deadline), with a warning.
- Names that start with `commit:` or `remote:`, and `power`, belong to the built-ins. A check
  named so is ignored, with a warning.

**`builtinEnvChecks`.** Per repo, three checks, each under a portable time limit
(`perl -e 'alarm …'`; stock macOS has no `timeout`):

- `commit:<repo>`: a signed empty commit in a scratch worktree added without a checkout,
  hooks skipped, thrown away.
- `remote:<repo>`: `git ls-remote origin HEAD`.
- `push:<repo>`: `git push --dry-run` to a probe branch, hooks off. Reading a remote is not
  pushing to it. A read-only key or token, or a `pushurl` that differs from the fetch URL,
  fails every ship mid-run.

And two more:

- `shell:cd`: a plain `cd /` in the agents' own shell. One aliased to a command they do not
  have, such as zoxide's `--cmd cd`, sends every `cd` an agent improvises elsewhere. The
  refusal names the fix.
- On macOS, `power`: on battery, a warning at start, and again at a stall below 20%. Never a
  refusal.

**The canonical `requireHook`** is [rtk](https://github.com/rtk-ai/rtk). It condenses every
Bash result before it reaches an agent:

```js
{ name: 'rtk hook claude', check: 'command -v rtk && rtk hook check "git status" | grep -q "^rtk "', fix: 'brew install rtk-ai/tap/rtk && rtk init -g', raw: 'rtk proxy' }
```

A run that would dispatch dozens of agents without it reads raw output everywhere. So
refusing is cheaper than running.

**The session probe** (execute runs) is the other side of hooks. The indexer makes two Bash
calls, one after the other. It reports how long the second waited, plus each checkout's root,
its current branch and `$HOME`.

Every agent inherits the session's PreToolUse hooks, and a run makes hundreds of Bash calls.
So one hook hanging until its timeout costs hours that look like slow builds. A six-task run
once spent 6.4 of its 9.2 hours waiting on a 30-second hook before every command.

- Past `maxToolLatencySec`, the run refuses to start as `slow_tool_calls`.
- The replanner always sees the measured number.
- The roots make every path the run publishes (the ledger, the gate's PR body, crystallize's
  header) repo-relative, with the home directory as `~`.

#### Paths

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `root` | — | the workspace root, an absolute path (`/grimoire:orchestrate` passes it); see below |
| `deltaPath` | beside the spec | the design's delta, what it changes in stored data (below) |
| `designPath` | beside the spec | the design's screens, a folder of artboards (below, "The drawn screens, and a person's tests") |
| `memoryDir` | `memory` | `harness.md` + `agents/<agent>.md` |
| `runsDir` | `runs` | where run ledgers are written: on the branch `harness/run-<date>-<slug>`, cut from the remote's default branch and pushed to it |
| `briefsDir` | `workflows/briefs` | where the dispatch briefs live |
| `personasDir` | `workflows/personas` | where the review lenses live |
| `scriptsDir` | next to `briefsDir` (`…/scripts`) | where the journal writer's and the ship lock's files live (`journal-writer.sh`, `ship-lock.sh`); a missing or altered file makes the run carry that text inline |
| `stagesDir` | `<briefsDir>/../dist` | where the engine's built stages are (`reconcile.js`): the build directory beside the briefs, `workflows/dist` by default. A stage that cannot run refuses the run before any dispatch (`engine_incomplete`) |
| `worktreeDir` | `.worktrees` | where parallel lanes are checked out |
| `pluginRoot` | — | the plugin's absolute root, for the scripts outside `workflows/` (below) |

**`root`.** Every brief names it and reads its file by absolute path. Every verbatim script
(journal, ship, seal, SYNC, environment check, reconcile) changes to it first. So an agent
dispatched while the launching session sits in another folder still finds the run dir, the
repos and the engine's scripts. Without it, prompts keep their relative paths.

**`deltaPath`.** The delta sits at `docs/specs/<date>-<topic>.delta.json`, beside
`<date>-<topic>-design.md`; any other spec `<stem>.md` has `<stem>.delta.json`.

- The index agent says whether it exists (`deltaFound`). None is normal: a design that
  changes no stored data has none.
- One with a `measured` block counts as none. It records what a prototype's branch did, and plans
  nothing for this run.
- Inside one of `repos`, the kept unplanned changes are committed on that repository's run
  branch. Outside them all, they are written in place.

See "The data model: unplanned changes, resolved and reported".

**`pluginRoot`.** `maxCost` runs `<pluginRoot>/scripts/economy/runs.mjs`. The orchestrate
skill passes it, because it runs a copy of `workflows/` only. Without it, the engine looks two
levels above `scriptsDir`, which is the plugin only in its own tree.

#### Budgets

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `maxOutputTokens` | — | cost fuse: this run's output tokens, counted across resumed sessions; reaching it halts as `budget_exhausted` |
| `maxCost` | — | cost cap: what this run really costs, in effective tokens, counted across resumed sessions (below); reaching it halts as `budget_exhausted` |
| `budgetFloor` | `80000` | stop dispatching when the turn's remaining token budget drops below this |
| `economy` | `{loopGuard: 'shadow'}` | the token economy's stuck watch (hooks/README.md, "The stuck watch"); see below |

**`maxCost`.** Effective tokens are input, cache reads and writes, and output, weighted as in
`scripts/economy/pricing.mjs`. They are counted across resumed sessions from Claude Code's
transcripts. The cap needs the journal and a `runId`. Without them, or with no transcript
readable, the cap is blind and never halts.

**`economy`.** The hook reads three keys:

- `loopGuard`: `shadow`, `on`, `off`. Under `on`, a stuck agent is told: a redirect, then a
  BLOCKED line. A watch-blocked BLOCKED, whose summary starts `STUCK WATCH <id>:`, goes to the
  resolve rung with the watch's record.
- `loopGuardThresholds`: pins any threshold.
- `facts`: `on`, `off`: learned environment facts (hooks/README.md). With facts on, the
  harness-context loader renders the run's repos' facts once. (The loader is
  `scripts/harness-context.mjs`, one command run from the root that also reads the memory
  stores and the earlier ledgers.) Every implementer, fix and gate brief of a repo then carries
  its block under "## Learned environment facts", the same for the whole run.

The engine reads the rest:

- `judgeAfterMin` (`10`): while a writer has been in flight this long, a `stuck-judge`
  dispatch (`briefs/stuck-judge.md`) runs every `judgeEveryMin` (`5`), one at a time, on
  `judgeModel` (`haiku`). It rules on the hook's pending requests and journals one `stuck`
  event per verdict:
  - under `on`: `redirect` on an agent's first segment and `block` on a later one, the step
    the hook takes;
  - under `shadow`: `would-redirect` and `would-block`;
  - `spared`.
- `sidecallBudgetUsd` (none) stops the judges once they have spent it: in USD with `prices`
  (`{haiku, sonnet, opus}`: USD per million effective tokens), or in effective tokens without.

`loopGuard: 'off'` dispatches no judge. The timer needs `agentTimeoutMin` > 0.

#### Tracker

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `claim` | — | `{identity}` — claim issues at hydration, never build one someone else started, release what did not land |
| `trackerStatus` | on | moves each tracker issue as the run goes, on any tracker (`briefs/status.md`); see below |

**`trackerStatus`** moves each issue through these states:

| State | When |
| ----- | ---- |
| **in progress** | when its implementer starts (again when a replan retries it) |
| **in review** | once it has landed |
| **blocked** | with a comment saying why, when it fails or blocks, and at the end for an issue the run started and did not land |
| **Done** | left to the PR merge |

- Moves are batched into one cheap dispatch at a time and never hold the loop up.
  `result.trackerStatus` counts them.
- `false` turns it off. `{names: {inProgress, inReview, blocked}}` names the project's own
  states.
- A kind the tracker cannot show is never asked for. On GitHub Issues (a tracker hint naming
  it or `gh`, and no Projects board), **in progress** and **in review** are known up front.
  `{unsupported: [...]}` lists any tracker's own. A status agent that answers `unsupported`
  adds to them.
- With `claim`, hydration's claim is the in-progress move, and the release leaves a blocked
  issue blocked.
- Under `branchModel: 'project'`, an issue lands when its issue PR merges into the project branch:
  it moves to **in review** then, never Done. Done comes with the final PR's merge into the base,
  whose closing lines take the closing keyword for every issue, whatever the tracker. Check the
  tracker's own GitHub automation per target branch (`workflows/project-branches.md`).

#### Journal and saved state

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `telemetry` | `{enabled: true}` | the decision journal: `{enabled, dir: '.grimoire/runs', flushEvery: 40, flushBytes: 3000}` (a chunk goes at whichever comes first; `retentionDays` is read by `/grimoire:logs`) |
| `runId` · `runMeta` | set by `/orchestrate` | `runId`: the journal directory name (below). `runMeta`: `{grimoireVersion, briefsHash, personasHash, configHash}`, which every event of the run is tagged with |
| `resumeState` | — | the `checkpoint` of the run's newest local `run.json` (below). See "Resume" |
| `trustNewerMarker` | `false` | `true` takes the higher of each run-level counter from a verified PR marker NEWER than `resumeState` (below). See "Resume" |
| `freshStart` | `false` | `true` starts over on purpose (below) |

**`runId`** is letters, digits, `.`, `_` and `-` only, and never only dots. An invalid one is
ignored with a warning, and the journal starts a new dated run directory.

**`resumeState`.** The engine also reads each run branch's PR state marker itself.

- The run-level counters (attempt, replans, fix rounds, sequence, spend) come from
  `resumeState` when there is one, whatever the markers say. Else they come from the newest
  verified marker. They are bounded either way.
- The landed tasks come from both. Each is absorbed only when it is an issue of the project
  (or this run's replan task) and its SHA is verified on the run branch.
- Learnings come from `resumeState` only.

**`trustNewerMarker`.** The counters are attempt, sequence, replans and fix rounds spent, and
output tokens. It is for the case where this machine's `run.json` is behind a run that went
on elsewhere. Each counter stays bounded as a marker's.

It is off by default: a PR body anyone with write access can edit never sets the budgets on
its own.

**`freshStart: true`**:

- `resumeState` and every PR state marker are ignored.
- Nothing is absorbed: landed work is built and reviewed again.
- The budgets start at zero.
- No branch is created, moved or reset. An execute run refuses as `run_branch_exists` when
  origin already holds a run branch with commits not in the base: pass a `runBranch` origin
  does not have.
- A value that is not a boolean is ignored with a warning.

#### Mechanical steps

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `pullPayloads` | `true` | a fast path for the scripts of the mechanical steps (below). `false` sends the full script alone |

A journal flush, ship, seal, SYNC, environment check or ledger whose script is 1.5 kB or more
leads with a ~1.2 kB fast path:

1. It takes the full script from the agent's own saved prompt
   (`<config dir>/projects/…/subagents/…/agent-<id>.jsonl`).
2. It checks its SHA-256 against the engine's.
3. It runs it with `sh`. Only that exact script can run, whatever file the search finds.

So the agent never retypes the script or its base64. About 1 dispatch in 10 mis-copied a
payload, and the typing was most of each dispatch's output.

- No transcript, no `node`, no `sha256sum`/`shasum`, or a script that differs →
  `PULL missing`, nothing done, and the agent runs the full script as before.
- Once a journal flush confirms it, journal chunks grow to 12 kB (`PULL missing` brings them
  back).
- The fast path is the dispatch's first action. Its brief is read only on `PULL missing`.

Every mechanical step, with or without a fast path, replies with the lines its script printed,
verbatim (`output`). The engine reads its receipt from them: a scribe that mapped lines onto
per-step fields got 6 receipts of 13 wrong on a live run.

#### The learning step

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `crystallize` | `'after'` | when the learning step runs after a run that opened PRs (below) |
| `crystallizeModel` | `'sonnet'` | the learning step's model, inside the run or after it (below) |
| `crystallizeIsolation` | `true` | the runtime isolates crystallize in a worktree of the session's repository (below) |
| `upstreamIssues` | `true` | `false` (a sandbox or a test run): crystallize names each grimoire defect it finds in its report's Upstream section and files no issue on the plugin's repository |

**`crystallize`.** When the learning step runs after a run that opened PRs. Under `'after'` (the
default) and `'signal'`, it runs only when the run itself produced something to learn from: a
replan or learning, a fix round, an escalation, a context question, a precheck failure, an
overturned or harness finding, a late or wedged writer, an environment failure, a halt.

- `'after'`: never inside the run. The run ends at its ledger and returns `harness.next`: the
  learning step's brief, built from the run's logs (its signals, the findings its fixes
  answered, the ledger, the journal). `/grimoire:orchestrate` launches it in the background
  once it has reported the run. On a live run it was 13.8 of 23.9 minutes.
- `'signal'`: runs it inside the run, on the same condition.
- `'always'`: inside, after every run with a PR.
- `'off'`: never.

A clean run writes its ledger and leaves crystallize for when the PR's review threads settle.

**`crystallizeModel`.** The learning step works from the run's logs, bounded to about 30 tool
calls. On opus it once spent 80 re-deriving costs from agent transcripts.

**`crystallizeIsolation`.** The session's repository is the orchestrating one when the run is
launched from its root (as `/grimoire:orchestrate` does). Set `false` for a `root` that is not
the session's repository: crystallize then creates its own worktree of the root from its
header.

#### Read by other tools, not the loop

| Input | Default | Meaning |
| ----- | ------- | ------- |
| `guard` | — | not read by the loop: the `PreToolUse` guard hook's config (`hooks/README.md`) |
| `graph` | `{enabled: true}` | not read by the loop: the code graph's config, `{enabled, repos?, dir: '.grimoire/graph', exclude?, maxFileKB: 512}` (`tools/graph/README.md`); scouts use it for research, never for what code does |
| `manager` | — | not read by the loop: the manager briefing's config (`skills/manager/SKILL.md`), bound and probed by `/grimoire:setup` (its manager section), `{sources: [{id, category: 'tracker' \| 'prs' \| 'runs', kind, hint?, readOnly?: 'endpoint' \| 'flag' \| 'admin-group' \| 'permission-rule' \| 'guard', scope?, verifiedAt?}], urgent: {priorityAtMost: 2, dueWithinDays: 2, blocksAtLeast: 2, stalledDays: 5}, priorityLabels? (label → 0–4, case-insensitive; replaces the defaults priority: urgent/high/medium/low, P0–P3, critical), repoLabels?, maxItemsPerSource: 200, schedule?: {kind: 'desktop-task' \| 'cron', when, taskId?, verifiedAt?}, share: null \| {kind: 'linear-document' \| 'github-issue' \| 'slack-canvas', target, hint?}, budgetUsd: null}` (below) |
| `prototype` | `{maxMinutes: 60, maxOutputTokens: 500000, conversations: false}` | not read by the loop: the prototype skill's cap and its one opt-in (`skills/prototype/SKILL.md`), `{maxMinutes, maxOutputTokens, conversations}` (below) |
| `videos` | `{look: 'grimoire', personas: []}` | not read by the loop: what the videos wear and who speaks in them (`tools/reel`), `{look: 'grimoire' \| <app name>, personas: [{id, name, role, voice, color, speed?}]}`, set by `/grimoire:setup` (below) |

**`manager`**, field by field:

- `readOnly` says what holds a source read-only today: the vendor's read-only endpoint, a
  `--read-only` flag, a read-only account, permission rules (`gh` for issues), or only the
  guard's MCP rule and the scout's instructions (a claude.ai connector, a `gh` PR source).
- `verifiedAt` is when the source last passed setup's probe after being added or changed.
- `priorityLabels` maps GitHub labels to Linear's 0–4 priority scale. `repoLabels` maps a tracker
  label to a `repos[].name`.
- `share` is the opt-in shared post, `null` by default (nothing shared), chosen at setup.
  - It is one rolling post the team reads, which every briefing replaces, found again by its
    `grimoire:manager-briefing v1` marker.
  - It is a Linear document in the project or team `target` names, a GitHub issue in `target`
    (`owner/repo`, labelled `grimoire-briefing`), or a Slack canvas (`target` its id, or
    before the first share the channel it is for). Each goes through the vendor's own tool
    (`hint`).
  - `manager.mjs share-body` renders it in Markdown from the briefing's view model, without
    the new and changed badges (one person's ledger), cut to a GitHub issue's limit.
  - It is the manager's only write, made by the main session. A failure is listed in the
    local briefing, never filed.
- `schedule` is opt-in, set up by setup's schedule step, and run under the user's own Claude
  login, never an API key.
  - It is a desktop scheduled task (`taskId`), or a crontab line the user installs
    (`claude -p '/grimoire:manager scheduled "<project>"' --permission-prompts none` behind
    `env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN`, never `--bare`).
  - Its permission allow rules name the version-pinned plugin root, so re-run
    `/grimoire:setup` after `/plugin update`.
  - `when` is a cron expression in local time (`30 8 * * 1-5`) or text (`weekdays 08:30`).
    `verifiedAt` is when its headless probe last passed.
  - The session headline reads `when` for "stale": one interval past the briefing, a week for
    a cron restricted to some days other than weekdays, weekdays skipping the weekend, plus 15
    minutes.
- `budgetUsd` (the user's call, `null` for none) becomes the cron line's `--max-budget-usd`. A
  desktop task takes none.

Without the block, `/grimoire:manager` reads the tracker from `toolHints.tracker`.

**`prototype`**, field by field. `/grimoire:prototype` reads it through `scripts/project-config.mjs`,
and a missing field takes its default.

- `maxMinutes` (60) and `maxOutputTokens` (500000) cap each variant, A and B apart. Time runs
  from the variant's first dispatch. Output tokens are the sum of its dispatch results' usage.
  Both are compared before each slice, so a variant ends at most one slice past either.
- `conversations` (false) makes past conversations a source of the self-roast. A read-only
  `codebase-scout` then searches this project's own sessions under `~/.claude/projects/`, and
  each answer cites the session and its date. It stays off until the owner turns it on.
  `/grimoire:setup` asks it once.

**`videos`**, field by field. A missing field takes its default.

- `look` (`'grimoire'`) is what the videos wear: grimoire's own look, or an app's name from the
  `sigma` block. Setup asks it only once Sigma has built a board.
  - For an app, the step that renders first maps the app's design system onto the scene tokens:
    `node <plugin root>/tools/reel/reel.mjs look --catalog <capture>/site/data/catalog.json --root <the app's repository> --out <reel folder>/look.json`.
    The capture folder and the repository come from the app's entry in the `sigma` block.
  - Then `reel render <reel.json> <out.mp4> --look <look.json>` renders in it.
  - The mapping is the design's D14: the background, the panel, the ink, the muted ink, the rule,
    the accent, the four tones by hue, and the faces from the repository's own font files (8 MB
    each at most).
  - Each tone, the accent and the muted ink get their own on-colour, for a pill's text and a mark:
    the app's text colour that reads best on it, else pure black or white.
  - Every text pair holds 4.5:1. When the ink fails it on the background, the surfaces fall back to
    grimoire's. The accent and the tones on the background are shown in the contrasts, with no floor.
    Every fallback is named in `look.json` and again in the render's report.
- `personas` (`[]`) changes the five voices of the videos: Ava, Iris, Marc, Leo and Nora.
  - Each entry is `{id, name, role, voice, color, speed?}`: `voice` is a Kitten voice
    (`grace`; `/talk voices` lists the 11), `speed` from 0.5 to 2.
  - An entry replaces the default of the same `id` (`po`, `design`, `arch`, `lead`, `qa`), or
    adds a persona.
  - The step that writes a storyboard copies the list into its `personas`, which the engine
    already reads that way.

## How a run flows

```mermaid
flowchart TB
    spec["specPath — roast"] --> gate
    plan["planPath — to-plan"] --> gate
    proj["project — to-issues (the WHOLE project)"] --> gate
    repos["repos — name · path · agent · tags · gate"] --> gate
    gate{{"INPUT GATE (in-script)\nall four set?"}}
    gate -- "any missing" --> ref1["REFUSED — missing_pipeline_inputs\nnothing dispatched"]
    gate -- "all present" --> idx["PHASE A: SLICE INDEX — one agent\nverify spec &amp; plan exist · project has slice-tagged issues\nlist EVERY issue: id · repo · state · dependsOn — NO bodies\ndone/canceled issues ABSORBED (count as landed deps)\nRECONCILE: tasks an earlier session landed (resumeState and the draft PR's\nstate marker) verified on the run branch, not in the base → absorbed, never rebuilt"]
    idx -- "inputProblems" --> ref2["REFUSED — invalid_pipeline_inputs\neach problem named · nothing dispatched"]
    idx -- "requireHook configured &amp; failing" --> ref3["REFUSED — required_hook_missing\n{skipHookCheck:true} overrides, loudly"]
    idx -- "a run branch it cannot build on\ndiverged · behind · freshStart on a taken branch" --> ref6["REFUSED — run_branch_diverged ·\nrun_branch_behind · run_branch_exists\neach problem and its fix"]
    idx -- "an environment check fails\nsigned commit · remote · environmentChecks" --> ref5["REFUSED — environment_unavailable\neach failed check and its fix"]
    idx --> ctx["HARNESS CONTEXT — cheap, read-only (execute only)\nmemory stores verbatim + prior run-ledger learnings\n→ pasted into every brief"]
    ctx --> exec{"execute:true?\n(preview is the default)"}
    exec -- "yes · an agent type does not answer the preflight" --> ref4["REFUSED — agents_unavailable\nthe unresolvable types named · {preflight:false} overrides"]
    exec -- "no" --> prev["PREVIEW — dependency DAG, startable issues,\nper-repo review panels, resolved repo config,\nthe resume proof (reconciled read-only),\nwall-clock estimate of what is left"]
    exec -- "yes" --> disp["CONTINUOUS DISPATCH — no wave barrier\nstart EVERY issue whose own dependsOn landed\nslice → downstream-unlocked → id · ≤ maxPerRepo in flight\nhydrate just-in-time, or hydrateAhead while blockers run\ndisjoint files → worktree lanes · nothing into a FENCED repo"]
    disp --> race["RACE — first settle wins\nper task: lifecycle below\nlanded → dependents unblock · failed → blocks only its dependents\nlate ≠ dead: past its soft limit a dispatch is still awaited\na writer past its hard limit is WEDGED and fences its repo\n3 consecutive quick agent deaths → stop dispatching, drain"]
    race -- "rescan IMMEDIATELY" --> disp
    race -- "landed · deliver: incremental" --> ship["SHIP — haiku, own worktree, never blocks the loop\none at a time per repo (the ship lock) · bounded (540 s)\npush the landed SHA to the run branch (fast-forward, hooks run)\nonce the push landed: open or update the DRAFT PR + its state marker\na PR out of draft is the gate's: nothing pushed, nothing rewritten\njournal flushed: the landing is durable"]
    disp -- "QUIESCENT: work stuck behind failures" --> envq{{"ENVIRONMENT CHECK\nafter BLOCKED · DIED · late · a failed push\na failure is re-checked once"}}
    envq -- "ok · or its re-check passed (transient)" --> replan["REPLANNER — A* from CURRENT state\nrevised tasks re-enter the DAG fully specified\nnever requeues into a fenced repo\ncause: code spends a replan · harness free up to maxReplans"]
    envq -- "fails its re-check too · no replan spent" --> halt
    replan -- "REVISE" --> disp
    replan -- "HALT (reason) · cause: environment" --> halt["HALT — kind: environment · wedged · harness · budget · input · or none\npush what landed · open the draft PR if missing (shipOnHalt)\nSTATUS COMMENT: reason · landed / open · what to fix · how to resume\na PR out of draft: the status comment only"]
    disp -- "QUIESCENT: only WEDGED writers left" --> halt
    halt --> ledger
    disp -- "QUIESCENT: project DRAINED" --> final["ONE FINAL WAVE — environment check, then terminal slots,\nrepos in PARALLEL: sweep → (SYNC) → gate → the draft PR marked READY → seal\ndiagram below"]
    final -- "slot failed → held, retries at next full drain" --> disp
    final -- "all green" --> check["FINAL PASS — optional cross-repo check"]
    check --> ledger["LEDGER — cheap, own worktree\nruns/&lt;date&gt;-&lt;project&gt;.json · every execute run"]
    ledger -- "ready PRs exist · something to learn" --> cry["LEARNING STEP — handed back (harness.next)\n/grimoire:orchestrate launches it after the run, in its own worktree\nthe crystallize skill over the run's logs + every PR + ledger\nskills · memory · docs → ONE PR"]
    ledger -- "no ready PR" --> summary
    cry --> summary["SUMMARY — PRs · draftPrs · shipped · blocked · absorbed · resumedLanded ·\nadvisoryNotes · followUps · ungatedRepos · environment · guardChecks · reviewStats ·\ncontextResolves · replans + learnings · halt + kind · hydrationNotes"]
```

Replans, terminal slots and halts happen **only at quiescence**: nothing in flight, or nothing
in flight but wedged writers. That gives the coherence a wave barrier used to provide, without
its idle time.

A token-budget floor stops dispatching, lets in-flight work settle, then halts cleanly.

A repo with a failed task is never gated while that failure stands, even when nothing depends
on the task.

- The environment check and the replan come first.
- The repo gates (its PR marked ready) only once the failure has been replanned and landed.
  Repos without a failure gate as usual.
- If the replan halts or the budget is spent, the repo stays a draft. With nothing else left,
  the halt names each task that did not land and its repo
  (`exhausted replan budget (3) — PROJ-4 (api) QUALITY_FAILED did not land; api not gated`),
  and the status comment says why.

A halt pushes what landed and comments on the repo's draft PR. Any repo it left without its
gate and ready PR is listed in `ungatedRepos`.

Re-invoking `/grimoire:orchestrate` on the same project resumes from the saved state ("Resume"
below). The tracker alone cannot, because its issues close only when the PR merges.

### One task's lifecycle

```mermaid
flowchart TB
    impl["IMPLEMENT — the repo's owning agent\nTDD · incremental commits · reports baseSha/startSha/commits/headSha\nspec + plan in the brief — consulted BEFORE NEEDS_CONTEXT\nwork already on the branch → DONE, commits: [], landedBefore: its SHAs"]
    impl -- "NEEDS_CONTEXT (question)" --> scout["RESOLVE RUNG — read-only scout\nspec &amp; plan = established answers · ≤ maxContextResolves"]
    scout -- "answer → re-dispatch" --> impl
    scout -. "unanswerable → escalate" .-> esc["task fails → dependents blocked\n→ replanner when work is stuck"]
    impl -- "landedBefore = SHAs this run already reviewed" --> done
    impl --> pre["PRECHECK — haiku · one fact script, one Bash call\nrange · non-empty diff · no markers or stubs · footprint · ancestry\nlandedBefore not yet reviewed → that range is checked, no fix bought"]
    pre -- "FAIL → same implementer · ≤ maxPrecheckFixes" --> impl
    pre -- "PASS" --> par{{"reviewParallel: 'stages' (default)\nspec ∥ quality round 0 on the SAME head\na reviewer that runs commands does so in its own detached worktree"}}
    par --> specr["SPEC REVIEW — Spec Hawk (1 reviewer)\nfidelity to the task — every finding fixed"]
    par --> qr["QUALITY CORE — build-safety lenses in PARALLEL\nadversarial QA · + data-integrity on backend/infra tags\nonly what a DEPENDENT task would inherit gates here\nfirst review is ALWAYS the full core\nevery finding fixed · minor/nit-only round → guard, no re-review"]
    specr -- "findings to fix" --> fixs["FIX — same implementer · ≤ maxFixAttempts"]
    fixs -- "blocker/major → re-review (1 reviewer) · minor/nit only → guard" --> specr
    fixs -. "the fix moved HEAD → quality round 0 discarded,\nre-run on the new head" .-> qr
    specr -- "PASS" --> both{{"both stages PASS"}}
    qr -- "PASS" --> both
    both --> done
    qr -- "findings to fix" --> fix["FIX — same implementer\nfix brief = every finding, blocking first"]
    fix --> guard{{"GUARD — cheap · read-only · multi-reviewer stages, or a minor/nit-only round\nreads the fix's OWN diff (pre-fix HEAD‥new HEAD)\nverifies every finding truly fixed &amp; fix contained\n&amp; no test weakened (fact sheet of the fix diff)\nbinary — NEW defects stay the panel's job"}}
    guard -- "PASS — panel NOT re-run" --> both
    guard -- "RE_REVIEW · guard died → full panel again" --> qr
    done["DONE / DONE_WITH_CONCERNS / DONE_PENDING_GATE\nlane? → serialized integrate into the run branch\nunblocks dependents · ship + journal flush (non-blocking)\npolish left at the cap · follow-ups ride into the summary"]
```

### The final wave

```mermaid
flowchart TB
    drained["PROJECT DRAINED\n(nothing pending anywhere, nothing in flight —\nevery task landed &amp; integrated on its repo's ONE run branch)"]
    drained --> sweep["TERMINAL QUALITY SWEEP — per repo, all repos in PARALLEL\nSRE · privacy · slop · human interface · a11y · security · store review · runtime (by TAG)\nsubject: the ENTIRE integrated run branch — cross-task consistency,\nthe assembled user flow, release-readiness\nfix ⇄ guard ⇄ re-review loop as above (fixes commit to the run branch)"]
    sweep -- "FAIL → TERMINAL_REVIEW_FAILED\nheld · replanner · gate NOT paid" --> replan["scheduler blocks → replanner\n(slot retries at the next full drain)"]
    sweep -- "PASS" --> sync["SYNC — only in the repo that holds the design's delta\nafter the repo's pending pushes · haiku, one fixed script, no lock\nbrings the remote's delta commits into the run branch\n(a fast-forward, or a merge that changes only the delta)\nevery git step capped at 60 s · its receipt journaled"]
    sync -- "SYNC ok · SYNC none · or no delta here" --> gate
    sync -- "SYNC bad · no receipt\nthe gate runs its command, no push, no PR" --> shipfail["SHIP_FAILED — never a refused push\nungatedReasons: the receipt, for a person to merge and push"]
    gate["GATE + PR dispatch — after the repo's pending pushes\nrun the repo's gate command ONCE on the final tree\n(none configured, or gate.when does not match → skipped)\ntakes the ship lock · pushes the final head (fast-forward)\nbrings the draft PR's title and body up to the PR rules\nand marks it READY (opens it under deliver: 'end';\na PR already READY stays ready, its description rewritten over every task)"]
    gate -- "green" --> seal["SEAL — haiku, one fixed script, under the ship lock\nthe body's last line is exactly the state marker, else it is put back\nnothing else edited · the PR stays ready"]
```

The sweep runs **before** the gate, so its fix commits land before any tree-hash stamp is
paid.

| Failure | What happens |
| ------- | ------------ |
| A sweep or gate failure | A regular failure: the replanner can queue a repair task, and the slot retries at the next full drain. |
| A gate that cannot push or open the PR (its push or PR step failed, or the ship lock stayed busy) | It certified the tree but could not ship it. No code change fixes that, so it is never replanned. The repo is listed in `ungatedRepos`, with the reason in `ungatedReasons`, for a person to push. |

**The SYNC** (from 0.42.0, #99). In the repository that holds the design's delta, the ships
commit the kept unplanned changes on the remote run branch. The orchestrating checkout's run
branch never gets them. So between that repo's last ship and its gate, `sync:<repo>` runs one
fixed script (haiku, the ship brief's mode sync).

It reads the remote run branch. It brings in what that branch holds beyond the checkout's
branch, when that is the delta alone:

- a fast-forward: `SYNC ok mode=ff head=<sha>`;
- or a merge that changes only the delta: `SYNC ok mode=merge`. The delta changed on both
  sides is resolved as a ship's carry-forward resolves it.

`SYNC none` has nothing to bring (`remote=0`: no run branch there yet).

The checkout's own uncommitted copy of the delta (the design's, never committed; an
acknowledgement made in `serve`) would stop the merge. So it is committed first, alone, as the
gate's step 1 would have done. It is put back as it was if the merge fails.

The script takes no lock. By then the repo's ships are done, none of its tasks is pending or in
flight, and ships push from their own worktree. So nothing else writes that checkout.

- Every step that can wait on the remote or a hook (ls-remote, fetch, commit, merge, the
  delta's own step) is capped at 60 s. The whole script is capped by the ship deadline.
- The delta's path, which the repository names, reaches git only quoted and as a literal
  pathspec. No line the script prints holds it.
- Its one `SYNC` line is the receipt. The engine parses it, journals it (`sync`) and logs it.
- The gate prompt carries no SYNC step.

**When the SYNC cannot bring the delta in.** `SYNC bad step=fetch|merge|branch|other`, or no
receipt the engine can read, means the gate's push would be refused as a non-fast-forward.
`SYNC bad` covers:

- a remote it cannot read;
- a conflict it does not resolve, abandoned with the worktree as it was;
- another branch checked out;
- a remote that holds more than the delta.

What happens next:

1. A failed fetch and a missing receipt are tried once more.
2. Then the gate runs its command without its push, lock or PR step. It is not dispatched at
   all when the repo has no gate command.
3. The slot ends `SHIP_FAILED`, with the receipt as its reason in `ungatedReasons`, for a
   person to merge and push. Never a refused push.

A gate command that fails is still `GATE_FAILED`.

**The seal.** The gate retypes the state marker (up to 8,000 characters of base64) into the
final body, with no checksum. A mangled copy would surface only at the next relaunch, as an
unreadable marker.

So after a green gate, `seal:<repo>` runs one fixed script under the ship lock. It reads the
body back. When its last line is not exactly the marker the gate was given, the script:

1. drops the body's marker lines;
2. appends the marker (decoded and checked against its length and `cksum`);
3. edits the body and reads it back.

It touches nothing else, and never the PR's ready state: it is the one edit the loop makes to
a ready PR.

It is tried twice (`seal:<repo>~r1`). A seal that never succeeds is logged, not a failure of
the slot. It costs at most a resume on another machine (this machine's `run.json` still holds
the state).

### Project branches

A repo with `branchModel: 'project'` lands each task as a small PR into its project branch, and
runs the full gate only on the final PR (`workflows/project-branches.md`). Off by default: a repo
without the key runs exactly as above.

| Step | Under `branchModel: 'project'` |
| ---- | ------------------------------ |
| Run branch | `project/<key>`, with no repo suffix (`runBranchPrefix` changes the prefix; `runBranch` names it outright, a milestone's for instance) |
| Dispatch | every task runs in its own lane, on a branch `issue/<key>/<task>` that never starts with the project prefix; the lane is cut from the run branch, which is created from origin's or the base when missing |
| Landing | `issue-pr:<task>` (`briefs/issue-pr.md`) replaces the integrate step, serialized per repo: it cuts the project branch on origin when missing, runs `gate.targeted` in the lane, pushes the lane, opens its PR into the run branch (`Part of <KEY>`, never a closing keyword), waits for its checks, queues `gh pr merge --auto --merge`, waits for the merge, then fast-forwards the checkout's run branch to origin's. The landed head is the merge commit. Its soft time limit is at least `mergeWaitMin` + 30 minutes |
| A failed issue PR | its targeted gate or a check failed: `ISSUE_PR_FAILED`, a code failure the replanner sees; not merged within `mergeWaitMin`, a conflict or an error: `MERGE_CONFLICT`, as before. The lane, its branch and the PR stay: a retry of the task resumes them |
| Ships | as before: the push is a no-op, origin already holds the merge; the draft final PR lists each task with its issue PR |
| Final wave | `base-merge:<repo>` (`briefs/base-merge.md`) first merges the base into the run branch and pushes it; one it cannot merge ends the slot `SHIP_FAILED`, for a person. Then the sweep, with the `merged-tree` guard beside the repo's lenses, the full gate and the final PR, as before. Its closing lines take `Closes <KEY>` for every issue |
| Auto-merge | the final PR follows `autoMerge`, with a merge commit, and only while no PR into the project branch is open: the step lists them (fail closed), waits for the required checks within its deadline, lists them again right before, and merges at once or not at all (`step=open-prs`, `step=pending`). An issue PR left open never keeps a queued merge |
| Resume | a landed task is found as before (the state marker, the checkpoint). One whose issue PR merged after the run stopped is redone in its lane, finds its work already there, and its issue PR step finds the merge: nothing lands twice |

The forge has to allow it: CI and required checks on `project/**`, merge commits and auto-merge,
no up-to-date rule on `project/**`, and pushes to the project branch for the identity the loop
runs as (its creation, the merge of the base, the sweep's fixes). One it refuses fails the step
that needed it, with the reason.

## Why it is shaped this way

**Reviews are split by scope.** A landed task unblocks its dependents. So per-task review
gates exactly what a dependent would inherit: fidelity (Spec Hawk), plus a build-safety core
(adversarial QA, and data-integrity on backend/infra-tagged repos).

The polish and compliance lenses judge the *integrated* feature. So they run once per repo, at
project end, over the whole run branch. Implementation never pays a gate.

**Every finding is fixed. Severity decides how the fix is checked, not the verdict flag.**

- Every finding goes back to the same implementer, `minor` and `nit` included. Blocking ones
  come first in the fix brief.
- A round that carried a `blocker` or `major` ends on a re-review (or the guard, on a
  multi-reviewer quality stage). One still open when the fix rounds run out fails the stage.
- A round that carried only `minor` and `nit` findings ends on the guard, in every stage, with
  the repo's `check` command. It never buys a panel re-run by itself.
- A minor or nit still open at the cap, or one whose fix the implementer could not make, goes
  to `advisoryNotes` for a person. It never fails reviewed code.
- A minor or nit the reviewer marks `outsideChange` (pre-existing code the diff does not touch)
  is not fixed here. It goes to `followUps`, to file as a tracker issue and name in the PR.
- A reviewer that returns FAIL with no finding at all is unverifiable. So it gates anyway,
  carrying its summary as a synthesized major.

**The guard exists because re-reviews are expensive.** The first review of a stage is always
the full panel. After a fix, one cheap agent reads the fix's own diff and either passes the
stage or sends it back to the panel. It is binary on purpose: finding *new* defects stays the
panel's job.

**Do the changed tests fail without the change?** An implementer is told to watch its test fail
first, and only its word says it did. So it returns `focusedTest`, the one command that runs the
tests it changed. One reviewer of the first quality round (break-it, else the spec hawk, else the
first lens) runs `scripts/red-proof.mjs` with it. In a worktree of its own, the script:

1. runs the command at the head, which must pass;
2. puts every other file of the change back to how it was;
3. runs the command again, which should now fail.

The reviewer returns `redProof`, and the engine counts it and journals a `red-proof` event. Nothing
gates on it. What it cannot show:

- A command going red says at least one changed test needs the change, not that each one does.
- Tests kept inside a source file cannot be set apart from it: not run.
- A repository whose proof timed out (240 s for the setup and both runs) is not asked again in that run.

The same reviewer gets the fact sheet below for the whole change, so a first build that loosened a
test that was already there is caught too.

**A fix must not weaken a test.** Loosening the test that exposed a finding is the cheapest
way to make the finding go away. And the whole-task diff a re-review reads cannot show it: a
test the task added and a fix then weakened reads as one weak test, added.

So every fix a review sends back (spec, quality, terminal sweep) gets a fact sheet. One fixed
command (no model) builds it from the fix's own diff. It lists:

- the test files that existed before the fix and that it deleted;
- the assertions it removed from them;
- the skips or focus markers it added.

Who reads it:

- The guard reads it and sends an unjustified weakening to the panel (`test weakened:`).
- In a re-review round, exactly one reviewer gets it (break-it, else the spec hawk, else the
  first lens), with the findings the fix answered. It raises it as a blocker unless one of
  them asked for that test change.
- That round's verifier is handed the fix diff too, since the whole range cannot show a
  removed line.

The lines are path and keyword candidates, so the agent judges them (`briefs/guard.md`,
`briefs/review.md`, `briefs/verify.md`).

**Failures are information.** A failed issue blocks only its dependents. When the scheduler is
stuck, the replanner searches from the current state rather than restarting the original
plan. It returns `learnings`, which are folded into every later hydration and into the run
ledger the next run reads. See the `adaptive-replanning` skill.

The replanner also names the failures' `cause`. Only a code cause spends the replan budget:

| Cause | What happens | Why |
| ----- | ------------ | --- |
| code | spends a replan | |
| environment (a hung tool or hook, a locked commit signer, a machine asleep) | halts the run with `kind: 'environment'` | requeuing the same work into the same machine fails the same way |
| harness (an agent that died or ran late, a lane that would not merge) | free up to `maxReplans` times, then charged | so a harness loop still ends |

A HALT it decides on a harness cause carries `kind: 'harness'`.

Silent reviewers never reach the replanner at all:

1. When a reviewer of a stage returns nothing, that persona alone is retried once.
2. If any lens is still missing, the stage fails closed and the run halts as
   `reviewers unavailable`, naming the lens.
3. No replan is spent. The task is reported `REVIEWERS_UNAVAILABLE`: never as failed review,
   and never passed on the surviving reviewers.

**Parallelism comes from declared files.** `dependsOn` decides what is *ready*. Declared
`files` decide what may run *together* in one repo.

- Disjoint footprints get their own worktree lane.
- Overlap, or an undeclared footprint, is held until the conflict clears.
- A task running alone in its repo works directly on the repo's run branch, never on its
  tracker branch.

The run branch is named `feat/<key>-<repo-slug>`, deterministically, so every session of a run
(a resume included) builds on the same one. `runBranch` names it outright.

The key is the ticket reference `project` names. The first rule that matches wins:

1. `owner/repo#N`.
2. Else `#N` (as `issue-N`).
3. Else a tracker URL:
   - an issue or pull/merge request URL counts as `owner/repo#N`;
   - a Jira or Linear URL gives its key;
   - a GitHub project URL (`/orgs/<org>/projects/7`, `/users/<user>/projects/7`) or a GitLab
     group's epic or milestone counts with its owner (`acme/projects/7`: two owners' project 7
     once shared `7`);
   - any other URL gives its trailing number.
4. Else a bare `ABC-123`, but only as the whole text, at its start, inside `[ ]` or `( )`, or
   at its end after a separator (`—`, `–`, `:`, `|`, ` - `: "Auth rewrite — PROJ-700"). And
   never with a prefix that names a standard, a model, a period or a version (`UTF`, `UTF8`,
   `ISO`, `SHA`, `HTTP`, `HTTPS`, `RFC`, `ES`, `TLS`, `SSL`, `IPV`, `CVE`, `SOC`, `GPT`,
   `COVID`, `AES`, `RSA`, `WCAG`, `IEC`, `IEEE`, `ECMA`, `ANSI`, `NIST`, `FIPS`, `OWASP`,
   `Q1`–`Q4`, `H1`, `H2`, `S1`, `S2`, `FY…`, `CY…`, `V<n>`). So "Migrate to UTF-8 and ISO-8601
   dates (PROJ-12)" keys on `PROJ-12`, never `UTF-8`, and "SOC-2 audit" and "SOC-2 logging"
   are two projects.
5. Anything else falls back to the whole project text (accents folded, other characters
   collapsed to dashes; nothing sluggable left becomes `x<hash>`).

Why it matters: a 0.8.0 run's project was a sentence, so its branch was too. A relaunch
worded differently would have built on another branch and missed its PR. Now `acme/site#3`
and a sentence that starts with it share `feat/acme-site-3-<repo>`.

A verified PR marker written for another wording of the same key is used, and logged with that
text, before anything lands. If it is another project, relaunch with `runBranch` set.

Lane merges into the repo's single run branch are serialized. A merge conflict is a
first-class `MERGE_CONFLICT` failure routed to the replanner: a reviewed diff is never silently
rewritten.

**Progress is kept on the remote and on disk, not in the session.** A 0.8.0 run of ten issues
built seven of them over about 29 hours and three attempts, and opened no PR. Every halt threw
away what the session knew, and nothing had been pushed. Now each landing is pushed to a draft
PR and flushed to the journal as it happens. So a halt, a kill or a new session starts from
what landed ("Run durability" below).

## The rungs added around the panel

**Precheck.** Between the implementer and the first review, one haiku dispatch
(`briefs/precheck.md`) checks that there is something reviewable:

- a commit range;
- a non-empty diff;
- no conflict or stub markers added;
- tests moved with behaviour;
- no undeclared files;
- no stray artifacts;
- for a task committed directly onto the run branch, that its head is reachable from that
  branch. So work on a stray branch fails fast instead of settling DONE.

The range it (and the panel) judges is `startSha..headSha`, where the implementer started. So
a merge task is not blamed for the files of every lane merged before it. The precheck verifies
that `startSha` is an ancestor of the head (check `range`). If not, the engine drops it and
judges from `firstSha^` instead, without buying a fix.

When the same footprint-only problems come back with no commit in between, they are recorded
as advisory notes and the panel runs: another fix cannot change that answer.

A FAIL goes back to the same implementer (`maxPrecheckFixes`), before any reviewer is paid. A
dead precheck passes through: it is an optimisation, not a gate.

The precheck prompt embeds one fact script (commit count, `--name-status`, added conflict and
stub markers, oversized files, the ancestry checks). The agent judges every check from its
output in one Bash call. Per-call latency, not the checks, made prechecks take 5–13 minutes.

**Work already on the branch.** When an implementer finds its task already done (an earlier
session, or a predecessor that ran past its time limit and committed), it verifies it. It
returns `DONE` with `commits: []`, `startSha = headSha`, and `landedBefore`: the SHAs that
implement it.

- SHAs this run already reviewed land the task with no precheck and no panel (`absorb` event,
  `reviewed-earlier`).
- Unreviewed ones are prechecked and reviewed as that range, and no "no change" fix is ever
  bought.
- With no `landedBefore`, an empty range is a precheck FAIL, as before.

**Parallel review stages.** With `reviewParallel: 'stages'` (the default), spec and quality
round 0 run together on the same head once the precheck passes. So a task waits for the
slower stage instead of both. The common case is that every round-0 review passes: the 0.8.0
run's journal had 32 review events and no FAIL.

A spec fix that moves the head discards the quality verdict and re-runs it on the new head
(`<persona>:<id>~h1`).

Every reviewer, verifier, guard and sweep reviewer that runs a build or a test does it in its
own detached worktree at the reviewed head: `<worktreeDir>/review-<repo>--<task>-<persona>…`
(`git worktree add --detach`, with the repo's `laneSetup` applied). Never in the shared
checkout: two reviewers building there once emptied each other's build output.

- The precheck reads git only and gets none.
- The gate removes any `review-<repo>--…` worktree a dead reviewer left behind before it runs.

**Hydration ahead.** In a blocked-by chain, the next task used to be hydrated only after its
blocker landed, on the critical path (6–43 minutes each in the 0.8.0 run). With `hydrateAhead`
(default 2), the next ready tasks are hydrated while their blockers are still in flight.

- The implementer is told which blockers landed after its task was hydrated. It checks the
  code before relying on a fact from it.
- A replan in that repo drops prefetched hydrations, so they pick up its learnings.

The first cycle needs nothing from the index but its list of issues. So with `hydrateEarly`
(default on), it is hydrated beside the index instead of after it. Once the harness context is
in (the hydration carries its memory and learnings), one hydration lists the project's open
items and their blockers itself.

Before its first cycle, the loop takes the tasks it returned, checked against the index:

- A task the index does not list as pending is dropped.
- One whose blockers have not landed waits, as a prefetched task does.
- An issue it left out is hydrated by the cycle, as before.
- Input problems or no reply take nothing.

On run #11 the first implementer waited 99 s, 27 of them for the first hydration after the
index.

Neither of these hydrates early:

- a run with claims on: it waits for the preflight (a claim is a tracker write);
- a resumed run: its tracker still lists the work it landed.

A run the start-up refuses has paid for this read-only hydration.

**Harness findings in the terminal sweep.** The harness files are `grimoire.config.json`,
`.claude/`, `AGENTS.md`, the memory and runs directories, and `docs/crystallize/`. A finding
the terminal sweep makes in one of them, of any severity, does not buy a fix round on the
product branch. It is kept as an advisory note tagged `harness` and listed in crystallize's header,
which fixes it in the harness PR. A per-task review still gates a task's own change to such a
file.

**Finding verification.** Every review round with findings to fix sends all of them, minors and
nits included, to one sonnet verifier (`briefs/verify.md`) before a fix is bought.

- A finding is overturned only when the verifier cites the code that proves it false.
- Overturned findings are reported in `overturnedFindings`, never reworked.
- A dead verifier keeps every finding.

**The selector.** Hydration already reads each issue in full, so it also routes it: `agent`
(the repo's owner, or a specialist enabled for that repo) × `model` (haiku · sonnet · opus by
the rubric in `briefs/hydrate.md`), with a `routeReason`.

- The engine accepts only an agent the routing table allows. Anything else is dispatched as
  the owner, counted as a fallback.
- It escalates to opus from `escalateAtFixRound`, and for a task replanned after a CODE
  failure (gating findings, an implementer that could not do it, a structural precheck
  defect).
- A replan after a HARNESS failure (a dead agent, a merge conflict, a footprint or ancestry
  precheck) keeps the chosen tier.
- A gate or terminal-sweep failure is a code failure. A task the replanner invents inherits
  the kind of the failures it repairs in its repo.
- Only review fix rounds count toward escalation. A precheck fix is structural and does not.

`NEEDS_CONTEXT` questions go to the scout their shape calls for:

| Question | Scout |
| -------- | ----- |
| contract | `contract-checker` |
| security | `security-scout` |
| performance | `perf-scout` |
| otherwise | `codebase-scout` |

**Learnings by relevance.** Learnings are stored as `{text, repos}`. Each hydration carries at
most 12: those about its own repos first, then pipeline-wide ones. Not the last N of
everything. Older ledgers' bare strings are tagged with that ledger's repos.

**Claims.** With `claim.identity`:

- the index reports each issue's assignee;
- an issue someone else has started is never dispatched (its dependents wait, and
  `claimedElsewhere` says why);
- hydration assigns the issues it is about to build (a replan that re-enters an unclaimed
  tracker issue claims it through `briefs/claim.md`);
- at the end, one dispatch (`briefs/claim.md`) hands back every claimed issue that did not
  land.

**Cost fuse.** Two caps are checked before every dispatch. Each counts what earlier sessions of
the same run spent.

- At 80% of either, the run logs a warning.
- At a cap, it stops dispatching, lets in-flight work settle and halts as `budget_exhausted`,
  naming the cap.

The two caps:

- `maxOutputTokens` sees output tokens only (`budget.spent()`, the one usage counter a script
  gets). Those were 4–7 % of the real cost on recorded runs.
- `maxCost` sees the real cost, in effective tokens, cache included. The script cannot read
  it, so each journal flush runs `scripts/economy/runs.mjs cost --run <runId>` after writing.
  It reads every session of the runId from Claude Code's transcripts, and the writer returns
  `costSoFar`.
  - The cap therefore lags by up to one flush (`telemetry.flushEvery` events).
  - When no flush can read the cost (the journal off, no `runId`, no transcripts on this
    machine, the script failing), the cap is blind. One `budget` event (`action: 'blind'`)
    and one log line say so, and it never halts.
  - Its `budget` events carry `kind: 'cost'`.
  - A resumed run waits for its start flush before dispatching, so its earlier sessions' cost
    is known first.
  - The cost script is `<pluginRoot>/scripts/economy/runs.mjs`. An engine copy holds
    `workflows/` only, so pass `pluginRoot` (the orchestrate skill does).

## Run durability

A long unattended run has to survive three things without losing or redoing work: agents that
run late, a machine that stops cooperating, and a session that ends.

A 0.8.0 run of ten issues in a strict chain shows the cost. It took about 29 hours of run time
over three attempts, built seven slices and opened no PR. About 9–10 of those hours were wasted
on the failures below, and much of every hour on a hanging hook ("Runtime constraints").

### Late is not dead

An agent cannot be cancelled ("Runtime constraints"). A time limit only decides how long the run
waits.

In 0.8.x, a dispatch past the 40-minute backstop was booked DIED while it kept working. Two
implementers booked dead kept going, for 78 and 115 minutes in all, and committed their slices.
A replan then re-dispatched one task into the checkout its predecessor was still writing.

Every dispatch now has a soft and a hard limit for its kind (`agentTimeoutMin`,
`agentHardTimeoutMin`, `timeouts`).

**At the soft limit**, the dispatch is logged as late (`late`) and still awaited. Its result is
accepted when it comes (`late-result`, `accepted: true`).

- For a writer, a non-blocking environment check runs: a `git commit` hung on a locked signing
  agent looks exactly like a late writer.
- `telemetry.late` keeps each late dispatch's outcome: `accepted`, `died` (it returned nothing
  after all), `abandoned` (a reader given up on at its hard limit), `wedged` or `pending`.

**At the hard limit**, a reader is given up on (`telemetry.timedOut`). A writer is not:

- It is marked wedged (`wedged`) and its repo is fenced (`fence`), so nothing is dispatched or
  requeued into that checkout.
- The task keeps its slot until the agent returns, then carries on with that result (precheck,
  review).
- When nothing but wedged writers is left, the run halts with `kind: 'wedged'`, and the reason
  says the agent may still commit.
- A writer that returns after the run stopped dispatching is recorded (`late-result`,
  `accepted: false`) and not used: its task goes no further.
- A terminal slot whose gate or fix wedges does not hold the final wave. The other slots are
  booked, and its repo stays out of the next wave and of dispatch. Its result is booked when it
  returns (still in the result if the run has ended by then), so its gate never runs twice.
- Once the workflow has RETURNED, nothing more is dispatched. The runtime does not say what
  becomes of an agent call made after the script returned (nothing awaits or reports it). So a
  late gate's seal and a late halt ship are skipped, logged once, and a relaunch resumes from the
  PR and `run.json` as they stand.

**Related rules:**

- **A fenced lane is not merged.** A lane that passed its review while its repo's primary
  checkout is fenced settles `FENCED`, a harness failure, with its worktree and lane branch left
  in place. The replanner never requeues it while the fence holds. Once the fence is released, a
  retry of the same id resumes in that worktree.
- **Hedges.** The side-effect-free kinds start one duplicate at their `hedgeAfter` (`hedge`) and
  take the first non-empty reply: preflight at 2 minutes, precheck at 6, and hydration when
  claims are off and `timeouts.hydrate.hedgeAfter` is set.
- **Empty hydration.** A hydration that returns nothing is retried once (`hydrate:w<N>~r1`)
  before the run halts. A late one is accepted (one took 43 minutes and halted a 0.8.0 run).
- **The circuit breaker.** Only quick deaths count toward the three-deaths circuit breaker.
  Late, wedged and hedged dispatches never do.

### Incremental delivery

Under `deliver: 'incremental'` (the default), each landing enqueues a ship for its repo.

A ship is one haiku dispatch (`briefs/ship.md`) that runs one fixed script in its own worktree,
`<path>/<worktreeDir>/ship-<repo>`. That worktree is checked out at the landed SHA and reset
(`checkout -f`, `clean -fdq`: a hook that edited it never blocks the next ship). So a pre-push
hook checks exactly the pushed tree, away from the next implementer.

The script:

1. **Takes the repo's ship lock, then reads the PR** (`gh pr view --json isDraft,body`) before
   anything moves.
   - A PR out of draft is the gate's, and nothing is pushed to it (below).
   - A PR that cannot be read (`gh pr list` or `gh pr view` failed: a 502, a timeout) may be out
     of draft, so it is `UNKNOWN`. Nothing is pushed, rewritten or claimed (a halt posts no
     status comment there), and the next ship tries again. It once counted as a draft.
2. **Pushes that exact SHA to the run branch**, fast-forward only
   (`git push origin <sha>:refs/heads/<runBranch>`). Never `--force`, never `--no-verify`, and the
   next task's unreviewed commits are never published.
3. **Opens or rewrites the draft PR**, once the remote holds that SHA, and only then. It opens
   the repo's draft PR after its first landing (`gh pr create --draft`), or rewrites its body.
   The body holds:
   - a banner (built unattended, each task reviewed, not ready to merge);
   - the exact resume instruction (re-run `/grimoire:orchestrate` on the same spec, plan and
     project; it finds this PR's saved state);
   - the landed tasks, each with its closing keyword (`Closes #N` on GitHub or GitLab issues, the
     bare key for Jira or Linear), title, head SHA and "passed spec and quality review";
   - what is still open;
   - as its last line, a hidden state marker, `<!-- grimoire:state v1 <base64 JSON> -->`, holding
     the run's state ("Resume" below).

The body is built by the engine and passed base64, so implementer text never reads as an
instruction.

A landed task the remote does not hold yet reads "landed locally, not yet pushed" and gets no
closing keyword: the PR does not hold it.

Those closing keywords are the only ones. In these two places, any GitHub or GitLab closing
keyword before an issue reference gets a zero-width space after its first letter (`F​ixes #99`):

- free text in a body (a title, an implementer's summary, a halt reason);
- the titles and summaries the gate is handed.

It reads the same, and merging the PR closes only the issues the run landed.

**Without `gh`.** The ship script and the reconcile (below) reach the PR through `gh` and nothing
else. Without it, or on a forge `gh` does not serve:

- pushes still go on;
- no draft PR is opened (`failedStep: 'pr'`, then PR updates stop);
- no marker is read back, so a resume relies on the local `run.json` alone.

The gate is an agent and may use the forge's own CLI.

**Ships for one repo are chained** and coalesce (a queued ship pushes the latest landed head).
They never block the loop.

When a ship fails:

- A ship failure never halts, replans or marks code failed.
- A push that fails twice in a row, or a pre-push hook that demands the gate, stops incremental
  pushes for that repo (`shipped.<repo>.disabled: 'push'`; set `repos[].deliver: 'end'` to skip
  the attempt).
- A failed push asks for an environment check.
- A failed PR step stops only the PR updates.

Three kinds of ship move nothing, and none counts as a failed push: one that found the PR out of
draft (`READY`), one that could not read it (`UNKNOWN`), and one that found the lock busy
(`LOCK busy`). Each logs a `ship` event `skipped: 'ready' | 'unknown' | 'lock'`. An unreadable PR
asks for an environment check.

The terminal slot waits for the repo's pending ship. Then the gate takes the ship lock, pushes
the final head and marks the PR ready.

### A PR claims only what reached the remote

A failed push leaves the description as it was, still describing what the remote holds. A land
ship posts a short note on the draft PR instead:

- the SHA it could not push;
- where origin's run branch is;
- the tasks landed on this machine only, until a push succeeds (the next landing, the terminal
  slot or a halt).

The integrate step must report the run branch's head with MERGED. `headSha` is required:

- A landing without it is never pushed.
- A run whose every integrate left it out pushed nothing, not even on a halt.

An integrate that leaves it out is asked once more, inside the repo's merge queue, with two
read-only commands: the run branch's head, accepted only when it holds the reviewed lane tip.

If there is still none:

- the ships keep pushing the last landed head they know;
- the lane's commits reach the remote with a later landing that reports one, or with the
  terminal slot;
- no lane tip is ever pushed in its place.

### A ready PR is the gate's

A ship never pushes to or rewrites a PR out of draft, whether the repo's terminal slot or a
person marked it ready. That holds:

- when a replan lands more work in a repo that already gated;
- when a resume finds it ready;
- when someone marks it ready by hand mid-run.

The engine knows a PR is out of draft from the gate, from every ship's receipt, and from the
reconcile. The reconcile reads every open PR of the run branches at start (on a fresh start too).
Out of draft stays out of draft for the rest of the run, whatever a stale receipt says.

The script checks again before anything moves. A PR it finds out of draft gets nothing pushed,
its description is left alone, and the script prints `READY`.

New work in that repo waits for the repo's next terminal slot, and the PR stays ready meanwhile.
That gate pushes the work after the sweep and rewrites the title and body over every task (no
`gh pr ready`, no duplicate PR).

A halt on a ready PR posts only its status comment. The one edit the loop makes to a ready PR is
the seal ("The final wave").

### One ship at a time, within its limits

A ship given up on at its 12-minute hard limit keeps running (an agent cannot be cancelled). It
runs next to the next ship, the halt ship and the gate, on one worktree and one PR. So the
scripts guard themselves as follows.

**The per-repo lock.** Every ship script takes a per-repo lock before anything moves.

- The lock is a directory, `<git-common-dir>/grimoire-ship-<repo>.lock`, holding
  `<pid> <epoch> <ship|gate>`.
- The script waits up to 150 s for it (`GRIMOIRE_SHIP_LOCK_WAIT` overrides that).
- A ship holder whose pid is gone, or that is 15 minutes old, is taken over.

**The mutex.** Every change of hands (take, takeover, release, and the gate heartbeat's rewrite)
happens under one second lock, the mutex `<lock>.brk`, taken as the journal's lock is.

- Its holder is the shell that made the directory and created its pid file in it, with
  noclobber (the shell's own exclusive create). The pid is written through that same open.
  `mkdir` alone does not decide: uutils' mkdir (Ubuntu's coreutils since 25.10) can say it made
  a directory another made a moment before.
- The mutex holds its holder's pid. The pid is read back before anything is done, and read
  again right before the lock is removed or rewritten. A holder whose mutex was broken meanwhile
  backs off and touches nothing.
- A mutex with no pid that the shell can write is removed only by the age rule: it may be
  another's, made a moment before, whose pid is not created yet. One no pid can be created in
  (no shell can write it) is removed again at once.
- Inside the mutex, the owner line is read again and compared whole before the lock is touched,
  and a takeover takes the lock in the same section. Two waiters that saw the same dead holder
  once both removed the lock, the slower one a fresh holder's; a release once raced a takeover.
- The mutex is broken:
  - once its pid is gone;
  - with no pid in it, once 5 s old by its own age;
  - in any case, once unchanged for 30 s (its holder killed inside and its pid reused: every
    ship and gate used to report `LOCK busy` until it was removed by hand).

**Ownerless and busy locks.**

- A lock with no owner line (its taker killed before writing it) is taken over once 10 s old by
  its own age (its mtime), never by how long the waiter has waited.
- A taker that cannot write its owner line removes the lock and fails (`LOCK error`).
- Ages are measured against a stamp the waiter makes beside the lock (`<lock>.<pid>.l` or `.b`).
  A take removes the stamps of waiters whose pid is gone (killed with SIGKILL), never a live
  one's.
- A lock still busy then pushes nothing and leaves the description alone (`LOCK busy`; a halt
  ship still posts its status comment). It is not a push failure, and the next ship retries.

**The gate's lock.**

- The gate takes the same lock before it pushes, 90 s per attempt and up to five attempts. Still
  busy, it returns BLOCKED with `failedStep: 'push'` (the repo is then ungated, "The final
  wave").
- Its Bash calls are short-lived shells, so its lock is held by age, not by pid. Ships honour a
  gate lock younger than 20 minutes. The next gate of the repo, the seal and the halt ship take
  one over at once (one repo never runs two gates at a time, and once the run has stopped no
  gate is left running).
- The gate pushes through one script that renews the lock's age every 60 s while the push runs
  (`GRIMOIRE_GATE_LOCK_BEAT` overrides that) and stops with it. So a pre-push hook longer than 20
  minutes no longer loses the lock to a ship. A push the Bash tool kills leaves the lock to age
  out.
- The renewal runs in the mutex, and only while the owner line still names this gate. A halt
  ship or the seal that took the lock over keeps it, and the heartbeat stops with a `LOCK kept`
  line (it once wrote the gate's line over theirs).
- The gate releases the lock with its release script when the PR is done, pass or fail. Its take
  and its release are different shells, so the engine gives each gate dispatch a holder id,
  written where a ship writes its pid.
- The release removes the lock only while the owner line still names that id as `gate`. Else it
  prints `LOCK kept` and leaves it (a gate whose take came back `LOCK busy` once removed the live
  ship's lock on its way out). Finding no lock, it removes nothing and prints `LOCK released`.

**Releases by ships and the seal.**

- A ship or the seal likewise removes the lock only while it still names its own pid, else
  prints `LOCK kept`.
- A release waits for the mutex at most 40 s. Still busy, it leaves the lock alone (`LOCK kept`).

**Deadlines.**

- The script stops itself by 540 s (`GRIMOIRE_SHIP_DEADLINE` overrides that), inside the ship's
  hard limit and the Bash tool's 600-s maximum, and the push by 480 s (`GRIMOIRE_SHIP_PUSH`).
- Each network call runs in its own process group, killed whole at its limit, so a hung pre-push
  hook dies with its push.
- The repo's `laneSetup`, run when the ship worktree is created, is bounded the same way (at most
  180 s, under `sh`). Unbounded, it could hold the lock past its stale age.
- Without `date +%s`, the wait for the lock counts its 1-s sleeps (it had no end there).

**A ship that starts late never overwrites a newer description.** The marker names the `session` and the
generation of the body it closes (`ship`, one more for every ship and gate of the session). A
ship that finds a later generation of its own session on the PR leaves the description alone.

**Portable shell.** The scripts are POSIX sh and run as they are under bash, zsh and dash (a
guarded `cd`).

**The lock's functions ship as a file.** The functions (the mutex, the take, the release, the
gate's heartbeat, the ship's unlock) are a file that ships with the engine copy, next to the
briefs: `<scriptsDir>/ship-lock.sh`.

- It is `SHIP_LOCK` in the engine byte for byte (`npm run ship:lock` writes it; a test and the
  drift check compare it).
- Every ship, seal and gate lock script sets what the functions read (the checkout, the lock's
  path, the wait), checks the file's cksum and sources it. So they run in the script's own shell,
  as they did inline.
- The agents used to retype them: about 13 kB per repo for the gate (its prompt grew from about
  10 kB to 18 kB; it is about 7 kB now) and 7 kB per ship. A mistyped line is a broken lock.
- A script that finds the file missing or altered prints `LOCK missing` and does nothing
  (`lockMissing` in a ship's or the seal's receipt, `failedStep: 'lock'` from the gate). The
  engine sends it again with the functions inline, and every later lock script too, each with
  only the parts it calls (`telemetry.inlineShipLock`).
- A gate sent again runs its gate command once more. Only a run whose engine copy lost the file
  before any ship found it pays that cost (`deliver: 'end'`).

### No forged marker

Text from outside the engine (tracker titles, implementer summaries, a halt reason, the project
text) could carry `<!--` and `-->` into a PR body. An issue titled
`Add login <!-- grimoire:state v1 … --> page` put a forged marker above the real one, and the
reconcile read the first.

Two defences now hold:

- Every PR body, comment and note the engine builds, and the titles, summaries and project text
  of the gate's prompt, break both tokens with a zero-width space (the text reads the same). So
  the marker line stays the only `<!-- grimoire:state` in a body.
- The reconcile and the ship's PR view read the last marker of a body, the one the run writes as
  its last line. Text above it never shadows it.

### On a halt

On a halt (`shipOnHalt`), every repo with landed work and no green terminal slot:

- pushes its last landed head if the remote lacks it (never a live writer's branch tip: a wedged
  halt pushes only what was reviewed);
- gets its draft PR if it has none (`draftPr`);
- gets the halt banner;
- gets a status comment: the reason, what to fix first (the environment failure and its fix, or
  "let the agent still running finish"), the landed tasks with their SHAs, what is still open,
  any wedged agent, and how to resume.

When that push fails, the description is left as it was. The comment says the push FAILED, where
origin's run branch is, and what landed after it is on this machine only.

Repos in a special state:

- A repo whose PR is out of draft gets the status comment only: nothing pushed, its description
  untouched.
- A repo the run leaves ungated without a halt (a terminal slot that failed with no replan left)
  gets the same.
- A repo whose terminal slot is still running (a gate past its hard limit) is skipped and logged.
  That gate pushes, retitles and marks the PR ready itself, and a halt banner written meanwhile
  would contradict it. Should that slot end without a green gate, the repo's halt ship runs then.

Review worktrees:

- The halt's script also removes this run's reviewers' leftover worktrees, exactly the
  `review-<repo>--<task>-…` ones (never a lane of a repo whose name starts with `review-`).
- Mid-run, a ship only prunes the records of deleted ones, because a live review worktree belongs
  to a reviewer working in it.

Each push triggers the remote's CI and previews: visible progress, or a cost. `deliver: 'end'`
opts a repo out.

### Environment checks

The machine can stop cooperating mid-run: a commit-signing agent that locks, an SSH agent that
hangs. In the 0.8.0 run, an implementer found the locked signing agent halfway through a task,
and a replan spent about eight minutes diagnosing it before it halted.

The built-in checks:

| Check | What it runs |
| --- | --- |
| `commit:<repo>` | A signed empty commit in a scratch worktree, thrown away. The worktree is added with `--no-checkout`, since the check only proves the signer answers. |
| `remote:<repo>` | `git ls-remote origin HEAD` |
| `push:<repo>` | `git push --dry-run --no-verify origin HEAD:refs/heads/grimoire-env-probe`, which authenticates for a push and sends nothing. |
| `shell:cd` | A plain `cd /` in a subshell of the agents' own shell. A profile alias such as zoxide's `--cmd cd` breaks it: on 0.47.0 that sent an index, a precheck, a journal writer and a gate into the wrong directory, one of them writing its PR body into another checkout. |

How they run:

- The built-in checks and the project's `environmentChecks` run as a fixed script, through one
  haiku dispatch (`briefs/env.md`). It reports each `CHECK <name> EXIT <code>` and runs nothing
  else.
- The checks run in parallel, one background job each, under one 90-second deadline
  (`GRIMOIRE_ENV_DEADLINE` overrides it). So the report comes back inside the Bash tool's
  120-second default whatever hangs. When the checks ran one after the other, two repos whose
  signer and remote hang took 4 × 30 s and the report was lost.
- Each check keeps its own limit under `perl -e 'alarm <s>; exec @ARGV'` (exit 142 = timed out;
  stock macOS has no `timeout`), at most 85 s. A check still running at the deadline is stopped
  and reported as 142 too.

When the checks run:

- **At start**, inside the index. Any failure refuses the run as `environment_unavailable`,
  naming each check and its fix, before anything is hydrated. Start checks are not re-checked.
- **After a stall** (a BLOCKED, DIED, ERROR or FENCED task, a writer past its soft limit, or a
  failed push), before the next replan and before the final wave.
  - A failure is re-checked once (`env:recheck#<n>`, only the checks that failed), and no new
    task is dispatched meanwhile: one timed-out `ls-remote` is often a blip.
  - A re-check that passes was transient. It is recorded in the result's
    `environment.transient`, and the run goes on.
  - Only a re-check that fails too halts the run, with `kind: 'environment'` and a reason that
    says what to fix, e.g. "environment: commit:api timed out after 30 s (signed commit in a
    scratch worktree; gpg.format=ssh, gpg.ssh.program=…) — unlock or approve the
    commit-signing agent …, then resume". No replan is spent and no code is marked failed.
- **In flight.** The check that settles after a stall runs while other tasks keep going.
  - A failure pauses new dispatches at once (in-flight work goes on) until its re-check answers.
  - A re-check that fails too latches the halt, and the run halts once in-flight work settles.
  - A later check of the same checks that passes, before the run has stopped dispatching, lifts
    that halt (`env` event `cleared`).
  - At quiescence, the loop waits for a check in flight before it acts on an environment halt.

What the checks cover:

- At start, only a repo the project touches can refuse the run (a configured repo it never
  builds in is reported).
- The stall check covers the repos in play and the `environmentChecks` whose `when` has `stall`.
- One stall check runs at a time (its checks in parallel), and a check that returns nothing is
  not a failure.
- Names that start with `commit:`, `remote:`, `push:` or `shell:`, and `power`, are the built-ins'. An
  `environmentChecks` entry named so is ignored with a warning, since it would be judged as the
  built-in check and printed under the same name.

The `power` check reads `pmset -g batt` where it exists (macOS). On battery it warns at start,
and again at a stall below 20%: a laptop that sleeps or hibernates turns every agent late (a
real run lost 49 minutes on battery at 1%). It never refuses or halts.

### Resume

A run's saved state lives in two places, both rewritten on every landing:

- the `checkpoint` in `<telemetry.dir>/<runId>/run.json` (local);
- the state marker in the repo's draft PR (on the remote, so another machine can continue).

The tracker is not one of them. Its issues close only when the PR merges, so
landed-but-unmerged work still looks open there.

**Where the state comes from.**

- `/grimoire:orchestrate` finds the project's newest local `run.json` (by `updatedAt`), reuses
  its `runId` and passes its `checkpoint` as `resumeState`, to the preview first and then to the
  execute run. On a machine without one it passes none.
- The engine reads every run branch's PR marker itself, in the index.
- The run-level counters (attempt, replans and fix rounds used, the journal's sequence, output
  tokens spent) come from `resumeState` when one is passed. It is the run's own journal, and a PR
  body anyone with write access can edit never outranks it. A marker newer than it is logged, and
  the tasks it lists are still verified and absorbed.
- When this machine's `run.json` is behind another machine's run (its marker is newer),
  `trustNewerMarker: true` takes the higher of each counter, each still bounded as a marker's.
  Only you know the other run is yours.
- Without a `resumeState`, the newest verified marker carries the counters, by attempt, then
  `lastSeq`.
- Either way the budgets continue rather than reset.
- The landed tasks come from both. Learnings come from `resumeState` only.

**The `resumeState` is checked too**, by the marker's rules.

- Only issues of this project's index are absorbed from it, each once verified on the run branch.
- A task a replan invented (no issue of its own) is absorbed only when its record says
  `replan: true`, the checkpoint's `runId` is this launch's, and its id cannot read as an issue
  reference (`#12`, `owner/repo#12`: the PR body would close that issue).
- A PR marker lists such tasks too (`replan`, their ids), under the same rules (its `runId` is
  this launch's). So another machine with no checkpoint no longer redoes them.
- A record's ticket is its id, so it cannot name another issue.
- Its counters are clamped like a marker's (below), except that its output tokens are kept up to
  10⁹: they are the run's own, and a run already past its cap must stop rather than start over.
- Its learnings reach prompts as the checkpoint writes them: the last 30, each up to 300
  characters. A `resumeState` shaped like a PR marker (`repo`, `runBranch` or `base` at its top
  level, which `run.json`'s checkpoint never has) brings none.

**The reconcile.** One fixed script inside the index (`briefs/index.md`), POSIX sh that runs as
it is under bash, zsh and dash.

- Per repo, in parallel, it fetches the run branch and the base (when `baseBranch` is on
  `origin`: a stale base would misjudge `inBase` and `ahead`). Then it lists the branch's PRs and
  checks every listed task against the branch and the base.
- Each fetch and `gh` call has a 30-second limit (`GRIMOIRE_RECONCILE_STEP`), and the whole
  script a 90-second deadline (`GRIMOIRE_RECONCILE_DEADLINE`; the Bash tool allows 120 s). A repo
  still running then is stopped and named in a `WARN` line.
- Without `perl`, `timeout` or `gtimeout`, each fetch and `gh` call runs in the background and is
  killed at its time limit, with its process group or its process tree, so no fetch outlives the
  script. The limit is read from the clock: on a loaded machine each 1-second nap takes longer, and
  counting naps would stretch it.

It prints three kinds of line:

- **A `BRANCH` line per repo:**
  - `local`, `remote`;
  - `sync`: `same`, `ahead`, `created`, `fast-forwarded`, `behind`, `delta-ahead` (diverged by
    the design's delta commits alone, in the repository that holds it: not a refusal, the next
    ship carries them forward), `diverged`, `local-only`, `remote-only` or `missing`;
  - `fetch=ok|failed`;
  - `ahead=<n>`, the commits origin's run branch holds that the base does not.
- **A `PR` line per PR of the branch from this same repository** (a fork's PR is never read):
  - open first, then newest, at most three;
  - only the first carrying a marker prints it, raw, with its length and `cksum`;
  - it prints the LAST marker of its body, the one the run writes as the last line, so
    marker-shaped text above it never shadows it;
  - one over 8,000 characters prints as `marker=toolong` with its length and is not read.
- **A `TASK` line per listed task** (`local`, `origin`, `onBranch`, `inBase=yes|no|unknown`,
  `first`, `firstOk`):
  - per repo, the checkpoint's first (at most 250, its newest, each named by 12-character SHAs:
    the engine matches SHAs by prefix), then the marker's (at most 100);
  - one per task: the same id and head (and first commit, dropped when it is the head) is
    checked once. A single-commit task's marker and checkpoint lines once never deduped.

The whole output is capped at 28,000 characters. The Bash tool keeps about 30,000, and a cut
output once lost the lines of the repos after it.

- `BRANCH` and `PR` lines always print.
- `TASK` lines get an even share per repo of what is left. Then what a repo did not use goes to
  the repos that need more.
- A `WARN` line counts the tasks left unchecked. They run again, find their work on the branch
  and are reviewed as it stands.
- One repo of three with 250 landed tasks gets about 215 checked.

In an execute run, the reconcile creates a missing local run branch from origin and
fast-forwards one strictly behind, in a clean checkout only. It never resets, rebases or
discards a commit. In a preview and under `freshStart` it is read-only.

**What is absorbed.** A task is absorbed when:

- its head is on the run branch (the local one; origin's when only origin has it, or in a
  preview when the local one is behind) and not in the base (`inBase=no`);
- and its first commit, when recorded, passes the same test.

Nothing is absorbed from a diverged branch, from a base that does not resolve in the checkout
(set `baseBranch`), or from a head that is gone (a reset branch). Each is logged and built again
(`unverifiedLanded` in a preview).

An absorbed task (`absorb` event; `resumedLanded`, with `source: 'checkpoint'` or `'pr'`) seeds
the landed set, the replanner's DONE list, the gate's PR body and the terminal sweep. Its head and
first commit count as reviewed for that task, on that run branch, only. Reviewed SHAs are per
task, so one task can never cite another's.

**A PR marker is trusted only as far as it is verified**, because anyone who can edit a PR body
can write one.

- The copy the index agent returns must match the length and `cksum` the script printed.
- The marker must name its project (by key, unless the run branch is set explicitly), its repo
  and its run branch, all equal to this run's.
- Only ids of this project's index are absorbed.
- Its counters are clamped to what this project plausibly reaches, and each clamp is logged:
  - output tokens above `maxOutputTokens`, or above 10⁹ without a cap, count as 0;
  - `attempt` at most 1,000;
  - `lastSeq` at most 500 per issue plus 5,000;
  - replans at most `maxReplans`;
  - fix rounds at most 3 × `maxFixAttempts` + `maxPrecheckFixes`, for this project's issues
    only.
- No text of it reaches a prompt. It carries no titles, learnings, summaries, commits or files,
  and an older marker's titles never name a task.

A repo whose verified marker says its PR is out of draft (open or merged) was shipped by its
terminal slot, which is not paid again for the work that PR holds. The marker lists what had landed
when the slot closed, and nothing is pushed to a ready PR after it.

- An absorbed task the marker does not list, at that head, landed later: the repo owes its slot
  again. Without this rule, a launch that landed more and stopped before its slot left work in no
  PR, and the next one answered "nothing to run".
- A marker too small for every task counts those it left out (`omitted`), and they owe nothing.
- `shippedBefore` in the result says what each of these PRs holds.

**A run branch the run cannot build on refuses the launch**, before anything is hydrated. For a
repo with work left:

- a branch that diverged from origin is `run_branch_diverged`;
- one behind origin that could not be fast-forwarded (uncommitted changes, or the branch checked
  out in another worktree), or only on origin and not created locally, is `run_branch_behind`.

`problems` says how to fix each, and nothing landed is lost: it is verified again on the next
launch. A failed fetch (offline) is a warning, and every other sync state is logged.

A remote run branch that lacks the last absorbed head gets it shipped at start, unless its PR is
out of draft: only the gate pushes to a ready PR, at the repo's next terminal slot.

**`freshStart: true`** starts over on purpose: no `resumeState`, no marker read, nothing
absorbed, the budgets at zero, and every branch left exactly as it is.

- Its first push has to fast-forward origin's run branch. So for a repo with work, it refuses as
  `run_branch_exists` when origin holds the run branch and the reconcile cannot show it holds
  nothing past the base (`ahead=0`).
- To get past that, pass a `runBranch` origin does not have, or close the earlier run's PR and
  delete its branch first.
- A preview logs that it would refuse.

**`resumeFromRunId` is not a resume.** It replays cached results for the longest unchanged
prefix of agent calls ("Runtime constraints"). Use it only for a byte-identical relaunch.

## The data model: unplanned changes, resolved and reported

A design that changes stored data drafts its delta beside the spec (`roast`). The delta holds
each change to a table, column, key, index or foreign key, with a slice (`to-plan`). It is drawn
over today's model and acknowledged by the owner in the graph page's Data tab.

The loop builds against it, and never blocks on a change outside it (spec D4). The agent
resolves it, the map is updated, the owner is told.

### Who handles the delta

**The index** says whether the delta exists (`deltaFound`, at `deltaPath`).

**The hydration** copies each task's planned changes from it (`deltaChanges`: those of its slice,
or that its issue names, verbatim).

**The replanner** never sees the delta.

- A task a REVISE re-emits without changes of its own keeps those of the task it replaces.
- When it splits one task into several, each gets the changes its text or files name (a target's
  column, index or table name). The changes none of them names go to every one of them.

**The implementer** (and `migration-engineer`, `test-engineer`) gets the changes in its brief with
the delta's path, and builds them. Before it returns, it runs `graph_changes` against its
`startSha` with the delta. It returns:

- `deltaStates`: planned and built, pending, or built differently, per planned change;
- `modelChanges`: one `{target, op, kept, reason, after}` per change the delta does not plan (the
  parts built on a table the delta adds beyond what its `add` states included), and per
  architectural impact `graph_changes` lists. An architecture target is `component:<id>`,
  `connection:<from>-><to>` or `boundary:<label>`; a kept one has the diagram updated in the
  branch.

Rules for that report:

- When `graph_changes` compared the diagram files only (its base checkout's index is not at the
  fork point, or there is none), the implementer returns `architectureCompared: "diagrams-only"`
  with the reason (`architectureWhy`). The PR section then says "architecture: diagram files only
  (<reason>)".
- It keeps each change with a reason or reverts it. Neither is a question, a pause or a failure.
- With no delta, it reports every change its commits made to stored data.
- A later dispatch of the task (a fix round, a retry after a replan) is told the task's own start
  as the base (its first dispatch's start) and the earlier report. It returns the whole current
  list, which replaces the earlier one:
  - a change it no longer lists is gone from the branch and reads as reverted;
  - one already in the delta and now reverted is said so in the PR ("remove it in the Data tab"),
    never removed from the delta by the loop.
- A report without `modelChanges` says nothing new. States are replaced by a report that gives
  any.

**The reviewers** never fail a change for being unplanned. A wrong change (it drops something
another repository still reads, it loses data) is a finding on its merits.

### The ship step is the single writer

Once a task lands, its kept changes (with a reason and an op) wait for the repo's next ship. A
kept change with no reason is listed, never recorded.

The ship's script appends them to the delta after the PR steps, and only while it holds the
repo's ship lock. Each goes in as
`{id: unplanned-<task>-<hash>, op, target, after, why: <the reason>, slice, origin: 'unplanned'}`,
never acknowledged, through `tools/graph/delta-append.mjs`. That script:

- validates each one with `data/delta.mjs` (one that would not validate is refused and said);
- skips an id already there (a ship sent again writes nothing twice);
- takes the delta's lock (`data/delta-lock.mjs`, the one `serve` takes to write an
  acknowledgement), so neither the ships of two repositories nor an acknowledgement write over
  each other;
- replaces the file through a temporary file renamed over it.

It prints `DELTA ok added=… already=… refused=…`, `DELTA none` (no delta there), `DELTA bad …` or
`DELTA skipped lock=0`. Anything but `ok` or `none` leaves the changes for the next ship.

- Ships of one repo are chained and coalesce, so two lanes landing while a ship is in flight are
  written by the next one, in one step.
- A repo delivered at the end has no land ship: the seal after its gate carries them, under the
  same lock. A halt ship does too.
- Lanes and implementers never write the delta.

### The delta is committed on the run branch

From 0.33.0 (spec D4 amended), when the delta is a file of one of the run's repositories, every
kept change goes to that repository's ships, whichever repository's task kept it. "A file of one
of the run's repositories" means its path is under that repository's `path`, compared once `root`
makes both absolute.

**Every ship carries the remote's delta commits forward first.** Every ship of that repository,
with changes to record or not (a halt ship too), first carries forward the delta commits the
remote run branch holds beyond the landed head.

- The checkout's run branch never gets them. So every later landing diverges from the remote by
  exactly those, and a push of the landed head alone would be refused.
- The ship merges them (a merge that changes only the delta) and pushes that, a fast-forward.

**A ship with changes of its own then writes the delta** in its ship worktree, before its push:

1. It appends the changes.
2. It commits the delta alone (`git add -- <path>`),
   `chore(data): record unplanned changes in <path> (<tasks>)`, with the repository's own git
   identity, hooks and signing, and a `Grimoire-Run: <runId>` trailer.
3. The push carries it: `PUSH ok=1 remote=<landed head>`, then `DELTA ok … commit=<sha>`.

More rules:

- The design's delta absent at that commit (never committed on the branch) is copied from the
  orchestrating checkout first and committed with the first entries.
- The orchestrating checkout is never written.
- A change kept in another repository sends a ship of the delta's repository at once (its landed
  head is pushed already: it only commits and pushes the delta).
- A refused append, a commit a hook refuses (`DELTA bad step=commit`), a push that fails
  (`DELTA bad step=push`) or a step that did not run (`DELTA skipped …`) never fails the ship or
  its push: the changes wait for the next one.
- With `deliver: 'end'`, the seal commits them on what the gate pushed and pushes that commit.

**Before the gate**, the terminal slot's SYNC step (from 0.42.0; "The final wave") brings the
remote's delta commits into the checkout's run branch (a fast-forward, or a merge that changes
only the delta). So the gate certifies a tree that holds them, and its push stays a fast-forward.
When it cannot, the gate's push is skipped with its receipt as the reason.

**Merges that stop.**

- A merge (the ship's or the SYNC's) that stops on the delta alone, changed on both sides (an
  acknowledgement made in `serve` and committed on the branch, or the design's delta added on
  both), keeps the branch's version and appends the remote's unplanned changes to it.
  `delta-append.mjs` takes the other version as its changes: their unplanned entries, an
  acknowledged one unacknowledged again.
- Any other conflict abandons the merge. A ship's push is then refused, and the SYNC says
  `SYNC bad step=merge` and the gate's push is skipped. The resolved merge's message keeps no
  conflict list: the run's trailer stays its last paragraph.

**Deltas outside the run's repositories.** A delta outside every repository the run ships (a hub
folder that is not one) is written in place, as before, and the PR section says so.

**Cross-repository changes.** The home repository's PR section names the other repositories whose
kept changes its delta commits carry ("the delta on this branch also records what web kept: …").

**On a resume**, the reconcile fast-forwards a local run branch that is only behind (the delta
commits included). One that diverged from origin by the delta's own commits alone (a session that
ended after a landing, before its ship) is `sync=delta-ahead`, not a refusal: nothing is reset,
and the next ship carries them forward.

**Limits.**

- (a) While tasks run, `serve` on the orchestrating checkout does not show the unplanned entries:
  they are on the remote run branch until the SYNC before the gate brings them in.
- (b) A repository whose pre-push hook requires the gate's stamp refuses the seal's delta push
  (`DELTA bad step=push`): those entries are listed as unrecorded at the end of the run.
- (c) A delta whose repository has no landed task in the run gets no ship and no seal: its
  entries are unrecorded, and the end-of-run warning says so.
- (d) A home repository whose PR is already out of draft gets no land ship: its entries wait for
  its next terminal slot's seal.
- (e) A conflict in the delta other than the two-sided one above abandons the merge: a ship's
  push is refused as before, and at the terminal slot the gate's push is skipped, the repo left
  for a person to merge and push.
- (f) A ship that starts after the SYNC (a kept change of another repository's task landing
  during the slot, from a writer that was wedged) can push a newer delta commit before the gate
  does: the gate's push is then refused, as before 0.42.0.

### What the owner sees

**The PR body** gets a **Data model and architecture changes** section, rebuilt with every
description. The delta's architecture changes and the architectural impact are listed there too,
under the same heading, to acknowledge in the Architecture tab. The section lists:

- each planned change of the repo's tasks, marked planned ✓, built differently (what differs), or
  pending (not built yet, or its task not landed);
- then each change outside the delta, unplanned ⚠, kept or reverted, with its reason (and, once
  written, "added to the delta").

With no delta, it lists the branch's changes the implementers reported, kept or reverted. With no
delta and none reported, there is no section. The gate keeps the section in the final body.

**The run report** says the same:

- a log line per landed task that changed stored data;
- one per delta write;
- the `model` and `delta` journal events (rendered by `/grimoire:logs`);
- the result's `dataModel`.

In a session, `implement` tells the user.

The kept changes then show in the Data tab (an architecture one in the Architecture tab) as
unplanned and unacknowledged until the owner acknowledges them (`graph.mjs serve`). The hydration
copies the delta's `architecture` changes with its `data` ones. `delta-append.mjs` routes an
architecture target to the delta's `architecture` list.

## The drawn screens, and a person's tests

A run once built a feature from a spec whose screens its owner had approved, and no agent was ever
told that they exist. Its issues each held one step only a person can do, so it put them off whole,
and everything behind them never ran. Hence two rules.

**The design reaches whoever builds and judges a screen.** The artboards sit beside the spec, at
`docs/specs/<date>-<topic>.design/`, or at `designPath`.

1. The index says whether the folder holds a `design.json` (`designFound`). None is normal: the run
   goes on without screens. A `designPath` given by name and not found refuses the run
   (`invalid_pipeline_inputs`). An index that does not say is logged.
2. The hydration gives each task its `screens`: the new and changed artboards it builds, each with its
   state or its route. One that is no artboard's path in the folder is left out, and logged. The
   replanner never sees the design, so a revised task keeps the screens of
   the one it replaces.
3. The implementer gets a Screens section: each artboard, and the command that draws them. It builds
   each one exactly as it is drawn, in a state that shows the artboard's own data.
4. The spec reviewer gets the same section. A difference is a major, `class: design-deviation`.

The run captures no screen itself: its lanes cannot share a simulator. The comparison, pixel by
pixel, is `design.mjs match`, after the run.

**A step only a person can do holds nothing.**

| What the issue holds | What the run does | What depends on it |
| --- | --- | --- |
| The label `grimoire:human-test` | never takes it, and lists it in `humanIssues` | runs |
| Something to build, and a person's step | builds it, the step in `humanChecks` | runs once it lands |
| Nothing but a person's steps | `deferred`, the steps in `humanChecks` | runs |
| Work that is impossible unattended | `deferred` | waits |

The steps travel in the run's checkpoint too. A launch that stops has landed the tasks they came from,
so the next one would hydrate none of them again and lose the steps.

The result is one launch's. Whether the feature is done is another question: `scripts/done.mjs`
answers it from the run folder, and the factory launches again until it says yes
(`skills/factory/SKILL.md`, "Is it done?").

## The decision journal

Every decision is an event.

**The core events:** `run.start`, `route`, `dispatch`, `precheck`, `review` (one per reviewer),
`verify`, `fix`, `escalate`, `guard`, `resolve`, `integrate`, `settle`, `replan`, `terminal`,
`gate`, `claim`, `budget`, `halt`, `run.end`.

- `budget` has `kind: 'cost'` for maxCost, `'judge'` when the stuck judges' budget stops them.
- `replan` carries the `cause` and `halt` its `kind`.
- `settle` carries `reason` (from 0.65.0) when its status is not a landed one. It says why the task
  did not land, in one line of at most 300 characters: the implementer's concerns, the findings
  that failed its review or precheck, or the harness error.
- `fix` carries `issues` (from 0.65.0): the gating findings' issue texts, at most five, each at most
  160 characters. `findings` still counts them all.
- `gate` and `terminal` carry `reason` (from 0.75.0) when the repository's slot failed, built and
  clipped as `settle`'s. A failed gate gives its failing step and what the gate said, or says the
  gate returned nothing. A slot that could not ship gives the reason it reports. A failed terminal
  sweep gives its gating findings; one whose lenses never answered names them. A green slot has none.
  A slot that died (from 0.76.0) gives what it threw, on its `DIED` terminal event and on its
  `GATE_FAILED` settle and gate event.

**Credentials in the records (from 0.77.0).** An agent that quotes a failing command can paste a
live credential into its text. The loop masks it as `«redacted»` in every record it stores or
publishes:

- every string of an event's fields, objects included, before its clip, and each `reason` before
  its cut;
- `landed.jsonl`, `run.json` and the return value;
- the ledger, the draft PR's body, the halt comment, the note a failed push posts, and the data
  the gate and the learning step are handed for a PR;
- the delta entries a ship commits;
- the learnings read from earlier ledgers, as they come in. A ledger already pushed is never
  rewritten.

What runs is never masked: a command, a script, the gate command, the config, an agent's
instructions. The learning step's prompt handed back in the return value is one of them. A
reference (`$NPM_TOKEN`, `<file`) is not a value, and is kept.

- The shapes are one marked block in the engine (`grimoire:credential-shapes`).
- Always masked: a URL's `user:password`, a JWT, a private key, a Slack webhook, and the prefixed
  token forms of the common providers, with a random run of 16 or more letters and digits.
- Masked when the value has 8 characters or more with a digit: an authorization header, a bearer
  token, a cookie's `name=value` pairs, and a `name=value`, `name: value`, `--flag value` or query
  parameter whose name says token, secret, password, API key, auth or credential.
- `redacted` (`{where, task?, repo?, count}`): each credential masked for the first time, counted
  once per run. `where` names the record and the field (`settle.reason`, `pr.body`,
  `ledger.learnings.text`). It never carries the value. All are written before `run.end`.
- A resumed run counts each credential once across its sessions. `run.json`'s checkpoint keeps
  `redacted: {total, seen}`: `seen` holds a short key per value, its hash and its length, never
  the value. A run resumed from a PR's state marker on another machine counts afresh: a marker is
  public, so it carries none.
- `run.end`, `run.json`'s summary, the ledger and the return value carry `redacted`, the run's
  total.
- The logs page flags the run, and the manager lists it with where: an agent read a live
  credential, so rotate it.

**Events added along the way:**

- `harness-routed` (from 0.8.1) records a terminal-sweep finding on a harness file routed to
  crystallize.
- From 0.109.0, `review` names each minor/nit it counts in `found` (`{at, issue, severity,
  followUp?, harness?}`), and `verify` names what it overturned in `overturnedAt`. `left` names
  the minor/nit findings no fix round cleared, with `why`. `check` records the repo's check run
  alone on a FAST minor/nit fix whose guard died. A reader with no `result.json` counts distinct
  findings from them.
- `run.close` (from 0.19.0, `{reason, note, by}`) is written by a person through
  `manager.mjs close-run`, never by the loop, when the run's work finished outside it. The run
  reads `closed` until a later session's `run.start`.
- `stuck` (from 0.23.0, `{agent, agentType, repo, action, confidence, reason}`): one per
  stuck-judge verdict, `would-redirect` / `would-block` / `spared`.

**From 0.9.0:**

- `late`, `hedge`, `wedged`, `late-result`.
- `fence`: a repo held or released.
- `ship` (`{repo, mode, pushed, head, prUrl, draft, failedStep, detail, disabled, skipped?}`):
  - `pushed: null` = nothing to push;
  - `skipped: 'ready'` = the PR was out of draft, `skipped: 'unknown'` = the PR could not be read
    and `skipped: 'lock'` = the ship lock stayed busy, each moving nothing and none a failed push.
- `landed.flush` (`{left}`, after `run.end`): landed details still to write.
- `seal` (`{repo, ok, already, step, round}`): the ready PR's state marker was exact (`already`),
  put back, or not checked, with the failing `step`.
- `sync` (from 0.42.0, `{repo, label, status, mode, step, head, reason, detail, round, then}`):
  one per receipt of the SYNC before the gate.
  - `status` is `ok` (with `mode` `ff` or `merge` and the `head`), `none`, `bad` (with its `step`
    and `reason`) or `null` for no receipt.
  - `then` is what followed: `gate`, `retry` or `push-skipped`.
- `env` (`{when, why, ok, failed, recheck?, cleared?}`):
  - `ok: null` = no usable report;
  - `recheck: true` on the one re-check of a failed stall check;
  - `cleared` names the checks a later green check found answering, which lifted the environment
    halt.
- `absorb` (`{task, repo, source, head}`). `source` is:
  - `checkpoint` or `pr` for a task absorbed at start;
  - `reviewed-earlier` for one an implementer found already on the branch and reviewed;
  - `verify-only` for one found there unreviewed and sent to the panel as it stands.

**From 0.31.0:**

- `model` (`{task, repo, target, op, kept, reason, delta}`): a change to stored data a landed
  task's implementer reported, kept or reverted. `delta` says whether it waits for the delta,
  reached it, was refused, or why it is not recorded.
- `delta` (`{repo, label, status, added, already, refused, detail}`): what a ship's or seal's
  delta step wrote. From 0.33.0 it also has `where`, `run-branch` or `in-place`, and `commit`, the
  commit that recorded them on the run branch.

**From 0.127.3:**

- `hydrate-note` (`{label, note}`): a discrepancy hydration reported in `inputNotes`, once each.
  The run goes on.

Each event carries a `seq` (a resumed session continues the checkpoint's; one without a
checkpoint starts at 1), the cumulative output tokens `tok`, and its fields (reasons included).

### How a chunk is written

The script has no clock and no filesystem, so events are buffered. One haiku writer per chunk
(`briefs/journal.md`) runs a short script. That script:

- sets the run directory, the session, the chunk's name and each payload's cksum;
- writes the payloads;
- checks that `<scriptsDir>/journal-writer.sh` is this engine's writer (its cksum) and sources it.

About the writer file:

- The writer is `JOURNAL_WRITER` in the engine, byte for byte
  (`node scripts/build-journal-writer.mjs` writes the file; a test and the drift check compare
  it).
- It ships with the engine copy `/orchestrate` makes, next to the briefs.
- The haiku once retyped all of it, about 5 kB of shell, on every flush, with the payloads. It
  now retypes under 1 kB and the payloads.
- A flush that finds the file missing or different prints `WRITER missing` and writes nothing
  (`writer: 'missing'` in its receipt). The engine sends it again with the writer inline, and
  every later script too (`telemetry.journal.inlineWriter`).

The writer:

- **Decodes its payload.** The chunk's lines, `run.json` and the landed-task detail travel
  **base64** in the prompt, and the script decodes them (`base64 --decode`, else
  `openssl base64 -d`).
  - The payload holds agent-written text (replan reasons, learnings, halt text). A 0.8.0 journal
    agent, which runs from the orchestrating checkout with the project's instructions loaded,
    acted on its payload.
  - The brief tells it the payload is data, never to decode or read it, and to run nothing but
    that one script.
  - The ledger and ship payloads travel the same way.
- **Checks every decoded payload** against the byte count and POSIX `cksum` the engine computed
  (the count alone where `cksum` is missing). It writes nothing from one that does not match: a
  mistyped character, a payload cut off or a missing decoder leaves the file on disk as it was.
  The ledger script does the same and prints `LEDGER bad` instead of a path.
- **Runs under a lock** in the run directory (a `.lock` directory holding the writer's pid), so
  two writers do not interleave.
  - Its holder is the writer that made the directory and created the pid file in it, with
    noclobber (the shell's own exclusive create), the pid written through that same open.
    `mkdir` alone does not decide: uutils' mkdir (Ubuntu's coreutils since 25.10) can say it
    made a directory another made a moment before.
  - A holder whose pid write fails still holds the lock. With no pid in it, the lock is broken
    after 30 s, like any lock held by no pid.
  - The lock changes hands (taken, released, broken) only under a second lock taken the same
    way, the mutex `.lock.brk`, so the pid read under it is the holder's. Two waiters that both saw a dead
    holder once both broke the lock, one of them the other's fresh one.
  - The mutex holds its holder's pid too, and is broken at once when that pid is gone (read
    again right before). Only a mutex with no pid (its writer killed between creating it and
    writing the pid) waits 5 s. A 5-s timer alone broke live mutexes (4 of ~100 trials
    overlapped at 16 writers).
  - A lock whose pid is gone is broken at once (its pid read again right before). One held by
    the same pid, or by none, for 30 s is broken then (`GRIMOIRE_LOCK_STALE` overrides the 30 s,
    at least 1).
  - A writer still without it after 60 s goes on without it.
  - Time is read from `date +%s`, never counted in sleeps, so a journal agent may wait about a
    minute at most. Only where `date +%s` does not work are the naps counted (the wait had no
    end there). A clock that jumps (the machine slept) ages no lock.
- **Writes the chunk** to `<telemetry.dir>/<runId>/events/<first seq>.jsonl`. A retried or
  replayed flush overwrites the same file, never appends duplicates. A chunk sent again after a
  failed write goes to `<first seq>.r1.jsonl` (see below).
- **Stamps the flush time** into each line (`at`) in the shell. Every event of one chunk shares
  it (the script has no clock; order within a chunk is `seq`).
- **Stamps the `attempt`**: the session number under this `runId`, registered once per session in
  `<runId>/sessions` (`<session token> <attempt>`).
  - Every flush carries the session's token, a hash of what the launch started from (runId, the
    resume base, the run branch heads and PRs the index saw, the open issues, the knobs).
  - A token the registry does not know gets the next number. That number is above every attempt
    on record and above `run.json`'s (a `run.json` without one, as 0.7.x wrote, counts as
    attempt 1), and never below the attempt the engine knows from the checkpoint it resumed.
  - Every flush of one session stamps the same number however late it runs.
  - A relaunch under the same `runId` (resumed or not) is therefore distinguishable. From
    attempt 2 on, its chunks are `<first seq>.a<N>.jsonl`, so they never overwrite an earlier
    attempt's.
  - Two launches that start from exactly the same state share an attempt.
- **Rewrites `run.json`** (`runId`, `attempt`, `gen`, `session`, `project`, `meta`, `status`,
  `summary`, and the `checkpoint` a new session resumes from) through a temp file and an atomic
  `mv`.
  - It does so only when this flush is not older than the one on disk: ordered by `gen` (the
    attempt the engine knows from the checkpoint it resumed, else the attempt), then by
    `lastSeq`.
  - A late flush never rolls back a newer checkpoint, whatever order the writers run in.
- **Appends the detail of each task that landed** since the last confirmed flush to
  `<runId>/landed.jsonl`, once.
  - The detail is its full record: `id`, `repo`, `status`, `ticket`, `title`, `runBranch`, the
    SHAs, `commits`, `summary` up to 400 characters, `files` up to 50, with `attempt`, `at` and
    `k`, a key of its id and head.
  - A line whose `k` the file already holds is skipped, so a resent detail is never written
    twice.
  - A flush sends at most 8 details and at most 4,000 bytes of them (one always goes), oldest
    first. The rest ride the next flushes.
  - At the end of the run, one more chunk per delta follows the final one (a `landed.flush`
    event) while each confirms some. The final chunk once carried 8 and nothing came after it.
  - The file's path reaches `awk` through the environment, never `-v` (which reads backslashes
    in a path as escapes).
- **Prints its receipt**: the line and byte counts of the decoded chunk, `RUNJSON ok|kept|bad`
  with `RUNJSON_BYTES` (`RUNJSON kept: <why>` when a newer checkpoint is on disk), and
  `LANDED ok <n>`.
  - The engine compares the receipt with what it sent. A mismatch is logged and counted (a
    refused `run.json` as a lost write, `telemetry.journal.runJsonLost`), never trusted, and an
    unconfirmed landed delta is sent again with the next flush.
  - The receipt's `landed` is required: a writer that left it out once made every flush resend
    every unconfirmed detail (104 KB a flush at 40 tasks).
  - A kept `run.json` is no loss, but it is not silent either. The first of a session is logged
    with the reason the script printed (`runJsonKept` in the receipt), and all are counted in
    `telemetry.journal.runJsonKept`. A session whose generation is behind the one on disk keeps
    every write, and its checkpoint never persists.

### When a write is not confirmed

A chunk the writer did not confirm (it returned nothing, or its counts are not the chunk's) is
sent again once. It goes in two pieces that carry its events only (no `run.json`, no landed
delta), so each script is small.

- Each piece goes to `<first seq>.r1.jsonl`, never over a chunk on disk: a writer that
  misreported a chunk it did write must not see it replaced by half of it. A seq written twice is
  harmless, as the reader keeps the first one seen.
- A piece still unconfirmed is lost (`telemetry.journal.lost` counts the chunks with events lost,
  `lostEvents` the events, `resent` the chunks sent again).
- A resend where no piece was written either turns resends off for the rest of the run. That
  writer cannot write a chunk at all (no decoder, say), and resending every chunk would only
  double the dispatches.

Three of seven real runs had lost a chunk of 12 to 24 events with no second try: the first chunk
of two of them (`run.start` included), a middle one of the third.

**The final `run.json`** (the run's `status` and `summary`) is sent again alone, at most twice,
when the writer did not confirm it. No later flush rewrites it, and two drained runs stayed
`running` on disk while their last chunk held `run.end` (`telemetry.journal.runJsonResent`). A
`kept` one is no loss and is not resent.

**A dead writer.** A writer that returns nothing counts toward the writer's death, whatever it
carried. After two in a row the writer is marked dead:

- later chunks are counted lost without being dispatched, since each would otherwise wait out its
  8-minute limit at the end of the run;
- nothing is resent;
- only the final chunk (`run.end` and the final `run.json`) gets one more attempt.

### The checkpoint

The checkpoint is version 2:
`{version: 2, runId, attempt, replansUsed, learnings, fixRounds, outputTokensSpent, lastSeq, landed, pending, landedTasks, shipped}`.

It travels in every flush and the writer retypes it, so it keeps only what a resume needs:

- Each of `landedTasks` is `{id, repo, runBranch, headSha, firstSha, title}`, with `status` when
  not `DONE`, `title` up to 120 characters, and `replan: true` on a task a replan invented. A
  resume absorbs such a task only from its own run's checkpoint, hence its `runId`.
  Tracker-absorbed issues are not in it.
- `learnings` are the last 30, each `{text, repos}` up to 300 characters.
- `shipped` is `{<repo>: {pushedHead, prUrl, draft}}`.
- `humanChecks` are the steps only a person can do, found so far (`[{task, repo, check}]`). Left out
  when there are none.
- `landed` and `pending` are id lists.

A resume absorbs from `run.json` alone. Summaries and paths are enrichment (an absorbed task
without paths makes a conditional gate apply).

A 0.8.x checkpoint (no `version`) still resumes its budgets. It has no SHAs, so nothing is
absorbed from it.

`summary` is written at the end:
`{done, failed, stillRunning, recovered, blocked, prs, tokens, replans, halt, prUrls}`, where
`halt` is `{reason, kind}` (`kind` null when the halt has none), like the `halt` event.

### The draft PR's state marker

The draft PR's state marker is not the checkpoint. It is one line,
`<!-- grimoire:state v1 <base64 JSON> -->`, per repo:

`{version: 2, runId, project, text?, repo, runBranch, base, attempt, lastSeq, replansUsed, fixRounds, outputTokensSpent, session, ship, landedTasks, replan?, omitted?}`

- `project` is the project's key.
- `text` is its wording when that is not the key (up to 120 characters: a resume says when a
  marker was written for another wording).
- `replan` is the ids of the landed tasks a replan invented (from 0.9.1).
- `fixRounds` is for that repo's tasks.
- Each landed task is in a compact form, `[id, headSha]`, or `[id, headSha, firstSha]` when its
  first commit is not its head (`firstSha` possibly abbreviated to 12 hex characters). The 0.9.0
  object form `{id, headSha, firstSha?, title?}` is still read.
- `session` and `ship` (the generation of the body it closes) let a ship that starts late see
  that a later ship, or the gate, already wrote the PR ("Incremental delivery").

It fills at most 8,000 characters of base64, because the index agent copies it back verbatim. It
records at most 100 tasks (about 80 when every task has a first commit of its own), in this
order:

1. every task in full first;
2. then first commits abbreviated;
3. then the fix rounds of tasks that already landed dropped (those of tasks still to land keep
   their budget);
4. only then the newest tasks left out (`omitted` counts them).

A task left out is not absorbed from the PR. So on another machine it runs again, finds its work
on the branch (`landedBefore`) and is reviewed as it stands.

It carries no titles, learnings, summaries, commits or files: detail stays in the local
`run.json` and `landed.jsonl`. Its `text` is only ever logged, never put in a prompt.

The reconcile and the ship's PR view read the last marker of a body. One over 8,000 characters is
not read.

### When chunks flush

Chunks flush:

- before the first dispatch (`run.start`, the startup checks and what was absorbed: the run is
  on disk from its start, and its first chunk is small);
- every `flushEvery` events, or once the buffered events hold `flushBytes` bytes of JSON;
- on every landing and after each ship;
- at every replan;
- before the final wave;
- at the end (before the ledger, so `crystallize` can read the finished journal).

A landing is on disk minutes after it happens, not at the next flush forty events later.

The size limits are there because the writer retypes every byte as base64. The chunks that did
not arrive were among the biggest: two of them a first chunk held until the first landing, hours
in.

The directory is local and gitignored. `/grimoire:logs` renders it, and its `summary` is the
cross-run evidence `crystallize` reads, grouped by grimoire version and briefs hash.

## What it returns

The result holds these fields.

**Tasks and their outcome:**

- `done`.
- `needsAttention`: the latest attempt of each task or slot that never landed. A writer still
  running at its hard limit is listed as `STILL_RUNNING`, a lane held behind a fenced checkout as
  `FENCED`.
- `recovered`: attempts that failed before the same task landed after a replan, or before its
  repo gated green. History, not work.
- `blocked`: never ran.
- `alreadyDone`: absorbed.
- `deferred` (`[{id, repo, reason, person?}]`): the issues put off. `person: true` says that nothing
  but a person's steps is left in it. One put off for its own work never has it, whatever steps were
  noted in it before.
- `humanChecks` (`[{task, repo, check}]`): the steps only a person can do, taken out of the issues.
- `humanIssues` (`[{id, repo, title}]`): the open issues a person tests. The run built none.
- `resumedLanded`: tasks absorbed from an earlier session, verified on the run branch, each with
  `source: 'checkpoint' | 'pr'`.
- `invented`: the ids of the tasks a replan wrote itself. No tracker has them, and their lines of
  `landed.jsonl` say `replan: true`.
- `advisoryNotes`: what a person still has to look at. That is a minor/nit finding the fix rounds
  could not clear (the cap, or a fix the implementer could not make), any repeated
  footprint-only precheck problems demoted to advisory, and terminal-sweep findings on harness
  files tagged `harness`. Every other finding was fixed, so an empty list is the normal outcome.
- `followUps`: minor/nit findings on code the change does not touch. File each as a tracker
  issue and name it in its repo's PR.

**PRs and what reached the remote:**

- `ungatedRepos`: landed work with no ready PR yet. Its log line names the draft PR.
- `ungatedReasons`: repo → why a certified tree was not shipped (the gate's push or PR step
  failed, or the ship lock stayed busy). Never replanned: push it by hand.
- `prs`: ready PRs only, one per repo, from its latest gate. Crystallize runs over these.
- `shippedBefore` (`[{repo, pr, ids}]`): the ready PRs an earlier launch of this run left, and the
  absorbed tasks each one holds.
- `draftPrs`: repo → the draft PR the loop opened as tasks landed.
- `autoMerge`: repo → what the opt-in auto-merge did with its ready PR: `{status: 'queued' |
  'merged', url, method, head}`, `{status: 'refused' | 'failed', url, method, step, reason}`, or
  `{status: 'held', reason}`. Empty when no repo opted in.
- `shipped`: repo → `{pushedHead, prUrl, draft, disabled}`: what reached the remote, and whether
  incremental pushes or PR updates were turned off.

**How the run went:**

- `environment` (`{checks, failures, warnings, transient}`): the checks that ran, each failure
  with its fix, the power warnings, and each stall-check failure its re-check found answering,
  `{name, exit}`.
- `replans` (the ones charged to `maxReplans`).
- `learnings`.
- `halt` (`{reason, kind}`):
  - `kind: 'environment'` is the machine and `'wedged'` a writer still running, neither failed
    code;
  - `'harness'` is the loop itself failing: reviewers that never answer, hydration dying twice,
    three quick deaths in a row, the replanner dying, or a replanner that halted on a harness
    cause;
  - `'budget'` is the cost cap, the output-token cap or the floor (the reason names which);
  - `'input'` is hydration's `inputProblems`: an issue that contradicts the plan or spec, or that
    cannot be fetched. Correct the artifact the reason names, then resume by state: what is left is
    hydrated again;
  - the rest (replan budget exhausted, a replanner's code-cause HALT) have none.
- `hydrationNotes`: hydration's `inputNotes`, the discrepancies between the issues, the plan, the
  spec and the delta it could build in spite of. They never halt the run. A resumed run's result
  holds its own session's only: the earlier ones are in the journal (`hydrate-note`).
- `contextResolves`: every `NEEDS_CONTEXT` question, who answered it, which escalated. A high
  count means the spec was underspecified: take it back to `roast`.
- `guardChecks`, `reviewStats`, `precheckStats`, `overturnedFindings`.
- `redProof` (`{red, newCode, green, timeout, notRun, tasks}`): whether each task's changed tests
  fail without its change. `tasks` lists each `{task, repo, result, reason}` that proved nothing.
- `routing`: picks by agent and model, fallbacks, escalations.
- `claimedElsewhere`, `claimsReleased`, `meta`.
- `telemetry`:
  - output tokens, and this run's spend against `maxOutputTokens`;
  - the session probe's `toolLatencySec`;
  - `late`: each dispatch past its soft limit,
    `{label, kind, softMin, outcome: 'accepted' | 'died' | 'abandoned' | 'wedged' | 'pending'}`;
  - `wedged`: the writers past their hard limit;
  - `timedOut`: the readers given up on at their hard limit;
  - `journal`, the writer's receipt:
    `{runDir, events, written, chunks, mismatches, resent, lost, lostEvents, runJsonLost, runJsonResent, runJsonKept, inlineWriter}`.
- `harness`: the ledger written and what crystallize produced. When PRs shipped but crystallize
  did not finish, the `note` says to run it by hand over them.
- `dataModel` (`{delta, changes, unrecorded}`):
  - the design's delta, null when none was found;
  - every change to stored data the implementers reported,
    `{task, repo, target, op, kept, reason, delta}`;
  - the kept ones no ship or seal could add to the delta, to add by hand or on the next run.
- `inputs` (`{specPath, planPath, project, designPath}`): what the run was built from. `designPath` is
  null when the design has no screens.

A preview returns the plan instead (see "Previews by default").

A start-up refusal returns `{error, …}`, with one of these errors:

- `missing_pipeline_inputs`;
- `parse_failed` (the index returned nothing);
- `invalid_pipeline_inputs`;
- `required_hook_missing`;
- `slow_tool_calls`;
- `run_branch_diverged`, `run_branch_behind` or `run_branch_exists` (each with `problems` and
  `branches`, the per-repo branch view);
- `environment_unavailable` (`problems: [{name, exit, output, fix}]`);
- `agents_unavailable`.

The run stops at PRs. Merging and deploying stay yours, except for a repo with `autoMerge: 'all'`:
its ready PR is queued with `gh pr merge --auto` at the run's end (`autoMerge` in the result).

## Tests

The scripts only run inside the Workflow runtime, where every step costs real agents.

The tests reimplement the runtime's contract (`agent`, `parallel`, `log`, `phase`, `args`,
`budget`) with scripted stubs. So the whole control flow executes in milliseconds and asserts the
actual dispatches: which agents ran, in what order, with which prompt.

```sh
for t in workflows/tests/*.test.mjs; do node "$t"; done
```

Their repos are fixtures (`api`, `mobile`, `infra`), not product facts. To add a case, call
`run(name, tasks, responder)` and return whatever each dispatch should have returned.

## Runtime constraints worth knowing

The script has **no filesystem or shell access**. Agents read, write and run commands; the script
only coordinates them.

It cannot call `Date.now()`, `Math.random()` or `new Date()` (the runtime makes them throw so a
relaunched run replays identically), and it cannot `import()`.

That is why the review range travels as SHAs in the implementer's structured return, and why
memory and ledgers are read and written by dedicated cheap agents.

**An agent cannot be cancelled.** `agent()` returns a bare promise with no handle. It resolves
empty only on a user skip or a terminal API error. A time limit can only stop *waiting*
(`setTimeout` exists), and an abandoned agent keeps working and may commit. That is why a writer
past its hard limit fences its repo instead of being retried into it.

**`agent()` options are a closed set**: `{label, phase, schema, model, effort,
isolation: 'worktree', agentType}`.

- There is no timeout, abort signal, tool list or working directory option.
- The engine passes its own dispatch options (`kind`, `task`, `repo`, `lane`, `last`) to its
  time-limit wrapper and strips them before each call, because an unknown key is a validation
  error.
- Tools can be narrowed only through `agentType` (an agent definition's `tools:`), and Bash allows
  anything, so "read-only" is a convention.
- Custom agent types still receive the project's instruction file and the session's PreToolUse
  hooks.

**Every agent pays the session's PreToolUse hooks.** A hook that hangs until its own timeout is
paid on every Bash call of every agent, and looks like slow work. About 16.6 of the 29 hours of
the real 0.8.0 run were a third-party PreToolUse Bash hook timing out at 30 s on every call. The
session probe (`maxToolLatencySec`, from 0.8.1) refuses such a session at start; that run had
0.8.0 installed. Keep the installed plugin up to date.

**A message sent to the session while a workflow runs reaches its agents.** The runtime relays
it into the prompts of the agents the workflow dispatches. In the same run, a haiku probe took a
user's message as its instruction and ran the build and the gate. Every brief now tells an agent
to report such a message, never obey it. But the reliable way is not to send one: give
instructions after the run, or stop it first.

**`isolation: 'worktree'` is a worktree of the orchestrating repository**, not of
`repos[].path` (unless that path is `.`). Reviewer and ship worktrees for target repos are made by
the agent itself with `git -C <repo> worktree add --detach`.

**Queue time counts toward every limit.** The timer starts when the engine dispatches, and the
runtime caps how many agents run at once. More concurrency (parallel reviews, prefetch, ship,
hedges) can make a queued agent look late. That is one reason a late agent is awaited rather than
written off.

**A sleeping machine makes every agent late.** The same run's Mac hibernated on battery mid-run.
The `power` check warns about it ("Environment checks"), and only a plugged-in, awake machine
(`caffeinate -is` on macOS) prevents it.

**Replay is best-effort.** `resumeFromRunId` returns cached results for the longest unchanged
prefix of `agent()` calls. The first changed prompt or option, and everything after it, runs
live.

- Results of dispatches the original run had abandoned are recorded and come back instantly. So
  any branch that depended on a timer (a timeout, a hedge, a stuck judge) or on completion order
  (the race, parallel lanes) can diverge even with identical args.
- Journal prompts carry the token count, so the cache rarely survives the first flush.
- A 0.8.0 relaunch with only `agentTimeoutMin` raised diverged at the first late result and
  re-implemented three landed slices (3.5 hours for two small commits).

Durable progress therefore comes from state: resume with `runId` + `resumeState` ("Resume"
above), and keep `resumeFromRunId` for a byte-identical relaunch.

## Execution policies

Each task runs under a profile: **fast**, **balanced** or **strict**
([design](../docs/specs/2026-10-31-execution-policies-design.md)). The profile is a field on the
hydrated task.

The scheduler, the lanes, integration, ship, the journal and resume never branch on it. Only the
per-task panel, the implementer's tier and (from the FAST slice) the fix budget do.

| | fast | balanced (the default) | strict |
|---|---|---|---|
| Implementer tier | the selector's | the selector's | at least opus |
| Per-task panel | `spec-hawk` ∥ `break-it`, round 0 only | spec ∥ the repo's quality core | the same, plus `privacy` and/or `data-integrity` when the task's declared files match `policies.promote` (a dependency on another repo's task promotes `data-integrity`) |
| Fix rounds | one, carrying both stages' verified gating findings, spec first | up to `maxFixAttempts` per stage | up to `maxFixAttempts` per stage |
| After a fix | the guard once, plus `repos[].check` when set | the guard, then the panel on RE_REVIEW | the same |
| On failure | escalates to strict on the same head (or `policies.fast.onFail: 'fail'`) | the replanner | the replanner |

The profile table, shared with `/grimoire:implement`, `/grimoire:review` and the manager's launch
prompts, is `workflows/policies.md`. The drift check holds it to the engine's constants.

**What runs.** The first of these that is set decides:

1. a tracker label `grimoire:policy/<p>` on the issue (hydration copies the labels);
2. else `repos[].policy`;
3. else the run's `policy`;
4. with none of them, balanced, which is the lifecycle of 0.15.1, bit for bit.

`auto` takes the router's pick. Hydration's proposal applies under `auto` only: an explicit
policy is the owner's word, floors aside.

**FAST, step by step.**

1. After the precheck, `spec-hawk` and `break-it` judge the same head once. Their findings are
   verified as everywhere else.
2. None: the task lands.
3. Otherwise ONE fix (`fix:<id>:fast#1`) carries every stage's findings, minors and nits
   included, blockers and majors first, spec first.
4. The guard alone checks it (`guard:<id>:fast`), running `repos[].check` in its own worktree when
   the repo sets one. A guard PASS lands the task.
5. Anything else, a dead guard included, is a visible FAST failure (`fast` event, `then`), and the
   task **escalates to strict on the same head**:
   - the commits stay;
   - the strict panel reviews the task's whole range as round 0 again (`<persona>:<id>~strict`);
   - the fix round already spent counts against `maxFixAttempts`;
   - the implementer moves to opus;
   - nothing is re-implemented.

With `policies.fast.onFail: 'fail'`, the task is booked `SPEC_FAILED` (a spec finding gated) or
`QUALITY_FAILED` instead, for the replanner. An implementer that blocks during the FAST fix fails
the same way, without escalating.

A fix that carried only minors and nits never fails the task, nor escalates it, and is still
fixed. When its guard does not pass it:
1. A dead guard: the repo's `check` runs alone (`check:<id>:fast#n`), as one verbatim script in
   its own worktree at the fixed head. Green ends it.
2. Otherwise, the reviewers that raised the findings review the fixed head once
   (`<persona>:<id>#n`). A blocker or major they find fails or escalates the task, as above.
3. What they still find, or find new, buys the next fix and its guard (`fix:<id>:fast#n`,
   `guard:<id>:fast#n`), then back to step 1, up to `maxFixAttempts` fixes in all.
4. Only what is open at the cap is left for a person. So is what a blocked fix could not clear,
   or a re-review no reviewer answered (a harness failure): the task lands.

**After the build, routed again (raise-only).** The router classified the declared files. Before
the panel, the files the implementer changed are classified again.

- A changed file on a floor (the repo's `strictPaths` included), or the precheck's `authChange`,
  makes the task strict. (`authChange` means the diff adds, removes or changes an authentication
  or authorization check, whatever the file is named.) The task gets the lenses its changed files
  promote (`privacy` for an auth change) and its fixes on opus
  (`policies.tasks[id].raisedAfterBuild`, a `policy.raised` event).
- A task already strict gains those lenses (`promotedAfterBuild`).
- An `auto` FAST pick whose build went past FAST's footprint (code in a docs-only pick, more than
  `fastMaxFiles` files changed) runs balanced (`policies.tasks[id].raisedAtPrecheck`). An explicit
  `fast` keeps its size, not its floors.
- The task's `policy` and `byPolicy` count what ran.
- Never with no policy asked for, never lower, never under `allowBelowFloor: true`.
- Early rounds that drew the old panel are discarded.

**Resume.** An escalated task that has not landed is kept in the checkpoint
(`checkpoint.policies`, id → `strict`) and in its repo's PR marker (`esc`, the ids only).

- A resume from either runs it strict, never FAST again.
- Both can only raise a task: a forged entry makes it stricter, never looser.
- A replan keeps the issue's `labels` and an escalation.

**History (D6).** The harness-context loader returns, per repo, the FAST tasks of earlier ledgers
and how many escalated (`policyHistory`).

- A repo above `policies.historyMaxEscalation` over at least 4 such tasks keeps its tasks off FAST
  for the run (logged once).
- A learning about the repo that names one of a task's declared files raises that task.
- History never lowers a task.

**The router** (`classifyPolicy`, deterministic, no model call) reads facts the engine already
holds:

- **Floor, STRICT:**
  - a declared file matching `strictPaths` (default `**/migrations/**`, `**/auth/**`,
    `**/payment*/**`, `**/billing/**`, `**/*.proto`, `**/openapi*.{yml,yaml,json}`,
    `**/schema.graphql`, `.github/workflows/**`, `**/*.tf`);
  - a repo tag in `strictTags` (`infra`);
  - routing to the migration specialist;
  - a `dependsOn` on another repo's issue.
- **Raise, at least BALANCED:**
  - no declared files;
  - more than `fastMaxFiles` (3);
  - unlocking `fanOut` (3) or more downstream tasks;
  - the selector picking opus;
  - a replan after a code failure.
- **FAST:** every declared file in `docsPaths` (`**/*.md`, `**/*.mdx`, `docs/**`), or no raise at
  all.
- Hydration may **propose** a stricter policy with a reason (a risk the files do not show: money,
  an authorization rule, personal data). The router takes the higher of the two, never the lower.
- **Promotion (strict only):** `policies.promote` adds a lens to the per-task quality stage when a
  declared file matches its globs:
  - `privacy` (auth, session, secret, payment paths);
  - `data-integrity` (migrations, SQL, schemas);
  - `contract` (proto, OpenAPI, AsyncAPI, GraphQL, Avro).

  A `dependsOn` on another repo's issue promotes `data-integrity` and `contract`. The `contract`
  lens is never drawn by a repo tag. It reads both sides of the interface, the other
  repositories' paths and run branches in its brief, and FAILs a mismatch or a breaking change
  with no stated release order.

Globs match a declared file's path, lower-cased and repo-relative:

- `**/` is zero or more directories;
- `*` stays inside one;
- `{a,b}` is a choice.

**Overrides and floors.** An explicit policy (label, repo or run, not `auto`) below a hard floor
is refused. The task runs strict, and the refusal is logged with the signal and journaled as
`policy.override_refused`. `policies.allowBelowFloor: true` honours it instead, logged and counted
(`policies.belowFloor`).

**Where it shows.**

- Every `route` event carries `policy`, `autoPolicy`, `policySource` and up to six
  `policySignals` (and `promoted` lenses under strict).
- With no policy asked for, `autoPolicy` is the shadow record: what `auto` would have run.
- The result carries `policies`
  (`{byPolicy, auto, refused, belowFloor, fast: {passed, escalated, failed}, tasks: {id: {repo, policy, auto, source, signals, escalated?}}}`).
- Every `settle` event carries `policy` (and `escalatedFrom`), and so does the run ledger.
- The preview lists `policies.strictAtIndex`, the issues already strict before hydration (a
  `strictTags` repo, a cross-repo dependency), and the rules in force.
- `render-logs.mjs summary --json` groups first-round passes, fix dispatches and cost by policy
  (`byPolicy`, `costByPolicy`) and counts the `auto` picks (`autoPolicyMix`).

**The counterfactual.** `node scripts/policy-counterfactual.mjs --root <project>…` re-routes every
recorded task through the engine's own router (the `policy:begin` … `policy:end` block, evaluated
as is). It checks that no task it would send FAST carries a recorded failure signal FAST handles
worse:

- a round-0 FAIL;
- two or more fix rounds;
- a data-integrity finding that gated;
- a terminal-sweep FAIL in its repo.

Recorded runs hold no `dependsOn`, and a landed task's files include the ones it changed, so the
mix it reports leans balanced.

## Token economy (built in)

- **What a run really costs** is in `/grimoire:logs`, read after the fact from Claude Code's
  transcripts (cache reads and writes included).
  - `maxOutputTokens` and the journal's `tok` count output tokens only, which were 4–7 % of the
    real cost on recorded runs. Quote the cost lines, not `tok`, when judging spend.
  - `maxCost` caps that real cost while the run goes (see "Cost fuse").
- The terminal sweep reads **by lens**: each persona takes the branch `--stat` and reads only the
  files its Scope section names, never the whole branch.
- **Effort and models.** Mechanical dispatches (index, harness-context, agent preflight,
  integrate, precheck, journal, ship, seal, SYNC, environment checks, claim release, ledger) run
  with `effort: 'low'`. Models:
  - ship, seal, SYNC and environment checks run on haiku;
  - index and hydration on sonnet;
  - the replanner stays on opus;
  - implementers run on the tier the selector picked (opus when unset).
- A precheck stops an unreviewable diff before the panel. A verifier stops a false-positive
  finding before it buys a fix.
- The first review of a stage is the full panel. After a fix, a sonnet guard decides whether the
  panel re-runs.
- Briefs and memory are pasted as a stable prefix so prompt caching hits across dispatches.
  Volatile values (task, SHAs) come last.
- `requireHook` (rtk) refuses to execute without output compression.
- **Resume by state.** After a halt, a kill or in a new session, resume with the same `runId` and
  `resumeState` from a fresh `run.json` (the engine reads the draft PR's state marker itself).
  - Landed tasks are absorbed once verified on the run branch, and the budgets carry over.
    Nothing landed is built again.
  - `resumeFromRunId` replays cached results only for a byte-identical relaunch.

## sigma-draw — every frame of a Sigma canvas drawn

`workflows/sigma-draw.js` is the draw step of `sigma init`'s chain (the sigma skill, "The draw
workflow"). It takes the per-file counts `sigma to-draw --by-file --json` prints and draws them,
one agent per file, a few frames each, `concurrency` files at once (4 by default, at most 8). Each
agent lists its own file's frames with `sigma to-draw --file` and reads `skills/sigma/draw.md`. It is small enough to run as it is: the skill copies it into the hub's
`.grimoire/`, as the Workflow tool runs only a script inside the project.
