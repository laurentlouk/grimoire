---
name: setup
description: First-run setup of the grimoire harness in an existing project, and its re-run as an update. Use right after installing the plugin, or when the user says "set up grimoire", "create the agents for this project", "bootstrap the harness", "re-run setup", "update the grimoire setup". Explores the repositories, proposes a team agent per repo, the memory stores, the roster (AGENTS.md), the loop's repos configuration with its gates, the manager briefing's tracker sources bound to read-only official tools and its opt-in daily schedule (a desktop task, or a crontab line under the user's own login, never an API key), the design source (Sigma or Figma) with the videos' look, the opt-in for past conversations, and the CLAUDE.md lines, then writes them on the user's approval. On a project already set up, it shows one diff of what it would add, change or keep, and writes only what the user approves.
---

# Set up the harness in this project

Everything the harness needs can be derived from the project, except the decisions that are the owner's. Explore first, propose once, write on a yes.

| Step | What happens |
| --- | --- |
| **0 · Migration mode and re-runs** | List the duplicates the plugin now provides. On a re-run, read what is already there and diff against it. |
| **1 · Explore** | Read-only, in one fan-out. |
| **2 · Propose** | One screen, one yes or corrections. |
| **3 · Write** | Only what the user approved. |

Three sections hang off these steps:

- "The manager section": the briefing's sources, inside steps 1 to 3;
- "The design source, the look and past conversations": three questions, inside steps 1 to 3;
- "The schedule": the briefing's opt-in daily run.

## 0 · Migration mode and re-runs

**Migration.** If the project already carries copies of what the plugin ships, list them as **duplicates the plugin now provides** and propose deleting them, so a plugin update reaches the project without a second copy drifting. Such copies are:

- skills named like grimoire's (`roast`, `to-plan`, `to-issues`, `implement`, `review`, `crystallize`, `orchestrate`, `launch-agent`, `tdd`, `adaptive-replanning`, `setup`, `logs`);
- agents named like grimoire's scouts, specialists and reviewer;
- a `.claude/workflows/` with `orchestrate-loop.js`;
- a memory README.

Keep anything project-specific: team-agent definitions, memory data files, stack skills, hooks, docs. Never delete without the user's yes.

**Re-run.** When the project already has a `grimoire.config.json`, `.claude/settings.json`, `memory/`, `.claude/agents/`, `AGENTS.md` or `CLAUDE.md`, the run updates what is there.

- Read them first, before exploring (the two JSON files only through the script).
- What they hold is the user's choice, including what they edited by hand. Re-derive a value only when the code shows it is stale, and say so.

### Secrets are referenced, never read

- Do not open `.env*`, credential or key files.
- Never read `.claude/settings.json`, `.claude/settings.local.json`, `~/.claude/settings.json` or `.mcp.json` raw. They can hold tokens in `env`, in permission rules, in hook commands and in a server's `headers` (`Authorization: Bearer …`).
- Name the variable or the file that holds a secret, never its value.

The script's output masks them:

- every `env` value;
- every value under a key named like a token, key, password, credential or auth;
- bearer tokens, URL credentials and known token formats inside any string.

To see a JSON file before you propose anything, diff it against an empty proposal (`{}`). Every key is then listed as KEPT.

A git remote can carry a token too (`https://<token>@github.com/…`). Read one only with the credentials stripped as it is read, never bare:
`git -C <path> remote get-url origin | sed -E 's#(https?://)[^/@]*@#\1#'`

### The JSON files go through `config-merge.mjs`

- **Write the proposal.** Write the full file you would propose on a first run to a temp file in the session scratchpad, never in the project.
- **Run the script on it**, with absolute paths for the plugin root (the directory two levels above this `SKILL.md`), the project file and the proposal:

  ```sh
  node <plugin root>/scripts/config-merge.mjs --current <project>/grimoire.config.json --proposed <scratchpad>/grimoire.config.json
  node <plugin root>/scripts/config-merge.mjs --current <project>/.claude/settings.json --proposed <scratchpad>/settings.json
  node <plugin root>/scripts/config-merge.mjs --current <project>/.mcp.json --proposed <scratchpad>/empty.json
  ```

  The last one only reads: `<scratchpad>/empty.json` holds `{}`, and setup never writes `.mcp.json`.

Without `--write` it writes nothing. It lists each key as one of these:

| Status | Meaning |
| --- | --- |
| **ADDED** | The current file lacks it. |
| **CHANGED** | Both files hold it with different values. It is the user's call, one key at a time. |
| **KEPT** | Only the user's file has it. It always stays. |

How it matches and merges:

- `repos[]` entries are matched by `name`, `specialists[]` by `agent` and `manager.sources[]` by `id`. So a hand-edited `repos[api].gate` or `manager.sources[linear].scope` shows as one CHANGED key, never as a silent overwrite.
- Permission lists and hook commands are merged as sets: the user's entries stay, and yours are added once.
- Secrets print as `«redacted»`.
- The script warns when an added `repos[]` entry sits on another entry's path: a renamed repo would otherwise be kept twice.

### The Markdown files are never rewritten

For `CLAUDE.md`, `AGENTS.md`, agent definitions and memory files, propose an append or a diff.

- A memory file only gains new facts, within its cap.
- A missing one, for a new agent, is created.

### The diff is the proposal

On a re-run, step 2's one-screen proposal is this diff: one for the whole setup, grouped by file. First the script's lists for the JSON files, then the proposed appends and diffs.

- Say what is left alone.
- Then ask for one yes, and for which CHANGED keys to take.
- When the user corrects something, update the proposal files, run the dry run again, and show the new diff before writing anything.
- When nothing is added or changed, say the setup is current and write nothing.

### Write only on a yes

- **`grimoire.config.json`**: run the same command yourself with `--write` and one `--approve` for each CHANGED key the user accepted, quoted as the script prints it (zsh globs on `[`).
- **`.claude/settings.json` is the user's to apply.** The guard closes it to agents: an agent that can edit its own permissions or hooks has no guard. Never write it yourself, through the script or any other route. Instead:
  1. Print the exact command, with absolute paths for the plugin root, the project file and the proposal in the scratchpad, then `--write` and one quoted `--approve '<path>'` per accepted change.
  2. Ask the user to run it themselves (in Claude Code, type `!` before the command).
  3. Then run the dry run again. That file is done when it lists nothing ADDED and only the changes the user declined.
- **Added keys are written**, and declined and kept keys stay as the user wrote them. A declined change is still a difference, so the next re-run lists it again.

## 1 · Explore (read-only, in one fan-out)

- **Layout.** Is this one repository, or a hub of several (a `repositories/` folder, git submodules, a workspace)? For each repo: language, framework, package manager, test runner, lint and typecheck commands, CI workflow jobs.
- **Existing instructions.** `CLAUDE.md`, `AGENTS.md`, `.claude/agents/`, `.claude/skills/`, `docs/`, ADRs, runbooks. Note every invariant, rule and convention already written down. The setup must not duplicate them: it points at them.
- **Gates.** Anything that must pass before a PR and is expensive or machine-global: end-to-end suites (`make e2e*`, `npm run e2e*`), device or emulator tests, contract checks, stamp files, pre-PR hooks.
  - Note the exact command, and any path filter that decides whether it applies.
  - Cheap deterministic checks are not gates: lint, types, and `node <plugin>/tools/graph/graph.mjs architecture check` once a diagram declares `rules`. They belong in the repo's own check or CI, where every implementer runs them.
- **Tracker and design tools.** Which issue tracker and design tool the project uses. Find them from docs, MCP configuration, the session's connectors, PR templates, git remotes, `toolHints.tracker` and `toolHints.design`.
  - For each tracker, also find what "The manager section" below detects: its scope, its labels and their descriptions, and whether a read reaches it.
  - For the design, find what "The design source" below detects: Sigma, Figma, or neither, and whether Sigma has built a board.
- **Token economy.** Is [rtk](https://github.com/rtk-ai/rtk) installed (`command -v rtk`)? Is `rtk hook claude` registered as a `PreToolUse(Bash)` hook in the user's `~/.claude/settings.json` or the project's `.claude/settings.json`?
  - Probe for the status only, never read the file: `grep -q 'rtk hook claude' <file> && echo registered`.
  - rtk condenses every tool result before it enters context. An unattended loop without it costs several times more.
- **Code graph.**
  - Which languages the repos are written in. The graph extracts relations for TypeScript/JavaScript, Python, Rust, Go, Java, Kotlin, C, C++, C#, Ruby, PHP, Swift.
  - Whether Node is ≥ 22.5 (`node --version`; the graph uses `node:sqlite`).
  - Which trees are generated or vendored and should be excluded.
- **Code intelligence.** For each of those languages, whether its language server is on `PATH` (`command -v <binary>`, the binaries in *Code intelligence* below). Also whether its plugin is already enabled in the user's or the project's settings.
  - Probe for the status only, never read the file: `grep -q '"<plugin>@' <file> && echo enabled`. That finds the plugin's name from any marketplace.
  - For TypeScript, whether a TypeScript 6 is installed beside the server: `npm ls -g --depth 0 typescript`.
  - For Rust, which Cargo roots rust-analyzer would miss: `node <plugin root>/tools/graph/graph.mjs lsp plugin --root <project>`. It lists them and writes nothing.
- **Deploy facts.** Which merges deploy to production (CD on main, Vercel-style integrations). Those go into memory as facts the reviewer and orchestrator must know.

## 2 · Propose, in one screen

Show the user a single proposal, and ask for one yes, or corrections.

- On a re-run, this proposal is step 0's diff: each item below shows as what it adds, changes or leaves alone.
- State what you could not determine and what you assumed.
- Do not ask a question you could answer from the repository.

### Team agents

One per repository, from `templates/team-agent.md`. Each has:

- a name;
- a stack line;
- the skills it owns (existing project skills, plus any grimoire skill that fits);
- the gate it must never run;
- its default model and effort, the template's;
- the template's `tools:` line.

The `tools:` line is an allowlist: the file and shell tools, the code graph and the `LSP` tool beside it, and, by name or as `mcp__<server>__*`, the project's own MCP servers this repo's work needs (a database, a design tool). Nothing else.

- An agent with no `tools:` line inherits every tool, skill and MCP server of the session. On a machine with many plugins, that was ~56k of the ~70k tokens each dispatch started with, against ~14k with a list.
- Leave out the Skill tool (it brings the whole skills listing). The skills the agent owns are read as files, which the loop's brief points at.

A team agent the project already has:

- With no `tools:` line (or only a `disallowedTools` one): propose the allowlist.
- With a `tools:` line that holds the graph but not `LSP`: propose adding `LSP`, and the template's paragraph on when to use it.
- With a `model:` other than `opus`, or no `effort:`, or one under `high`: propose the template's `model` and `effort`. It writes code, so it runs on the newest Opus (`AGENTS.md`, "Models and effort").
- It keeps the rest of its definition. But if it lacks the template's *Explore before asking; don't guess* section, propose appending it. The rule ships in the plugin's agents, briefs and skills, and the project's own agents must carry it too.

### `grimoire.config.json`

At the project root, for `/grimoire:conduct` and `/orchestrate`. Follow `grimoire.config.example.json` in the plugin. It holds:

- `repos` (`{ name, path, agent, tags, gate: { run, stamp?, when? } | null, timeoutMin?, laneSetup? }`);
- `requireHook` (rtk, when installed, with `raw: "rtk proxy"`);
- `baseBranch`, if not `origin/main`;
- `memoryDir`;
- `runsDir`.

Two fields need care:

- **`timeoutMin`** only RAISES the time limits of that repo's writers (implementer, fix, integrate, gate).
  - Their soft limit (`agentTimeoutMin`, 40 minutes by default) becomes `timeoutMin`. Past the soft limit, a dispatch is logged late and still awaited, never cut off.
  - Their hard limit (180 minutes) becomes at least twice that. Past the hard limit, a writer is marked wedged and fences the repo.
  - Propose it only when one legitimate writer there runs longer (a gate that queues for a lock). A value at or under 40 does nothing.
- **`laneSetup`**: before proposing a symlinked `node_modules`, check that the stack's bundler accepts one pointing outside the project root (Next.js 16's Turbopack does not). Otherwise, clone it into the lane (`cp -cR`, copy-on-write on APFS).

Also propose:

- **`strictPaths`** on a repo (`repos[].strictPaths`).
  - When exploring it, find where its authentication, authorization, payment and contract code lives.
  - Check those paths against the default `policies.strictPaths` in `workflows/policies.md`.
  - Propose globs for what the defaults miss (`src/services/auth.rs`, `**/aws_cognito/**`, `src/billing_*`), so a task there is reviewed as strict.
  - Leave it out when the defaults already match.
- **The `runnable` tag and a feature map**, for a repo whose app you can run from a shell (a CLI, a server, a web app with a dev server).
  - Write `docs/features.json` in that repo (`node <plugin>/scripts/features.mjs check --repo <path>` validates it).
  - List what a user can do, in their own words (`name`); how they reach it (`how`: the command, URL or screen); the code that serves it (`paths` globs); and the cases worth trying (`try`). Add the `run` commands.
  - The runtime verifier then runs, at each run's end, the features the branch touched, and puts what it ran and saw into the PR. It costs one review dispatch per repo per run.
  - Leave it off for a library or infrastructure repo.
- **`specialists`**: enable `migration-engineer` for repos that own a schema or migrations, and `test-engineer` where large parts of the code have no tests. Leave it out when neither applies.
- **`deliver: 'end'`** on a repo (`repos[].deliver`) whose pre-push hook demands the gate, or whose CI and previews are too costly to run on every landed task. By default, the loop pushes each landed task to the repo's draft PR as it lands.
- **`maxCost` and `maxOutputTokens`**: per-run cost caps.
  - `maxCost` counts what a run really costs, in effective tokens with the cache included. `/grimoire:logs` shows it per run, so propose one from a recorded run's cost when there is one.
  - `maxOutputTokens` counts output tokens only, a few percent of the cost.
  - Propose `maxCost`, keep `maxOutputTokens` if the config has one, and say both are the user's call.
- **`autoMerge`** on a repo (`repos[].autoMerge`: `"explore"` or `"all"`).
  - Only when the user asks for it, and only on a GitHub repository whose branch protection requires its CI checks.
  - `review` then queues the merge of a PR that passed (`gh pr merge --auto`: GitHub merges once the checks pass). Under `"all"`, the build loop also queues the merge of each run's ready PR.
  - **`mergeMethod`** (`merge`, `squash` or `rebase`; `squash` by default): use the repository's own convention.
  - The PRs then merge in the order their CI finishes. A merge-order rule between repositories (a service before its client) needs a required check that enforces it, or the repo stays off.
  - `"explore"` limits it to the fix PRs of issues the `explore` skill filed.
  - Off unless the user says yes. Never for `crystallize` PRs.
- **`claim.identity`**: only when the tracker has an account the loop can act as. The loop writes to the tracker, so it is off unless the user says yes.
- **`telemetry`**: the defaults (`.grimoire/runs`, 183 days of retention), and `.grimoire/` added to `.gitignore`.
- **`guard`**: the protected branches, when they are not `main`/`master`/`trunk`/`develop`/`release/*`. The plugin's guard hook reads this.
- **`toolHints.design`, `videos.look` and `prototype.conversations`**: the design source, the look of the videos and the opt-in for past conversations, as "The design source, the look and past conversations" below says.
- **`manager`**: the briefing's sources, repo labels, priority labels, thresholds and the opt-in shared post. They are built and probed as "The manager section" below says, with the permission rules and the tracker writes it needs listed in the same diff. Then the schedule, opt-in, as "The schedule" below says.

### The rest of the proposal

- **Team pinning** in `.claude/settings.json`: `extraKnownMarketplaces.grimoire` (github `laurentlouk/grimoire`) and `enabledPlugins["grimoire@grimoire"] = true`. Every teammate who trusts the folder then gets the plugin without prompts, and `/plugin update grimoire@grimoire` is the whole upgrade path.
- **Memory stores**: `memory/harness.md`, and `memory/agents/<agent>.md` per team agent, per enabled specialist, plus the reviewer. Seed them only with facts you actually found in the docs (dated, declarative, within the caps), never with guesses.
- **Roster**: `AGENTS.md` with the rows filled in.
- **Instructions**: the lines to add to `CLAUDE.md` (the `@memory/harness.md` import, the pointer to `AGENTS.md`). The explore-before-asking rule needs no `CLAUDE.md` line: it is built into every grimoire skill, scout, brief and the team-agent template.
- **Docs**: `docs/specs/`, `docs/plans/`, `docs/crystallize/` if missing.
- **rtk**:
  - if installed but not registered for the project, the `PreToolUse(Bash)` hook entry (`rtk hook claude`) to add to `.claude/settings.json`;
  - if not installed, the one-line install;
  - either way, the `requireHook` block, so neither `/grimoire:conduct` nor an `/orchestrate` execute run starts without compression.
- **Scouts**: which grimoire scouts apply, and any project-specific scout worth adding. Tracker-scout needs a tracker, design-scout a design tool, contract-checker a shared contract; security-scout and perf-scout apply everywhere.
- **Code graph**: a `graph` block in `grimoire.config.json` (`enabled`, `repos` when only some should be indexed, `exclude` for generated or vendored trees).
  - Also the first index, once the files are written (`graph_index`, or `node <plugin>/tools/graph/graph.mjs index`). It installs the parser runtime (~50 MB, once per machine) into the user cache.
  - Say in one line what it is for: scouts and the design skills use it to map where things are and how they relate; what code does is always read in the code.
  - If Node is older than 22.5, say the graph is unavailable until it is upgraded, and leave `graph.enabled: false`.
- **Code intelligence**: the plugin of each language the repos use, pinned beside grimoire's. Where the crates sit deeper than rust-analyzer looks, the project plugin it needs instead (*Code intelligence* below).
- **Guard hook**: the plugin's `PreToolUse` guard is on once the plugin is enabled. Say in one line what it blocks (pushes to protected branches, recursive deletes outside the project, agent edits to `.claude/settings*.json` and `.claude/hooks/`), and how to turn it off (`guard.enabled: false`).

### Code intelligence

A code intelligence plugin runs a language server, which agents reach through the `LSP` tool. Scouts and implementers confirm the graph's name guesses with it, and implementers see the server's errors after each edit.

- **Pin it for the team** in `.claude/settings.json`: `enabledPlugins["<plugin>@claude-plugins-official"] = true`, one per language the repos use. The official marketplace needs no `extraKnownMarketplaces` entry.
- **The binary is per machine.** The plugin only names it. Where `command -v` found none, give its install line; the plugin's README has the steps.
- **Keep what is there.** A plugin of that name already enabled stays as it is, from any marketplace, and is not pinned again.
- **Say each file extension gets one server.** A language server plugin under another name cannot be seen without reading the settings. So a user who already runs one for that language declines the pin.
- **Say it is optional.** Without it, or in a cloud session where plugin servers do not start, agents read the code at each lead as before.

| Language | Plugin | Binary |
| --- | --- | --- |
| TypeScript, JavaScript | `typescript-lsp` | `typescript-language-server`, with TypeScript 6 beside it (`npm install -g typescript-language-server typescript@6`) |
| Python | `pyright-lsp` | `pyright-langserver`, from the `pyright` package |
| Rust | `rust-analyzer-lsp` | `rust-analyzer`, a rustup component |
| Go | `gopls-lsp` | `gopls`, through `go install` |
| Java | `jdtls-lsp` | `jdtls` |
| Kotlin | `kotlin-lsp` | `kotlin-lsp` |
| C, C++ | `clangd-lsp` | `clangd` |
| C# | `csharp-lsp` | `csharp-ls`, a .NET tool |
| Ruby | `ruby-lsp` | `ruby-lsp`, a gem |
| PHP | `php-lsp` | `intelephense`, through npm |
| Swift | `swift-lsp` | `sourcekit-lsp`, with the Swift toolchain |

Claude Code starts each server on the project root. Two servers need more than their binary to see the code from there.

#### TypeScript: a TypeScript 6 beside the server

- typescript-language-server uses the TypeScript in the root's own `node_modules` when there is one. Otherwise it falls back to the TypeScript installed beside it.
- TypeScript 7 ships no `tsserver`, so a global `typescript` at its latest version leaves the server unable to start. Hence `typescript@6` in the install line.
- With it, a hub's repositories and a repository on TypeScript 7 resolve too: tsserver finds each file's `tsconfig.json` by walking up from the file.
- When the probe found TypeScript at another major version beside the server, give the install line again.

#### Rust: crates deeper than rust-analyzer looks

rust-analyzer finds a `Cargo.toml` only at the project root and one folder below. A hub's crates (`repositories/<repo>/…`) sit deeper, and there the official `rust-analyzer-lsp` answers syntax only. So setup writes a project plugin that names each crate in rust-analyzer's `linkedProjects`.

1. **Explore.** `node <plugin root>/tools/graph/graph.mjs lsp plugin --root <project>` lists the Cargo roots, and says whether rust-analyzer needs `linkedProjects`. It writes nothing.
2. **Propose** the plugin it prints, under `.claude/lsp/`, in place of pinning `rust-analyzer-lsp`. On a re-run, its file list is the diff: each file `added`, `changed` or `same`.
3. **Write** on the yes: the same command with `--write`. It keeps the plugin's names, its other servers and their options. It bumps the version on a change, so Claude Code loads the new copy.
4. **The install is the user's.** It writes the user's own settings (`--scope local`). Print the commands the script gives, for the user to run (in Claude Code, `!` before each). After a change, print its update commands too.

The plugin is not pinned in `.claude/settings.json`: a marketplace at a relative path there is not documented. Each teammate installs it once, with the steps in its README.

#### Check the servers

`node <plugin root>/tools/graph/graph.mjs lsp check --root <project>` starts each server the project would use, as Claude Code starts it. Then it asks where a few calls go: calls the index resolved into another file.

- It needs the index, and the binaries on `PATH`. It reads the official plugins' settings, so it runs before the user installs anything.
- The project plugin is the repository's to write, so the check never starts what its folder names. It starts the plugin's servers from the copy the user installed, as Claude Code does. Before the install, the plugin's line is `not installed`.
- Before that install, the official server for the same extensions is checked too. Its line is what a session gets until the plugin is installed: a `syntax only` there is fixed by the install, not by another change.
- A server whose `env` sets a variable that changes which program runs or makes it load more code (`PATH`, `NODE_OPTIONS`, `LD_PRELOAD`, `DYLD_*`, `PYTHONPATH` …) is never started: its line is `refused`.
- Run it in the background. A server loads the whole project before its first answer: 300 s at most by default (`--wait`).
- Report each server's line:

| Line | Say |
| --- | --- |
| `resolves` | The server sees the project from its root. |
| `answers across files` | It resolves, but not where the index does: name one such call to read. |
| `syntax only` | It does not see the project from the root. Name the language; propose no fix this section does not give. |
| `failed` | Its error. For TypeScript, usually no TypeScript 6 beside the server. |
| `not installed` | The binary's install line. For the project plugin: its install commands (step 4), then the check again. |
| `unchecked` | Its reason. A copy that is gone: the plugin's install commands (step 4) again. Servers only in its marketplace entry: the check does not start them; propose no change. |
| `refused` | The variable it names. Propose no change to the plugin: the user decides. |
| `no call` | Nothing to ask it about: unchecked. |

It checks the servers' settings, not that Claude Code loaded the plugin. That shows once a session restarted in the project calls `LSP`.

## 3 · Write

On approval:

1. Run the tracker writes the user named (the priority labels and the shared post's label below), one at a time, and report each result.
2. Then write the files.

The schedule follows its own steps below: its probe, its task or its crontab line, each on the user's yes to it.

How each file is written:

- Do not overwrite an existing `CLAUDE.md`, `AGENTS.md`, agent definition, `grimoire.config.json`, `.claude/settings.json` or memory file.
- The Markdown ones get an append, or a diff the user applies.
- `grimoire.config.json` is written by `config-merge.mjs --write`, with an `--approve` for each change the user accepted.
- `.claude/settings.json` is applied by the user, with the command from step 0.
- `.claude/lsp/`, the project plugin for deep crates, is written by `graph.mjs lsp plugin --write`. Installing it is the user's (*Code intelligence*).
- On a first run the current files are missing, so everything in them is added, and the same two routes apply.

Verify that:

- each agent file has valid frontmatter (`name`, `description`);
- every memory file starts with its header comment and stays within its cap;
- each language server resolves from the project root, once the first index exists: `graph.mjs lsp check`, in the background (*Check the servers*).

Finish:

- List what was created, and the two commands that come next: `/roast <idea>` to start the design pipeline, and `/grimoire:conduct` once a project has been sliced.
- When a `manager` block was written, add `/grimoire:manager` for the first briefing.
- When the project plugin was written or changed, print its install or update commands, for the user to run.
- When a crontab line was proposed, print it last, for the user to install.

## The manager section

`/grimoire:manager` reads the trackers through the sources bound here.

This section runs inside steps 1 to 3, through the same diff. On a re-run, the current `manager` block is the user's: what they set stays unless they approve a change, and a value is re-derived only when the project shows it is stale.

### Detect the trackers

Detect which trackers the project uses, from:

- the docs, `CLAUDE.md`, `AGENTS.md` and PR templates (ticket keys such as `ENG-123`, tracker links);
- `.mcp.json`, only through `config-merge.mjs` against `{}` (step 0), and the session's connectors (ToolSearch: "linear", "jira", "atlassian", "github");
- each repo's remote, read stripped as step 0 says (`git -C <path> remote get-url origin | sed -E 's#(https?://)[^/@]*@#\1#'`), and whether its GitHub Issues are in use (`gh issue list --repo <owner/repo> --limit 1`);
- the config's `toolHints.tracker` and `claim`.

A GitHub remote alone makes a `prs` source, not a tracker. GitHub Issues is a tracker source only when the project tracks its work there.

**Official tools only.** A source binds to the vendor's own tool or a claude.ai connector: Linear's MCP, Atlassian's MCP, GitHub's MCP or `gh`.

- Never a community MCP server or a third-party CLI, even one the project already configures. Name it, and say why it is left out.
- Grimoire ships no API client.

### Sources

`manager.sources[]` holds one source per tracker, then `prs` and `runs`.

```json
{ "id": "linear", "category": "tracker", "kind": "linear", "hint": "mcp__<server-id>__* (Linear, the claude.ai connector)", "readOnly": "guard", "scope": { "teams": ["ENG"] }, "verifiedAt": "2026-10-16T09:30:00Z" }
```

- `id` is unique: it becomes the WorkItems' `sourceId`. On a re-run, a detected source whose kind and scope match a current one takes that one's id, so a hand-renamed id is not proposed again as a second source.
- `category` is `tracker`, `prs` or `runs`.
- `kind` is `linear`, `jira` or `github` (`grimoire` for runs).
- `hint` uses the `toolHints` format: the route and what it reaches.
  - A connector's server id belongs to this account. A teammate's session finds its own through the scouts' fallback (another connector via ToolSearch, then a CLI).
  - Name a secret by its variable, never its value.
- `scope`: Linear `teams` (keys), Jira `projects` (keys), GitHub `repos` (`owner/repo`). Take it from the docs, the ticket keys and the remotes. Ask only when several teams or projects fit and nothing says which.

`readOnly` says what holds the source read-only **now**, through the route the hint names:

| `readOnly` | When |
| --- | --- |
| `endpoint` | The route already is the vendor's read-only endpoint (Linear `https://mcp.linear.app/mcp/readonly`, GitHub `https://api.githubcopilot.com/mcp/x/issues/readonly`). |
| `flag` | The route already is GitHub's local server started with `--read-only`. |
| `admin-group` | The account it connects as can only read, such as an Atlassian service account in a read-only group, or a read-only API key. |
| `permission-rule` | `gh` for issues, held by the rules below. |
| `guard` | A claude.ai connector, which has no read-only variant. Only the guard's MCP rule holds the scouts read-only. |

Record `endpoint` or `flag` only when the current route already uses it. Where a stronger route exists, propose it separately, as a change the user applies to their server entry (like the settings). The source keeps the value that holds today until the route has changed and been probed.

Two more sources:

- **`prs`**: one source for every GitHub remote in `repos[]` (`kind: github`, through `gh`, `scope.repos` with one `owner/repo` per remote). Its `readOnly` is `guard`: `gh pr create` and `gh pr edit` stay open for the loop, so what holds it is the scout's instructions, plus the guard when it reads through GitHub's MCP.
- **`runs`**: always `{ "id": "runs", "category": "runs", "kind": "grimoire" }`, the run journals under `telemetry.dir`.

### The rules for `gh`

They are proposed in `.claude/settings.json` (the user applies it, step 0). They bind every session in the project, not only the scouts: the main one, `to-issues` and the loop's claims included.

- **`permissions.deny`**: `Bash(gh issue close:*)`, `Bash(gh issue delete:*)`, `Bash(gh issue transfer:*)`, `Bash(gh pr merge:*)`, `Bash(gh pr close:*)`. Nothing in the pipeline runs these: an issue closes through its PR's `Closes #N`, merging stays a person's, and nothing closes a PR.
- **`permissions.ask`**: `Bash(gh issue create:*)`, `Bash(gh issue edit:*)`, `Bash(gh issue comment:*)`, `Bash(gh api -X:*)`, `Bash(gh api --method:*)`. `to-issues` creates and links issues, and claims assign and comment, so these prompt instead of refusing. With `claim.identity` set on a GitHub tracker, an unattended run cannot answer those prompts for its claims: say so, and let the user choose.

A rule matches how a command starts, so it is a backstop:

- `gh api <path> --method POST` and `gh api <path> -X POST` (the flag after the path) slip past the `-X` rules;
- `gh api … -f` posts without any flag.

The scout's instructions come first. `gh pr create`, `edit`, `comment` and `ready` stay open, because the loop ships through them.

### Repo labels

`manager.repoLabels` maps a tracker label → a `repos[].name`. When the tracker's labels name repos, the briefing routes an issue by its label before any judgment.

List the labels with their descriptions: Linear `list_issue_labels` for the team, Jira's labels or components, `gh label list --limit 200 --json name,description` (the default of 30 can hide a repo's priority labels).

- A label maps to a repo when its description names that repo's stack or role as step 1 found it, or its name is the repo's name and its description doesn't point elsewhere.
- The description wins over the name. A `frontend` label that reads "React Native mobile app" maps to the mobile repo, not the web app.
- A label the descriptions don't tie to one repo (no description, or two candidates) is left out, and the proposal lists it as unmapped. Never guess one.

Show the map for confirmation. A single-repo project needs none.

### Priority and defaults

**Priority** (`manager.priorityLabels`, for a GitHub tracker, which has no priority field). Propose the defaults on Linear's scale (1 urgent … 4 low): `{ "priority: urgent": 1, "priority: high": 2, "priority: medium": 3, "priority: low": 4, "P0": 1, "P1": 2, "P2": 3, "P3": 4, "critical": 1 }`.

Add the repo's own priority labels whose name states a level (`p1`, `prio/high`, `sev1`, `blocker`).

When a repo has none of them, every issue reads as unknown priority. So offer to create the four `priority:` labels:

```sh
gh label create "priority: urgent" --repo <owner/repo> --color B60205 --description "Manager briefing: priority 1"
```

High is `D93F0B`, medium `FBCA04`, low `0E8A16`.

This is a write to the tracker:

- List it in the one diff under "Tracker writes", as its own decision.
- A general yes to the diff does not take it. Run it only when the user's answer names the labels.
- Never create, rename or apply a label otherwise.

**Defaults:** `urgent: { "priorityAtMost": 2, "dueWithinDays": 2, "blocksAtLeast": 2, "stalledDays": 5 }` and `maxItemsPerSource: 200`. The schedule and the budget come with "The schedule" below: leave them out here. The shared post is the step below.

On a re-run, build `urgent`, `priorityLabels` and `maxItemsPerSource` from the current block, not from step 0's first-run proposal:

- `urgent` and `maxItemsPerSource` take a default only for a key the block lacks.
- `priorityLabels` takes the defaults only when the block has none. Otherwise it gains only the repo's new priority labels.

A value the user set then never shows as CHANGED back to a default.

### Shared post

`manager.share` is opt-in, and `null` by default. It is one rolling post the team reads, which every briefing replaces (the manager skill's "Share the briefing"). The local briefing stays per person.

- Ask whether the user wants one.
- Without a yes it stays `null`, and `null` is a full answer.
- Offer only the destinations the project already has, each reached through the vendor's official tool:

| Destination | Offer it when | `target` | `hint` |
| --- | --- | --- | --- |
| **A Linear document** (`"kind": "linear-document"`) | a tracker source is Linear | the project, or the team key, the document lives in | the Linear connector's route, as for the source |
| **A GitHub issue** (`"kind": "github-issue"`) | `gh` is authenticated | one `owner/repo` from the sources' scope | `gh CLI, authenticated` |
| **A Slack canvas** (`"kind": "slack-canvas"`) | only when the session has the Slack connector with its canvas tools (ToolSearch "slack canvas"; canvases are not on Slack's free plan) | the canvas's id (`F…`) when the team has one already, else the channel it is for | the connector's route |

For example:

```json
"share": { "kind": "linear-document", "target": "ENG", "hint": "mcp__<server-id>__* (Linear, the claude.ai connector)" }
```

For a GitHub issue:

- The post is labelled `grimoire-briefing`. So offer `gh label create grimoire-briefing --repo <owner/repo> --color 5319E7 --description "Manager briefing: the shared post"` as a tracker write, listed under "Tracker writes" and run only on an answer that names it, like the priority labels.
- Say that GitHub links back from every issue and PR the post lists (its cross-references), so each one's timeline shows the briefing mentioned it.
- Say too that a scheduled run can't answer the `permissions.ask` prompts for `gh issue create` and `gh issue edit` (the rules for `gh` above). So an unattended share to GitHub fails and is recorded "Share: failed". With a schedule, recommend the Linear document or the Slack canvas.

For a Slack canvas:

- A canvas is replaced in place each run, with no message in the channel.
- The first share creates it and shows its id and link. On the re-run that follows, propose that id as `target` (a CHANGED `manager.share`), and leave sharing or pinning it in the channel to the user.

When you ask:

- Say that the post holds ticket titles, names and links for everyone who can read the target.
- Say too what it lists: Decide, Do and Hand to AI in full; Waiting on others and Not now by key. It is cut from the end with "… N more" to 20,000 characters for a Linear document or a Slack canvas (each run retypes it into one connector call), and to 65,536 for a GitHub issue.

It goes through the re-run diff like every key:

- `manager.share` shows as ADDED when the block lacks it, or CHANGED (from `null`, or from another destination).
- It is written only with `--approve 'manager.share'`.
- On a re-run, propose the current value as it is, `null` included, unless the user asks to change it.

### Hub remotes

`repos[].remote` is optional. In a hub whose repos are nested clones, record each repo's remote, read stripped as step 0 says (`git -C <path> remote get-url origin | sed -E 's#(https?://)[^/@]*@#\1#'`), so a token never enters the context.

The fix for a missing clone can then name its URL. The loop ignores the key.

### Probe before proposing

Read each source once through its own route, read calls only:

- Linear: `list_issues` for the team, limit 1.
- Jira: one issue by JQL in the project.
- GitHub: `gh issue list --repo <owner/repo> --limit 1 --json number`, and for `prs`, `gh pr list` the same way, for each repo in scope.
- `runs`: `node <plugin root>/scripts/render-logs.mjs summary --dir <telemetry.dir> --json`.
- The shared post's target, never a write: Linear, `list_documents` in the project (or team), limit 1; GitHub, `gh issue list --repo <target> --limit 1 --json number`; Slack, the canvas read by its id, or the channel by name through the connector's channel search. One that fails is not written, like a source.

A source that **passes** gets `verifiedAt`, the probe's time in ISO 8601 UTC, when it is added or its `kind`, `hint` or `scope` changes.

- One that passes again unchanged keeps its current `verifiedAt`, so a re-run that changes nothing stays current.
- When the user corrects a source's scope or hint during the proposal, probe it again before it gets a `verifiedAt`.

A source that **fails** is shown in the diff with the error in one line and its fix (authorize the connector in claude.ai's settings, `gh auth login`, `gh auth refresh -s repo`, the right team key).

It is not written: a new one is left out, and an existing one stays as it is, unless the user says to write it anyway. Then it is written without a new `verifiedAt`.

## The design source, the look and past conversations

Three questions on how grimoire reads the design and shows its videos. Each runs inside steps 1 to 3, through the same diff.

On a re-run, a value the config already holds is the user's. Its question is not asked again, unless the user asks to change it.

### The design source

The design source is where agents read the design. It is offered like a tracker: detected, then proposed in the one diff.

Detect it from:

- **Sigma**, the board built from the code:
  - a `sigma` block in `grimoire.config.json`;
  - else the apps Sigma could capture: `node <plugin root>/tools/sigma/sigma.mjs discover --hub <hub>` gives each app's kind and writes nothing.
- **Figma**:
  - the session's connectors and MCP servers (ToolSearch: "figma");
  - `.mcp.json`, only through `config-merge.mjs` against `{}` (step 0);
  - Figma links in the docs and the PR templates;
  - the config's `toolHints.design`.

Propose one, or both when the project uses both:

| Source | Offer it when | What it records |
| --- | --- | --- |
| **Sigma** | an app's kind is web or React Native (`none`, a native Swift app, cannot be captured) | `toolHints.design`: `sigma: the board built from the code (sigma_find, sigma_resolve, sigma_states)` |
| **Figma** | the session has Figma's official MCP server or its claude.ai connector | `toolHints.design`: the route, `mcp__<server-id>__* (Figma)` |

- **Official tools only.** Figma's own MCP server or its connector, never a community server.
- **When both fit**, propose Sigma, and say Figma stays a choice.
- **Sigma not set up yet.** Its own setup follows this one, on the user's yes: the sigma skill's questions, then `--answers`. This setup never writes the `sigma` block itself.
- **Neither**: leave `toolHints.design` out, and say the design-scout then has no source to read.

### The look

Ask it only once Sigma has built a board: an app of the `sigma` block has `<capture>/site/data/catalog.json`.

- Without a board, leave `videos.look` out: grimoire's look is the default. Say the question comes back on the first re-run after `sigma build`.
- With one, ask one question: what the videos wear.
  - this app's look;
  - another app's of the hub, each named as the `sigma` block names it, and offered only when it has a board;
  - or grimoire's own, the default.
- The answer is `videos.look`: `"grimoire"` or the app's name.
- Say what an app's look means. The videos take its colours and its faces from its design system. Where the design system lacks one, grimoire's fills it, and each render's report names it.

`videos.personas` is not asked. The five default voices hold until the user edits the key (`workflows/README.md`).

### Past conversations

Ask once whether the prototype skill may read this project's past conversations. The default is off.

- Say what it reads: only this project's own Claude Code sessions under `~/.claude/projects/`. A folder's name encodes a path: `/Users/me/shop` is `-Users-me-shop`. Two kinds of folder count, matched exactly:
  - the folder named the project's encoded path, and nothing longer;
  - its worktrees' folders: the encoded path, then `--claude-worktrees-`, then the worktree's name.
- A folder that only starts with the encoded path is another project's, such as `-Users-me-shop-admin`. It is never read.
- Say how: a read-only scout reads them on this machine, and each answer it takes from them cites the session and its date.
- The answer is `prototype.conversations`: `true` on a yes, `false` on anything else.

## The schedule

A briefing on this machine at a fixed time, under the user's own Claude login.

**No API key, ever.**

- Never `--bare`: it reads no login, so it needs `ANTHROPIC_API_KEY`.
- No key in a command or a crontab.
- Every `claude -p` setup proposes runs without one: `env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN` in the crontab line, `env -i` for its probe. With a key inherited from the shell or cron, `claude -p` would use it instead of the login, billing the API and leaving the claude.ai connectors unloaded.

**A desktop task never goes through the CLI.** Its probe and its runs are the app's own sessions, on the app's login. So setup runs no `claude -p` for it, and never asks for a CLI login (`claude auth login`).

**The schedule is opt-in.** Offer it once the sources are bound, as its own item in the one diff. It takes two yeses, asked one at a time:

- one to apply its permission rules and run the probe (steps 4 and 5);
- then one to schedule it (step 6).

A yes to the rest of the diff takes neither, and nothing runs on its own before the second: a desktop task's probe is a task with no schedule, run once.

On a re-run, the current `manager.schedule` is the user's. Propose a change only when they ask for one, or the probe shows it no longer works.

1. **When, and the budget.**
   - The time is the user's: propose weekdays at 08:30, `30 8 * * 1-5` in the machine's local time.
   - For a crontab line, propose a budget per run (`manager.budgetUsd`, for example `1`, in USD), and say it is the user's call. `null` is no cap.
   - It becomes `--max-budget-usd`, a cap on the run's estimated spend. On a subscription it bounds usage; it is not a bill.
   - A desktop task takes no budget, so its `budgetUsd` stays `null`.
2. **A desktop task first.** Look with ToolSearch for the host's scheduled-tasks tool (the Claude desktop app has `create_scheduled_task`, `update_scheduled_task` and `list_scheduled_tasks`). When it is there, propose a task:
   - `taskId` `grimoire-manager-<project folder name>`, `cronExpression` the time above, and the `prompt` `/grimoire:manager scheduled "<absolute project path>"`.
     - Each run starts fresh and the tool takes no folder, so the prompt names the project.
     - `scheduled` makes the run headless (the manager skill's "Headless runs"): it asks nothing, starts no conversation, and writes the launch prompts into the briefing.
   - Say that it runs while the app is open, and that a run missed while the app was closed runs at the next launch. Say that runs start a few minutes late (the session headline allows 15 minutes before "stale"), and that the task takes no budget.
   - The app starts each run in the project's main checkout, also for a task created from a session in a linked worktree. The rules of step 4 bind those runs once they are in that checkout's `.claude/settings.json`. So when setup's changes ship in a pull request, the schedule depends on its merge: say so.
   - The create result says whether the task kept this session's permission mode. When it did not, its runs start in the app's default mode, and pause on a call no allow rule covers until someone at the app answers. An approval given in a run is kept on the task for the next ones. Say which, and that the mode can be changed by editing the task in the app.
   - On a re-run whose schedule has a `taskId`, call `list_scheduled_tasks` first, and change that task with `update_scheduled_task`, never a second one.
3. **Otherwise, a crontab line**, for the user to add with `crontab -e`. Setup never edits the crontab.

   ```sh
   PATH=<the directories of node and gh, from command -v>:/usr/bin:/bin
   30 8 * * 1-5 cd "<absolute project path>" && mkdir -p .grimoire/manager && env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN <absolute path of claude> -p '/grimoire:manager scheduled "<absolute project path>"' --permission-prompts none --max-budget-usd <budgetUsd> >> .grimoire/manager/cron.log 2>&1
   ```

   - Leave out `--max-budget-usd` when `budgetUsd` is null.
   - The prompt carries `scheduled`, the desktop task's marker, so the run is headless whatever tools it has.
   - cron's PATH is minimal. `claude` is named by its absolute path (`command -v claude`), and the `PATH=` line lets the briefing find `node` and `gh`.
   - In a crontab a `%` ends the command: a path that holds one is written `\%`.
   - `env -u` drops a key cron inherited (above), and the crontab sets none.
   - `mkdir -p` makes the log's folder on the first run, before any briefing has.
   - Cron runs outside the desktop login session. So a login that fails there (the macOS keychain) shows only in `cron.log`, never in the probe: say to check it after the first run.
4. **What a headless run may do.** `--permission-prompts none` refuses every call that would prompt, and a desktop task's run waits on one until someone at the app answers. So propose these `permissions.allow` rules in `.claude/settings.json`'s diff, which the user applies (step 0):
   - **Each source's read tools**, by name as ToolSearch shows them (`mcp__<server>__list_issues`, `mcp__<server>__get_issue`, …). Never the server-wide `mcp__<server>`, which allows its writes too. For `gh`: `Bash(gh issue list:*)`, `Bash(gh issue view:*)`, `Bash(gh pr list:*)` and `Bash(gh pr view:*)`, and the same behind `requireHook.raw` when it is set (`Bash(rtk proxy gh pr list:*)`).
   - **The briefing itself**: `Read(/<plugin root>/**)` for the WorkItem schema (the plugin root starts with `/`, so the rule starts with `//`, an absolute path), `Bash(node "<plugin root>/scripts/manager.mjs" *)`, and `Edit(/.grimoire/manager/input/**)`, where a headless run writes its WorkItems.
   - **The post's write**, with `manager.share` set: its connector's update and create tools, or `gh issue edit` and `gh issue create`, which are otherwise `ask`. It needs a rule too. It is its own decision, since it lets an unattended run write. Without it, every scheduled briefing records the share as failed.

   These rules name the plugin root, which is pinned to the plugin's version. Say to re-run `/grimoire:setup` after `/plugin update`: its probe shows the old path refused, and its diff proposes the new one.
5. **Probe: the first yes.** Once the rules are applied, probe through the route the schedule will take. Do it only on the user's yes to it: it is a model run on their usage.

   The probe asks for:
   - the reads of "Probe before proposing", one per tracker and `prs` source, and nothing else;
   - then `node "<plugin root>/scripts/manager.mjs" headline --root "<project>"`;
   - and a one-line write to `.grimoire/manager/input/probe.txt`;
   - and for one reply line each: `<id>: ok`, or `<id>: failed: <the error in a few words>`.

   The `runs` source has no read of its own here. A scheduled briefing never calls `render-logs.mjs`, since `manager.mjs brief` reads the journals itself, so its line is the `manager.mjs` call's.

   The prompt names the project by its absolute path, and says the run is unattended.

   - **Desktop task: through the app.**
     1. Create the task with the `taskId` of step 2, the probe as its `prompt`, and no `cronExpression`. It is manual only, and never runs by itself.
     2. Run it once (`run_scheduled_task`).
     3. Follow it with `list_task_runs` until it is no longer `running` (a minute or so).
     4. Read its reply lines, in the run's session (`list_events`) or in the file it wrote.

     It runs where the scheduled briefings will, with their login, connectors, folder and permission mode. So what it meets is what they will meet.

     On a re-run whose task already has a schedule, the probe is one run of that task (`run_scheduled_task`, a full briefing), on the same yes.

     Never probe a desktop task with `claude -p`. It says nothing about the task. And launched from a desktop session, it fails before any read: it inherits that session's `ANTHROPIC_BASE_URL` and `CLAUDE_CODE_*` variables (`401 OAuth access token is invalid`), and with them cleared, it needs a CLI login of its own.
   - **Cron: through `claude -p`, the way cron will run it.** From the project root, in cron's bare environment, under the user's login:

     ```sh
     env -i HOME="$HOME" USER="$USER" PATH="<the value of step 3's PATH= line>" <absolute path of claude> -p "<the probe>" --permission-prompts none
     ```

     `env -i` leaves out an API key, and a desktop session's variables when setup runs in the app.

     A 401 here is the CLI's own login, missing or stale. `claude auth login`, in a terminal, is the user's to run, never setup's. Where the host has scheduled tasks, a desktop task needs no CLI login at all: say so.
   - **Every line ok**: the schedule gets `verifiedAt`, the probe's end in ISO 8601 UTC.
   - **A line that failed** is flagged in the diff with its fix:
     - A refused call needs the allow rule for it.
     - A desktop run that waited on a prompt names its call. The fix is that call's allow rule, or the user's approval in the run, which the task keeps.
     - A connector that loads only in an interactive session can't be read on this schedule. The source would show as not checked in every scheduled briefing.
     - An auth error gets its fix as in "Probe before proposing".

     The schedule is then written only if the user says so, without `verifiedAt`.
6. **Schedule it: the second yes.** Ask for it after the probe has run, and act only on it.
   - **Desktop task**:
     - Give the probe's task the `prompt` and `cronExpression` of step 2 with `update_scheduled_task` (the approvals given in its run stay on it). Or create it with `create_scheduled_task` when there was no probe.
     - Then record `manager.schedule = { "kind": "desktop-task", "when": "30 8 * * 1-5", "taskId": "<its id>", "verifiedAt": "…" }`.
     - An update or create that fails records nothing.
     - Offer one run now (`run_scheduled_task`) to check it, run only on a yes.
   - **Cron**: record `manager.schedule = { "kind": "cron", "when": "30 8 * * 1-5", "verifiedAt": "…" }`, then print the two lines for the user to install.
