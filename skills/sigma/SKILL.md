---
name: sigma
description: Sigma, the project's design board built from its code - read-only, made from what the apps really render, and changed only through Claude. Use when the user says "compare two captures", "is the new board the same as the old one", "what changed between these captures", "sigma compare", or "/grimoire:sigma". Today it compares two capture folders by content and lists every difference; capturing, setup and publishing arrive in later releases. Not for the code graph (graph) or a visual check of one change on the real app (verify).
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
- **Each page is captured in each locale and viewport.** A page that needs data, or reaches a folder the board leaves out, is listed with why and not captured.
- **The board's components come from the pages,** each look a variant, with every state it is seen in.

## Explain a difference, never hide it

A difference between a reference and a new capture is a bug, until a reason says otherwise. Write the reason in the explanations file, a JSON list:

```json
[{ "section": "images", "key": "ios/atoms-button--primary", "reason": "the simulator's font hinting changed with iOS 27.2" }]
```

- `section` and `key` are what the report prints.
- The report keeps listing every explained difference, with its reason. Nothing is filtered out.
- Never explain a difference you have not looked at: open both images or both trees first.
