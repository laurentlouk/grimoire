---
name: unslop
description: Clean code that reads badly without changing what it does - comments that restate the code, AI slop, and code that drifted from the project's own architecture. Use when the user says "unslop", "deslop", "remove the AI slop", "too many comments", "make the code self-explanatory", "clean this up", "this code does not look good", "make it follow our architecture", or "/grimoire:unslop". A script ranks where to look. The skill reads the architecture the project declares, then runs three passes - comments (delete, encode into code, keep, hold), slop, and structure toward the declared layers. Each batch is gated by the repo's checks and reviewed by the independent reviewer, one PR per module. It never adds a layer, a folder or a pattern. Not for a bug (debug), a redesign or a new architecture (roast), or Markdown prose (writing).
---

# Unslop

Make the code say what its comments say, take the slop out, and move code toward the architecture the project already chose. What the code does never changes.

A comment that restates the code goes stale the day the code changes. A name, a type, a function or a test cannot.

## The scope

| The user names | Scope |
| --- | --- |
| Nothing, or "this branch" | The branch's diff against its base, uncommitted and untracked changes included |
| A path or a module | The files under it |
| "The whole project" | Every module, in the scan's rank order, one pull request each |

- The base is the open pull request's base branch (`gh pr view --json baseRefName` on GitHub), else the repository's default branch. Git does not record the branch a branch was cut from, so never guess one: use it only when the user names it.
- Before a whole-project sweep, show the ranked modules and how many pull requests that makes. Start on the user's go.

## Steps

1. **Scan.** Run the scan on the scope and read where the comments and signals concentrate:

   ```bash
   node "<plugin root>/scripts/unslop-scan.mjs" [<path>…] [--base <ref>] --root "<repo>" [--json]
   ```

   - It counts, per file and per module: comment lines, doc comments, commented-out code, numbered narration ("Step 2"), TODO markers, lint and type suppressions, and casts that silence the type checker.
   - It ranks modules by recent changes times what there is to clean.
   - It never judges a comment. You read every comment in scope; the counts only say where to start.
   - It never guesses either. A line where code opens a block comment and leaves it open could be a comment, a regex or a multi-line string. The scan counts it as code and lists it as unsure. Read each unsure line, and judge it like any other comment.
