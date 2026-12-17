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
//    tree-hashes.json  each captured state's tree hash (canvas/hash.ts), by `<platform>/<id>`, read
//                    with main's bytes: what "changed" is measured against (spec D1)
//    not-checked.json  each state whose capture is older than the baseline, with the commit it is of: main
//                    changed code it uses since, and the refresh left it as it was (spec
//                    2026-12-17-sigma-own-first D5); absent when there is none
//  No picture and no clip: main keeps none (spec D1). A PR's pictures live in its own feature's
//  capture folder (capture/pictures.ts), and a change's "before" is main's canvas.
//  It refuses an app whose repo is not on the ref, or whose board was not captured from the ref's
//  commit with a clean tree: a baseline is only ever main's. After a merge, `sigma baseline
//  --refresh` (refresh.ts) brings it up to main's HEAD, capturing again only what main changed.

import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { CdnFetch } from '../canvas/cdn.ts'
import { treeHashesOf } from '../canvas/hash.ts'
import type { Catalog } from '../catalog/types.ts'
import { readBuildConfig } from '../config.ts'
import { readTreeOf } from '../generator/site.ts'
import { readHub, hubApp, type HubApp } from '../hub.ts'
import type { RecaptureBaseline } from '../recapture.ts'
import { byCodePoint, type CollectedTree, type Manifest } from '../types.ts'
import { repoState } from './repo.ts'

/** `<out>/baseline/<app>/baseline.json`. */
export type BaselineInfo = { version: 1; app: string; ref: string; commit: string; treeHash: string; at: string }

export type BaselineReport = { apps: ({ name: string; recorded: string } | { name: string; skipped: string })[] }

/** Where an app's baseline lives. */
export const baselineDirOf = (out: string, app: string): string => path.join(out, 'baseline', app)

/** Each captured state's tree hash, by `<platform>/<id>`. */
export type TreeHashes = Record<string, string>

/** Where a baseline keeps its tree hashes. */
export const TREE_HASHES_FILE = 'tree-hashes.json'

/** An app's baseline, or null when none was recorded. `hashes` is empty for one recorded before tree hashes. */
export function readBaseline(out: string, app: string): { dir: string; info: BaselineInfo; manifest: Manifest; hashes: TreeHashes } | null {
  const dir = baselineDirOf(out, app)
  try {
    const info = JSON.parse(readFileSync(path.join(dir, 'baseline.json'), 'utf8')) as BaselineInfo
    const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as Manifest
    const file = path.join(dir, TREE_HASHES_FILE)
    const hashes = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as TreeHashes) : {}
    return { dir, info, manifest, hashes }
  } catch {
    return null
  }
}

/** The `<platform>/<id>` key a state is known by in a baseline's tree hashes. */
export const stateKey = (story: { platform: string; id: string }): string => `${story.platform}/${story.id}`

/** The tree hash of each captured state of a capture folder, with the app's bytes as they are (canvas/hash.ts). */
export async function captureTreeHashes(app: HubApp, captureDir: string, manifest: Manifest, catalog: Pick<Catalog, 'tokens'>, fetch: CdnFetch): Promise<TreeHashes> {
  const treeOf = readTreeOf(captureDir)
  const trees = new Map<string, CollectedTree>()
  for (const story of manifest.stories) {
    if (story.status !== 'captured') continue
    const tree = treeOf(story)
    if (tree !== null) trees.set(stateKey(story), tree)
  }
  const hashes = await treeHashesOf(app, { assetsDir: readBuildConfig(app.buildConfig).tokens.assetsDir, fonts: catalog.tokens.fonts, trees, fetch })
  return Object.fromEntries([...hashes].sort(([a], [b]) => byCodePoint(a, b)))
}

// ── the states a refresh left as they were ──

const NOT_CHECKED_FILE = 'not-checked.json'

/** The states of a baseline whose capture is older than it, each with the commit it is of, by `<platform>/<id>`: main changed code they use since, and nobody captured them again. */
export type NotChecked = Record<string, string>

export function readNotChecked(baselineDir: string): NotChecked {
  const file = path.join(baselineDir, NOT_CHECKED_FILE)
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as NotChecked) : {}
}

/** Of a baseline's marked states, those the capture folder still holds as the baseline does: one captured since is no older than the board. */
const stillOlder = (marks: NotChecked, baselineDir: string, captureDir: string): NotChecked => {
  const resultIn = (dir: string, key: string): string | null => {
    const file = path.join(dir, 'results', `${key}.json`)
    return existsSync(file) ? readFileSync(file, 'utf8') : null
  }
  return Object.fromEntries(Object.entries(marks).filter(([key]) => resultIn(baselineDir, key) !== null && resultIn(baselineDir, key) === resultIn(captureDir, key)))
}

