// ════════════════════════════════════════════════════════════════════════════
//  sigma · a capture folder's pictures, kept by feature (spec D1)
// ════════════════════════════════════════════════════════════════════════════
//
//  No picture is kept past its feature: main's baseline keeps trees and tree hashes only
//  (gate/baseline.ts), and the pictures and clips a preview, the gate or a video needs live in the
//  capture folder of the feature that took them. A feature is the app repo's branch, by its exact
//  name; a detached HEAD is `detached:<commit>` (git refuses `:` in a branch name, so no branch is
//  ever named so).
//    <dir>/images/, <dir>/clips/       the pictures of the feature that captures here now, the one
//                                      `<dir>/pictures.json` names: the store writes them there
//                                      (store.ts), and every reader reads them there
//    <dir>/features/<folder>/          another feature's pictures, set aside while it does not
//      feature.json                    capture: its exact name, since the folder's name is its safe
//      images/, clips/                 name plus 8 hex of that name's sha256 (`a/b`, `a-b` apart)
//  Before a capture of a feature starts (resume.ts `markCapture`, recapture.ts), the pictures of the
//  feature that captured last are set aside under its folder, and the new feature's own are put
//  back: a stopped capture of it resumes with what it took. A folder from before features, with
//  pictures and no `pictures.json`, is taken as the starting feature's. Each step is a rename, and a
//  folder's `feature.json` is written before anything moves into it, so a run that stops part way
//  leaves every picture under one feature's name, and the next switch finishes it.
//  Slice 2 named a feature by its safe name alone (`pictures.json` version 1, folders with no
//  `feature.json`). Such a name is read as the one branch, local or on a remote, whose safe name it
//  is, and moved to that branch's folder; as itself when no branch has it (its branch is gone). One
//  that two live branches could have written is left where it is, named in a note, never deleted.
//  Deleting a done feature's pictures is `sigma baseline --refresh`'s (spec D6, `deleteDonePictures`).
//  A branch is done when GitHub says its latest PR merged or was closed (`gh pr list --state all
//  --head <branch>`): a squash merge leaves no ancestry, and a branch cut from main and not yet
//  committed to is an ancestor of main, so ancestry alone never deletes. A branch with no PR is
//  kept. Without gh (not installed, signed out, not a GitHub remote, a failed call) only a branch
//  gone here and on every remote is done; each other one is kept with a note. A detached HEAD is
//  done when its commit is gone, or is on main. Never done: the feature checked out now, and main.

import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { GhRunner } from '../gate/others.ts'
import { byCodePoint } from '../types.ts'

/** The two kinds of picture a capture takes, each its own folder: `images/<hash>.png`, `clips/<hash>.mp4`. */
export const PICTURE_FOLDERS = ['images', 'clips'] as const

/** Where a capture folder names the feature whose pictures are in `images/` and `clips/`. */
export const PICTURES_FILE = 'pictures.json'

/** Where other features' pictures are set aside, one folder each. */
export const FEATURES_FOLDER = 'features'

/** In each folder of `features/`: the feature whose pictures it holds, by its exact name. */
export const FEATURE_FILE = 'feature.json'

/** Version 2 names the exact feature; version 1 (slice 2) named its safe name. */
type PicturesMark = { version: 1 | 2; feature: string }
type FeatureMark = { version: 1; feature: string }

/** How slice 2 named a branch's folder: every character but letters, digits, `.`, `_` and `-` made `-`. */
const featureSafeName = (name: string): string => name.replace(/[^A-Za-z0-9._-]/g, '-')

/** The folder a feature's pictures are set aside in: its safe name (at most 80 characters), then 8 hex of its exact name's sha256. */
export const featureFolder = (feature: string): string => `${featureSafeName(feature).slice(0, 80)}-${createHash('sha256').update(feature).digest('hex').slice(0, 8)}`

/** Runs git in `root`: its output, trimmed; null when it fails. */
function picturesGit(root: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch {
    return null
  }
}

/** Whether git in `root` exits 0. */
const picturesGitOk = (root: string, args: string[]): boolean => spawnSync('git', args, { cwd: root, stdio: 'ignore' }).status === 0

