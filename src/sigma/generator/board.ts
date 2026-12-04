// ════════════════════════════════════════════════════════════════════════════
//  sigma · the board of all apps: one page over each app's own board
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma build --hub` builds each app's board where it always lives (`<capture>/site/`), then
//  writes, in the hub's `out` folder:
//  - `index.html`: one tab per app and one link per section (screens, design system, assets),
//    showing that app's board in a frame. Static, opens from disk.
//  - `board.js`: the page's script.
//  - `board.json`: for agents, every app (its board, its catalog) and every component keyed by app
//    and source file (`<app>:<file>#<export>`), so two apps' same-named components never merge.

import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Platform } from '../types.ts'

/** One app as the board shows it; `site` is its board's page, relative to the board. */
export type BoardApp = {
  name: string
  kind: string
  platforms: Platform[]
  site: string
  catalog: { components: { id: string; name: string; file: string }[]; screens: { screens: unknown[] } }
  /** Captured states. */
  states: number
  /** Whether it was recaptured: its board has a Changed view. */
  changed: boolean
  /** Whether that Changed view is a PR's, against main's baseline (`sigma gate`): the board opens on it. */
  pr: boolean
}

export type BoardIndex = {
  version: 1
  apps: { name: string; kind: string; platforms: Platform[]; site: string; catalog: string; states: number; components: number; screens: number; changed: boolean; pr: boolean }[]
  components: { key: string; app: string; name: string; file: string }[]
}

/** What the board page and agents read: the apps, and every component keyed by app and source file. */
export const boardIndex = (apps: readonly BoardApp[]): BoardIndex => ({
  version: 1,
  apps: apps.map((app) => ({
    name: app.name,
    kind: app.kind,
    platforms: app.platforms,
    site: app.site,
    catalog: `${path.posix.dirname(app.site)}/data/catalog.json`,
    states: app.states,
    components: app.catalog.components.length,
    screens: app.catalog.screens.screens.length,
    changed: app.changed,
    pr: app.pr,
  })),
  components: apps.flatMap((app) => app.catalog.components.map((component) => ({ key: `${app.name}:${component.id}`, app: app.name, name: component.name, file: component.file }))),
})

const escapeBoardHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The board page: its styles, the apps inline (only what the page draws), then its script. */
export const boardHtml = ({ title, index }: { title: string; index: BoardIndex }): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeBoardHtml(title)} · Sigma</title>
<style>
:root { --bg: #17181b; --panel: #1f2125; --line: #34373d; --text: #e8e9ec; --muted: #9aa0aa; --accent: #4aa3ff; }
html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); font: 13px/1.4 -apple-system, system-ui, sans-serif; }
body { display: flex; flex-direction: column; }
.board-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 8px 14px; background: var(--panel); border-bottom: 1px solid var(--line); }
.board-bar h1 { font-size: 14px; margin: 0 8px 0 0; }
.board-apps, .board-views { display: flex; gap: 4px; }
.board-apps button { background: none; color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 4px 10px; cursor: pointer; font: inherit; }
.board-apps button small { color: var(--muted); margin-left: 6px; }
.board-apps button[aria-selected="true"] { border-color: var(--accent); color: var(--accent); }
.board-views a { color: var(--muted); text-decoration: none; padding: 4px 8px; border-radius: 6px; }
.board-views a[aria-current="page"] { color: var(--text); background: var(--line); }
iframe { flex: 1; width: 100%; border: 0; }
</style>
</head>
<body>
<script>window.SIGMA_BOARD=${JSON.stringify({ title, apps: index.apps.map((app) => ({ name: app.name, platforms: app.platforms, site: app.site, changed: app.changed, pr: app.pr })) }).replace(/</g, '\\u003c')};</script>
<script src="board.js"></script>
</body>
</html>
`

/** The board page's script, beside the built file: `tools/sigma/site/board.js`. */
const BOARD_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site', 'board.js')

/** Writes the board of `apps` into `out`; returns its page. */
export function writeBoard(out: string, title: string, apps: readonly BoardApp[]): string {
  const index = boardIndex(apps)
  mkdirSync(out, { recursive: true })
  writeFileSync(path.join(out, 'board.json'), `${JSON.stringify(index, null, 2)}\n`)
  writeFileSync(path.join(out, 'index.html'), boardHtml({ title, index }))
  copyFileSync(BOARD_SCRIPT, path.join(out, 'board.js'))
  return path.join(out, 'index.html')
}
