// reel · the timing: each scene's length from its line, its clips and its hold, then which frames
// are captured. Pure functions: no file, no clock.
import type { Part, Timed } from './types.ts'

export const FPS = 30
/** The scenes' layout size, in CSS pixels: a video of another 16:9 size is the same page, scaled. */
export const PAGE_WIDTH = 1920
export const PAGE_HEIGHT = 1080
/** Seconds into a scene when its line starts: once the scene has begun to appear. */
export const VOICE_AT = 0.45
/** Seconds of breath after a line. */
const TAIL = 0.75
/** The shortest scene, in seconds. */
const MIN_SCENE = 2.5
/** Seconds into a scene when a clip starts: once its slot has settled. */
export const CLIP_AT = 1.0
/** Seconds a clip's last frame stays before the scene ends. */
const CLIP_TAIL = 0.6
/** Seconds between two sentences of a line: each batch job asks kokoro-say.py for it, and a silent line's captions keep it. */
export const SENTENCE_GAP = 0.22
/** A silent line's reading pace, in words per second: about Kokoro's own at speed 1. */
const SILENT_WORDS_PER_SECOND = 2.6

/** A line's sentences, split as kokoro-say.py splits them. */
export function sentences(line: string): string[] {
  return line
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
    .split(/(?<=[.!?…])\s+/)
    .filter((s) => /[\p{L}\p{N}_]/u.test(s))
}

/** When each sentence of a line with no voice shows, at its reading pace, so its caption still reads. */
export function silentParts(line: string): Part[] {
  const parts: Part[] = []
  let at = 0
  for (const sentence of sentences(line)) {
    if (parts.length > 0) at += SENTENCE_GAP
    const sec = Math.max(1, sentence.split(' ').length / SILENT_WORDS_PER_SECOND)
    parts.push({ text: sentence, start: round3(at), end: round3(at + sec) })
    at += sec
  }
  return parts
}

const round3 = (x: number): number => Math.round(x * 1000) / 1000

/**
 * A scene's length in seconds: as long as its line (from VOICE_AT, with a breath after) or its
 * longest clip (from CLIP_AT, its last frame held a moment), and never less than its hold or the
 * shortest scene.
 */
export function sceneSeconds({ voiceSec, clipSecs, hold }: { voiceSec: number; clipSecs: readonly number[]; hold?: number }): number {
  const voice = voiceSec > 0 ? VOICE_AT + voiceSec + TAIL : 0
  const clip = clipSecs.length > 0 ? CLIP_AT + Math.max(...clipSecs) + CLIP_TAIL : 0
  return Math.max(MIN_SCENE, hold ?? 0, voice, clip)
}

/** Gives every scene its length in frames and its first frame in the reel; returns the reel's length in frames. */
export function layout(scenes: Timed[], fps: number): number {
  let start = 0
  for (const t of scenes) {
    t.frames = Math.round(sceneSeconds({ voiceSec: t.voiceSec, clipSecs: t.clips.map((k) => k.sec), hold: t.scene.hold }) * fps)
    t.start = start
    start += t.frames
  }
  return start
}

/**
 * The frames of a scene to capture: the first, and every frame inside an animation's active
 * interval (`spans`, [start, end] in ms), with one frame after it. Every other frame repeats the
 * one before. `end` < 0 means an animation never ends: every frame is captured.
 */
export function framePlan({ frames, fps, spans, end }: { frames: number; fps: number; spans: readonly (readonly [number, number])[]; end: number }): number[] {
  const keep = new Set<number>([0])
  if (end < 0) for (let f = 0; f < frames; f++) keep.add(f)
  else
    for (const [a, b] of spans) {
      for (let f = Math.max(0, Math.floor((a / 1000) * fps)); f <= Math.ceil((b / 1000) * fps) + 1; f++) keep.add(f)
    }
  return [...keep].filter((f) => f < frames).sort((x, y) => x - y)
}

/** A captured frame's file name. */
export const frameName = (f: number): string => `${String(f).padStart(5, '0')}.jpg`

/**
 * The scene as FFmpeg's concat list: each captured frame held until the next captured one, the last
 * held to the scene's end. The last file is named twice, as the concat demuxer needs for its duration.
 */
export function holdList(captured: readonly number[], frames: number, fps: number): string {
  const lines = captured.map((f, i) => `file '${frameName(f)}'\nduration ${(((captured[i + 1] ?? frames) - f) / fps).toFixed(6)}`)
  return `ffconcat version 1.0\n${lines.join('\n')}\nfile '${frameName(captured.at(-1) ?? 0)}'\n`
}

/** Each chapter's span in milliseconds, from its first scene's start to its last scene's end. */
export function chapterSpans(scenes: readonly Timed[], titles: readonly string[], fps: number): { title: string; start: number; end: number }[] {
  return titles.map((title, c) => {
    const own = scenes.filter((t) => t.chapter === c)
    const first = own[0]
    const last = own.at(-1)
    const a = first?.start ?? 0
    const b = last ? last.start + last.frames : a
    return { title, start: Math.round((a / fps) * 1000), end: Math.round((b / fps) * 1000) }
  })
}

/** FFmpeg's metadata file: the title and the chapters, with `=`, `;`, `#`, `\` and line breaks escaped. */
export function ffmetadata(title: string, chapters: readonly { title: string; start: number; end: number }[]): string {
  const esc = (s: string) => s.replace(/[=;#\\\n]/g, (c) => `\\${c}`)
  return `;FFMETADATA1\ntitle=${esc(title)}\n${chapters.map((c) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${c.start}\nEND=${c.end}\ntitle=${esc(c.title)}\n`).join('')}`
}
