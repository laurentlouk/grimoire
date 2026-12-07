# Sigma: plan

**Spec:** [`docs/specs/2026-12-04-sigma-design.md`](../specs/2026-12-04-sigma-design.md) (approved 2026-12-04) · **Reference:** the reference app PR and the reference hub PR, frozen and never merged (D14) · **Seams:** agreed with the owner 2026-12-04

## Problem, in the owner's words

- The reference project's design canvas works, but it only works for the RN app.
- The goal is to abstract it into grimoire and generate everything for a project, whether it targets an app, a web app or both.
- The owner wants no Storybook requirement. In their words (2026-12-04): "on veut en fait que ça remplace le Figma" (what we actually want is for it to replace Figma).
- What it shows must come from the application itself.

## Solution, in the owner's words

- A Figma-like board, read-only, that can be changed through Claude.
- It is built from the application and set up by grimoire, which finds the apps and lists everything.
- Creative development is asked about, since it would pollute the board.
- The board is organised in sections, screens and components, with where and when each component is used.
- The work happens in the grimoire repo. The result lives in the project hub, not in the app.
- The reference project's canvas PRs are kept as the reference until Sigma does as well, or better.

## User stories

1. As the owner, I want Sigma to reproduce the reference project's canvas from grimoire, so that I can retire the project-only tool without losing anything.
2. As the owner, I want a report of every difference between Sigma's capture and the reference app PR's, so that I know nothing was missed.
3. As a project owner, I want the setup to find every app in my project and ask which to include, so that the board covers the whole product.
4. As a project owner, I want to be asked before creative-development surfaces are captured, so that the board shows only the UI.
5. As a designer, I want screens grouped in sections and every component's variants with where and when they appear, so that the board replaces Figma's frames and components.
6. As a project owner, I want the setup to find how each app gets its data and to ask before recording anything, so that Sigma is never intrusive.
7. As a reviewer, I want data-backed pages captured from replayed answers, so that the board is the same from one capture to the next.
8. As a developer, I want to copy an element's reference for Claude, so that Claude edits the right code and shows me before and after.
9. As a reviewer, I want a PR board opening on what changed, with before and after, so that I review UI changes visually.
10. As a developer, I want a warning when another open PR already touches the same screens, so that we avoid clashing changes.
11. As a project owner, I want the setup to run again as an update, so that new apps, routes and stories are picked up.
12. As a project owner with Storybook, I want my stories imported and never removed, so that existing work seeds the board.

## Seams

Agreed with the owner 2026-12-04, highest first.

1. **`sigma compare <reference> <capture>`.**
   - It compares two captures by content: stories, image hashes, trees, tokens, and the screens and components.
   - It lists every difference.
   - It is the acceptance seam against the reference app PR, used in every slice.
   - Tested in CI on fixture captures.
2. **The driver contract:** list states, open, settle, screenshot, collect the tree.
   - The core (settle loop, store, manifest, clips) is tested in CI through a fake driver, as the canvas's `captureAll` tests do.
   - The real RN and web drivers are verified locally (below).
3. **`sigma discover <hub>`.**
   - It returns a plan and writes nothing: apps, their kind, routes, Storybook, data sources and creative-development candidates.
   - Tested in CI on fixture repos: Expo with Storybook, Expo without, Next, and a hub listing two repos.
4. **The board generator:** manifest plus catalog in, site out.
   - Tested in CI on fixtures.
5. **Reference resolution:** a reference resolves to the component, its `file:line`, its styles and a crop.
   - Tested in CI on fixtures.

**How grimoire shapes the code.**

- **Built from TypeScript.** Sources live in `src/sigma/`. `scripts/build-ts.mjs` builds each entry into one `.mjs` under `tools/sigma/` that imports Node built-ins only (`src/README.md`).
- **Dependencies loaded at run time.** Playwright, `typescript` and the PNG decoder are loaded from the user cache by dynamic import after a pinned `npm ci --ignore-scripts`, as `tools/graph/lib/deps.mjs:129` loads web-tree-sitter.
- **The board's browser files** (`site/*.js`, `site.css`) are static assets, copied as they are.
- **The RN collector** ships as TypeScript source in `tools/sigma/app/`. Metro compiles it in the app's bundle (D8).
- **Tests.** Tests are `.test.mjs` files against the built files, run by `scripts/run-tests.mjs`, which gains `tools/sigma/tests`. The canvas's 50 Jest files are ported to this form, test by test.
- **Local verification.** Device and browser verification runs locally behind a stamp, never in hosted CI.
  - `npm run sigma:verify` writes `tools/sigma/.verify-green`, set to the committed tree hash.
  - A grimoire PR touching a driver carries it.
