# src/ — the TypeScript sources

grimoire's code runs in two places: the **Workflow tool** (the build loop's engine and its stages) and
**Node** (the scripts and hooks). Neither runs TypeScript: the Workflow tool takes one plain JavaScript
file, and the plugin ships no build step. So the TypeScript lives here, and `scripts/build-ts.mjs`
builds each source into the file its runtime already reads, at the path it always had. Nothing that runs
those files changes.

```bash
npm ci                    # once: TypeScript and Node's types (dev only), for the type check
npm ci --prefix tools/graph  # once: the parser the build proves its output with
npm run typecheck         # tsc on every project here
npm run build             # src/ → the built files (commit them with their sources)
npm run build:check       # is every built file its sources' current build? (no install needed)
```

Edit `src/`, run `npm run build`, commit both. Never edit a built file: its first lines say where it comes
from, and its last line is a stamp the drift check (`npm run check`, CI, the pre-push hook) compares
with the sources and with the file's own text, so a stale file and a hand edit are both caught. CI also
builds again and fails if that changes a committed file.

## What is built

`targets.json` lists each target: an `entry` (from `src/`), the file it builds (`out`, from the
repository root) and its `runtime`.

| Runtime | Builds | Contract the build and the check hold it to |
| --- | --- | --- |
| `workflow` | a Workflow tool script, `.js` | one file; an async function body that begins with `export const meta = {…}` (a pure literal); no `import`; compiles with the runtime's eight globals; under 524,288 bytes; no `Date.now()`, `Math.random()` or argless `new Date()` (the runtime throws on them) |
| `node` | a Node ES module, `.mjs` | ESM whatever `package.json` says; imports Node's built-ins only, by their `node:` name; parses (`node --check`) on Node 20, 22 and 24 (CI); mode 644, or 755 with `"executable": true` |

Optional per target: `"comments": "keep"` (default) or `"strip"` (for a file the cap binds, like the
engine), `"executable"`, `"maxBytes"`.

Today: the reconcile stage (`workflows/stages/reconcile/` → `workflows/dist/reconcile.js`) and the
config every checkout sees (`scripts/project-config.ts` → `scripts/project-config.mjs`). Everything else
is still JavaScript, and moves here one file at a time.

## How a file is built

1. **Types are erased** by Node's own stripper (`module.stripTypeScriptTypes`, Node 22.13+), which
   refuses what is not erasable (an enum, a namespace, a parameter property; `erasableSyntaxOnly` makes
   tsc say so first). The stripper blanks types with spaces; the build removes the holes, so
   `f(a: string): void {` reads `f(a) {` and a line that held only a type goes, with the comment just
   above it. It then proves, token for token (tree-sitter), that the result is the stripper's output.
2. **Comments** stay, or go through the engine build's stripper, which proves the same.
3. **Modules are merged**, dependencies first, into one scope: no renaming, no wrapper. Each module
   follows a `// ── src/<path>` line. The build refuses what one scope cannot hold: a top-level name
   declared in two modules, an import cycle, a default export, a renamed import, a re-export, and a global
   one module uses (`process`, `setTimeout`) that another binds at the top level, which one scope would
   hand it (tsc cannot see that: each source is a module there). Where a statement is removed or two
   modules meet, one that begins with `(`, `[` or a template keeps a `;` before it.
4. **The file is checked** for its runtime (above), then stamped: the sha256 of the build's format, the
   target and every source, which are listed, and the sha256 of the file's text above the stamp.

The output is not minified: it is the source, minus its types, readable line for line.

## Writing a source

- Relative imports name the `.ts` file: `import { shq } from './shell.ts'`. Types are imported with
  `import type` (or `type` on the name): `verbatimModuleSyntax` keeps an import that only brings types
  from becoming a runtime one.
- A top-level name is unique across the modules one target merges.
- A `workflow` entry exports `meta` (`satisfies WorkflowMeta`) and `function main(input: unknown)`; the
  build ends the file with `return main(args)`. The runtime's globals (`agent`, `parallel`, `pipeline`,
  `log`, `phase`, `args`, `budget`, `workflow`) are typed in `workflows/runtime.d.ts`.
- A `node` entry is a module like any other: its exports stay; its shebang stays the first line.
  `import.meta.url` is the built file's, so a path computed from it is computed from `out`.
- Each runtime has its project (`workflows/tsconfig.json`, `scripts/tsconfig.json`, both extending
  `tsconfig.base.json`: strict, `noUncheckedIndexedAccess`, unused names refused). A Workflow source sees
  no Node type, so a Node API in a stage is a type error.

## Moving a file here

1. Copy `x.mjs` to `src/<runtime dir>/x.ts`, add types, and run `npm run typecheck` until clean: each
   error is a real bug or a guard the types cannot see yet, so write the guard where they can see it
   (the first port had two of the second kind).
2. Add the target to `targets.json` and the built path to `.gitattributes` (`linguist-generated`).
3. `npm run build`, then compare the built file with the old one (`git diff`): it should differ only by
   its notice, its stamp and the fixes the types asked for. A file another file hashes (the harness
   manifest's `scripts/project-config.mjs`) needs that hash refreshed (`npm run harness:manifest`).
4. Run the tests: they run the built file.