2. **Read the declared shape.** Before any edit, learn the architecture the project already chose, and write the shape note ([below](#the-shape-note)).
3. **Pass 1: comments.** Give each comment in scope one verdict ([below](#pass-1-comments)).
4. **Pass 2: slop.** Remove what the code around it does not do ([below](#pass-2-slop)).
5. **Pass 3: structure.** Move code toward the shape note, and only toward it ([below](#pass-3-structure)).
6. **Edit one batch at a time.** A batch is one pass on one module.
   - The repo's team agent edits (from `AGENTS.md`, through `launch-agent`), one module per dispatch. Its brief holds the scope, the shape note and this skill's path. In a project with no roster, you edit, on a branch.
   - Before a rename or a move, find every reference: `graph_impact`, then the language server's `findReferences`.
   - After each batch, run the checks the repo runs for that module: its tests, type check, lint and build. A batch that fails is fixed or reverted.
   - Commit each batch on its own, in the repo's commit style, naming the pass.
   - Run the repo's full gate once, before the pull request, by its own rules (its lock, its note in `grimoire.config.json`).
7. **Review.** Dispatch the `reviewer` on the branch's diff, through `launch-agent`. Never review it yourself, and never let the agent that edited review it.
   - Spec: behaviour unchanged. Every edit deletes a comment, renames, moves, extracts, encodes a comment into code, or removes dead code, and no caller can tell.
   - Lens: `workflows/personas/slop.md`, under the plugin root.
   - Give it the shape note and each Keep and Hold verdict, so it can check them.
   - Fix every finding, minors and nits included. Only one outside the change goes to a ticket, named in the pull request.
   - After the fix, follow the `review` skill's profile for the change. Under `fast`, or after a round of only minors and nits, re-run the checks and confirm each finding is fixed in the fix's own diff. Otherwise, re-review the failing lens only, within three fix rounds.
8. **Open the pull request**, one per module. Its body holds the shape note, the counts per verdict, each Hold and each proposal, and the checks that ran.
9. **Offer what stops it coming back** ([below](#stop-it-coming-back)). Change no lint config without the user's yes.

## The shape note

Read, when they exist:

- the architecture diagrams in `docs/architecture/` (the `architecture` skill checks them against the code) and the architecture docs;
- `docs/conventions/`, `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, and the repo's lint and format config;
- `docs/phasing-out.md`, the patterns the project is retiring;
- decision records (`docs/adr/`, `docs/decisions/`);
- the folders as they are: where each kind of file lives, and what imports what (`graph_overview`, `graph_hierarchy`, then the code).

Write what you found in five lines, and keep it for the brief, the review and the pull request:

```
Layers:    <inner to outer, e.g. domain → application → infrastructure → interface>
Imports:   <the allowed direction, e.g. outer imports inner, never the reverse>
Places:    <where each kind of file lives, e.g. one command per file under domain/<area>/command/>
Retired:   <what docs/phasing-out.md retires, or none>
Comments:  <the repo's own rule, e.g. every public item documented, or none written>
```

- When nothing declares a shape, the folders as they are are the shape. Never reorganize to match a textbook layout.
- The repo's own rules win over this skill. A `missing_docs` lint, or a written "document every public function", keeps those doc comments.

## Pass 1: comments

Read each comment against the code beside it, and give it one verdict.

| Verdict | When | Then |
| --- | --- | --- |
| Delete | The code beside it already says it: it restates a name, a signature or the test's name, narrates "Step 2", is commented-out code, or tells history ("was X before") | Delete it |
| Encode | It says something the code could say | Change the code (table below), then delete it |
| Keep | It says what the code cannot (the keep list) | Leave it. Trim only the part that restates |
| Hold | It states a rule from outside (a vendor, a platform, a protocol) you could not check | Leave it. Report it with where to check |

- Delete only what you can point to in the code. If you cannot point to it, the verdict is Encode or Keep.
- Never shorten a comment into a smaller excuse. A comment that defends a workaround in our own code is Encode: fix the cause in scope, or report it open.

What a comment says, and the code that says it instead:

| The comment says | Say it with |
| --- | --- |
| What a value is, its unit or its range ("in ms", "1 to 6") | A name with the unit (`timeoutMs`), a named type, an enum |
| What a block does ("validate the input") | A function named for it |
| What the name should have said | A rename |
| A rule that must hold ("never negative", "call init first") | A type that cannot hold the bad state, an assert at the boundary, or a test |
| What a test checks | The test's name |

The keep list:

- An outside rule we cannot change (a vendor, a platform, a protocol, a standard), with the link or the source that states it.
- The contract of a public interface, exported to another package or service: what it promises, its errors, its limits.
- Why the obvious alternative is wrong here, when no test can show it (a measured performance reason, an order a platform demands).
- `SAFETY:` notes on unsafe code, licence headers, tool directives (`prettier-ignore`, `//go:build`) and doc examples that run.
- A TODO that links a tracker issue. A TODO without one goes in the report. Never file an issue without asking.

## Pass 2: slop

Slop is what the code around it does not do. Compare with the neighbouring code first: what is normal there is not slop.

- A cast that only silences the type checker: `as any`, `as unknown as T`, a non-null `!` on a value that can be null, a bare `# type: ignore`.
- A guard for a state that the types or every caller already rule out.
- A catch that swallows the error, logs and carries on, or rethrows it unchanged.
- Nesting where an early return reads flat.
- A suppression that hides a real bug: fix the code instead. One for a style-only rule stays, with its reason.
- Dead code: an unused function, parameter, export or branch. Confirm it with `graph_impact` and the language server, never a grep alone.
- Speculative generality: an option, a hook or an interface with one implementation and no second use.
- The same logic twice inside the scope: one function, called from both.
- A log line that narrates ("entering handler"), and a style that differs from the rest of the file.

## Pass 3: structure

Find, inside the scope:

- an import against the declared direction: an inner layer importing a database client, a framework or a transport type;
- a domain rule written in an outer layer (a handler, a resolver, a controller, a component), when the layer that owns such rules exists;
- a file in a folder its siblings do not use;
- a layer that only forwards. Imagine deleting it: if no complexity comes back in its callers, it earns nothing;
- an interface with one implementation and no test double: a seam nothing varies across.

Fix by moving toward the shape note:

- the rule moves into the module that owns its siblings;
- a reversed import goes through the interface pattern the project already uses for that kind of dependency;
- the file moves to the folder its siblings use;
- the pass-through layer is inlined.

Propose instead of editing when the fix needs:

- a new layer, folder, module boundary, pattern or dependency;
- a change to a public interface: an exported name, a wire format, a schema, an event;
- a pattern `docs/phasing-out.md` retires;
- a move across repositories or services, or more than one module's worth of edits.

A proposal goes in the report with its files, the friction, and the line of the shape note it serves. It is a candidate for `roast`, never an edit here.

## Stop it coming back

Offer rules of a linter the repo already runs. Never add a linter.

| Stack | Rules |
| --- | --- |
| TypeScript, JavaScript | `@typescript-eslint/no-explicit-any`; `@typescript-eslint/ban-ts-comment` with a description required; `eslint-comments/require-description` |
| Rust | `clippy::allow_attributes_without_reason` (then `#[expect(…, reason = "…")]`); `clippy::undocumented_unsafe_blocks` |
| Python, with ruff | `ERA001` (commented-out code); `PGH003` (a type ignore with no code) |
| Go, with golangci-lint | `nolintlint` with `require-explanation` |

- In the loop, the `slop` lens reviews every repository's branch in the terminal sweep.
- A kind of slop that keeps coming back is a lesson for `crystallize`: a rule in the team agent's memory, or a lint.

## Guardrails

- **Behaviour never changes.** A bug you find is reported for `debug`, never fixed inside a cleanup commit.
- **Never loosen a check to pass.** No skipped test, no weakened assertion, no wider type, no new suppression.
- **Never touch** generated or vendored files, applied migrations, or a test's assertions. A test's name and comments are fine.
- **Never rename a public name here.** It is a proposal.
- **Explore before asking; don't guess.** Every fact in the docs, the code, the config or the history, you find. Ask the user only what they hold: a whole-project sweep's size, a proposal, a lint rule.
- **Small enough to review.** One module per pull request, one pass per commit.

## When it is not this skill

| The situation | Use |
| --- | --- |
| A wrong result, a crash, a flaky test | `debug` |
| A new architecture, a redesign, new layers or folders | `roast` |
| Gating a pull request on its issue | `review` |
| Drawing the architecture | `architecture` |
| Markdown that people and agents read | `writing` |

## What you report

```
Scope:      <diff vs <base> | <path> | <module>, rank <n> of <m>>
Shape:      <the shape note>
Comments:   deleted <n> · encoded <n> (renames <n>, types <n>, functions <n>, tests <n>) · kept <n> · held <n>
Slop:       casts <n> · guards <n> · catches <n> · suppressions <n> · dead code <n> · other <n>
Structure:  moved <n> · inlined <n> · proposals <n>
Checks:     <each command and its result; the full gate>
Review:     <PASS, or the findings and their fixes>
Held:       <each, with where to check it>
Proposals:  <each, with the line of the shape note it serves>
PR:         <url>
```
