# Plan: Sigma device views

Spec: `docs/specs/2026-12-12-sigma-device-views-design.md`. One PR, one release (0.125.0). Each task is test first.

## S1. A screen captured at a view's size (D1, D3, D4)

1. **The config's `views`.** Parsed and checked: name, label, device, screen; a repeated or malformed name and a size under 1 named. `HubApp.views` gives each view with its folder. (`src/sigma/config.ts`, `src/sigma/views.ts`, `src/sigma/hub.ts`, `rn-views.test.mjs`)
2. **The lit screen.** `litDisplayOf` reads `devicectl`'s JSON: the lit screen's id and its size in points, turned or not. `viewTargetOf` refuses another size, naming the view and both. (`src/sigma/drivers/rn/view.ts`, `rn-views.test.mjs`)
3. **The capture on a view.** `--view` on `sigma capture`; the screenshot's `--display`; no clip; a state in another window fails with `window`. (`run.ts`, `route-run.ts`, `devices.ts`, `cli.ts`)

## S2. The views on the canvas (D2, D5, D6, D7)

4. **The writer draws the views:** beside their screen, in one row; `sigma.json`'s `view`, `of` and `base`; the brief and its seed. With no view, the same bytes as before. (`writer.ts`, `screens.ts`, `input.ts`, `brief.ts`, `views.test.mjs`)
5. **Carried with no capture at hand:** frames and the images they show, byte for byte; dropped with their screen or their config. (`rewrite.ts`, `init.ts`)
6. **Read back:** `compare-artboard`, `sigma_resolve` and `sigma_find` find a view's state in its folder; the compare leaves the view's `statusBar` out. (`artboard-compare.ts`, `mcp/tools.ts`)

## S3. One command, one step of the chain (D4, D8)

7. **`sigma views`:** its list; `--capture` chooses and captures; `--write` writes, and refuses when the base would change. (`src/sigma/canvas/views.ts`, `cli.ts`)
8. **The chain:** `sigma init --status` counts the views and names the step, after `twins`; the cleanup deletes their pictures. (`status.ts`, `init.ts`)
9. **Docs and release:** the sigma skill, `CHANGELOG.md` and `plugin.json` 0.125.0, the harness manifest, `npm run build`, `npm run check`.
