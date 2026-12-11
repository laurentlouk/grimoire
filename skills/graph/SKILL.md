---
name: graph
description: Browse the code graph as a local HTML page, or refresh it. Use when the user says "show the graph", "visualize the codebase", "open the code map", "what depends on what", "show me the call graph", "which files are hotspots", "rebuild the graph index", "browse the docs", or "edit the docs like Obsidian". Refreshes the index with the deterministic indexer, renders one self-contained page (overview, architecture diagrams, system map of modules, file map, files and symbols as neighbourhoods, hotspots, the project's Markdown notes as a vault) and opens it locally; serves it on 127.0.0.1 when the notes should be editable. Drawing or updating an architecture diagram is the architecture skill's job.
---

# Graph: the code graph as a page

The code graph (`tools/graph`) is a local index of every repository in the project: its definitions and how they relate. Agents query it through the `graph_*` tools. This skill shows all of it to a human, in one page.

## Where it lives

- **The index** is `.grimoire/graph/graph.db` in the checkout, gitignored. `graph.dir` in `grimoire.config.json` moves it.
- **Each checkout has its own index**, since each branch has its own code. A worktree starts from the index of the branch it is based on (`baseBranch`, its upstream, `origin/HEAD`, `main`). After a merge, it re-bases onto that index when that saves parsing.
- **Indexing is always the script, never a model**: `node <plugin root>/tools/graph/graph.mjs index`. It is incremental; `--full` rebuilds. The plugin's `SubagentStop` hook and every query refresh it on their own.
- **The plugin root** is the directory two levels above this `SKILL.md`.

## Render the page

```sh
node <plugin root>/tools/graph/graph.mjs render                 # refresh, then → .grimoire/graph/graph.html
node <plugin root>/tools/graph/graph.mjs render --out map.html  # somewhere else
node <plugin root>/tools/graph/graph.mjs serve                  # the same page on 127.0.0.1, notes editable
node <plugin root>/tools/graph/graph.mjs render --view discovery  # the discovery page alone → .grimoire/graph/discovery.html
```

Pick the command from what the user wants:

| The user wants | Run |
| --- | --- |
| to see the code graph | `render`. It writes a read-only snapshot. |
| to **edit the docs** | `serve`, in the background, instead. |
| to see the schemas, the data model, "what tables do we have", or the models of a project | `render --view discovery`: render this page, not the whole graph. |

Run either `render` or `serve` from the project root, so it finds `grimoire.config.json`.

### `render`

1. It refreshes the index first, so the page matches the code on disk, and prints the path it wrote.
2. Open it locally: `open <path>` on macOS, `xdg-open <path>` on Linux.
3. When it says there is no index yet, build one with `graph.mjs index`, then render. The first run installs the parser runtime, about 50 MB, once per machine.

### `serve`

- It refreshes the index.
- It prints one address: `http://127.0.0.1:<port>/?t=<token>`. The token is the access key, so open that exact address and do not paste it anywhere else.
- It re-renders the page on every load.
- It runs until stopped: Ctrl-C, or kill it when the user is done.
- `--port <n>` fixes the port.

### Three pages that stand on their own

Apart from the code graph, **three pages stand on their own, each its own `.html`**:

- **Discovery** (`render --view discovery` → `discovery.html`): what exists today, to discover a project. It shows the schemas and data models, the architecture, and the user flows. No delta and no base are drawn over them.
- **Before it runs** (`before.html`) and **Built and drifted** (`recap.html`): one per run or issue. `scripts/change-review.mjs` writes them beside its report (`.grimoire/changes/<id>/`).
  - The first shows the plan batch by batch, with its changes drawn over each model.
  - The second shows what was built and what drifted, explained.
  - orchestrate and implement write them on every run. grimoire-live opens them.

### What the code graph page shows

The page is one file with no network access. Its views:

- **User flows**: every map in `docs/architecture/*.flows.json` (written by `/grimoire:user-flows`), checked against the index's screens and the feature maps. It shows the states a user sees, the steps between them, and each rule, holding or broken, with its path.
- **Architecture**: every diagram in `docs/architecture/*.architecture.json` (written by `/grimoire:architecture`), checked against the index on this render. Its errors and warnings are in *The check*. Then comes one diagram drafted from the graph on every render, marked as a draft.
  - Typed components sit inside their boundaries, joined by labelled lines. A line the graph confirms is solid. A line it cannot see between two code components is dashed amber, unless it says what carries it (`via`).
  - Click a component for its passport: the code it covers, its sources, and each line with what the graph saw.
  - **Upstream**, **Downstream** and **Route to…** light up what the drawn lines reach. *Code links not drawn* shows what the diagram leaves out.
  - It opens at natural size (drag to pan). The controls in the diagram's corner give **Fit** for the whole of it, −, the size, + and **⛶ full size**. Full size fills the window with the diagram, the passport beside it; Esc leaves.
  - `#arch-<n>` opens a diagram.
- **Data**: the data model the index read from what declares it (migrations, schemas, table declarations, item shapes, access patterns), as `graph_data` answers it.
  - One diagram per store, in one visual system: an ERD per SQL store; a DynamoDB store's tables as boxes, its key cards one switch away; a key space's templates and search indexes in its Diagram mode.
  - Foreign keys are solid, refined relations dashed, and leads from names ending in id dotted. Each entity of another store that a link reaches gets a stub (a click opens it).
  - Conflicts, where declarations disagree.
  - Then the refine files' claims (`docs/architecture/*.data.json`, written by `/grimoire:data-model`), each labelled refined and re-checked on this render, with their drift and the gaps.
- **Docs**: every Markdown note of the project's repositories (and of the project root, in a hub), as a vault.
  - A folder tree. The header search filters by path and text.
  - A reading view: front matter as properties, callouts and task lists, `[[wikilinks]]` resolved by note name, relative links, and inline code naming an indexed file linked to its neighbourhood.
  - Beside it: the outline, backlinks with the line that links, the code the note mentions, and unresolved links.
  - A file's page lists the notes that mention it.
  - On a served page: **Read**, **Edit** (source) or **Split**, with Ctrl/⌘-E to switch. Ctrl/⌘-S or **Save** writes the file. **+ New note** (an unresolved `[[link]]` offers to create its note).
  - A save from a copy that changed on disk since is refused, with the choice to load the disk version or overwrite. A served page also reloads a note that changed on disk when it gets focus back.
  - `#doc-<n>` opens a note.
- **Overview**: repositories with their HEAD and index time, languages, production and test files, modules, symbol and link counts, and how many call links are name guesses.
- **Map**: opens on the **system map**.
  - One lane per repository draws its 14 largest modules, in the order code flows. A module is a folder of production code; a folder holding more than 35% of its repository splits into its subfolders.
  - A line per module using another. Its width is the number of file pairs linked by syntax.
  - It never shows test code or name guesses.
  - Hover a module for its links and their counts. Click it for its files on the **file map**: one cluster per directory, coloured by repository, laid out once at render time, labels carrying their folder. The file map holds the 1,500 most connected files at most, production code first.
  - Drag, zoom, double-click to reset. The system map and the file map carry the same corner controls (Fit, −, size, +, ⛶ full size).
- **Files** and **Symbols**: search everything. A file or a symbol opens beside the list as a neighbourhood: what uses it on the left, what it uses on the right. Links resolved by syntax are solid and come first. Name matches are dashed. Every hidden count is said. The full lists stay one click away, with supertypes and subtypes.
- **Hotspots**:
  - a treemap of the 400 largest files. Area is size. Colour is churn: how many of the last 400 commits touched the file, leaving out commits that touch more than 25 indexed files;
  - most-called symbols, widest fan-out and most-used files, ranked by links resolved by syntax (name guesses counted apart);
  - files that change together in git history.

Across the views:

- **Test code** and **Ambiguous links** are hidden until their toggle is on, in the lists, the neighbourhoods and the file map. Unique-name matches show, dashed in the neighbourhoods.
- Every view has a plain anchor (`#sym-12`, `#file-3`, `#mod-4`, `#hotspots`). An anchor holds for the index the page was rendered from:
  - `#sym-` and `#file-` numbers are index ids. They change when that file is re-parsed.
  - `#mod-` numbers follow the modules' order, which shifts when modules gain or lose files or links.

## Rules

- **A map, not the code.** Every edge is resolved by name, with a confidence. Before stating what code does, read it at the `path:line` the page gives. A missing edge proves nothing (dynamic dispatch, reflection, config wiring, top-level code). Confirm "no callers" with grep.
- **Keep it local.** The page holds the project's file paths, symbol names and every Markdown note.
  - Never publish, upload or share it unless the user explicitly asks. Before you do, say what it contains.
  - `serve` listens on 127.0.0.1 only. It writes only two things inside the project's repositories: `.md` notes, and the acknowledgements of a design delta beside its spec (`docs/specs/*.delta.json`). Never expose it on another interface or forward its port.
- **Explore before asking; don't guess.** Check `grimoire.config.json` and whether the index exists before asking the user anything. When the graph is disabled (`graph.enabled: false`), say so and stop.