/** The feature the app repo at `root` is on: its exact branch, else `detached:<commit>`; null outside git. */
export function featureOf(root: string): string | null {
  const branch = picturesGit(root, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (branch === null) return null
  if (branch !== 'HEAD') return branch
  const commit = picturesGit(root, ['rev-parse', 'HEAD'])
  return commit === null ? null : `detached:${commit}`
}

/** The remotes of the repo at `root`. */
const picturesRemotesOf = (root: string): string[] => (picturesGit(root, ['remote']) ?? '').split('\n').filter((name) => name !== '')

/** Every branch of the repo at `root`, local or on a remote (its remote's prefix taken off). */
function picturesBranchesOf(root: string): string[] {
  const local = (picturesGit(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/']) ?? '').split('\n')
  const remote = picturesRemotesOf(root).flatMap((name) =>
    (picturesGit(root, ['for-each-ref', '--format=%(refname)', `refs/remotes/${name}/`]) ?? '')
      .split('\n')
      .map((ref) => ref.slice(`refs/remotes/${name}/`.length))
      .filter((branch) => branch !== 'HEAD'),
  )
  return [...new Set([...local, ...remote].filter((branch) => branch !== ''))].sort(byCodePoint)
}

/** What a slice 2 name stands for: the features it may be (one, else none known, else several). */
type LegacyFeatureOf = (name: string) => string[]

/** Reads slice 2's names against the repo's branches: each name, the branches whose safe name it is; itself when none is (its branch is gone). */
function legacyNamesIn(root: string): LegacyFeatureOf {
  const branches = picturesBranchesOf(root)
  return (name) => {
    const matches = branches.filter((branch) => featureSafeName(branch) === name)
    if (matches.length > 0) return matches
    const detached = /^detached-([0-9a-f]{7,40})$/.exec(name)
    return [detached === null ? name : `detached:${detached[1]}`]
  }
}

const readPicturesJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as unknown
  } catch {
    return null
  }
}

const featureFieldOf = (value: unknown): string | null => {
  const feature = typeof value === 'object' && value !== null ? (value as { feature?: unknown }).feature : undefined
  return typeof feature === 'string' && feature !== '' ? feature : null
}

/** The feature whose pictures are in `images/` and `clips/`, by its exact name; null when the folder names none, or names it as slice 2 did. */
export function livePictures(captureDir: string): string | null {
  const mark = readPicturesJson(path.join(captureDir, PICTURES_FILE))
  return (mark as Partial<PicturesMark> | null)?.version === 2 ? featureFieldOf(mark) : null
}

const writePicturesMark = (file: string, mark: PicturesMark | FeatureMark): void => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(mark, null, 2)}\n`)
}

/** Moves every file of `from` into `to`, one already there left (pictures are named by content), then removes `from`. */
function movePictures(from: string, to: string): void {
  if (!existsSync(from)) return
  if (!existsSync(to)) {
    mkdirSync(path.dirname(to), { recursive: true })
    renameSync(from, to)
    return
  }
  for (const file of readdirSync(from)) {
    const target = path.join(to, file)
    if (existsSync(target)) rmSync(path.join(from, file), { force: true })
    else renameSync(path.join(from, file), target)
  }
  rmSync(from, { recursive: true, force: true })
}

/** Sets the pictures of `images/` and `clips/` aside under `feature`'s folder: its `feature.json` first. */
function setPicturesAside(captureDir: string, feature: string): void {
  if (!PICTURE_FOLDERS.some((folder) => existsSync(path.join(captureDir, folder)))) return
  const target = path.join(captureDir, FEATURES_FOLDER, featureFolder(feature))
  writePicturesMark(path.join(target, FEATURE_FILE), { version: 1, feature })
  for (const folder of PICTURE_FOLDERS) movePictures(path.join(captureDir, folder), path.join(target, folder))
}

/** The folders of `features/`. */
const featureFoldersIn = (captureDir: string): string[] => {
  const dir = path.join(captureDir, FEATURES_FOLDER)
  return existsSync(dir) ? readdirSync(dir).filter((name) => statSync(path.join(dir, name)).isDirectory()).sort(byCodePoint) : []
}

/** A slice 2 folder two live branches could have written: its name and theirs. */
type UnresolvedPictures = { folder: string; features: string[] }

/**
 * Brings the capture folder to this version's names: slice 2's `pictures.json` and folders read as
 * their branch, and each folder moved to its feature's own (a run that stopped between writing a
 * folder's `feature.json` and moving it is finished here). Returns the slice 2 folders left as they are.
 */
function settlePictures(captureDir: string, legacy: LegacyFeatureOf): UnresolvedPictures[] {
  const unresolved: UnresolvedPictures[] = []
  const mark = readPicturesJson(path.join(captureDir, PICTURES_FILE))
  const old = (mark as Partial<PicturesMark> | null)?.version === 1 ? featureFieldOf(mark) : null
  if (old !== null) {
    const features = legacy(old)
    const [only] = features
    if (features.length === 1 && only !== undefined) writePicturesMark(path.join(captureDir, PICTURES_FILE), { version: 2, feature: only })
    else {
      // Pictures two branches could have taken: set aside under the old name, as slice 2 would have.
      for (const folder of PICTURE_FOLDERS) movePictures(path.join(captureDir, folder), path.join(captureDir, FEATURES_FOLDER, old, folder))
      rmSync(path.join(captureDir, PICTURES_FILE), { force: true })
    }
  }
  for (const name of featureFoldersIn(captureDir)) {
    const dir = path.join(captureDir, FEATURES_FOLDER, name)
    let feature = featureFieldOf(readPicturesJson(path.join(dir, FEATURE_FILE)))
    if (feature === null) {
      const features = legacy(name)
      const [only] = features
      if (features.length !== 1 || only === undefined) {
        unresolved.push({ folder: name, features })
        continue
      }
      feature = only
      writePicturesMark(path.join(dir, FEATURE_FILE), { version: 1, feature })
    }
    const own = featureFolder(feature)
    if (own === name) continue
    const target = path.join(captureDir, FEATURES_FOLDER, own)
    writePicturesMark(path.join(target, FEATURE_FILE), { version: 1, feature })
    for (const folder of PICTURE_FOLDERS) movePictures(path.join(dir, folder), path.join(target, folder))
    rmSync(dir, { recursive: true, force: true })
  }
  return unresolved
}

/** Removes `features/` once it holds nothing. */
const dropEmptyFeatures = (captureDir: string): void => {
  const features = path.join(captureDir, FEATURES_FOLDER)
  if (existsSync(features) && readdirSync(features).length === 0) rmSync(features, { recursive: true, force: true })
}

/**
 * Makes `feature` the one capturing in `captureDir`: the pictures of the feature that captured last
 * are set aside under its folder, then `feature`'s own folder is put back as `images/` and `clips/`,
 * and `pictures.json` names it. Pictures with no feature named are taken as `feature`'s. `root` is the
 * app repo, whose branches say what slice 2's names stand for.
 */
export function usePicturesOf(captureDir: string, feature: string, root: string): void {
  settlePictures(captureDir, legacyNamesIn(root))
  const live = livePictures(captureDir)
  if (live !== null && live !== feature) setPicturesAside(captureDir, live)
  writePicturesMark(path.join(captureDir, PICTURES_FILE), { version: 2, feature })
  const own = path.join(captureDir, FEATURES_FOLDER, featureFolder(feature))
  for (const folder of PICTURE_FOLDERS) movePictures(path.join(own, folder), path.join(captureDir, folder))
  rmSync(own, { recursive: true, force: true })
  dropEmptyFeatures(captureDir)
}

/** Puts the pictures of the feature the app repo at `root` is on in place in `captureDir`; that feature, or null outside git (nothing touched). */
export function useFeaturePictures(root: string, captureDir: string): string | null {
  const feature = featureOf(root)
  if (feature !== null) usePicturesOf(captureDir, feature, root)
  return feature
}

/** What `gh pr list` is asked of a branch: every PR whose head it is, open, merged or closed. */
const featurePrsArgs = (branch: string): string[] => ['pr', 'list', '--state', 'all', '--head', branch, '--json', 'state,mergedAt,headRefOid,number']

/** Whether a feature is done, and when it cannot be told, the note saying why it is kept. */
export type FeatureVerdict = { done: boolean; note: string | null }

const cannotTell = (branch: string, why: string): FeatureVerdict => ({ done: false, note: `kept ${branch}: cannot tell whether it merged (${why}); delete the branch or install gh` })

/** What GitHub says of `branch`'s PRs: the latest one's state (null when it has none), or why gh could not tell. */
async function latestPrState(gh: GhRunner, root: string, branch: string): Promise<{ state: string | null } | { failed: string }> {
  let result
  try {
    result = await gh(featurePrsArgs(branch), root)
  } catch (error) {
    return { failed: `gh failed: ${error instanceof Error ? error.message : String(error)}` }
  }
  if (result.missing) return { failed: 'no gh' }
  if (result.code !== 0) return { failed: `gh failed: ${result.stderr.trim().split('\n')[0] || `exit ${result.code ?? 'signal'}`}` }
  let parsed: unknown
  try {
    parsed = JSON.parse(result.stdout)
  } catch {
    parsed = null
  }
  if (!Array.isArray(parsed)) return { failed: 'gh failed: its answer is not a list of PRs' }
  let latest: { number: number; state: string } | null = null
  for (const value of parsed) {
    const entry = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
    const number = entry?.['number']
    const state = entry?.['state']
    if (typeof number !== 'number' || typeof state !== 'string') continue
    if (latest === null || number > latest.number) latest = { number, state }
  }
  return { state: latest?.state ?? null }
}

/**
 * Whether `feature` is done in the repo at `root`. Never `ref` (main) nor the feature checked out
 * now. A detached commit: gone, or on `ref`. A branch: gone here and on every remote; else its latest
 * PR merged or closed, as `gh` says (null: no gh). With no PR it is kept; when gh cannot answer, it
 * is kept with a note, since ancestry alone never tells (a squash merge has none, a new branch has it).
 */
export async function featureDone(root: string, feature: string, ref: string, gh: GhRunner | null): Promise<FeatureVerdict> {
  const kept: FeatureVerdict = { done: false, note: null }
  if (feature === ref || feature === featureOf(root)) return kept
  if (feature.startsWith('detached:')) {
    const commit = feature.slice('detached:'.length)
    if (!/^[0-9a-f]{4,40}$/.test(commit)) return kept
    const resolved = picturesGit(root, ['rev-parse', '--verify', '--quiet', `${commit}^{commit}`])
    return { done: resolved === null || resolved === '' || picturesGitOk(root, ['merge-base', '--is-ancestor', resolved, ref]), note: null }
  }
  const refs = [`refs/heads/${feature}`, ...picturesRemotesOf(root).map((name) => `refs/remotes/${name}/${feature}`)]
  if (!refs.some((name) => picturesGitOk(root, ['show-ref', '--verify', '--quiet', name]))) return { done: true, note: null }
  if (gh === null) return cannotTell(feature, 'no gh')
  const latest = await latestPrState(gh, root, feature)
  if ('failed' in latest) return cannotTell(feature, latest.failed)
  return { done: latest.state === 'MERGED' || latest.state === 'CLOSED', note: null }
}

/**
 * Deletes the pictures of each done feature in `captureDir` (`featureDone`, against `ref`, asking
 * `gh`): its folder under `features/`, and `images/`, `clips/` and `pictures.json` when it is the one
 * capturing. `ref`'s own pictures, and the checked-out feature's, are never deleted. The deleted
 * features, sorted, and notes on what was kept and why.
 */
export async function deleteDonePictures(root: string, captureDir: string, ref: string, gh: GhRunner | null): Promise<{ deleted: string[]; notes: string[] }> {
  if (picturesGit(root, ['rev-parse', '--git-dir']) === null) return { deleted: [], notes: [`${root} is not in a git repository: no feature can be known done, so no picture is deleted`] }
  const unresolved = settlePictures(captureDir, legacyNamesIn(root))
  const deleted: string[] = []
  const verdicts = new Map<string, FeatureVerdict>()
  const done = async (feature: string): Promise<boolean> => {
    let verdict = verdicts.get(feature)
    if (verdict === undefined) {
      verdict = await featureDone(root, feature, ref, gh)
      verdicts.set(feature, verdict)
    }
    return verdict.done
  }
  for (const name of featureFoldersIn(captureDir)) {
    const dir = path.join(captureDir, FEATURES_FOLDER, name)
    const feature = featureFieldOf(readPicturesJson(path.join(dir, FEATURE_FILE)))
    if (feature === null || !(await done(feature))) continue
    rmSync(dir, { recursive: true, force: true })
    deleted.push(feature)
  }
  const live = livePictures(captureDir)
  if (live !== null && (await done(live))) {
    // pictures.json last: a run that stops before it deletes them again.
    for (const folder of PICTURE_FOLDERS) rmSync(path.join(captureDir, folder), { recursive: true, force: true })
    rmSync(path.join(captureDir, PICTURES_FILE), { force: true })
    deleted.push(live)
  }
  dropEmptyFeatures(captureDir)
  const kept = [...verdicts.values()].flatMap((verdict) => (verdict.note === null ? [] : [verdict.note])).sort(byCodePoint)
  const legacy = unresolved.map(({ folder, features }) => `${FEATURES_FOLDER}/${folder} was written before folders were per branch, by one of ${features.join(', ')}: kept; delete it by hand once they are done`)
  return { deleted: [...new Set(deleted)].sort(byCodePoint), notes: [...kept, ...legacy] }
}

/** A manifest's picture, when its file is in the capture folder's `images/`: what a board can still show. */
export const keptImage = <T extends { hash: string }>(captureDir: string, image: T | null): T | null =>
  image !== null && existsSync(path.join(captureDir, 'images', `${image.hash}.png`)) ? image : null
