![Grimoire — Orchestrate agents. Build. Learn.](docs/assets/grimoire-banner.png)

# 🔮 grimoire

*A spellbook for coding agents: portable skills, a roster, a memory, and a build loop that learns.*

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-8A2BE2)](#-setup)
[![Agent Skills](https://img.shields.io/badge/Agent%20Skills-31-success)](#-what-is-in-the-box)
[![Stack-agnostic](https://img.shields.io/badge/stack-agnostic-lightgrey)](#)

Open-source [Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview), plus the pieces around them that make an agent workflow repeatable:

- an agent roster (`AGENTS.md`);
- curated memory (`memory/`);
- an unattended build loop (`workflows/`) that ends every run by crystallizing what it learned back into the skills;
- a [dark factory](#-the-dark-factory-decide-on-two-videos) (`/grimoire:factory`): it pitches two prototypes in a video, builds the one you pick, and shows you the result in a second video.

Stack-agnostic, tracker-agnostic (Jira, Linear, GitHub Issues, or other).

**🗺️ [See the map](https://laurentlouk.github.io/grimoire/)**: the pipeline, the roster, how the harness learns and the code graph's tools on one page, each skill and agent a click away from when to use it.

## 🚀 Setup

### 🧩 With Claude Code, as a plugin (recommended)

```text
/plugin marketplace add laurentlouk/grimoire
/plugin install grimoire@grimoire
```

Then, in the project, run:

```text
/grimoire:setup
```

It explores the repositories and proposes, in one screen:

- a team agent per repo, with the gate it must never run;
- the memory stores, seeded only with facts found in your docs;
- the roster (`AGENTS.md`);
- the loop's `repos` configuration;
- the trackers the team's briefing reads, through read-only official tools;
- the design source (Sigma or Figma), and the look the videos wear;
- a language server plugin per language, checked from the project root;
- the lines to add to `CLAUDE.md`.

Nothing is written until you say yes, and nothing existing is overwritten. A session-start hint points at it while the project has no roster.

Prefer to do it by hand? Copy `memory/`, `AGENTS.md`, `templates/team-agent.md` (one per repo into `.claude/agents/`) and optionally `workflows/`. Then add `@memory/harness.md` and a pointer to `AGENTS.md` in your `CLAUDE.md`.

### 👥 Pin it for the whole team

Add to the project's `.claude/settings.json` so everyone who trusts the folder gets the plugin, no prompts:

```json
{
  "extraKnownMarketplaces": { "grimoire": { "source": { "source": "github", "repo": "laurentlouk/grimoire" } } },
  "enabledPlugins": { "grimoire@grimoire": true }
}
```

`/grimoire:setup` writes this for you. It also writes `grimoire.config.json` (repos, gates, rtk guard), which `/orchestrate` reads.

**Updating** is one command: `/plugin update grimoire@grimoire`. Marketplace plugins also refresh in the background. Nothing is copied into the project except your own agents, memory and config, so an update reaches every project at once.

### 📜 With Claude Code, skills only

```sh
npx skills add laurentlouk/grimoire      # every skill → .claude/skills/
```

### 🧭 Without Claude Code

- **Skills** are plain `SKILL.md` files and work in any agent that reads them. `npx skills add laurentlouk/grimoire` installs them for several.
- **`AGENTS.md` and `memory/`** are Markdown any agent can be pointed at. Import `memory/harness.md` from whatever instruction file your agent reads.
- **The build loop** in `workflows/` is a Claude Code Workflow script and runs only there. Without it, you walk the pipeline one skill at a time, which is how it is meant to be used interactively anyway.

## ⚡ Use

**🪄 First run**: `/grimoire:setup`.

**🔁 The pipeline**, one skill recommending the next:

```
roast → to-plan → to-issues → build ⇄ verify + review → land → crystallize → ship
```

```text
/roast <idea>        # stress-test the design; answers itself from docs + code first, asks you only real decisions
/to-plan             # synthesize the approved spec into a plan of vertical slices
/to-issues           # one tracker issue per slice, with blocked-by links
/launch-agent …      # dispatch a team agent or scout from AGENTS.md, memory pasted in
/tdd                 # the discipline for writing the code
/debug               # a bug whose cause is not clear: reproduce, find the root cause, pin it with a test, fix
/verify              # prove a branch on the real app before review: what it reaches, its features run, its numbers measured
/land                # take a reviewed PR to its merge: CI, conflicts, every thread answered; a person merges
/crystallize         # after the PR: patch/create skills, add memory facts, sync docs, one reviewable PR
/grimoire:conduct <project>   # or build the whole project in conversations: one leads, each piece gets its own
/grimoire:port <change>       # a change the tests can judge alone (another language, another library), launched on the fly
/grimoire:parallel <work>     # several things at once: what can run side by side, and turns for heavy work
/grimoire:tidy                # remove the worktrees, branches and builds of work that landed; say what stays, and why
/orchestrate {specPath, planPath, project, repos}   # or the whole build half in one closed run nobody steers
/grimoire:factory <intent>    # the dark factory: A and B pitched in a video, you pick, it builds, a second video shows the result
/grimoire:prototype <intent>  # two throwaway prototypes, A and B, from a self-roast that asks nothing
/grimoire:logs       # what the loop decided, and why: a local HTML report of every run
/grimoire:graph      # the code graph as a local HTML page: architecture, system map, file map, neighbourhoods, hotspots, docs
/grimoire:architecture  # an architecture diagram the code backs: drafted from the graph, refined from the code, checked
/grimoire:data-model    # the data model map refined: lineage across stores, stores no extractor reads, every claim checked
/grimoire:user-flows    # the product from the user's side: what they see, what moves them, the rules they must never break, checked
/grimoire:sigma       # the design board built from the code: set up, capture, the board, copy for Claude, gate a UI PR
/grimoire:manager    # the briefing: what is urgent, what to decide, what to hand to AI, ranked from the tracker
/grimoire:explore    # after a release: use the app like a user from its feature map, file each bug it reproduces
/grimoire:unslop     # code that reads badly: comments that restate it, AI slop, drift from the declared architecture; behaviour unchanged
/grimoire:help       # not sure what comes next: reads where the project stands and names one skill
/grimoire:writing    # the house style for skills, agents, briefs and READMEs; the drift check holds its 60-word limit
```

**Building a whole project.** `/grimoire:conduct` is the default, unattended or not. `orchestrate` runs only when you name it. `conduct` leads the project from the conversation you are in. Each piece of work gets a conversation of its own, with its own worktree. It builds, has its work reviewed, and reports back.

```mermaid
flowchart LR
  you([You]) <--> lead["Conductor<br/>this conversation"]
  lead <--> plan[("The plan, in a file")]
  lead -- brief --> a["Conversation A"] & b["Conversation B"] & c["Conversation C"]
  a & b & c -- "small, reviewed PRs" --> branch[["Project branch"]]
  a & b & c -- report --> lead
  lead -. "checks each PR, merges it" .-> branch
  you -. "you can write in any of them" .-> a
  branch -- "one final PR, the full gate" --> main[["main"]]
```

- You can open any conversation, write in it, and change the plan on the way. What you say there reaches the conductor, and the pieces that follow.
- You choose how often it asks: `step` (each task, each merge), `checkpoint` (the plan, then each slice; the default) or `factory` (never, unless only you can decide).
- Each conversation opens its own pull requests, small ones: one per issue, and several for a big issue. What waits for that issue waits for the last one.
- The plan lives in a file, so a new conversation picks up where the last one stopped.
- It checks the machine before it starts (commit signing, push, your own checks), and says what the plan changes and how long it should take.
- In `factory` mode, a task that fails three times is planned another way once, before it comes to you.
- Where no conversation can be started, a background agent takes the piece instead.

**One machine for all of them.** The conductor shares it out, so that as many conversations as possible work at once:

```mermaid
flowchart LR
  a["Conversation A<br/>build"] & b["Conversation B<br/>end-to-end tests"] & c["Conversation C<br/>simulator"] --> room{"Room for it?<br/>processor, memory, disk<br/>and what it uses is free"}
  room -- yes --> run["Runs beside the others"]
  room -- "not yet" --> wait["Waits, and says for whom"] --> room
  lead["Conductor"] -- "more or fewer at once,<br/>who goes first" --> room
  a <-. "we share the same tests" .-> b
```

- **Heavy commands start when they fit** (`conduct.mjs heavy`), from what they used the last time. Two that use the same thing, such as one repository's end-to-end tests, never overlap.
- **A simulator, a port or a test account has one holder** (`conduct.mjs take`), and it is given back by itself when someone forgets.
- **Conversations know who works beside them,** and write to each other before they change what they share.
- **`conduct.mjs machine`** shows who runs what, who waits for whom, and what would make room.

| The work | Use |
| --- | --- |
| one issue, a few, a feature, a whole project, the factory's build | `conduct`: it sizes itself to the work |
| the same behaviour in another language, library or API | `port` |
| a tracker project as one closed run nobody steers | `orchestrate` |

**Models.** Code runs on the newest Opus, at `high` effort or above. Plain work with no code runs on Sonnet. Haiku and `low` effort are never used by the roster, `conduct` or `port` (`AGENTS.md`, "Models and effort"). `orchestrate`'s loop still picks a tier per task, Haiku and Sonnet included.

**Running the loop.** `/orchestrate` needs a fourth input besides the three design artifacts: `repos`, the list of repositories with their owning agent, tags (for review-lens selection) and gate command.

- It previews first, with a wall-clock estimate. A strict blocked-by chain runs one task at a time.
- Once it runs, every landed task is pushed to one draft PR per repo.
- A halted or killed run picks up where it stopped when you invoke `/orchestrate` on the same project again.
- Leave the session alone while it runs. A message sent to it reaches the prompts of the agents the run dispatches, so give instructions after the run, or stop it first.

`workflows/README.md` has the full reference.

**🧠 How the harness learns.**

- `roast` treats the code as the source of truth, and fixes documentation that drifted from it.
- `crystallize` runs after a PR and reads its review threads. It turns what they taught into skill patches, memory facts and doc fixes, in a PR a human reviews and merges.
- The loop does this automatically at the end of every run. It reads the previous runs' ledgers at the start of the next one.
- Memory is small, capped and declarative on purpose (`memory/README.md`). Procedures belong in skills.

**🔍 Explore before asking; don't guess: built in.** If a fact is discoverable in the docs, the code, schemas, contracts, config or git history, an agent finds it before asking. It never states a discoverable fact as a guess. Only decisions the owner holds come back as questions: product/UX calls, cost or vendor trade-offs, priorities, context outside the codebase. An inconclusive search says what was checked and what is still unknown.

There is nothing to paste into `CLAUDE.md`. The rule is carried by the skills that ask (`roast`, `to-plan`, `to-issues`, `implement`, `launch-agent`, `setup`), the team-agent template, every scout and the reviewer, and the loop's briefs and dispatch header. So no project can miss it.

## 🏭 The dark factory: decide on two videos

You give an intent. The factory takes it to a built feature, and you decide twice, each time on a video. Everything in between runs without a question.

```text
/grimoire:factory <intent>
```

1. **Two prototypes, A and B.** The `prototype` skill answers its own design questions. Each answer names its source, or is marked as a recommendation. A and B differ only where it was least sure. It builds both on local branches, each under a time and token cap.
2. **Video in pitches them.** Its chapters: the summary, the ask, what A and B share, A, B, side by side, the one-way doors, the bill, and your call. With Sigma set up, it shows the screens each prototype reaches, still and in motion. The bill estimates each variant from this machine's past runs.
3. **You pick: A, B or neither.** A hook records your answer. Another refuses any build on a variant you did not pick, and no setting turns either off. Neither starts a new round, with your notes as its sources.
4. **It builds the pick, unattended.** It runs `to-plan` and `to-issues`, then `conduct` in `factory` mode: each issue in a conversation of its own, test-first, gated by the review panel. You can open any of them, and it waits for none of your answers unless only you can decide.
5. **It goes on until everything is done.** After each batch, a script checks every issue, every line of the spec and every designed screen, compared pixel by pixel with the built one. What is missing, edge cases included, becomes the next batch. No final pull request opens before that check says yes. Only what a person must test stays open, in an issue of its own that blocks nothing.
6. **Video out shows what you got.** Its chapters include what you got, the app running, what changed on screen (before and after), the changes to the plan, what was added that the design did not ask for, what was hard, the quality, and the bill.
7. **You leave notes on the review page.** It plays each video by chapter, with that chapter's cards under it. A cosmetic or functional note becomes an issue, on your yes. An architectural one goes back to `roast`, then to a new video in.

How the videos are made (`tools/reel`):

- **From the files, by scripts.** A script turns the prototype or the run into facts and a storyboard, never a model. A narrator agent writes only the words. A check refuses its storyboard if anything else changed. When it fails twice, the words come from the files, so there is always a video.
- **Rendered on your machine.** Chrome draws each chapter as a stage the camera moves across, with no network. FFmpeg places the recorded clips and writes the MP4. The voices are Kitten's (grimoire-voice's natural voice), on your machine too.
- **In your product's look.** Once Sigma has built a board, the videos can take an app's colours and fonts from its design system (`videos.look`). Where it lacks one, grimoire's fills the gap, and the render's report names it.
- **The same every time.** The tools' versions are pinned. When Chrome, FFmpeg, Node or Kitten changes, a reference reel renders again, and its frames are compared with the stored ones before any video renders.

## 🕸️ The code graph: research fast, then read the code

The plugin ships a code graph (`tools/graph`). It parses every repository of the project with tree-sitter into a local SQLite graph of definitions and their relations: `CALLS`, `IMPORTS`, `EXTENDS` / `IMPLEMENTS`, `REFERENCES` for a function passed as a value, tests, and git co-change. It covers TypeScript/JavaScript, Python, Rust, Go, Java, Kotlin, C, C++, C#, Ruby, PHP and Swift.

Scouts and the design skills reach it as MCP tools (`graph_overview`, `graph_search`, `graph_callers`, `graph_impact`, `graph_diff`, `graph_routes`, `graph_path`, `graph_hierarchy`, `graph_file`, `graph_sql`, …). They answer *where is it* and *what relates to what* in one call instead of a dozen greps: who calls this, what a change reaches and which tests cover it, how a request gets to a write.

- **`graph_impact`**: where the edges go blind, it adds what a grep would find, sorted. That means calls through an interface, overrides, call sites it could not link, and every other mention of the name (a callback, a string key, config), classified and never quoted.
- **`graph_diff`** does it for a whole change: what the working tree removed, moved or re-signed and who still names it, the tests to run, the files that usually change with these and are missing, and a risk line.

It is a map for research, never the source of truth. Every answer is a `path:line` lead with the confidence of its edge, and what the code does or whether it is right is always read in the code. The reviewer does not get it at all.

- **Incremental.** Only changed files re-parse, and queries refresh themselves. There is no service to run, and its parser runtime installs itself on first index.
- **Indexing is always the deterministic script, never a model.** The plugin's `SubagentStop` hook re-runs it after every implementer and integrate step.
- **One index per worktree.** Each worktree gets its own index, started from the index of the branch it is based on (see [Worktrees](#-worktrees-one-config-one-graph-per-branch)).

`/grimoire:graph` renders all of it as one local page:

- a system map of modules that opens onto the file map;
- every file and symbol as a neighbourhood (what uses it, what it uses);
- hotspots by size and churn.

Test code and ambiguous links are hidden until asked for, and unique-name matches are drawn dashed. `/grimoire:setup` proposes it; the reference is [`tools/graph/README.md`](tools/graph/README.md).

### A language server settles what the graph guesses

The graph matches names: it has no type checker. When two classes both define `save()`, it can only guess which one `order.save()` calls. A language server knows, because it reads the types as the compiler does. A Claude Code code intelligence plugin runs one per language, and agents reach it through the `LSP` tool.

- **Who holds it.** Every agent that holds the graph: the scouts, the planner, the specialists and the team agents. The reviewer holds neither, since its verdict rests on the diff and the code alone. The drift check enforces both.
- **What for.** The graph's weakest leads: a name guess, and a possible caller it could not link. `goToDefinition`, `findReferences` and `goToImplementation` answer them as the type checker sees the code.
- **After each edit.** Implementers read the server's errors, and fix or rule out each one before they report done.
- **Optional.** Without a plugin, or in a cloud session, agents read the code at each lead as before.

`/grimoire:setup` proposes the official plugin for each language the repositories use. Some servers cannot see the code from the project root: rust-analyzer misses the crates of a hub that holds several repositories. For those, `graph.mjs lsp plugin` writes a plugin of the project's own. `graph.mjs lsp check` then starts each server as Claude Code would, and checks that it resolves calls from the root.

The check never starts what the repository's own `.claude/lsp` folder names, except from the copy you installed. The official servers it reads from this machine's copy of the official marketplace. It refuses a server whose `env` changes which program runs (`PATH`, a preload, a compiler wrapper). The reference is [`tools/graph/README.md`](tools/graph/README.md#the-language-servers-beside-it-lsp-plugin-lsp-check).

### Architecture diagrams, backed by the code

Grimoire's own format, with no dependency on an outside tool. A diagram is typed JSON (components with a type, boundaries, labelled connections, cards), drawn as an interactive page. Unlike a free-hand diagram, it is checked by the code graph.

`/grimoire:architecture` does three things:

1. **Drafts** one from the graph: modules as components, the services their imports name, file links as lines.
2. **Has the agent refine it** by reading the code.
3. **Checks it.** Every component's paths must match indexed files, and its `path:line` sources must exist. Each line between code components is counted against the index. Code links no line draws are reported.

The page's **Architecture** tab draws every diagram in `docs/architecture/` (plus one drafted fresh on each render), with a passport per component, upstream and downstream reach, and route tracing.

To move around, scroll to zoom around the pointer (a trackpad pinch too), and drag or use the scrollbars to pan. Or use the controls in the diagram's corner: Fit, −, the size, +, and ⛶ for full size (the diagram fills the window; Esc leaves). The system map and the file map have the same controls.

### The product from the user's side

An architecture diagram shows the parts of the system. A user flows map (`docs/architecture/<name>.flows.json`, grimoire's own format) shows what a person goes through:

- the states they see ("Summary shown (exit 0)", "Signed out");
- the steps that move them, each tied to its screen, feature or code;
- the rules the team agrees to ("a stack trace is never shown").

`/grimoire:user-flows` writes one (`graph.mjs flows draft` drafts it from the screens the graph finds). `graph.mjs flows check` checks it against the code: every screen in a state, every navigation the code shows drawn. It also checks each rule. A broken one comes with the shortest path of steps that breaks it, which is then replayed on the app.

The page's **User flows** tab draws it, and the runtime verifier walks the paths a change touches.

### Three pages of their own: discovery, before, after

Each is one self-contained `.html`, apart from the code graph:

- **Discovery** (`graph.mjs render --view discovery` → `discovery.html`): what exists today, the schemas and data models, the architecture diagrams and the user flows, with nothing drawn over them.
- **Before it runs** (`before.html`): written by `scripts/change-review.mjs` for every orchestrate run and every implemented issue, before anything is built. It shows:
  - each batch of the plan, with its tasks and what it changes in the data model, the architecture and the user flows;
  - what is there now, beside what is planned;
  - the plan drawn over each model;
  - any user flows rule the plan would break, with its path.
- **Built and drifted** (`recap.html`): written when the run ends. It shows what was built as planned, and what drifted: a planned change not built or built another way, a change nobody planned, a broken rule, a task that did not land. Each kind is explained with what to do, and the same models are drawn with the result over them.

The `grimoire-live` mod pops the before and after reviews up in a pane, with a button to acknowledge each change and one to open the page. Its diagrams fill the pane, zoom in and pan, and each opens the page on the tab that draws its whole model (`change-review.mjs open --tab data|architecture|flows`).

### The data model, mapped and refined

The index also reads every datastore's model from what declares it, never from a database: SQL migrations, schema snapshots and code-declared schemas, key-value table declarations, the item shapes code converts and the calls that reach them. The page's **Data** tab draws it: an ERD per SQL store, a key card per key-value table, and conflicts where two declarations disagree.

What no file declares, `/grimoire:data-model` writes in a checked refine file beside the diagrams (`docs/architecture/<name>.data.json`):

- which entity of one store mirrors which of another;
- relations no foreign key states;
- what an index is for;
- a local-dev table and its production template, as one table;
- stores no extractor reads yet, described by citation.

Every claim is re-checked on each render and by `graph.mjs data check`. The check confirms names at lines, not meaning: a citation proves its line names what the claim states, not that the line shows the relation. So the agent reads before it claims.

A claim the code no longer supports is drift, never trusted (an equivalence that drifts groups nothing). The datastores the code imports with nothing covering them are listed as gaps.

### The docs as a vault

The page's **Docs** tab holds every Markdown note of the project, as a vault: a folder tree, a reading view with callouts and front matter, `[[wikilinks]]`, backlinks, an outline, and the code each note mentions linked to its neighbourhood (and each file's notes listed on its page).

`graph.mjs serve` serves the page on `127.0.0.1` behind a token. Then notes can be edited (source, reading or side by side), saved with Ctrl/⌘-S, and created. A save from a stale copy is refused, and the disk version is offered.

## 🔭 Seeing what the loop decided: `/grimoire:logs`

Every execute run writes a **decision journal**. It records, with the output tokens at each step:

- which agent and model each task was routed to, and why;
- each precheck and reviewer verdict;
- the findings the verifier overturned;
- every fix, escalation, guard decision, replan, claim, gate and halt.

It lives locally in `.grimoire/runs/<runId>/` (gitignored). It is tagged with the grimoire version and a hash of the briefs, personas and config, so runs can be compared across harness changes. The run ledger keeps the summary: `runs/<date>-<project>.json`, committed on its own branch, `harness/run-<date>-<project>`, and pushed to the remote. Anyone who can read the repository can read it.

`/grimoire:logs`:

- answers questions straight from the journal ("why did PROJ-12 run on opus?");
- renders one self-contained HTML report you open locally;
- shows what each run really cost, per dispatch, task, model tier, review lens and repo. The cost is read from Claude Code's transcripts, cache included: output tokens are only a few percent of it;
- prints the cross-run summary `crystallize` learns from: first-round pass rate, fix rounds per model tier, findings overturned per lens, guard passes a later sweep re-flagged, cost per tier and lens;
- prunes runs older than six months (`telemetry.retentionDays`).

### Live snapshot

`node <plugin root>/scripts/live.mjs --root <project>` prints one line of JSON: what grimoire is doing right now. It is meant for a live view drawn in Claude Code (a pane, a status line) that runs it every few seconds. The line holds:

- the run in progress (or the one that ended in the last 6 hours) with its task counts, up to 8 active tasks (step, agent, model, round), its last 8 decisions, and the cost fuse (effective cost against `maxCost`, output tokens against `maxOutputTokens`);
- the briefing's headline;
- what the stuck watch flagged in the last hour.

How it behaves:

- It reads the journal through the same parsers as `/grimoire:logs`.
- It answers in about 100–150 ms (node's startup included).
- It always exits 0 with valid JSON. A part it could not read is left null and counted in `errors`.
- The effective cost reads Claude Code's transcripts, so the snapshot never does. It reads `.grimoire/live/cost.json`, which a detached child refreshes once that cache is a minute old. The reading is null until the first refresh lands.
- Ids, enums, counts and times only: never a ticket's title, a halt or replan reason, a finding or a judge's text.

A view finds the script through `<project>/.grimoire/live/plugin-root`, which a `SessionStart` hook writes (`hooks/README.md`). The fields are listed at the top of [`scripts/live.mjs`](scripts/live.mjs).

### Live in Claude Code: the `grimoire-live` mod

An optional second plugin in this marketplace, [`mods/grimoire-live`](mods/grimoire-live/README.md), draws that snapshot in Claude Code's interface:
- a pane, "grimoire run", which follows the run as it goes;
- the running run and its cost on the status line;
- graph_diff's risk and reach on its row;
- a toast when a run halts, nears its cost cap or goes quiet;
- a pane, "grimoire changes", that opens by itself when a change review is written: what a plan changes before it runs, or what drifted once it ran, with a button to acknowledge each change and one to open its page (`/grimoire-changes` opens it any time).

It decides nothing itself, and grimoire works the same without it. To install it: `/plugin install grimoire-live@grimoire`.

## 🎙️ Talking with Claude: the `grimoire-voice` mod

An optional plugin in this marketplace, **Mac only**: [`mods/grimoire-voice`](mods/grimoire-voice/README.md). Each of Claude's replies ends with a short paragraph written to be heard, and the Mac reads it aloud.

- The first time it turns on, it asks once before it downloads grimoire's default install, the natural voice (KittenTTS 2 Mini) and the ears (NVIDIA's Parakeet), into your voice folder.
- `/talk read` turns it on for a session; `/talk off` turns it off. The command is `/talk`, not `/voice`, because Claude Code has a built-in `/voice` command.
- Code, paths and markup are never read out.
- Typing a prompt stops the voice.
- On another system, or in a session that runs on another machine, it says why and stays off.

Your voice never leaves your Mac. Listening and speaking both run on it, and only your words reach Claude, as when you type.

Nothing in grimoire depends on it. To install it: `/plugin install grimoire-voice@grimoire`.

## 🧭 The team's briefing: `/grimoire:manager`

One page of what the team owes, from three sources: tracker issues (Linear, Jira or GitHub), open pull requests, and grimoire's own loop runs.

- **Read-only.** A `tracker-scout` reads each source and cannot write: the guard hook refuses any MCP tool whose name reads as a write (`send`, `create`, `update`, …).
- **Ranked by rules you can read.** `scripts/manager.mjs` sorts everything into **Decide**, **Do**, **Hand to AI**, **Waiting on others** and **Not now**. Urgency comes from the tickets' fields, never from the model.
- **Hands work to AI.** Tick ready issues in the briefing, or in the panel in the desktop app, and it starts one conversation per tracker project, routed to `/grimoire:conduct`, to `implement` then `review`, or to `roast`.
- **Around it:**
  - a local HTML briefing page;
  - a one-line headline at the start of each session, warning when the briefing is stale;
  - an optional daily schedule, as a desktop task or a cron line under your own login (never an API key);
  - an opt-in shared post (`manager.share`: a Linear document, a GitHub issue or a Slack canvas), replaced each run and kept small enough to retype. That post is its only write.

## 🌳 Worktrees: one config, one graph per branch

Each worktree is its own checkout, but the project's settings are not per branch, and the graph should not start from nothing.

- **The config reads through to the main checkout.** `grimoire.config.json` is often untracked or gitignored, so a new worktree would not have it. Every reader (the guard, the graph, the manager, the log renderer) resolves it with [`scripts/project-config.mjs`](scripts/project-config.mjs):
  - a linked worktree without its own file uses the main checkout's;
  - one with its own file layers it over the main one. Objects merge key by key; a value the worktree sets, an array included, replaces the main one.

  Nothing is copied, so an edit on main shows up everywhere at once, and a `protectedBranches` set on main still protects a worktree. `node scripts/project-config.mjs --root <dir>` prints what a checkout sees (`--sources` lists the files). It is the same idea as Claude Code reading its project settings from the main checkout.
- **The graph starts from the right base.** A worktree's first index is a copy of its base's, so it parses only what its branch changed. The base is the first of these that another checkout has checked out with an index:
  1. `baseBranch` in the config;
  2. the branch's upstream (`git worktree add -b feat ../feat origin/dev`);
  3. `origin/HEAD`;
  4. `main` or `master`.

  Otherwise, it is the main checkout. A branch stacked on `dev` starts from dev's index, and one on top of `main` from main's.
- **It falls back to the base after a merge.** When a worktree's HEAD moves (a pull, a rebase, a merge of main), its next index compares two numbers: files to re-parse from its own index, and from the base's. When the base's is clearly closer (work merged into main and already indexed there), it copies the base's index and re-parses only the difference. This saves parsing and never changes the answers. `graph_status` names the base.

## 🛡️ Seatbelts for unattended runs

- **Cost fuse**: `maxCost` caps what a run really costs, in effective tokens with the cache included, read from Claude Code's transcripts after each journal flush. `maxOutputTokens` caps its output tokens. Both count across resumed sessions. At either cap the run stops dispatching, lets in-flight work settle and halts as `budget_exhausted`.
- **Guard hook**: a `PreToolUse` hook denies pushes to protected branches, recursive deletes outside the project, and agent edits to the project's Claude settings and hooks (`hooks/README.md`). A seatbelt, not a sandbox.
- **Pick gate**: a build on a prototype's spec waits for the owner's pick. One hook records the answer to the factory's pick question in `pick.json`; another refuses the launch until that pick names the spec's variant. No setting turns either off, and the guard refuses every tool's write to `pick.json` (`hooks/README.md`).
- **Credentials masked**: a credential an agent quotes (a token, a key, a password in a URL) becomes `«redacted»` wherever the loop stores or publishes text: the journal, the run's files, the ledger and the PR bodies. Commands still run as written. The run counts what it masked, and the logs page and the briefing flag it, so the key gets rotated.
- **Claims**: with `claim.identity` set, the loop assigns each issue to itself as it starts it, never builds an issue someone else has started, and hands back what it did not land.
- **Cheap checks before expensive ones**: a haiku precheck rejects an empty or stubbed diff before any reviewer is paid. Each blocking finding is verified against the code before it buys a fix.
- **Late is not dead**: an agent cannot be cancelled. So one past its time limit is waited for and its result accepted, never booked dead and retried into the checkout it is still writing. A writer that passes the hard limit fences its repo, and the run halts saying the agent may still commit.
- **Progress on the remote**: each landed task is pushed (fast-forward, hooks run, never forced) to a draft PR per repo. That PR is updated as tasks land and marked ready after the gate. Its description claims only what reached the remote. Once it is out of draft (the gate's doing, or yours), only the gate pushes to it. A halt adds a status comment with the reason, what to fix and how to resume. `deliver: 'end'` keeps a repo's pushes for the end.
- **Environment checks**: a signed commit and the remote are probed for every repo, with any `environmentChecks` of your own. They run at start (the run refuses) and whenever something stalls. On a stall, new dispatches pause, the failure is re-checked once, and only a failing re-check halts the run, no replan spent. A locked commit-signing agent costs minutes, not a night. On a Mac running on battery the run warns, because a machine that sleeps makes every agent late.
- **Replans spent on the code only**: the replanner names the cause of what failed. A machine problem halts the run instead of burning the replan budget. A loop problem (an agent that died or ran late, a merge the loop could not make) is free as many times as the budget allows, then charged.
- **Resume from saved state**: the saved state is the run's `run.json` checkpoint and a state marker in its draft PR, trusted only as far as git confirms it. Invoking `/orchestrate` on a project that already has a run finds it, previews what landed with the SHAs that prove it, and builds only the rest. A run branch it cannot build on (diverged from origin, or behind and not fast-forwardable) refuses the launch rather than redo or overwrite work. `freshStart: true` starts over on purpose. The tracker alone cannot resume a run: its issues close only when the PR merges.

## 💸 Token economy: rtk

Every tool result an agent sees costs tokens, and an unattended loop sees thousands. [rtk](https://github.com/rtk-ai/rtk) rewrites each Bash command to `rtk <cmd>`. It condenses the output before it enters context, keeping the signal and dropping the noise. Install it once and register its hook:

```sh
brew install rtk-ai/tap/rtk && rtk init -g     # registers `rtk hook claude` as a PreToolUse(Bash) hook
```

`/grimoire:setup` detects rtk and proposes the project-level hook plus the loop's guard. The guard is `requireHook` in `/orchestrate`. An execute run probes the session it runs in and refuses to dispatch when the hook is missing. It refuses because a registered hook whose binary is absent fails silently on every call, and the whole run would read raw output.

```json
"requireHook": {
  "name": "rtk hook claude",
  "check": "command -v rtk && rtk hook check \"git status\" | grep -q '^rtk '",
  "fix": "brew install rtk-ai/tap/rtk && rtk init -g, then restart the session",
  "raw": "rtk proxy"
}
```

`raw` is the prefix that runs one command with its output uncompressed. Implementers and the gate are told to re-run a command that way before drawing a conclusion, when its condensed output is empty, garbled or contradicts its exit code. Without `raw`, they get the same rule, phrased generically.

Without rtk, everything still works. It just costs more.

## 📦 What is in the box

Installed as a plugin, skills are called as `/grimoire:roast` (or just `/roast` when unambiguous). The loop's briefs live under the plugin root. If you did not copy `workflows/` into the project, pass `briefsDir: "${CLAUDE_PLUGIN_ROOT}/workflows/briefs"` and `personasDir` alike to `/orchestrate`.

| Path | What |
| --- | --- |
| [`skills/setup`](skills/setup/SKILL.md) | First run: explore the project, propose agents, memory, roster, loop config; write on approval. A re-run shows one diff and writes only what is approved |
| [`skills/roast`](skills/roast/SKILL.md) | Stress-test a design: docs and code recon in parallel, self-answer ladder, open-source references, one question at a time |
| [`skills/prototype`](skills/prototype/SKILL.md) | Two throwaway prototypes, A and B, to pick from: a self-roast that asks nothing, each answer sourced or marked as a recommendation, then both built under a cap |
| [`skills/factory`](skills/factory/SKILL.md) | The dark factory: prototype A and B, pitch them in video in, build the one the owner picks (a hook holds the build until then), in batches until every issue, every line of the spec and every screen is done, then video out and the review page |
| [`skills/to-plan`](skills/to-plan/SKILL.md) · [`skills/to-issues`](skills/to-issues/SKILL.md) | Spec → plan → vertical-slice issues |
| [`skills/tdd`](skills/tdd/SKILL.md) | Red, green, refactor, one behaviour at a time |
| [`skills/debug`](skills/debug/SKILL.md) | A bug whose cause is not clear: reproduce, narrow down, state the root cause with its `path:line`, pin it with a failing test, fix only the cause |
| [`skills/launch-agent`](skills/launch-agent/SKILL.md) | Dispatch from the roster with memory injected |
| [`skills/crystallize`](skills/crystallize/SKILL.md) | Post-PR learning into skills, memory and docs |
| [`skills/conduct`](skills/conduct/SKILL.md) | Leads a project: one conversation per piece of work, the plan in a file (`scripts/conduct.mjs`) |
| [`skills/port`](skills/port/SKILL.md) | A change its tests can judge alone, as a workflow launched on the fly (`workflows/port.js`) |
| [`skills/parallel`](skills/parallel/SKILL.md) · [`skills/tidy`](skills/tidy/SKILL.md) | Work side by side without overloading the machine (`scripts/room.mjs`), and clean up what landed (`scripts/tidy.mjs`) |
| [`skills/orchestrate`](skills/orchestrate/SKILL.md) · [`skills/adaptive-replanning`](skills/adaptive-replanning/SKILL.md) | Front door and failure behaviour of the loop |
| [`skills/logs`](skills/logs/SKILL.md) | Read, render and prune the loop's decision journal |
| [`skills/graph`](skills/graph/SKILL.md) | Browse the code graph as a local page: architecture, system map, file map, neighbourhoods, hotspots, and the docs as a vault (editable when served) |
| [`skills/architecture`](skills/architecture/SKILL.md) | An architecture diagram the code backs: drafted from the graph, refined by reading the code, checked against the index |
| [`skills/data-model`](skills/data-model/SKILL.md) | The data model map refined with what no file declares (lineage across stores, relations no foreign key states, index purposes, local and production declarations of one table, stores no extractor reads), each claim cited and re-checked |
| [`skills/user-flows`](skills/user-flows/SKILL.md) | The product from the user's side: what they see, what moves them, the rules they must never break, each step tied to the code and checked |
| [`skills/sigma`](skills/sigma/SKILL.md) | Sigma, the design board built from the code: set up, capture each app, build the board, copy an element for Claude, recapture what a change reaches, bring the design files to main by changing only what changed, gate a UI PR, compare two captures |
| [`skills/explore`](skills/explore/SKILL.md) | After a release: use the build like a user from its feature map, and file each bug it reproduces |
| [`skills/unslop`](skills/unslop/SKILL.md) | Clean code that reads badly without changing what it does: each comment deleted, encoded into code, kept or held; AI slop removed; code moved toward the architecture the project declares, never to a new layer or folder. A tested scan ranks where to look |
| [`skills/manager`](skills/manager/SKILL.md) | The briefing: tracker issues ranked and grouped by what the team owes, by read-only scouts and a tested script |
| [`skills/help`](skills/help/SKILL.md) | Which skill next: reads where the project stands (setup, specs, plans, open PRs, loop runs) and names one, read-only |
| [`skills/writing`](skills/writing/SKILL.md) | The house style for what people and agents read, and how to rewrite a file without changing what it makes an agent do |
| [`agents/`](agents) | scouts (`codebase-scout`, `reference-scout`, `contract-checker`, `tracker-scout`, `design-scout`, `security-scout`, `perf-scout`), the `reviewer`, the loop's hands (`scribe`, `planner`), and the specialists `migration-engineer` and `test-engineer` the loop can route tasks to |
| [`templates/`](templates) | the team-agent definition to copy per repository |
| [`skills/implement`](skills/implement/SKILL.md) · [`skills/review`](skills/review/SKILL.md) | Build one issue through its team agent; gate it with the diverse-lens panel |
| [`skills/verify`](skills/verify/SKILL.md) | Prove a branch on the real app before review: what the diff reaches, the touched features run like a user, claimed numbers measured against the base. Evidence, never a verdict |
| [`skills/land`](skills/land/SKILL.md) | Take a reviewed PR to its merge: easy to review, every thread given an action, CI fixed at its cause, conflicts resolved, watched until a person merges |
| [`memory/`](memory/README.md) | Harness and per-agent stores: small, capped, declarative facts |
| [`AGENTS.md`](AGENTS.md) | The roster and the three learning stores |
| [`workflows/`](workflows/README.md) | `orchestrate-loop.js` (engine, tested), `port.js` (the workflow `port` launches, tested), `briefs/` and `personas/` (everything a dispatched agent reads) |
| [`workflows/project-branches.md`](workflows/project-branches.md) | Small PRs per issue into one branch per project, one final PR to the base with the full gate: when to use it, the forge and tracker settings it needs, revert and re-land, and the revert exemption (`scripts/revert-check.mjs`) |
| [`hooks/`](hooks/README.md) | the session-start hint and briefing headline, the `PreToolUse` guard, the pick gate and pick record, and the graph refresh after each subagent |
| [`tools/graph/`](tools/graph/README.md) | the code graph: indexer, MCP server (`.mcp.json`), CLI, the page and its local server, research-only; `lsp plugin` and `lsp check` for the language servers beside it |
| [`tools/reel/`](tools/reel) | the video engine: a storyboard rendered into an MP4, video in's and video out's facts, a native iOS flow filmed, the review page (`reel serve`) |
| [`tools/sigma/`](tools/sigma) | Sigma: each app captured from its code, the design board, its MCP server |
| [`docs/architecture/`](docs/architecture/grimoire.architecture.json) | grimoire's own architecture diagram, checked against its code graph |
| [`docs/site/`](docs/site/map.json) | the public map's layout and page; `scripts/build-site.mjs` fills it from the repository and `.github/workflows/pages.yml` publishes it |
| [`.harness/`](.harness/README.md) | the MCP policy and a manifest of the files that decide what agents may do; checked in CI |
| [`scripts/`](scripts) · [`evals/`](evals/README.md) | the log renderer, the setup re-run's config merge, the config every checkout sees (`project-config.mjs`), the manager briefing, the drift check CI runs, the engine's build and the TypeScript build (`build-ts.mjs`: [`src/`](src/README.md) into the files the runtimes run), and the skill evals (`skills/*/evals/evals.json`, generated into `evals/` for `claude plugin eval`) |

## 🧪 Developing grimoire

```sh
npm test               # every test file, in parallel (the graph's need `npm ci --prefix tools/graph`); --jobs N or GRIMOIRE_TEST_JOBS to cap
npm run test:fast      # the same without the six slow loop-durability files: about 25 s, for iterating
node scripts/run-tests.mjs scripts/manager.test.mjs   # only the files you name
npm run check          # drift: roster ↔ agents, briefs ↔ engine, evals present, config documented, no private name on the deny list
npm run evals:check    # evals/ is up to date with skills/*/evals/evals.json
npm run site           # build the public map into _site/index.html (open it in a browser); site:check only validates
claude plugin eval .   # run the skill evals (paid; see evals/README.md)
npm run hooks          # once per clone: the pre-push check below
```

**The pre-push check:**

- It runs CI's fast checks (`npm run check`, `npm run evals:check`) on exactly the commit being pushed, in about a second. It blocks the push when one fails. No model, no API key, no sign-in.
- Then it gives each mod (`mods/<name>/`) what CI cannot, since CI has no Claude binary: its type check (`claude plugin validate --strict`) and its tests (`claude plugin test`), a second or two more. They need a Claude that has `plugin test` (`GRIMOIRE_CLAUDE`, else `claude` on PATH, else the desktop app's own). Without one, the push goes through and says the mods went unchecked.
- The full test suite stays in CI.
- It is opt-in per clone, and `git push --no-verify` skips it. Once `core.hooksPath` points at `.githooks`, hooks in `.git/hooks` stop running.

**The public map** ([laurentlouk.github.io/grimoire](https://laurentlouk.github.io/grimoire/)) is rebuilt from the repository on every push to main. So names, descriptions, models, the version, the graph tools and the releases follow the code by themselves.

What is curated is the layout in [`docs/site/map.json`](docs/site/map.json): the stage a skill sits in and its color, the arrows between skills, its one-line tagline, when to use it, the agents it calls on, what comes next, the paths through the pipeline, and what happens inside a build, in conversations or in one closed run (one step per loop brief, with the agent that runs it). Adding a skill, an agent or a loop brief means adding it there too. The drift check fails until it is placed, and says where. Edits under `docs/` need no version bump.

What changed in each release: [CHANGELOG.md](CHANGELOG.md).

**Versioning.** Every change that ships bumps the version in `.claude-plugin/plugin.json` and opens its `CHANGELOG.md` entry under that version (no "Unreleased" section). Projects install releases only, so a change merged without a bump never reaches them. The drift check enforces it (`scripts/version-check.mjs`): CI compares each pull request with its base branch, and the pre-push hook with `origin/main`. Only changes under `docs/` and `.github/` ship without one.

## 📄 License

[MIT](LICENSE)

grimoire-voice downloads models and Python packages that are not part of grimoire and keep their own licences (the video engine speaks with the same Kitten): KittenTTS 2 Mini (Apache 2.0) and NVIDIA's Parakeet TDT 0.6B v3 (CC BY 4.0), among others. The list, with Parakeet's attribution: [grimoire-voice's licences](mods/grimoire-voice/README.md#licences).
