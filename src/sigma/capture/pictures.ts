// ════════════════════════════════════════════════════════════════════════════
//  sigma · a capture folder's pictures: only the checked-out feature's (spec D1)
// ════════════════════════════════════════════════════════════════════════════
//
//  No picture is kept past its feature: main's baseline keeps trees and tree hashes only
//  (gate/baseline.ts), and the pictures and clips a preview, the gate or a video needs live in the
//  capture folder only while their feature is the one checked out. A feature is the app repo's
//  branch, by its exact name; a detached HEAD is `detached:<commit>` (git refuses `:` in a branch
//  name, so no branch is ever named so).
//    <dir>/images/, <dir>/clips/       the pictures of the feature `<dir>/pictures.json` names: the
//                                      store writes them there (store.ts), every reader reads them there
//  Before a capture starts (resume.ts `markCapture`, recapture.ts), and in `sigma baseline --refresh`,
//  the pictures of any other feature are deleted: switching branch and back means capturing again.
//  The canvas, committed in the hub, keeps the design across branches (canvas/); pictures are only
//  the material a feature's run draws, gates and films from. So nobody asks GitHub whether a feature
//  merged: the refresh runs on main's HEAD (baseline.ts refuses any other), where every feature
//  branch's pictures are another's.
//  Pictures no `pictures.json` names (a folder from before features) are taken as the checked-out
//  feature's. Slice 2's mark (version 1) named a feature by its safe name: pictures it names are kept
//  when that is the checked-out feature's safe name. What earlier versions set aside under
//  `features/` is deleted whole. A `pictures.json` that cannot be read names nobody's: its pictures
//  are deleted. Each deletion comes before the mark is written, through a temp renamed into place,
//  so a run that stops part way leaves the old mark whole, and the next call deletes the rest.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { byCodePoint } from '../types.ts'

/** The two kinds of picture a capture takes, each its own folder: `images/<hash>.png`, `clips/<hash>.mp4`. */
export const PICTURE_FOLDERS = ['images', 'clips'] as const

/** Where a capture folder names the feature whose pictures are in `images/` and `clips/`. */
export const PICTURES_FILE = 'pictures.json'

/** Where Sigma before 0.121.0 set other features' pictures aside, one folder each; deleted on sight. */
const FEATURES_FOLDER = 'features'

/** In each folder of `features/`: the feature whose pictures it held, by its exact name. */
const FEATURE_FILE = 'feature.json'

/** How slice 2 named a branch: every character but letters, digits, `.`, `_` and `-` made `-`. */
const featureSafeName = (name: string): string => name.replace(/[^A-Za-z0-9._-]/g, '-')

/** Runs git in `root`: its output, trimmed; null when it fails. */
function picturesGit(root: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch {
    return null
  }
}

/** The feature the app repo at `root` is on: its exact branch, else `detached:<commit>`; null outside git. */
export function featureOf(root: string): string | null {
  const branch = picturesGit(root, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (branch === null) return null
  if (branch !== 'HEAD') return branch
  const commit = picturesGit(root, ['rev-parse', 'HEAD'])
  return commit === null ? null : `detached:${commit}`
}

const readPicturesJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as unknown
  } catch {
    return null
  }
}

/** What a mark says: its `version` and `feature`; `none` when there is no file, `unreadable` when it names no feature. */
function markOf(file: string): { version: unknown; feature: string } | 'none' | 'unreadable' {
  if (!existsSync(file)) return 'none'
  const value = readPicturesJson(file)
  const mark = typeof value === 'object' && value !== null ? (value as { version?: unknown; feature?: unknown }) : null
  return typeof mark?.feature === 'string' && mark.feature !== '' ? { version: mark.version, feature: mark.feature } : 'unreadable'
}

/** What the report says of pictures an unreadable `pictures.json` named. */
const UNKNOWN_FEATURE = 'an unknown branch (its pictures.json could not be read)'

const hasPictures = (captureDir: string): boolean => PICTURE_FOLDERS.some((folder) => existsSync(path.join(captureDir, folder)))

/**
 * Deletes every picture in `captureDir` that is not `feature`'s: `features/` whole, then `images/` and
 * `clips/` when `pictures.json` names another feature. Returns the features whose pictures it deleted,
 * sorted, and whether `images/` or `clips/` still holds `feature`'s.
 */
function deleteOthers(captureDir: string, feature: string): { deleted: string[]; own: boolean } {
  const deleted = new Set<string>()
  const aside = path.join(captureDir, FEATURES_FOLDER)
  if (existsSync(aside)) {
    for (const entry of readdirSync(aside, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const held = markOf(path.join(aside, entry.name, FEATURE_FILE))
      deleted.add(typeof held === 'object' ? held.feature : entry.name)
    }
    rmSync(aside, { recursive: true, force: true })
  }
  const mark = markOf(path.join(captureDir, PICTURES_FILE))
  // No file: a folder from before features, the checked-out feature's. Unreadable: nobody's.
  const theirs = mark === 'unreadable' || (mark !== 'none' && (mark.version === 1 ? mark.feature !== featureSafeName(feature) : mark.feature !== feature))
  if (theirs && hasPictures(captureDir)) {
    for (const folder of PICTURE_FOLDERS) rmSync(path.join(captureDir, folder), { recursive: true, force: true })
    deleted.add(typeof mark === 'object' ? mark.feature : UNKNOWN_FEATURE)
  }
  return { deleted: [...deleted].sort(byCodePoint), own: hasPictures(captureDir) }
}

/** Writes `pictures.json` whole or not at all: into its temp, then renamed into place. */
const writeMark = (captureDir: string, feature: string): void => {
  mkdirSync(captureDir, { recursive: true })
  const file = path.join(captureDir, PICTURES_FILE)
  writeFileSync(`${file}.tmp`, `${JSON.stringify({ version: 2, feature }, null, 2)}\n`)
  renameSync(`${file}.tmp`, file)
}

/**
 * Makes the feature the app repo at `root` is on the one capturing in `captureDir`: every other
 * feature's pictures deleted, then `pictures.json` naming it, before the store writes any. That
 * feature, or null outside git (nothing touched).
 */
export function useFeaturePictures(root: string, captureDir: string): string | null {
  const feature = featureOf(root)
  if (feature === null) return null
  deleteOthers(captureDir, feature)
  writeMark(captureDir, feature)
  return feature
}

/**
 * The refresh's cleanup: deletes the pictures in `captureDir` of every feature but the one the app
 * repo at `root` is on (main's HEAD, in the refresh), and drops `pictures.json` when no picture is
 * left. The features whose pictures it deleted, sorted, and a note when it cannot tell the feature.
 */
export function clearOtherPictures(root: string, captureDir: string): { deleted: string[]; notes: string[] } {
  const feature = featureOf(root)
  if (feature === null) return { deleted: [], notes: [`${root} is not in a git repository: no branch is checked out, so no picture is deleted`] }
  const { deleted, own } = deleteOthers(captureDir, feature)
  if (own) writeMark(captureDir, feature)
  else rmSync(path.join(captureDir, PICTURES_FILE), { force: true })
  return { deleted, notes: [] }
}

/** A manifest's picture, when its file is in the capture folder's `images/`: what a board can still show. */
export const keptImage = <T extends { hash: string }>(captureDir: string, image: T | null): T | null =>
  image !== null && existsSync(path.join(captureDir, 'images', `${image.hash}.png`)) ? image : null