- **Release.** Every slice that changes the plugin bumps `.claude-plugin/plugin.json` and opens its CHANGELOG entry under that version (`## <version> — <title>`).

## Vertical slices, smallest first

The spec's six slices, with its first one split in two: the comparison ships first, because every later slice is judged by it.

### 1. The comparison, against the reference app PR itself (grimoire) · D14

- `src/sigma/compare/` ships, with the manifest and catalog readers it needs, ported from the canvas's `capture/manifest.ts` and `catalog/` types.
- `sigma compare` reports by section:
  - stories missing, or extra, per platform;
  - image hash changed;
  - tree changed (first differing path);
  - tokens added, removed or changed;
  - divergences;
  - screens and components.
- It reads a capture folder (`manifest.json`, catalog JSON, tree files).
- The version key is ignored by design.
- It exits non-zero on any difference not listed in an `--explained <file>` of reasons.
- `sigma` skill stub: `skills/sigma/SKILL.md`, with `compare` only.
- **Demo:** the reference app PR's capture compared with itself reports zero differences. The same capture with one image, one token and one tree node altered reports exactly those three.

### 2. Port at parity: the reference RN app built from grimoire (grimoire, the project hub, the RN app) · D1, D3, D8, D9, D14, D15

**grimoire**

- The canvas's generic code moves into `src/sigma/core/`, `src/sigma/catalog/` and `src/sigma/site/`, as the scout classified it. That covers the capture loop, settle, store, manifest, the version key (`capture/git.ts`, quarantine excluded), crops, clips and transcode, the catalog, the token inventory and the generator.
- **The RN driver**, in `src/sigma/drivers/rn/`:
  - simctl and adb (`devices.ts`, `discover.ts`, `prepare-device.ts`, `record.ts`);
  - Metro started with `EXPO_OVERRIDE_METRO_CONFIG` pointing to a config Sigma generates, which loads the app's `metro.config.js` and runs the collector before the main module;
  - the Storybook control-server source.
- **The in-app collector** moves to `tools/sigma/app/`: collector, fiber, root-fiber, paint, measure, hold-still, decorator, capture guards.
- **The reference project's specifics become config.** Data goes in the `sigma` block of the hub's `grimoire.config.json`: devices, bundle id, deep-link scheme, asset hosts, publish target, component levels, token files. Code goes in the hub's `sigma.config.ts`: fixtures, capture database, user-content stubs.
- `sigma discover`, first version: one RN app with Storybook. `sigma setup` writes the `sigma` block through `scripts/config-merge.mjs --write --approve`, never overwriting.
- **The setup's Metro check.** If `EXPO_OVERRIDE_METRO_CONFIG` is not honoured, it offers the generated in-app folder, with consent, a "do not edit" header and the plugin version.

**The project hub**

- A branch with the `sigma` block and `sigma.config.ts`.
- The `canvas:*` commands' replacement.
- A status note on `docs/specs/2026-11-29-design-canvas-design.md` and its plan, pointing to this spec: S3 deferred, S4 superseded by D12. This is the spec's docs-drift item.

**The RN app**

- A branch cut from the reference app PR's head.
- It keeps the stories and app changes, and removes `tools/design-canvas`.
- It keeps the `canvas:*` npm scripts only until the hub's commands replace them.

**Acceptance**

- `sigma compare` between the reference app PR's capture and Sigma's, on the same app commit, reports nothing unexplained, on both platforms.
- The 50 ported test files pass.
- `sigma:verify` is green.

**Demo:** the compare report, and the board published from the hub.

### 3. The webapp, pages without data (grimoire, the project hub) · D4, D5, D8

- **The web driver**, `src/sigma/drivers/web/`:
  - Playwright Chromium (downloaded once, after the owner says yes);
  - the project's dev server;
  - one state per route and viewport.
- **Settling** follows Playwright's screenshotter: animations off, caret hidden, `document.fonts.ready`, consecutive identical shots.
- **Collection** comes from an `addInitScript` collector:
  - `__REACT_DEVTOOLS_GLOBAL_HOOK__` for owners;
  - `getBoundingClientRect`;
  - a whitelist of computed styles;
  - classes, gradients and background URLs, `currentSrc`, pseudo-elements.
