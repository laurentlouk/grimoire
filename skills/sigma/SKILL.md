---
name: sigma
description: Sigma, the project's design board built from its code - read-only, made from what the apps really render, and changed only through Claude. Use when the user pastes a sigma:// reference copied from the board, says "copy for Claude", "recapture what changed", "show before and after", "build the board of all apps", "compare two captures", "is the new board the same as the old one", "what changed between these captures", "sigma compare", or "/grimoire:sigma". Today it compares two capture folders by content and lists every difference; capturing, setup and publishing arrive in later releases. Not for the code graph (graph) or a visual check of one change on the real app (verify).
---

# Sigma: the design board, built from the code

Sigma replaces Figma in the long run: a read-only board of what each app really renders, where every change goes through Claude, which edits the code. Its spec is `docs/specs/2026-12-04-sigma-design.md` in the plugin.

This release ships one command, `compare`. The capture engine, the setup and the board come next, slice by slice (the plan: `docs/plans/2026-12-04-sigma-plan.md`).

## Compare two captures

A capture folder holds:
- `manifest.json`: one record per story and platform;
- the tree file each record names;
- the catalog, at `site/data/catalog.json` or `catalog.json`.

```sh
node <plugin root>/tools/sigma/sigma.mjs compare <reference> <capture>
node <plugin root>/tools/sigma/sigma.mjs compare <reference> <capture> --explained explained.json
node <plugin root>/tools/sigma/sigma.mjs compare <reference> <capture> --json
```

- **What is compared:** the stories on each platform, their image hashes, their trees (the first differing path), the platforms' devices and counts, and every catalog section (components, screens, tokens, divergences, assets).
- **What is not:** what a run stamps on its output. That means the commit, the tree hash, the dirty flag, the version key, timings, and where a tree file sits.
- **The plugin root** is the directory two levels above this `SKILL.md`.

Exit codes:
- `0` when there is no difference, or every one is explained.
- `1` when one is not.
- `2` on a bad call, or a folder without `manifest.json`.

## Capture a web app

A web app's capture config says `"platform": "web"`. `sigma setup` drafts one for a Next or Vite app.

```sh
node <plugin root>/tools/sigma/sigma.mjs install-browser          # says what it would download, and where
node <plugin root>/tools/sigma/sigma.mjs install-browser --yes    # only after the user said yes (~250 MB)
node <plugin root>/tools/sigma/sigma.mjs capture --hub <hub> --app <app root> --config <web capture config>
node <plugin root>/tools/sigma/sigma.mjs build <capture> --app <app root> --config <build config>
```

- **Ask before the download.** Chromium is about 250 MB. Run `install-browser` without `--yes`, show the user what it says, and pass `--yes` only after a yes.
- **Sigma starts the app's dev server itself** and stops it at the end. It refuses a production build: component names are minified there.
- **Each page is captured in each locale and viewport.** A page that needs data is captured in each data scenario that names it. A page that reaches a folder the board leaves out, or data nothing replays, is listed with why and not captured.
- **The board's components come from the pages,** each look a variant, with every state it is seen in.

## Data: record once, replay at every capture

A page that needs data is drawn from recorded answers, never from a running backend (spec D7).

```sh
node <plugin root>/tools/sigma/sigma.mjs setup --hub <hub>      # asks, per data source, before anything is recorded or redirected
node <plugin root>/tools/sigma/sigma.mjs record --hub <hub> --app <name> --source <id> --scenario <name> --from <local or dev backend>
```

- **Ask, never assume.** Setup's consent question is the owner's to answer. Never answer yes for them, and never pass `--yes` to say it: `--yes` records every source as declined.
- **Record only from the backend the owner names**, local or dev. Sigma refuses any other host; a dev backend under another name goes in the source's `devHosts`, on the owner's word.
- **While recording,** start the app with its seam pointed at the proxy the command prints, open the pages of the scenario, then Ctrl-C.
- **Personal data blocks the write.** Show the owner `findings.json`. Add `redact` rules to the source (`{ "path": "$.data.user.email", "replace": "someone@example.invalid" }` or a `pattern`) and record again. Pass `--accept-findings` only on the owner's yes.
- **A scenario is a folder of answers** in the source's store: `default`, then `empty`, `error` and others over it. A file is checked strictly, and can be written by hand.
- **The capture config's `data.scenarios`** name the pages each scenario is captured on, with the values of their dynamic segments: `{ "name": "filled", "pages": [{ "route": "/[lng]/orbit/[[...slug]]", "params": { "slug": ["o1"] } }] }`.
- **A replay miss fails the state**, naming the request. The recording is stale: record that scenario again, with consent.
- **A source with no seam stays off the board.** Sigma never edits the app: tell the owner what the source would need.

