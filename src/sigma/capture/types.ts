// ════════════════════════════════════════════════════════════════════════════
//  sigma · what a capture run is made of: the stories, the device, the app, the journal
// ════════════════════════════════════════════════════════════════════════════
//
//  The capture loop (loop.ts) drives these seams. The React Native driver (drivers/rn/) gives
//  the real ones; the tests give fakes.

import type { ClipInfo, CollectedTree, ManifestStory, Platform } from '../types.ts'
import type { MotionSpec } from './motion.ts'
import type { SettleOptions } from './settle.ts'
import type { ResultStore } from './store.ts'

/** A story of the Storybook index. */
export type CaptureStory = {
  id: string
  title: string
  name: string
  type: string
}

/**
 * What a story says about its own capture, in its `parameters.designCanvas`. `skip` and
 * `expectEmpty` are each a reason, never a bare flag.
 */
export type DeclaredParameters = {
  /** Not a still (it loops, it needs a person): quarantined with this reason. */
  skip?: string
  /** Shows nothing on purpose (hidden, empty): captured, flagged `rendersNothing`. */
  expectEmpty?: string
  /** The story animates: a clip is recorded after the still. Exactly what the story wrote, checked by `parseMotion`. */
  motion?: unknown
}

/** Records the clip of an animated story on the device on screen. */
export type ClipRecording = {
  record(storyId: string, motion: MotionSpec): Promise<ClipInfo>
}

/** The Storybook control server: the story index and a blocking select. */
export type ControlClient = {
  listStories(): Promise<CaptureStory[]>
  /** Resolves once the app has rendered the story. */
  selectStory(id: string): Promise<void>
}

/** One simulator or emulator. */
export type DeviceDriver = {
  platform: Platform
  /** Name of the pinned device, recorded in the manifest. */
  label: string
  /** PNG bytes of the whole screen. `signal`: stop the call (settle gave up on it). */
  screenshot(signal?: AbortSignal): Promise<Buffer>
}

/** What the app saw while a story rendered, beside the tree itself. */
export type StoryIssues = {
  /** `METHOD url` of every network call the story made. */
  network: string[]
  /** URIs of remote images the story shows. */
  remoteImages: string[]
  /** The error message when the story threw while rendering. */
  threw: string | null
}

export type Collected = {
  /** Null when the story threw and there is nothing to walk. */
  tree: CollectedTree | null
  issues: StoryIssues
}

/** Asks the running app for the element tree of the story on screen. */
export type TreeSource = {
  collect(storyId: string): Promise<Collected>
  /** The story's declared parameters: cheap, no tree is walked. */
  parameters(storyId: string): Promise<DeclaredParameters>
  /**
   * Turns the story's motion on (forced reduced motion dropped, the story mounted again from
   * zero) or off (reduced motion back). Resolves once the app has done it.
   */
  motion(storyId: string, on: boolean): Promise<void>
}

export type QuarantineEntry = {
  id: string
  reason: string
  /** ISO date the story was quarantined. */
  date: string
  owner: string
}

/** One story on one platform: the journal entry, and the manifest entry once `versionKey` is dropped. */
export type StoryResult = ManifestStory & {
  /** Code version the capture was made from; a different one is stale. */
  versionKey: string
}

export type CaptureDeps = {
  stories: CaptureStory[]
  /** Every story id in the index, when `stories` is only some of them (--only): the quarantine is checked against the whole index. */
  indexIds?: string[]
  quarantine: QuarantineEntry[]
  /** Where the quarantine is, as an error about it names it. */
  quarantineLabel?: string
  control: ControlClient
  device: DeviceDriver
  trees: TreeSource
  clips: ClipRecording
  store: ResultStore
  versionKey: string
  settle: Pick<SettleOptions, 'intervalMs' | 'timeoutMs' | 'identical'>
  sleep: (ms: number) => Promise<void>
  now: () => number
  /** Keep the stories already taken from this code version (loop.ts `keptOnResume`). */
  resume: boolean
  /** Compare with the previous capture of this code version: differing is `unstable`. */
  again: boolean
  /**
   * Relaunches the app (a long run slows the app down until it stops answering). Called every
   * `restartEvery` stories, and once, before a retry, when a story gets no answer.
   */
  recover?: () => Promise<void>
  restartEvery?: number
  /** Relaunch the app after every recorded clip (a slow device: the emulator). */
  relaunchAfterClip?: boolean
  /** Each story the run takes, or holds in quarantine; never one it keeps from a run that stopped. */
  onProgress?: (result: StoryResult, index: number, total: number) => void
  /** Once, before the first story, when a resumed run keeps some: how many, and how many it has left to take. */
  onKept?: (kept: number, left: number) => void
  /** A line about the run as a whole, for the person who reads its log. */
  onNote?: (line: string) => void
}

/** Runs a command and resolves with its stdout. */
/** How a command runs: stopped once `signal` aborts, or once it has run `timeoutMs`. */
export type RunOptions = { signal?: AbortSignal; timeoutMs?: number }
export type RunFn = (cmd: string, args: string[], options?: RunOptions) => Promise<Buffer>

/** A scratch file a command can write to (`simctl` cannot write a screenshot to stdout). */
export type ScratchFile = {
  path: string
  /** Reads the file, then deletes it. */
  take: () => Promise<Buffer>
  /** Deletes it unread: the command that was to write it failed or was stopped. */
  discard?: () => void
}
