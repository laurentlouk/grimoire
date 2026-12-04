// ════════════════════════════════════════════════════════════════════════════
//  sigma · a device's raw video, cut and encoded for review (ffmpeg)
// ════════════════════════════════════════════════════════════════════════════

import type { MotionSpec } from './motion.ts'
import type { RunFn, ScratchFile } from './types.ts'

/** A little of the still before the first change, so the start is not clipped. */
const LEAD_MARGIN_S = 0.15
const FPS = 30

export type FreezeAtStart =
  /** Seconds of video before anything moved. */
  | { kind: 'lead'; seconds: number }
  /** The whole recording is one frozen picture. */
  | { kind: 'frozen' }

/** Reads `freezedetect`'s metadata lines: how long the recording stayed still at its start (the screen before the story was mounted again). */
export const parseLeadingFreeze = (output: string): FreezeAtStart => {
  let startsAtZero = false
  for (const line of output.split('\n')) {
    const [key, value] = line.trim().split('=')
    if (value === undefined) continue
    if (key === 'lavfi.freezedetect.freeze_start') startsAtZero = Number(value) <= 0.05
    else if (key === 'lavfi.freezedetect.freeze_end' && startsAtZero) return { kind: 'lead', seconds: Number(value) }
  }
  return startsAtZero ? { kind: 'frozen' } : { kind: 'lead', seconds: 0 }
}

const round2 = (n: number): number => Math.round(n * 100) / 100

export type TranscodedClip = {
  mp4: Buffer
  /** Seconds the file really runs. */
  duration: number
  width: number
  height: number
}

/**
 * Raw device video to the clip kept for review: the frames before the story moved are cut (the
 * recording starts before the story is mounted again, so its first frame is not missed), then at
 * most `motion.duration` seconds, constant 30 fps, H.264 `yuv420p` with `+faststart`, half the
 * device pixels (kept even), no audio.
 */
export const transcodeClip = async (input: { raw: ScratchFile; motion: MotionSpec; run: RunFn; scratch: (name: string) => ScratchFile }): Promise<TranscodedClip> => {
  const { raw, motion, run, scratch } = input
  const out = scratch('clip-out.mp4')
  try {
    const freeze = parseLeadingFreeze(
      (await run('ffmpeg', ['-v', 'error', '-i', raw.path, '-an', '-vf', `fps=${FPS},freezedetect=n=-90dB:d=0.15,metadata=mode=print:file=-`, '-f', 'null', '-'])).toString(),
    )
    if (freeze.kind === 'frozen') {
      throw new Error('nothing moved in the recording: is reduced motion still forced, or does the story only animate after a trigger?')
    }
    const start = Math.max(0, round2(freeze.seconds - LEAD_MARGIN_S))
    await run('ffmpeg', [
      '-v', 'error', '-y',
      '-ss', String(start),
      '-i', raw.path,
      '-t', String(motion.duration),
      '-an',
      '-vf', `fps=${FPS},scale=trunc(iw/4)*2:trunc(ih/4)*2`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      out.path,
    ])
    const probed = JSON.parse(
      (await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', out.path])).toString(),
    ) as { streams: { width: number; height: number }[]; format: { duration: string } }
    const [stream] = probed.streams
    if (stream === undefined) throw new Error('ffmpeg wrote no video stream')
    return { mp4: await out.take(), duration: round2(Number(probed.format.duration)), width: stream.width, height: stream.height }
  } finally {
    // `take` deletes the file; the raw video is not kept either way.
    await raw.take().catch(() => undefined)
  }
}