## One board for every app

```sh
node <plugin root>/tools/sigma/sigma.mjs build --hub <hub>
```

- **It reads the hub's `sigma` block.** Each captured app is built where its capture lives (`<capture>/site/`). An app not captured yet is named and left out.
- **The board of all apps** is `<out>/index.html`: one tab per app, and its screens, design system, assets, and Changed once recaptured.
- **`<out>/board.json`** is for agents. It keys every component by app and source file, `<app>:<file>#<export>`, so two apps' `Button` never merge.

## Copy for Claude

Every element of the board has a reference. The inspect panel shows it, with a **Copy for Claude** button.

```text
sigma://<app>/<platform>/<state>#<element path>  Button · components/molecules/button/button.tsx:32 · RCTView 402×44 pt
```

- **The reference** names the app (its name in the `sigma` block), the platform (`ios`, `android`, `web`), the state (story or page id) and the element path.
- **The element path** starts at the nearest unique `testID` (`@save-button`), else at the root. Each step is the host type, `Owner:type` where a component starts, and `[n]` for the n-th sibling of that name. A recapture of unchanged code gives the same path.
- **The summary after it** is for the person. Any text after the reference is ignored.

When the user pastes a reference, use the `sigma` MCP tools (`mcp__plugin_grimoire_sigma__*`):

1. **`sigma_resolve`** with the reference. It answers:
   - the component and its `file:line`: the nearest owner the app declares;
   - the owners chain, each with its place, or none for a library's;
   - the element as captured: type, testID, text, classes, box, computed style, children;
   - a crop of the screenshot, as an image and a file.
2. **Read the code at `file:line`** before editing. The crop and the style say what it looks like now.
3. **Edit the code.** The board is read-only. Claude is the only way to change it.
4. **`sigma_states`** with the changed files says which states the change reaches.
5. **Recapture** (below), and point the user at the Changed view.

- **`sigma_find`** finds a component by name, or an element by its text, testID or owner, each with its reference. Use it when a reference no longer resolves: the screen changed since it was copied.
- **`sigma_status`** lists each app, its capture and board, and its last recapture.

## Recapture what a change reaches

```sh
node <plugin root>/tools/sigma/sigma.mjs states --hub <hub> [--app <name>] [--since <git ref>]     # what a change reaches, as JSON
node <plugin root>/tools/sigma/sigma.mjs recapture --hub <hub> [--app <name>] [--since <git ref>] [--dry-run]
```

- **The changed files** differ from `--since` (default `HEAD`: the uncommitted ones), new files included. `--files a,b` names them instead.
- **The states captured again** are those whose imports reach a changed file:
  - a story through its stories file and Storybook's preview;
  - a page through its page file and every layout above it;
  - every state, for a token file (the Tailwind config, a theme stylesheet).
- **The others keep their capture.** Out of the change's reach, they are carried into the new code version.
- **Before and after** are recorded in `<capture>/recaptures/latest.json`. The boards are rebuilt, with a **Changed** view: each state's images side by side.
- **A failed capture records nothing.** Its exit code is the run's.
- **A React Native recapture runs on the devices.** Never start one while another capture is running on the simulators.

## Explain a difference, never hide it

A difference between a reference and a new capture is a bug, until a reason says otherwise. Write the reason in the explanations file, a JSON list:

```json
[{ "section": "images", "key": "ios/atoms-button--primary", "reason": "the simulator's font hinting changed with iOS 27.2" }]
```

- `section` and `key` are what the report prints.
- The report keeps listing every explained difference, with its reason. Nothing is filtered out.
- Never explain a difference you have not looked at: open both images or both trees first.
