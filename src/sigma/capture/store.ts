// ════════════════════════════════════════════════════════════════════════════
//  sigma · where a capture lands, and its resume journal
// ════════════════════════════════════════════════════════════════════════════
//
//    <dir>/images/<hash>.png
//    <dir>/clips/<hash>.mp4
//    <dir>/trees/<platform>/<storyId>.json
//    <dir>/results/<platform>/<storyId>.json   (the journal: one result per story)
//
//  `<dir>` is a feature's capture folder, never main's baseline (spec D1): its `images/` and
//  `clips/` hold the pictures of the feature capturing there, the one `pictures.json` names
//  (pictures.ts). Another feature's are deleted before a capture starts, and by
//  `sigma baseline --refresh`.
//
//  Every file is written whole or not at all: into `<file>.tmp`, then renamed into place, so a run
//  killed mid-write leaves a temp, never a truncated file that would count as stored. A capture
//  folder has one writer at a time (the capture run), so the temp's name is its file's.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { CollectedTree, Platform } from '../types.ts'
import type { StoryResult } from './types.ts'

export type ResultStore = {
  read(platform: Platform, id: string): StoryResult | null
  /** Every journalled result of a platform, by story id. */
  list(platform: Platform): StoryResult[]
  write(result: StoryResult): void
  /** Content-addressed: the same bytes are stored once, in the feature's `images/`. */
  writeImage(hash: string, png: Buffer): void
  /** Content-addressed, like images: the feature's `clips/<hash>.mp4`. */
  writeClip(hash: string, mp4: Buffer): void
  /** Returns the tree file's path relative to the capture folder. */
  writeTree(platform: Platform, id: string, tree: CollectedTree): string
}

/** Writes `bytes` to `file` whole: into its temp, renamed into place (any temp a killed run left is overwritten). */
const writeWhole = (file: string, bytes: string | Buffer): void => {
  mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  writeFileSync(temp, bytes)
  renameSync(temp, file)
}

const writeJsonFile = (file: string, value: unknown): void => writeWhole(file, `${JSON.stringify(value, null, 2)}\n`)

const writeOnce = (file: string, bytes: Buffer): void => {
  if (existsSync(file)) return
  writeWhole(file, bytes)
}

/**
 * A file a web page drew from the app's own server (drivers/web/kept.ts): `assets/` or `fonts/` of
 * the capture folder, named by its content, written once.
 */
export const writeKeptFile = (dir: string, folder: 'assets' | 'fonts', name: string, bytes: Buffer): void => writeOnce(path.join(dir, folder, name), bytes)

export const createFsStore = (dir: string): ResultStore => ({
  read(platform, id) {
    const file = path.join(dir, 'results', platform, `${id}.json`)
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as StoryResult) : null
  },
  list(platform) {
    const folder = path.join(dir, 'results', platform)
    if (!existsSync(folder)) return []
    return readdirSync(folder)
      .filter((file) => file.endsWith('.json'))
      .sort()
      .map((file) => JSON.parse(readFileSync(path.join(folder, file), 'utf8')) as StoryResult)
  },
  write(result) {
    writeJsonFile(path.join(dir, 'results', result.platform, `${result.id}.json`), result)
  },
  writeImage(hash, png) {
    writeOnce(path.join(dir, 'images', `${hash}.png`), png)
  },
  writeClip(hash, mp4) {
    writeOnce(path.join(dir, 'clips', `${hash}.mp4`), mp4)
  },
  writeTree(platform, id, tree) {
    const relative = path.posix.join('trees', platform, `${id}.json`)
    writeJsonFile(path.join(dir, relative), tree)
    return relative
  },
})
