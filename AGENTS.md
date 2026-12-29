# AGENTS.md: the roster

Source of truth for the agents the orchestrator dispatches. Each has a definition in `agents/<name>.md`, the file the runtime launches. This file says who they are, how they are configured, and how the harness learns between runs. If the two disagree, the definition wins: fix the drift.

## The model: a main agent that learns, plus two tiers

The orchestrator is the main agent. It runs the pipeline (`roast` → `to-plan` → `to-issues` → build ⇄ `verify` + review → PR → `land` → `crystallize`) and holds the big picture. It learns from one run to the next through three stores, none of which is chat history:

| Store | What | Where | Written by |
| --- | --- | --- | --- |
| **Memory** (facts) | small, capped, always-injected declarative facts: one shared store, one per team agent | `memory/harness.md`, `memory/agents/<agent>.md` (rules in `memory/README.md`) | `crystallize` only |
| **Skills** (procedures) | how to do recurring things, patched or created after each PR | `skills/<name>/SKILL.md` + `evals/` | `crystallize` (eval-gated), humans |
| **Docs** (team truth) | conventions, domain references, specs, plans, crystallize reports, architecture diagrams (`docs/architecture/`, checked against the code graph), and the data maps beside them (`docs/architecture/*.data.json`: what no file declares about stored data, each claim re-checked against the code and the extracted model) | `docs/` | `roast` (drift fixes), `crystallize`, `architecture`, `data-model`, humans |

Agents never write memory mid-task. `crystallize` extracts the lesson afterwards, when the PR's review threads exist as signal.

```
                 ORCHESTRATOR (main agent)
                 runs the pipeline · dispatches · learns
                          │
          ┌───────────────┴────────────────┐
  TEAM AGENTS (persistent roles)     SCOUTS (one-shot, read-only)
  one per repository; continuity     ask → fact → gone
  via artifacts + memory             • codebase-scout    (search)
  • <repo>-engineer …                • reference-scout   (open-source best practice)
  SPECIALISTS (opt-in per repo)      • reviewer          (diff vs task)
  same contract, narrower lens       • tracker-scout     (ticket context)
  • migration-engineer               • design-scout      (design facts)
  • test-engineer                    • contract-checker  (cross-repo contracts)
                                     • security-scout    (authn/authz, secrets, input, advisories)
                                     • perf-scout        (where time/memory goes)
                                     • scribe            (runs the loop's scripts)
                                     • planner           (the loop's hydrations, replans)
```

### Explore before asking; don't guess — every agent, every tier

If a fact is discoverable in the docs, the code, schemas, contracts, config or git history, the agent finds it before asking. It never states a discoverable fact as a guess.

Only decisions the owner holds travel back as a question: product/UX calls, cost or vendor trade-offs, priorities, context outside the codebase. An inconclusive search says what was checked and what is still unknown.

The rule lives in the definitions themselves: `templates/team-agent.md`, every `agents/*.md`, the loop's briefs and dispatch header, and the skills that ask. So a project does not have to add it to its own instructions.

### One house style for what agents read

Skills, agent definitions, briefs, personas and templates follow the `writing` skill: short sentences with one idea each, numbered steps when order matters, bullets for rules, small tables for choices. A rewrite never changes what the text makes an agent do.

The drift check holds the part a script can measure: no prose sentence over 60 words in those files (`scripts/style-check.mjs`). Every new skill or agent, and every `crystallize` patch, is written this way.

### The code graph: a map for research, the code is the territory