/** Writes them beside the baseline; none, and the file goes. */
export function writeNotChecked(baselineDir: string, states: NotChecked): void {
  const file = path.join(baselineDir, NOT_CHECKED_FILE)
  const keys = Object.keys(states).sort(byCodePoint)
  if (keys.length === 0) rmSync(file, { force: true })
  else writeFileSync(file, `${JSON.stringify(Object.fromEntries(keys.map((key) => [key, states[key]])), null, 2)}\n`)
}

/** What a recapture's record says of a baseline. */
export const recaptureBaselineOf = (info: BaselineInfo): RecaptureBaseline => ({ ref: info.ref, commit: info.commit, at: info.at })

/**
 * Records one app's board as its baseline, refused (with why) unless its repo is on `ref` and the board
 * was captured from its commit with a clean tree. `notChecked`: the states whose capture is older; by
 * default those of the baseline it replaces, when that is of the same commit and they were not captured since.
 */
export async function recordBaseline(app: HubApp, out: string, ref: string, at: string, hubDir: string, fetch: CdnFetch, notChecked?: NotChecked): Promise<BaselineReport['apps'][number]> {
  const manifestFile = path.join(app.captureDir, 'manifest.json')
  const catalogFile = path.join(app.captureDir, 'site', 'data', 'catalog.json')
  if (!existsSync(manifestFile) || !existsSync(catalogFile)) return { name: app.name, skipped: `its board is not built: run sigma build --hub ${hubDir} on ${ref} first` }
  const repo = repoState(app.root)
  if (repo.branch !== ref) return { name: app.name, skipped: `its repo is on ${repo.branch ?? `a detached HEAD (${repo.commit.slice(0, 7)})`}, not ${ref}: check out ${ref}, capture and build its board, then record the baseline` }
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest
  if (manifest.commit !== repo.commit || manifest.dirty) {
    return { name: app.name, skipped: `its board was captured from ${manifest.commit.slice(0, 7)}${manifest.dirty ? ' with uncommitted changes' : ''}, not ${ref}'s ${repo.commit.slice(0, 7)}: capture and build it again on ${ref} first` }
  }
  // Read with main's bytes, before anything is replaced: a later PR's are measured against them.
  const hashes = await captureTreeHashes(app, app.captureDir, manifest, JSON.parse(readFileSync(catalogFile, 'utf8')) as Pick<Catalog, 'tokens'>, fetch)
  const dir = baselineDirOf(out, app.name)
  const older = notChecked ?? (readBaseline(out, app.name)?.info.commit === repo.commit ? stillOlder(readNotChecked(dir), dir, app.captureDir) : {})
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  copyFileSync(manifestFile, path.join(dir, 'manifest.json'))
  copyFileSync(catalogFile, path.join(dir, 'catalog.json'))
  for (const folder of ['results', 'trees']) if (existsSync(path.join(app.captureDir, folder))) cpSync(path.join(app.captureDir, folder), path.join(dir, folder), { recursive: true })
  writeFileSync(path.join(dir, TREE_HASHES_FILE), `${JSON.stringify(hashes, null, 2)}\n`)
  const info: BaselineInfo = { version: 1, app: app.name, ref, commit: repo.commit, treeHash: repo.tree, at }
  writeFileSync(path.join(dir, 'baseline.json'), `${JSON.stringify(info, null, 2)}\n`)
  writeNotChecked(dir, older)
  return { name: app.name, recorded: dir }
}

/** Records main's board (or `ref`'s) as each app's baseline, or the one `app` names. `fetch` reads the asset CDN's images a tree hash covers: Node's own by default. */
export async function runBaseline({ hub: hubDir, app, ref, now, fetch: fetchOf }: { hub: string; app: string | null; ref: string; now: () => Date; fetch?: CdnFetch }): Promise<BaselineReport> {
  const hub = readHub(hubDir)
  const apps = app === null ? hub.apps : [hubApp(hub, app)]
  const at = now().toISOString()
  const reports: BaselineReport['apps'] = []
  for (const entry of apps) reports.push(await recordBaseline(entry, hub.out, ref, at, hub.hub, fetchOf ?? ((url, init) => fetch(url, init))))
  return { apps: reports }
}

/**
 * Puts an app's baseline back in its capture folder: its manifest, journal, trees and catalog. A
 * recapture then starts from main's capture, so the states a PR does not reach stand as main's. Its
 * pictures are not touched: they are the feature's (capture/pictures.ts), and main keeps none.
 */
export function restoreBaseline(baselineDir: string, captureDir: string): void {
  for (const folder of ['results', 'trees']) {
    rmSync(path.join(captureDir, folder), { recursive: true, force: true })
    if (existsSync(path.join(baselineDir, folder))) cpSync(path.join(baselineDir, folder), path.join(captureDir, folder), { recursive: true })
  }
  mkdirSync(path.join(captureDir, 'site', 'data'), { recursive: true })
  copyFileSync(path.join(baselineDir, 'manifest.json'), path.join(captureDir, 'manifest.json'))
  copyFileSync(path.join(baselineDir, 'catalog.json'), path.join(captureDir, 'site', 'data', 'catalog.json'))
}
