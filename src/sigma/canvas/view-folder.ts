// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · a device view's capture folder: which screen each of its states was taken beside
// ════════════════════════════════════════════════════════════════════════════
//
//  A view captures into `<outDir>--<view>/` (views.ts) like any capture: its journal holds each
//  state's last result, its trees each captured one's. `view.json` beside them keeps, per state, the
//  tree hash its screen had on the canvas when the view captured it (spec 2026-12-12-sigma-device-views
//  D5), and the view's window then. The canvas draws a state of the view only beside that same screen:
//  one whose screen changed since is stale, and captured again by `sigma views --capture` (views.ts).
//  A view given another window in the config has captured nothing yet: its folder is of the old one.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createFsStore } from '../capture/store.ts'
import type { StoryResult } from '../capture/types.ts'
import type { CollectedTree } from '../types.ts'
import type { ViewFolder } from '../views.ts'

const viewFile = (dir: string): string => path.join(dir, 'view.json')

/** Each state of a view's folder, with the tree hash its screen had when it was captured; null when the folder is of no capture of the view at its window. */
export function viewBasesOf(view: ViewFolder): Map<string, string> | null {
  try {
    const { version, screen, base } = JSON.parse(readFileSync(viewFile(view.dir), 'utf8')) as { version?: unknown; screen?: { width?: unknown; height?: unknown }; base?: unknown }
    if (version !== 1 || typeof base !== 'object' || base === null || screen?.width !== view.screen.width || screen.height !== view.screen.height) return null
    return new Map(Object.entries(base).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  } catch {
    return null
  }
}

/** Records them, whole: into a temp beside the file, renamed into place. */
export function writeViewBases(view: ViewFolder, bases: ReadonlyMap<string, string>): void {
  mkdirSync(view.dir, { recursive: true })
  const temp = `${viewFile(view.dir)}.tmp`
  writeFileSync(temp, `${JSON.stringify({ version: 1, screen: { width: view.screen.width, height: view.screen.height }, base: Object.fromEntries([...bases].sort(([a], [b]) => (a < b ? -1 : 1))) }, null, 2)}\n`)
  renameSync(temp, viewFile(view.dir))
}

/**
 * Makes a view's folder ready to capture `states`, for `sigma views --capture` and the gate alike: a
 * folder of another window, or of no capture of the view, is emptied first; then each state's result,
 * tree and recorded screen go, unless `keep` keeps it. The screens recorded for the others stay. Returns
 * them, as `view.json` now holds them.
 */
export function clearOnView(view: ViewFolder, states: readonly string[], keep: (state: string, bases: ReadonlyMap<string, string>) => boolean = () => false): Map<string, string> {
  const recorded = viewBasesOf(view)
  if (recorded === null) for (const held of ['results', 'trees', 'images']) rmSync(path.join(view.dir, held), { recursive: true, force: true })
  const bases = new Map(recorded ?? [])
  for (const state of states) {
    if (keep(state, bases)) continue
    bases.delete(state)
    rmSync(path.join(view.dir, 'results', 'ios', `${state}.json`), { force: true })
    rmSync(path.join(view.dir, 'trees', 'ios', `${state}.json`), { force: true })
  }
  writeViewBases(view, bases)
  return bases
}

/** A state a view captured, or failed to: its result, its screen's tree hash then, and its tree when it was captured. */
export type HeldOnView = { story: StoryResult; base: string; tree: CollectedTree | null }

/** What a view's folder holds of each state whose screen it records. */
export function heldOnView(view: ViewFolder): HeldOnView[] {
  const bases = viewBasesOf(view)
  return createFsStore(view.dir)
    .list('ios')
    .flatMap((story): HeldOnView[] => {
      const base = bases?.get(story.id)
      if (base === undefined) return []
      if (story.status !== 'captured') return [{ story, base, tree: null }]
      // A captured state whose tree is gone is as good as never captured.
      const file = path.join(view.dir, story.tree ?? '')
      return story.tree === null || !existsSync(file) ? [] : [{ story, base, tree: JSON.parse(readFileSync(file, 'utf8')) as CollectedTree }]
    })
}
