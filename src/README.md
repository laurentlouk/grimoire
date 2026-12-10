# src/ — the TypeScript sources

grimoire's TypeScript lives here. `scripts/build-ts.mjs` builds each source into the file its runtime already reads, at the path it always had. Nothing that runs those files changes.

grimoire's code runs in two places:

- **The Workflow tool** runs the build loop's engine and its stages. It takes one plain JavaScript file.
- **Node** runs the scripts and hooks.

Neither runs TypeScript, and the plugin ships no build step. So the build turns the sources here into those files.

```bash
npm ci                    # once: TypeScript and Node's types (dev only), for the type check
npm ci --prefix tools/graph  # once: the parser the build proves its output with
npm run typecheck         # tsc on every project here
npm run build             # src/ → the built files (commit them with their sources)
npm run build:check       # is every built file its sources' current build? (no install needed)
```

Edit `src/`, run `npm run build`, and commit both. Never edit a built file.

- A built file's first lines say where it comes from.
- Its last line is a stamp. The drift check (`npm run check`, CI, the pre-push hook) compares the stamp with the sources and with the file's own text. So a stale file and a hand edit are both caught.
- CI also builds again, and fails if that changes a committed file.

## What is built

`targets.json` lists each target:

- `entry`: the source, from `src/`.
- `out`: the file it builds, from the repository root.
- `runtime`: `workflow` or `node`.

| Runtime | Builds | Contract the build and the check hold it to |
| --- | --- | --- |
| `workflow` | a Workflow tool script, `.js` | One file. An async function body that begins with `export const meta = {…}` (a pure literal). No `import`. Compiles with the runtime's eight globals. Under 524,288 bytes. No `Date.now()`, `Math.random()` or argless `new Date()`, which the runtime throws on (a lint: it catches them written directly, through `globalThis`, by subscript or by destructuring, not through an alias). |
| `node` | a Node ES module, `.mjs` | ESM, whatever `package.json` says. Imports Node's built-ins only, by their `node:` name. Parses (`node --check`) on Node 20, 22 and 24 (CI). Mode 644, or 755 with `"executable": true`. |

Optional keys per target:

- `"comments"`: `"keep"` (the default) or `"strip"`. Strip is for a file the cap binds, like the engine.
- `"executable"`: `true` for mode 755.
- `"maxBytes"`: a cap of its own.

Today nine files are built here (`targets.json` is the list). Everything else is still JavaScript, and moves here one file at a time.

- The reconcile stage: `src/workflows/stages/reconcile/` → `workflows/dist/reconcile.js`.
- The config every checkout sees: `src/scripts/project-config.ts` → `scripts/project-config.mjs`.
- The unslop skill's scan: `src/scripts/unslop-scan.ts` → `scripts/unslop-scan.mjs`.
- Sigma's command line, its MCP server and its gate hook: `src/sigma/` → `tools/sigma/`.
- Reel's command line: `src/reel/` → `tools/reel/reel.mjs`.
- A change review's drawings: `src/graph/review-svg.ts` → `tools/graph/lib/review-drawing.mjs`. It imports nothing, so each drawing takes its layout as an argument; `tools/graph/lib/review-svg.mjs` binds the graph page's layouts.
- The review tab of the before and after pages: `src/graph/review-view.ts` → `tools/graph/lib/review-view.mjs`. The page injects the function's source, so everything it runs stays inside it.

## How a file is built

1. **Erase the types.** Node's own stripper does it (`module.stripTypeScriptTypes`, Node 22.13+).
   - It refuses what is not erasable: an enum, a namespace, a parameter property. `erasableSyntaxOnly` makes tsc say so first.
   - The stripper blanks types with spaces. The build removes the holes, so `f(a: string): void {` reads `f(a) {`.
   - A line that held only a type goes, with the comment just above it.
   - The build then proves, token for token (tree-sitter), that the result is the stripper's output.
2. **Keep or strip the comments.** Stripping goes through the engine build's stripper, which proves the same.
3. **Merge the modules** into one scope, dependencies first. Nothing is renamed or wrapped. Each module follows a `// ── src/<path>` line.
   - The build refuses what one scope cannot hold: a top-level name declared in two modules, an import cycle, a default export, a renamed import, a re-export.
   - It also refuses a global one module uses (`process`, `setTimeout`) that another module binds at the top level. One scope would hand it the other's. tsc cannot see that, since each source is a module there.
   - Where a statement is removed or two modules meet, a statement that begins with `(`, `[` or a template keeps a `;` before it.
4. **Check and stamp the file.** It is checked for its runtime (above). The stamp holds two hashes:
   - the sha256 of the build's format, the target and every source, which are listed;
   - the sha256 of the file's text above the stamp.

The output is not minified. It is the source minus its types, readable line for line.

## Writing a source

- **Imports.** A relative import names the `.ts` file: `import { shq } from './shell.ts'`.
- **Type imports.** Import types with `import type`, or `type` on the name. `verbatimModuleSyntax` keeps an import that only brings types from becoming a runtime one.
- **Top-level names.** A top-level name is unique across the modules one target merges.
- **A `workflow` entry** exports `meta` (`satisfies WorkflowMeta`) and `function main(input: unknown)`. The build ends the file with `return main(args)`.
- **The runtime's globals** (`agent`, `parallel`, `pipeline`, `log`, `phase`, `args`, `budget`, `workflow`) are typed in `workflows/runtime.d.ts`.
- **A `node` entry** is a module like any other. Its exports stay, and its shebang stays the first line.
- **`import.meta.url`** is the built file's. So a path computed from it is computed from `out`.
- **One project per runtime**: `workflows/tsconfig.json` and `scripts/tsconfig.json`. Both extend `tsconfig.base.json`: strict, `noUncheckedIndexedAccess`, unused names refused.
- **A Workflow source sees no Node type.** So a Node API in a stage is a type error.

## Moving a file here

1. **Copy and type it.** Copy `x.mjs` to `src/<runtime dir>/x.ts` and add types. Run `npm run typecheck` until it is clean.
   - Each error is a real bug, or a guard the types cannot see yet.
   - For the second kind, write the guard where the types can see it. The first port had two of them.
2. **Register it.** Add the target to `targets.json`. Add the built path to `.gitattributes` with `linguist-generated text eol=lf`.
3. **Build and compare.** Run `npm run build`, then compare the built file with the old one (`git diff`). It should differ only by its notice, its stamp and the fixes the types asked for.
   - A file another file hashes needs that hash refreshed. The harness manifest hashes `scripts/project-config.mjs`: run `npm run harness:manifest`.
4. **Run the tests.** They run the built file.
