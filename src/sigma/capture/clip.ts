// ════════════════════════════════════════════════════════════════════════════
//  sigma · the clip of an animated story
// ════════════════════════════════════════════════════════════════════════════
//
//  A clip is a picture by spec D1: it is kept only while its feature runs. It goes through the
//  store into the feature's capture folder (`clips/<hash>.mp4`, store.ts, pictures.ts), never into
//  main's baseline, which keeps trees and tree hashes alone (gate/baseline.ts).

import type { ClipInfo } from '../types.ts'
import type { MotionSpec } from './motion.ts'
import { imageHash } from './settle.ts'
import type { TranscodedClip } from './transcode.ts'
import type { ClipRecording, ScratchFile, TreeSource } from './types.ts'

/** A recording in progress. `stop` ends it and returns the device's raw video as a file: `take()` reads it and deletes it. */
export type Recording = { stop(): Promise<ScratchFile> }

/** Records the device screen. `seconds` is how long the caller means to record, at least. */
export type ScreenRecorder = {
  start(seconds: number): Promise<Recording>
}

/** Recording starts this long (at least) before the story is mounted again, so the recorder is up when it happens; the frames before are cut afterwards. */
const RECORD_LEAD_S = 1.5
/** Kept after the story's motion has run for its duration, so its end is in the file. */
const TAIL_S = 0.3

/**
 * The clip of an animated story: start recording, then tell the app to drop forced reduced
 * motion and mount the story again (its animations start from zero), wait for its duration,
 * stop, and put reduced motion back before the next story. A failure anywhere still stops the
 * recorder and puts reduced motion back; it is then thrown, for the caller to name.
 */
export const createClipRecording = (deps: {
  recorder: ScreenRecorder
  trees: Pick<TreeSource, 'motion'>
  transcode: (raw: ScratchFile, motion: MotionSpec) => Promise<TranscodedClip>
  store: { writeClip: (hash: string, mp4: Buffer) => void }
  sleep: (ms: number) => Promise<void>
}): ClipRecording => ({
  async record(storyId, motion): Promise<ClipInfo> {
    const recording = await deps.recorder.start(motion.duration + RECORD_LEAD_S)
    const errors: unknown[] = []
    const note = (error: unknown): void => {
      errors.push(error)
    }

    try {
      await deps.trees.motion(storyId, true)
      await deps.sleep(Math.round((motion.duration + TAIL_S) * 1000))
    } catch (error) {
      note(error)
    }
    const raw = await recording.stop().catch((error: unknown) => {
      note(error)
      return null
    })
    await deps.trees.motion(storyId, false).catch(note)

    if (errors.length > 0 || raw === null) {
      await raw?.take().catch(() => undefined)
      throw errors[0] ?? new Error('no recording')
    }
    const encoded = await deps.transcode(raw, motion)
    const hash = imageHash(encoded.mp4)
    deps.store.writeClip(hash, encoded.mp4)
    return { hash, duration: encoded.duration, width: encoded.width, height: encoded.height, bytes: encoded.mp4.length }
  },
})
