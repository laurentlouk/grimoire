// ════════════════════════════════════════════════════════════════════════════
//  sigma · where a capture lands, and its resume journal
// ════════════════════════════════════════════════════════════════════════════
//
//    <dir>/images/<hash>.png
//    <dir>/clips/<hash>.mp4
//    <dir>/trees/<platform>/<storyId>.json
//    <dir>/results/<platform>/<storyId>.json   (the journal: one result per story)

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { CollectedTree, Platform } from '../types.ts'
import type { StoryResult } from './types.ts'

export type ResultStore = {
  read(platform: Platform, id: string): StoryResult | null
  /** Every journalled result of a platform, by story id. */
  list(platform: Platform): StoryResult[]
  write(result: StoryResult): void
  /** Content-addressed: the same bytes are stored once. */
  writeImage(hash: string, png: Buffer): void
  /** Content-addressed, like images: `clips/<hash>.mp4`. */
  writeClip(hash: string, mp4: Buffer): void
  /** Returns the tree file's path relative to the capture folder. */
  writeTree(platform: Platform, id: string, tree: CollectedTree): string
}

const writeJsonFile = (file: string, value: unknown): void => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

const writeOnce = (file: string, bytes: Buffer): void => {
  if (existsSync(file)) return
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, bytes)
}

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
