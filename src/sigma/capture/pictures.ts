// ════════════════════════════════════════════════════════════════════════════
//  sigma · a capture folder's pictures, kept by feature (spec D1)
// ════════════════════════════════════════════════════════════════════════════
//
//  No picture is kept past its feature: main's baseline keeps trees and tree hashes only
//  (gate/baseline.ts), and the pictures and clips a preview, the gate or a video needs live in the
//  capture folder of the feature that took them. A feature is the app repo's branch, the name the
//  gate already publishes a PR's board under; a detached HEAD is `detached-<commit>`.
//    <dir>/images/, <dir>/clips/       the pictures of the feature that captures here now, the one
//                                      `<dir>/pictures.json` names: the store writes them there
//                                      (store.ts), and every reader reads them there
//    <dir>/features/<feature>/images/  another feature's pictures, set aside while it does not capture
//    <dir>/features/<feature>/clips/
//  Before a capture of a feature starts (resume.ts `markCapture`, recapture.ts), the pictures of the
//  feature that captured last are set aside under its name, and the new feature's own are put back:
//  a stopped capture of it resumes with what it took. A folder from before features, with pictures
//  and no `pictures.json`, is taken as the starting feature's. Each step is a rename, so a run that
//  stops part way leaves every picture under one feature's name, and the next switch finishes it.
//  Deleting a done feature's pictures is `sigma baseline --refresh`'s (spec D6): `features/<name>/`
//  whole, or `images/` and `clips/` when it is the one capturing.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** The two kinds of picture a capture takes, each its own folder: `images/<hash>.png`, `clips/<hash>.mp4`. */
export const PICTURE_FOLDERS = ['images', 'clips'] as const

/** Where a capture folder names the feature whose pictures are in `images/` and `clips/`. */
export const PICTURES_FILE = 'pictures.json'

/** Where other features' pictures are set aside, one folder each. */
export const FEATURES_FOLDER = 'features'

type PicturesMark = { version: 1; feature: string }

/** A branch as a folder name: every character but letters, digits, `.`, `_` and `-` made `-`. */
export const featureName = (branch: string): string => branch.replace(/[^A-Za-z0-9._-]/g, '-')

/** The feature the app repo at `root` is on: its branch as a folder name, else `detached-<commit>`; null outside git. */
export function featureOf(root: string): string | null {
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  try {
    const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
    return branch === 'HEAD' ? `detached-${git('rev-parse', '--short=7', 'HEAD')}` : featureName(branch)
  } catch {
    return null
  }
}

/** The feature whose pictures are in `images/` and `clips/`; null when the folder names none. */
export function livePictures(captureDir: string): string | null {
  try {
    const mark = JSON.parse(readFileSync(path.join(captureDir, PICTURES_FILE), 'utf8')) as Partial<PicturesMark>
    return typeof mark.feature === 'string' && mark.feature !== '' ? mark.feature : null
  } catch {
    return null
  }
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

/**
 * Makes `feature` the one capturing in `captureDir`: the pictures of the feature that captured last
 * are set aside under `features/<its name>/`, then `features/<feature>/` is put back as `images/` and
 * `clips/`, and `pictures.json` names it. Pictures with no feature named are taken as `feature`'s.
 */
export function usePicturesOf(captureDir: string, feature: string): void {
  const live = livePictures(captureDir)
  if (live !== null && live !== feature) {
    for (const folder of PICTURE_FOLDERS) movePictures(path.join(captureDir, folder), path.join(captureDir, FEATURES_FOLDER, live, folder))
  }
  mkdirSync(captureDir, { recursive: true })
  const mark: PicturesMark = { version: 1, feature }
  writeFileSync(path.join(captureDir, PICTURES_FILE), `${JSON.stringify(mark, null, 2)}\n`)
  const own = path.join(captureDir, FEATURES_FOLDER, feature)
  for (const folder of PICTURE_FOLDERS) movePictures(path.join(own, folder), path.join(captureDir, folder))
  rmSync(own, { recursive: true, force: true })
  const features = path.join(captureDir, FEATURES_FOLDER)
  if (existsSync(features) && readdirSync(features).length === 0) rmSync(features, { recursive: true, force: true })
}

/** A manifest's picture, when its file is in the capture folder's `images/`: what a board can still show. */
export const keptImage = <T extends { hash: string }>(captureDir: string, image: T | null): T | null =>
  image !== null && existsSync(path.join(captureDir, 'images', `${image.hash}.png`)) ? image : null
