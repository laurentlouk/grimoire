// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · main's board as the baseline a PR is compared with
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma baseline --hub` records, per app, the board last built from main (spec D12: main is the
//  baseline) in `<out>/baseline/<app>/`:
//    baseline.json   which ref and commit it is, and when it was recorded
//    manifest.json   the capture's manifest
//    catalog.json    the board's catalog (what recapture's selection reads)
//    results/ trees/ the capture's journal and trees, so a PR's capture can start from them
//    images/ clips/  the images and clips the manifest names: the Changed view's "before"
//  It refuses an app whose repo is not on the ref, or whose board was not captured from the ref's
//  commit with a clean tree: a baseline is only ever main's. After a merge, `sigma baseline
//  --refresh` (refresh.ts) brings it up to main's HEAD, capturing again only what main changed.

import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { readHub, hubApp, type HubApp } from '../hub.ts'
import type { RecaptureBaseline } from '../recapture.ts'
import type { Manifest } from '../types.ts'
import { repoState } from './repo.ts'

/** `<out>/baseline/<app>/baseline.json`. */
export type BaselineInfo = { version: 1; app: string; ref: string; commit: string; treeHash: string; at: string }

export type BaselineReport = { apps: ({ name: string; recorded: string } | { name: string; skipped: string })[] }

/** Where an app's baseline lives. */
export const baselineDirOf = (out: string, app: string): string => path.join(out, 'baseline', app)

/** An app's baseline, or null when none was recorded. */
export function readBaseline(out: string, app: string): { dir: string; info: BaselineInfo; manifest: Manifest } | null {
  const dir = baselineDirOf(out, app)
  try {
    const info = JSON.parse(readFileSync(path.join(dir, 'baseline.json'), 'utf8')) as BaselineInfo
    const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as Manifest
    return { dir, info, manifest }
  } catch {
    return null
  }
}

/** What the Changed view says of a baseline. */
export const recaptureBaselineOf = (info: BaselineInfo): RecaptureBaseline => ({ ref: info.ref, commit: info.commit, at: info.at })

/** Copies the images and clips `manifest` names from one capture folder's to another's, those already there left. */
export function copyCaptureMedia(manifest: Manifest, from: string, to: string): void {
  const files = manifest.stories.flatMap((story) => [...(story.image === null ? [] : [path.join('images', `${story.image.hash}.png`)]), ...(story.clip === null ? [] : [path.join('clips', `${story.clip.hash}.mp4`)])])
  for (const file of new Set(files)) {
    const source = path.join(from, file)
    const target = path.join(to, file)
    if (!existsSync(source) || existsSync(target)) continue
    mkdirSync(path.dirname(target), { recursive: true })
    copyFileSync(source, target)
  }
}

/** Records one app's board as its baseline, refused (with why) unless its repo is on `ref` and the board was captured from its commit with a clean tree. */
export function recordBaseline(app: HubApp, out: string, ref: string, at: string, hubDir: string): BaselineReport['apps'][number] {
  const manifestFile = path.join(app.captureDir, 'manifest.json')
  const catalogFile = path.join(app.captureDir, 'site', 'data', 'catalog.json')
  if (!existsSync(manifestFile) || !existsSync(catalogFile)) return { name: app.name, skipped: `its board is not built: run sigma build --hub ${hubDir} on ${ref} first` }
  const repo = repoState(app.root)
  if (repo.branch !== ref) return { name: app.name, skipped: `its repo is on ${repo.branch ?? `a detached HEAD (${repo.commit.slice(0, 7)})`}, not ${ref}: check out ${ref}, capture and build its board, then record the baseline` }
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest
  if (manifest.commit !== repo.commit || manifest.dirty) {
    return { name: app.name, skipped: `its board was captured from ${manifest.commit.slice(0, 7)}${manifest.dirty ? ' with uncommitted changes' : ''}, not ${ref}'s ${repo.commit.slice(0, 7)}: capture and build it again on ${ref} first` }
  }
  const dir = baselineDirOf(out, app.name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  copyFileSync(manifestFile, path.join(dir, 'manifest.json'))
  copyFileSync(catalogFile, path.join(dir, 'catalog.json'))
  for (const folder of ['results', 'trees']) if (existsSync(path.join(app.captureDir, folder))) cpSync(path.join(app.captureDir, folder), path.join(dir, folder), { recursive: true })
  copyCaptureMedia(manifest, app.captureDir, dir)
  const info: BaselineInfo = { version: 1, app: app.name, ref, commit: repo.commit, treeHash: repo.tree, at }
  writeFileSync(path.join(dir, 'baseline.json'), `${JSON.stringify(info, null, 2)}\n`)
  return { name: app.name, recorded: dir }
}

/** Records main's board (or `ref`'s) as each app's baseline, or the one `app` names. */
export function runBaseline({ hub: hubDir, app, ref, now }: { hub: string; app: string | null; ref: string; now: () => Date }): BaselineReport {
  const hub = readHub(hubDir)
  const apps = app === null ? hub.apps : [hubApp(hub, app)]
  const at = now().toISOString()
  return { apps: apps.map((entry) => recordBaseline(entry, hub.out, ref, at, hub.hub)) }
}

/**
 * Puts an app's baseline back in its capture folder: its manifest, journal, trees and catalog, and
 * its images and clips. A recapture then starts from main's capture, so the states a PR does not
 * reach stand as main's, and before is main's.
 */
export function restoreBaseline(baselineDir: string, captureDir: string): void {
  const manifest = JSON.parse(readFileSync(path.join(baselineDir, 'manifest.json'), 'utf8')) as Manifest
  for (const folder of ['results', 'trees']) {
    rmSync(path.join(captureDir, folder), { recursive: true, force: true })
    if (existsSync(path.join(baselineDir, folder))) cpSync(path.join(baselineDir, folder), path.join(captureDir, folder), { recursive: true })
  }
  mkdirSync(path.join(captureDir, 'site', 'data'), { recursive: true })
  copyFileSync(path.join(baselineDir, 'manifest.json'), path.join(captureDir, 'manifest.json'))
  copyFileSync(path.join(baselineDir, 'catalog.json'), path.join(captureDir, 'site', 'data', 'catalog.json'))
  copyCaptureMedia(manifest, baselineDir, captureDir)
}