`tools/graph` indexes every repository of the project with tree-sitter (14 languages with relations: TypeScript, TSX, JavaScript, Python, Rust, Go, Java, Kotlin, C, C++, C#, Ruby, PHP, Swift). The result is a local SQLite graph, served to agents as the `graph_*` MCP tools. It holds:

- definitions and their `CALLS`, `IMPORTS`, `EXTENDS` / `IMPLEMENTS` and `REFERENCES` (a function passed as a value) edges;
- test markers and git co-change;
- the HTTP routes and app screens the code declares, and the `ROUTES_TO` edges from each place that calls one by URL or navigates to it (`graph_routes`).

It is for **research**: *where* something is and *what relates to what*. That means callers, call paths, implementors, the blast radius of a change, the files a slice will touch, what a diff breaks outside itself, and where to start on an unknown codebase.

It never answers *what the code does* or *whether it is right*. Those are read in the code, at the `path:line` the graph points to, before anything is stated, planned, built or reviewed.

- Its edges are name-resolved leads carrying a confidence.
- A missing edge proves nothing (dynamic dispatch, reflection, config wiring, other repositories).
- `graph_impact` and `graph_diff` go past the edges themselves: dispatch through interfaces and overrides, call sites resolution left unlinked, and every other mention of the name in the project, classified and never quoted. So their answer already holds what a grep would find, but "no callers" is still confirmed in the code.

Who uses it:

- **The scouts** (`codebase-scout`, `contract-checker`, `security-scout`, `perf-scout`), and the design skills through them (`roast`, `to-plan`, `to-issues`), as a first pass.
- **Implementers** only to locate what they then open, and `graph_diff` before they return, to find what still names what they removed or re-signed.
- **The `reviewer`** never, since a verdict rests on the diff and the code alone.

Reference: `tools/graph/README.md`.

### A language server settles what the graph guesses

The graph matches names: it has no type checker. A code intelligence plugin runs a language server per language in Claude Code, and agents reach it through the `LSP` tool.

- **Who holds it.** Every agent whose `tools:` line holds the graph holds `LSP` beside it: the scouts above, the `planner`, the specialists and the team-agent template. The `reviewer` holds neither.
- **What for.** The graph's weakest leads: a name guess (`[unique-name]`, `[ambiguous]`, `[import-guess]`) and a possible caller it could not link. `goToDefinition`, `findReferences` and `goToImplementation` answer them as the type checker sees the code.
- **After an edit.** Implementers also get the server's errors after each edit, and fix or rule out each one before they return.
- **Optional.** Without a plugin, or in a cloud session where plugin servers do not start, agents read the code at the lead as before. `setup` proposes the plugin for each repository's languages. Where the official plugin's server cannot see the code from the project root, as rust-analyzer in a hub, it writes a plugin of the project's own. Then it checks that each server resolves calls from the root (`graph.mjs lsp check`).

The drift check fails when an agent holds the graph without `LSP`, or the `reviewer` holds either.

### Decision rule per step

| Step | Who does it |
| --- | --- |
| Need a fact with no follow-up | a scout (parallel when independent) |
| Advancing a plan task with a commit | a team agent |
| Trivial and cross-cutting | do it inline |
| Reviewing a diff | the `reviewer` scout. You own the gate: never review inline, never let the implementer review its own work. |

### Models and effort

What is built here has to be checked, edge cases included. So the choice goes by the work, never by the price:

| The work | Model | Effort |
| --- | --- | --- |
| code: writing it, reviewing it, judging it | opus | `high`; `xhigh` on a strict path, a migration or a second try |
| no code, but complex: a design, an analysis over several sources | opus | `high` |
| no code, and plain: a look-up, a ticket, a document, a fixed script | sonnet | `medium` |

- **Never Haiku, never `low` effort.** The drift check fails on an agent definition that names either.
- **Fable only when the owner names it.**
- **A model is named by its family, never by its version.** Claude Code resolves `opus` to the newest Opus, so a new version is used the day it is out. Where a tool wants an exact id, take the newest of the family the session offers.
- `conduct` reads the same table from `conduct.mjs`, and a project changes it with `models` in `grimoire.config.json`.
- `orchestrate`'s loop still picks its own tiers per dispatch, until the owner has compared the two.

### The selector

- In the loop, the hydrate step picks an implementer and a model tier per task, from the task's tags, declared files, slice and risk. The candidates are the repo's owning team agent plus the specialists enabled for that repo. It logs why.
- The engine validates the choice against this roster. An unknown or not-enabled agent falls back to the repo's owner, and the fallback is logged.
- The model escalates to opus on the second fix round of a task, or when a task is replanned after a code failure. A harness failure, such as a dead agent or a footprint false positive, keeps the chosen tier.
- When an implementer returns `NEEDS_CONTEXT`, the resolve rung picks the scout by the question's shape: where/how → `codebase-scout`, contract → `contract-checker`, security → `security-scout`, performance → `perf-scout`, …

## Team agents

Create one from `templates/team-agent.md` per repository.

- Interactive dispatches run one implementer per repository at a time. The loop relaxes this with worktree lanes when declared files are disjoint.
- Never two agents on one checkout.

| Agent | Repo | Default model | Owns |
| --- | --- | --- | --- |
| `<repo>-engineer` | `<repo>` | opus, high | the skills for that stack |

## Scouts

| Scout | Purpose | Model |
| --- | --- | --- |
| `codebase-scout` | where / how does X work today | sonnet, medium |
| `reference-scout` | how do credible open-source projects using our stack do this; never a stack change | sonnet, medium |
| `reviewer` | spec or quality verdict on a diff | opus, high |
| `tracker-scout` | what a ticket actually requires: criteria, status, links, scope-changing comments; for the manager briefing, a source's open issues as WorkItems. Inherits the session's tools to reach tracker connectors, minus Write and Edit; the guard refuses its MCP writes | sonnet, medium |
| `design-scout` | components, tokens, measurements, assets, states from the design source | sonnet, medium |
| `contract-checker` | do both sides of a cross-repo contract agree; release ordering | opus, high |
| `security-scout` | one security question: authn/authz path, secret handling, input validation, dependency advisories | opus, high |
| `perf-scout` | where time or memory goes on a path; measured apart from inferred | opus, high |
| `scribe` | the loop's mechanical hand: runs the one verbatim script a journal flush, ship, seal, SYNC, environment check or ledger dispatch carries, and returns what it printed. `tools: Read, Bash`, so each of those dispatches costs a fraction of a general agent's | sonnet, medium |
| `planner` | the loop's planning hand: hydrates an issue into a fully specified task and replans from the current state, reading the tracker through its CLI, the spec, the plan and the code. `tools: Read, Grep, Glob, Bash` and the code graph: used for those dispatches only when the tracker hint names a CLI (`gh`), since an MCP tracker needs the session's tools | opus, high |

## Specialists

Implementers with a narrower lens than the repo's owner. They are dispatched into that repo with the same brief and the same return contract:

- `DONE` / `DONE_WITH_CONCERNS` / `DONE_PENDING_GATE` (a gated repo's DONE) / `NEEDS_CONTEXT` / `BLOCKED`;
- `baseSha` / `startSha` / `commits` / `headSha`;
- `modelChanges` / `deltaStates`: what the work did to stored data, as `graph_changes` shows it against the design's delta. Every change outside it is kept with a reason or reverted, never a reason to stop.

They follow the repo's own conventions. They are off by default: enable one per repo in `grimoire.config.json`, e.g. `"specialists": [{ "agent": "migration-engineer", "repos": ["api"] }]`.

| Agent | Default model | Owns |
| --- | --- | --- |
| `migration-engineer` | opus, xhigh (loop overrides per task) | schema and data migrations, wide changes: expand/contract, reversible steps, idempotent backfills, lock safety, deploy ordering |
| `test-engineer` | opus, high (loop overrides per task) | getting untested code under test: highest seam, characterization tests, the red step |

## Adding an agent
1. Write `agents/<name>.md` (frontmatter `name`, `description`, optional `tools`, `model`; body is the system prompt), in the house style of the `writing` skill.
2. Add its row here.
3. Team agent, specialist or reviewer: create `memory/agents/<name>.md` and add the "Your memory (read it first)" section to its definition.
4. Cover it in the evals of the skill that dispatches it (`skills/<skill>/evals/evals.json`): evals are written per skill, and there is no per-agent eval suite.

## When to add an agent
Only when telemetry shows a recurring task kind failing on the same lens, run after run. One bad PR is a memory entry or a skill patch, not an agent.

- `crystallize` proposes it; a human approves.
- Each new agent needs its definition, its row here and its memory file (implementers, the reviewer, and any agent that can write: no `tools:` line, or Write/Edit in it).
- The drift check in CI (`scripts/check-drift.mjs`) fails the build when any of them is missing.
- Its evals live with the skill that dispatches it.