- It refuses a production build: names are minified.
- **`sigma discover`** gains:
  - Next routes (`src/app`, `app`, including `[lng]`-style segments);
  - several apps in one hub;
  - creative-development candidates (WebGL canvases, scroll-driven story folders);
  - the setup question for each.
- **Pages that need data are listed and skipped,** naming the source the next slice will cover.
- **Board.**
  - Sections from route groups.
  - Components extracted from screens, keyed by app and source file.
  - Variants deduplicated by image and tree.
  - Where and when each one is used.
  - Tokens from Tailwind 4's `@theme`, read with the project's own toolchain, with fluid `clamp()` values shown per viewport.
- **The reference project:** the webapp is added to the hub's `sigma` block. The scroll story (`src/components/story/`, the home page's story) is excluded, and its UI kept.
- **Demo:** the board shows the webapp's static pages and their UI components beside the app's, with the story absent.

### 4. Data, discovered and consented (grimoire, the project hub) · D7

- **`sigma discover`** finds data sources from env vars, HTTP clients and SDKs: GraphQL, REST, Sanity, gRPC, Firebase.
  - Each source has its seam, an env var, or "no seam".
- **The setup proposes a capture per source** and records only after a yes, from a local or dev backend the owner names. It refuses a production host.
- **The fixture server** replays recordings. A state is a named answer set (empty, filled, error). A replay miss fails the state, naming the request.
- **Recordings are scanned** for personal data before commit, and the owner chooses where they are stored.
- **The reference project:**
  - `API_GRAPHQL_URL` is recorded from the local stack.
  - Sanity is handled as the owner decides at setup.
  - The guild and profile pages appear, empty and filled.
- **Demo:** the setup's questions, then the guild and profile pages on the board.

### 5. Copy for Claude (grimoire) · D11

- **Element references:** app, screen, state, element path. Every element on the board has a "copy for Claude" button.
- **MCP tools** in a `sigma` server beside the graph's in `.mcp.json`. They resolve a reference to the component, `file:line` (the React owner's source), computed styles and a crop.
- **`sigma recapture`** captures only the states whose imports reach changed files. The board shows before and after.
- **Demo:** Claude changes a button's padding from a copied reference, and the board shows before and after.

### 6. Gate, PR diff and other open PRs (grimoire, the project hub) · D12

- **`sigma gate`:**
  - refuses a dirty tree;
  - takes a machine lock with a wait;
  - captures and publishes;
  - writes the stamp, set to the committed tree hash, plus the preview URL;
  - writes no stamp if the tree changed mid-run.
- **A PreToolUse hook** blocks `gh pr create` on UI changes without a fresh stamp. It is registered in the hub, with tests.
- **Main is the baseline,** recorded by `sigma baseline` run on `main`. "Changed in this PR" shows before and after, naming the baseline and its date.
- **Other open PRs.**
  - `gh` lists the open PRs. Their changed files are mapped to states through imports.
  - Each affected state gets a badge "also changed in #NNN".
  - The board shows when this was computed.
  - The gate prints a non-blocking warning.
  - A fork PR or a missing `gh` skips this with a note.
- **The project hub:**
  - the convention doc;
  - Workflow rule 7's instance, replacing the canvas gate the old S4 planned;
  - the gate in `grimoire.config.json`.
- **Demo:** a UI PR is blocked without a stamp. Its board shows before and after, plus a badge for another PR touching the same component.

### 7. The RN app's screens without Storybook (grimoire, the project hub) · D3, D7

- **The RN driver** opens routes by deep link (expo-router), with the data replayed as in slice 4.
- **gRPC streams** are recorded and replayed, or the screens that need them stay on Storybook states. The slice decides from a measured attempt (spec, edge cases).
- **The reference project:** app screens without a story appear. The Screens view's gaps shrink.
- **Demo:** an app screen with no story is on the board.
- **Built (2026-12-04):** `sigma capture --source routes`, the capture config's `routes` block (route scenarios, the hub's project module), the runtime's route mode (CONTRACT.md). The gRPC stream has no seam (its address is compiled into the native client): its routes stay on stories (spec D7). Device verification is the orchestrator's run.

## After v1

These are not planned here:

- comments (D13);
- flows and motion (the reference project's S6 and S7);
- Figma retirement;
- dropping Storybook from the RN app.

## Closing the reference

- The reference app PR and the reference hub PR close unmerged when slice 2's compare is clean and the owner judges Sigma as good or better.
- The app branch and the hub integration are what merge.
- Slices 3 to 7 need no reference: they add what the canvas never had.
