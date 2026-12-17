// ════════════════════════════════════════════════════════════════════════════
//  sigma · canvas · "commit the canvas?" before a PR merges (spec D6)
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma canvas --pr <branch or commit>`: what `land` asks before the owner merges a PR. Per app:
//  1. Its canvas must exist (`sigma.json`, from `sigma init`), and its repo must be at the PR's head,
//     with a clean tree: the canvas is drawn from that code's catalog, fonts and images.
//  2. The gate must have captured that head: the gate's stamp (`.sigma-green`) certifies its
//     committed tree for this app, and the capture folder holds a capture of that commit, clean.
//     Otherwise it says so, and `land` does not ask: a number not measured is never offered.
//  3. It draws the canvas from that capture (rewrite.ts): no new capture runs. The states whose tree
//     hash differs from `sigma.json`'s are the ones the canvas changes on, by kind (screen, component).
//  With `--write`, after the owner's yes, it writes them; with `--commit` too, it makes one local hub
//  commit naming the PR's branch and each app's commit (commit.ts). It refuses before writing anything
//  when the hub has other staged changes. Pushing is the owner's.

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { readHub, hubApp } from '../hub.ts'
import { commitOf, repoState } from '../gate/repo.ts'
import { STAMP_FILE, parseStamp } from '../gate/stamp.ts'
import { recaptureRecordFile, type RecaptureRecord } from '../recapture.ts'
import type { Manifest } from '../types.ts'
import type { ArtboardDrawer } from './artboard-compare.ts'
import type { CdnFetch } from './cdn.ts'
import { canvasCommitBlock, commitCanvas, type DrawnApp, type HubCommit } from './commit.ts'
import { designDirOf, readCanvasRecord } from './record.ts'
import { canvasChanges, takeDesignFolder } from './rewrite.ts'
import type { CanvasState } from './types.ts'

/** One app: skipped (with why), not gated at the PR's head, or what its canvas changes on (and, written, the files). */
export type CanvasPrApp =
  | { name: string; skipped: string }
  | { name: string; ungated: string }
  | { name: string; head: string; changed: { id: string; kind: CanvasState['kind'] }[]; written: string[]; removed: string[]; patched?: string[]; toDraw: string[]; left?: { id: string; why: string }[]; wrote: boolean }

export type CanvasPrReport = {
  /** `refused`: the hub has other staged changes, and nothing was written. */
  status: 'done' | 'refused'
  message: string
  ref: string
  apps: CanvasPrApp[]
  /** The hub commit, or why none was made; null when none was asked for or nothing changed. */
  commit: HubCommit | null
}

export type CanvasPrOptions = {
  hub: string
  app: string | null
  ref: string
  write: boolean
  commit: boolean
  fetch?: CdnFetch
  /** How long writing waits for another run's hold on an app's design folder, in ms (canvas/rewrite.ts). */
  folderWait?: number
  /** The browser each drawing the PR changes is corrected in as it is written (atomic.ts); none: each is left to draw. */
  drawer?: () => ArtboardDrawer
}

/** The capture folder's manifest; null when it has none. */
const prManifestOf = (captureDir: string): Manifest | null => {
  try {
    return JSON.parse(readFileSync(path.join(captureDir, 'manifest.json'), 'utf8')) as Manifest
  } catch {
    return null
  }
}

/** Whether the gate's capture left states at risk that nobody looked at (gate/steps.ts): the canvas then keeps standing for the commit it did, so `sigma update` still finds what it does not show yet. */
function leftUnchecked(captureDir: string): boolean {
  try {
    return ((JSON.parse(readFileSync(recaptureRecordFile(captureDir), 'utf8')) as RecaptureRecord).check?.left.length ?? 0) > 0
  } catch {
    return false
  }
}

/** Whether the gate captured the app at `head`: its stamp certifies the repo's tree for this app, and the capture folder holds that commit, clean. */
function gatedAt(app: { name: string; captureDir: string }, repo: { top: string; tree: string }, head: string): boolean {
  const file = path.join(repo.top, STAMP_FILE)
  const stamp = existsSync(file) ? parseStamp(readFileSync(file, 'utf8')) : null
  const manifest = prManifestOf(app.captureDir)
  return stamp !== null && stamp.tree === repo.tree && stamp.apps.includes(app.name) && manifest !== null && manifest.commit === head && !manifest.dirty
}

/** Says, per app, how many states the PR's gate capture changes on the canvas; writes and commits them when asked. */
export async function runCanvasPr(options: CanvasPrOptions): Promise<CanvasPrReport> {
  const { ref } = options
  const hub = readHub(options.hub)
  const apps = options.app === null ? hub.apps : [hubApp(hub, options.app)]
  const fetchOf: CdnFetch = options.fetch ?? ((url, init) => fetch(url, init))
  const designs = apps.map((app) => ({ name: app.name, dir: designDirOf(hub.design, app.name), commit: '' }))
  if (options.write && options.commit) {
    const block = canvasCommitBlock(hub.hub, designs)
    if (block !== null) return { status: 'refused', message: `${block}; nothing written`, ref, apps: [], commit: null }
  }
  const report: CanvasPrApp[] = []
  const drawn: DrawnApp[] = []
  // Writing, each app's design folder is held from its rewrite through the commit (rewrite.ts step 5).
  const releases: (() => void)[] = []
  try {
    for (const app of apps) {
      if (readCanvasRecord(hub.design, app.name) === null) {
        report.push({ name: app.name, skipped: `no ${path.join(designDirOf(hub.design, app.name), 'sigma.json')}: run sigma init on main first` })
        continue
      }
      const head = commitOf(app.root, ref)
      if (head === null) {
        report.push({ name: app.name, skipped: `its repo has no ${ref}` })
        continue
      }
      const repo = repoState(app.root)
      if (repo.commit !== head) {
        report.push({ name: app.name, skipped: `its repo is at ${repo.commit.slice(0, 7)}, not ${ref}'s ${head.slice(0, 7)}: check out ${ref}, then run again` })
        continue
      }
      if (repo.dirty.length > 0) {
        report.push({ name: app.name, skipped: `its repo has uncommitted changes: the canvas is drawn from ${ref}'s committed code, so commit them and run sigma gate first` })
        continue
      }
      if (!gatedAt(app, repo, head)) {
        report.push({ name: app.name, ungated: `no gate capture of ${ref} at ${head.slice(0, 7)}: run sigma gate on it first` })
        continue
      }
      if (options.write) {
        try {
          releases.push(takeDesignFolder(hub.design, app.name, options.folderWait === undefined ? {} : { wait: options.folderWait }))
        } catch (error) {
          // Another run holds the app's design folder past the wait: this app is left, the others go on.
          report.push({ name: app.name, skipped: `its canvas could not be drawn again: ${error instanceof Error ? error.message : String(error)}` })
          continue
        }
      }
      const { rewrite, kinds } = await canvasChanges(app, hub.design, { fetch: fetchOf, write: options.write, held: options.write, ...(leftUnchecked(app.captureDir) ? {} : { upTo: head }), ...(options.write && options.drawer !== undefined ? { drawer: options.drawer } : {}) })
      if ('skipped' in rewrite) {
        report.push({ name: app.name, skipped: rewrite.skipped })
        continue
      }
      report.push({ name: app.name, head, changed: rewrite.changed.map((id) => ({ id, kind: kinds.get(id) ?? 'screen' })), written: rewrite.written, removed: rewrite.removed, ...(rewrite.patched === undefined ? {} : { patched: rewrite.patched }), toDraw: rewrite.toDraw, ...(rewrite.left === undefined ? {} : { left: rewrite.left }), wrote: options.write })
      drawn.push({ name: app.name, dir: designDirOf(hub.design, app.name), commit: head })
    }
    const changed = report.some((entry) => 'wrote' in entry && entry.wrote && entry.written.length + entry.removed.length > 0)
    const commit = options.write && options.commit ? commitCanvas(hub.hub, drawn, ref, changed) : null
    return { status: 'done', message: '', ref, apps: report, commit }
  } finally {
    for (const release of releases.reverse()) release()
  }
}
