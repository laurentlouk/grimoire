// ════════════════════════════════════════════════════════════════════════════
//  sigma · the manifest of a capture folder, and what the run's summary says about it
// ════════════════════════════════════════════════════════════════════════════

import { type Manifest, type ManifestStory, PLATFORMS, type Platform, type RunTiming, byCodePoint } from '../types.ts'
import type { GitInfo } from './git.ts'
import type { StoryResult } from './types.ts'

/** Milliseconds as seconds, to a tenth. */
const tenthsOf = (ms: number): number => Math.round(ms / 100) / 10

/** A manifest on `platforms` alone: what it holds of another platform is no part of the app's board (an app captured on one platform). */
export const manifestOn = (manifest: Manifest, platforms: readonly Platform[]): Manifest => ({
  ...manifest,
  platforms: Object.fromEntries(Object.entries(manifest.platforms).filter(([platform]) => platforms.includes(platform as Platform))),
  stories: manifest.stories.filter((story) => platforms.includes(story.platform)),
})

/** The manifest of a capture folder: results of the current code version only. `timing`: where the run that wrote it spent its time. */
export const buildManifest = (input: { git: GitInfo; devices: Partial<Record<Platform, string>>; results: StoryResult[]; timing?: RunTiming }): Manifest => {
  const current = input.results.filter((result) => result.versionKey === input.git.versionKey)
  const platforms: Manifest['platforms'] = {}
  const stories: ManifestStory[] = []

  for (const platform of PLATFORMS) {
    const mine = current.filter((result) => result.platform === platform).sort((a, b) => byCodePoint(a.id, b.id))
    const device = input.devices[platform]
    if (mine.length === 0 || device === undefined) continue
    platforms[platform] = {
      device,
      seconds: tenthsOf(mine.reduce((sum, result) => sum + result.durationMs, 0)),
      clipSeconds: tenthsOf(mine.reduce((sum, result) => sum + (result.clipMs ?? 0), 0)),
      counts: {
        captured: mine.filter((r) => r.status === 'captured').length,
        failed: mine.filter((r) => r.status === 'failed').length,
        quarantined: mine.filter((r) => r.status === 'quarantined').length,
        rendersNothing: mine.filter((r) => r.status === 'captured' && r.rendersNothing !== undefined).length,
        clips: mine.filter((r) => r.clip !== null).length,
        clipFailures: mine.filter((r) => r.failure?.class === 'clip').length,
      },
    }
    for (const { versionKey: _versionKey, ...rest } of mine) stories.push(rest)
  }

  return { version: 1, commit: input.git.commit, treeHash: input.git.treeHash, dirty: input.git.dirty, platforms, stories, ...(input.timing === undefined ? {} : { timing: input.timing }) }
}

/** A state a capture left failed: its `<platform>/<id>` key, its id, and why (`<class>: <reason>`). */
export type FailedState = { key: string; id: string; why: string }

/**
 * The states of `manifest` that ended failed (after the capture's end-of-run retry, loop.ts), or only
 * those `keys` names (`<platform>/<id>`): by id, then platform.
 */
export const failedStates = (manifest: Manifest, keys?: ReadonlySet<string>): FailedState[] =>
  manifest.stories
    .filter((story) => story.status === 'failed' && (keys === undefined || keys.has(`${story.platform}/${story.id}`)))
    .sort((a, b) => byCodePoint(a.id, b.id) || PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform))
    .map((story) => ({ key: `${story.platform}/${story.id}`, id: story.id, why: story.failure === null ? 'no reason recorded' : `${story.failure.class}: ${story.failure.reason}` }))

/**
 * Runs of consecutive stories (in run order, on one platform) that all show the same image: a
 * sign the app was stuck on one screen (an error left over every story captured after it), not
 * that the stories look alike. Hidden or empty stories that are far apart share a blank image
 * legitimately, so only a run counts, and only one of at least `minRun` stories with 3
 * different titles. `platforms`: only the runs on these, the platforms a capture took; the manifest
 * also holds the journal's results of the others, each checked when it was captured.
 */
export const repeatedImageRuns = (stories: ManifestStory[], minRun = 5, platforms?: readonly Platform[]): { platform: Platform; hash: string; ids: string[] }[] => {
  type Run = { platform: Platform; hash: string; ids: string[]; titles: Set<string> }
  const runs: Run[] = []
  let current: Run | null = null
  for (const entry of platforms === undefined ? stories : stories.filter((story) => platforms.includes(story.platform))) {
    const hash = entry.status === 'captured' ? (entry.image?.hash ?? null) : null
    if (hash === null) {
      current = null
      continue
    }
    if (current && current.platform === entry.platform && current.hash === hash) {
      current.ids.push(entry.id)
      current.titles.add(entry.title)
    } else {
      current = { platform: entry.platform, hash, ids: [entry.id], titles: new Set([entry.title]) }
      runs.push(current)
    }
  }
  return runs.filter((run) => run.ids.length >= minRun && run.titles.size >= 3).map(({ platform, hash, ids }) => ({ platform, hash, ids }))
}

const kiloBytes = (bytes: number): string => `${Math.round(bytes / 1000)} KB`
const secondsOf = (ms: number): string => `${Math.round(ms / 100) / 10} s`

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
}

/**
 * What recording clips added, for the run's summary: a line per animated story (time added, its
 * clip) and a line per platform (count, size, median, time, failures).
 */
export const clipReport = (stories: ManifestStory[]): string[] => {
  const lines: string[] = []
  for (const platform of PLATFORMS) {
    const animated = stories.filter((s) => s.platform === platform && s.clipMs !== undefined).sort((a, b) => byCodePoint(a.id, b.id))
    if (animated.length === 0) continue
    for (const entry of animated) {
      const added = secondsOf(entry.clipMs ?? 0)
      lines.push(
        entry.clip
          ? `${platform} ${entry.id}: clip +${added} (${entry.clip.duration} s, ${entry.clip.width}x${entry.clip.height}, ${kiloBytes(entry.clip.bytes)})`
          : `${platform} ${entry.id}: clip FAILED after ${added}: ${entry.failure?.reason ?? 'no reason recorded'}`,
      )
    }
    const clips = animated.flatMap((s) => (s.clip ? [s.clip] : []))
    lines.push(
      `${platform}: ${clips.length} clips, ${kiloBytes(clips.reduce((sum, c) => sum + c.bytes, 0))} in all, median ${kiloBytes(clips.length > 0 ? median(clips.map((c) => c.bytes)) : 0)}, +${secondsOf(animated.reduce((sum, s) => sum + (s.clipMs ?? 0), 0))} recording, ${animated.length - clips.length} failed`,
    )
  }
  return lines
}
