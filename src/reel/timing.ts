// reel · the timing: each scene's length from its line, its clips and its hold, its beat's move and
// when it settles, then which frames are captured. Pure functions: no file, no clock.
//
// A chapter is one page, a stage the camera moves across (stage.ts). Each scene is a beat on it. Its
// time opens with the move that brings the camera to it, except the chapter's first beat. A chapter
// that does not open on a title scene opens on its own title beat. That beat's frames are its first
// scene's `lead`, so the scenes still tile the video and a chapter starts at its title.
//
// The words move on the voice (spec D3): a beat's heading word by word, then its items, item i at the
// start of sentence i of its line, the sentences the captions use. `revealsOf` holds those times, so
// the page, the beat's settled moment and its length all read them from one place.
import type { Part, Scene, Timed } from './types.ts'

export const FPS = 30
/** The scenes' layout size, in CSS pixels: a video of another 16:9 size is the same page, scaled. */
export const PAGE_WIDTH = 1920
export const PAGE_HEIGHT = 1080
/** Seconds a move of the camera lasts: a pan, a push or a pull from one beat to the next. */
export const MOVE = 1.1
/** Seconds a chapter's title beat lasts, with no voice, before the camera pushes into its first beat. */
export const TITLE_BEAT = 1.6
/** Seconds into a beat when its line starts: as the camera settles from its move. */
export const VOICE_AT = 0.9
/** Seconds into a beat with a move when its words or its screen start to show: before the camera parks, so they come into focus with it. */
export const REVEAL_AT = 0.7
/** Seconds from a beat's reveal to its heading's first word (spec D3), and from a chapter's title beat's start to its title's. */
export const HEADING_AT = 0.15
/** Seconds between two words of a heading, at most: a long heading's words all start within WORDS_SPAN. */
export const WORD_STEP = 0.11
export const WORDS_SPAN = 0.6
/** Seconds a word takes to rise out of its blur. */
export const WORD_RISE = 0.62
/** Seconds an item (a point, a row, an ask's item, a decision's reason) takes to slide in. */
export const ITEM_IN = 0.48
/** Seconds between two items with no sentence of their own: the stagger they always had. */
export const ITEM_STEP = 0.15
/** Seconds after the last item when what follows it shows: a pill, an ask's footer, each of a decision's struck options in turn. */
export const AFTER_ITEMS = 0.6
/** Seconds a decision's focus pull lasts, from its question to its choice, and a rejected option's strike. */
export const PULL = 0.7
export const STRIKE = 0.4
/** Seconds a plain fade (a sub, a footer) and a pill's pop last. */
export const FADE = 0.5
export const POP = 0.36
/**
 * A title scene's prompt (spec D6), typed live: its first character TYPE_AT after the reveal, then one
 * every TYPE_STEP, a steady pace. Each character takes its step, so n of them take n steps: a prompt
 * whose steps would pass TYPE_CAP is typed faster, so its last character lands before the cap.
 */
export const TYPE_AT = 0.45
export const TYPE_STEP = 0.045
export const TYPE_CAP = 2.5
/** Seconds after a prompt's last character when its line lifts into the title, how long the lift lasts, and how far into it the title's first word rises. */
export const LIFT_AFTER = 0.5
export const LIFT = 0.8
export const TITLE_IN_LIFT = 0.35
/** Seconds a diagram's one plain fade lasts, from the moment the camera parks. */
export const DIAGRAM_IN = 0.5
/** Seconds a screen's fade lasts, from its reveal. */
export const SCREEN_IN = 0.4
/** Seconds of breath after a line, or after a beat's last reveal. */
const TAIL = 0.75
/** The shortest scene, in seconds: its move included. */
const MIN_SCENE = 2.5
/** Seconds into a beat when a clip starts: once the camera has parked and its screen has shown. */
export const CLIP_AT = 1.3
/** Seconds a clip's last frame stays before the scene ends. */
const CLIP_TAIL = 0.6
/** The diagrams and charts (spec D4): flat and still, one plain fade once the camera parks, and only ever panned onto. */
export const DIAGRAM_KINDS: readonly Scene['kind'][] = ['flow', 'bars', 'stats', 'html']
/** The screens (spec D5): a picture or a clip, full frame above the captions. */
export const SCREEN_KINDS: readonly Scene['kind'][] = ['stills', 'clip', 'compare']
export const isDiagram = (kind: string): boolean => (DIAGRAM_KINDS as readonly string[]).includes(kind)
export const isScreen = (kind: string): boolean => (SCREEN_KINDS as readonly string[]).includes(kind)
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

/** A number of seconds to the millisecond. */
export const round3 = (x: number): number => Math.round(x * 1000) / 1000

/**
 * A beat's length in seconds, its move included: as long as its line (from VOICE_AT, with a breath
 * after), its longest clip (from CLIP_AT, its last frame held a moment) or its reveals (`shown`: the
 * second its last one is done, with a breath after), and never less than its hold or the shortest
 * scene.
 */
export function sceneSeconds({ voiceSec, clipSecs, hold, shown = 0 }: { voiceSec: number; clipSecs: readonly number[]; hold?: number; shown?: number }): number {
  const voice = voiceSec > 0 ? VOICE_AT + voiceSec + TAIL : 0
  const clip = clipSecs.length > 0 ? CLIP_AT + Math.max(...clipSecs) + CLIP_TAIL : 0
  return Math.max(MIN_SCENE, hold ?? 0, voice, clip, shown > 0 ? round3(shown + TAIL) : 0)
}

/** A prompt's characters, as typed: its whitespace runs as one space. */
export const promptChars = (prompt: string): string[] => [...prompt.split(/\s+/).filter(Boolean).join(' ')]

/** When each character of a prompt is typed, from its beat's reveal: TYPE_STEP apart, or TYPE_CAP shared by them all if that is sooner. */
export function typedTimes(prompt: string): number[] {
  const n = promptChars(prompt).length
  const step = Math.min(TYPE_STEP, TYPE_CAP / Math.max(1, n))
  return Array.from({ length: n }, (_, i) => round3(TYPE_AT + i * step))
}

/** When each word of a line starts to rise, from `at`: WORD_STEP apart, or closer so the last starts within WORDS_SPAN. */
export function wordTimes(line: string, at: number): number[] {
  const n = line.split(/\s+/).filter(Boolean).length
  const step = n > 1 ? Math.min(WORD_STEP, WORDS_SPAN / (n - 1)) : 0
  return Array.from({ length: n }, (_, i) => round3(at + i * step))
}

/**
 * A beat's reveals, in seconds from its reveal: a title's prompt, each character typed, and when its
 * line lifts (none: empty, null); its heading's words (a decision's question); a decision's focus pull
 * from its question to its choice (null: none); when the heading is in (a decision's choice, once the
 * pull is done); each item; each of a decision's rejected options struck; what comes last (a title's
 * sub, a pill, an ask's footer; null: nothing); and when its last reveal is done.
 */
export type Reveals = { typed: number[]; lift: number | null; words: number[]; pull: number | null; headingIn: number; items: number[]; struck: number[]; last: number | null; done: number }

/**
 * When each of `count` items shows: item i at the start of sentence i of the line (`said`, from the
 * reveal), but never before the heading is in (`from`) nor sooner than ITEM_STEP after the item before.
 * An item past the line's sentences comes ITEM_STEP after the one before.
 */
function itemTimes(parts: readonly Part[], count: number, from: number, said: number): number[] {
  const out: number[] = []
  let before = from - ITEM_STEP
  for (let i = 0; i < count; i++) {
    const part = parts[i]
    before = round3(Math.max(before + ITEM_STEP, part ? said + part.start : 0))
    out.push(before)
  }
  return out
}

/** The heading a beat reveals word by word (spec D3): a decision's is its question. Diagrams (D4) and screens (D5) have none. */
function headingOf(scene: Scene): string | null {
  switch (scene.kind) {
    case 'title':
    case 'points':
    case 'status':
    case 'ask':
      return scene.heading
    case 'decision':
      return scene.question
    default:
      return null
  }
}

/**
 * The reveals of a beat whose words move (spec D3); null for a diagram or a screen, which show as one.
 * Its heading word by word, then its items on the line's sentences, then what comes last.
 */
export function revealsOf(t: Pick<Timed, 'scene' | 'parts' | 'moves'>): Reveals | null {
  const s = t.scene
  const heading = headingOf(s)
  if (heading === null) return null
  // a title's prompt: typed, then its line lifts, and the title's words rise into the lift
  const typed = s.kind === 'title' && s.prompt !== undefined ? typedTimes(s.prompt) : []
  const lastKey = typed.at(-1)
  const lift = lastKey === undefined ? null : round3(lastKey + LIFT_AFTER)
  const words = wordTimes(heading, lift === null ? HEADING_AT : round3(lift + TITLE_IN_LIFT))
  const wordsIn = round3((words.at(-1) ?? HEADING_AT) + WORD_RISE)
  // a decision: once its question is in, focus pulls to its choice, which is its heading from then on
  const pull = s.kind === 'decision' ? wordsIn : null
  const headingIn = pull === null ? wordsIn : round3(pull + PULL)
  const said = round3(VOICE_AT - revealAt(s.kind, t.moves))
  const list = s.kind === 'points' ? s.points : s.kind === 'status' ? s.rows : s.kind === 'ask' ? s.items : s.kind === 'decision' ? s.why : []
  const items = itemTimes(t.parts, list.length, headingIn, said)
  const lastItem = items.at(-1) ?? headingIn
  const struck = s.kind === 'decision' ? (s.rejected ?? []).map((_, j) => round3(lastItem + (j + 1) * AFTER_ITEMS)) : []
  const after = round3(lastItem + (struck.length + 1) * AFTER_ITEMS)
  // what comes last, and how long it takes
  const pill = (s.kind === 'points' && s.pill !== undefined) || (s.kind === 'decision' && (s.yours === true || s.oneWay !== undefined))
  const [last, takes] = s.kind === 'title' && s.sub ? [headingIn, FADE] : pill ? [after, POP] : s.kind === 'ask' && s.footer ? [after, FADE] : [null, 0]
  const done = round3(
    Math.max(headingIn, items.length ? lastItem + ITEM_IN : 0, struck.length && pull !== null ? Math.max(pull + FADE, (struck.at(-1) ?? 0) + STRIKE) : 0, last === null ? 0 : last + takes),
  )
  return { typed, lift, words, pull, headingIn, items, struck, last, done }
}

/** Seconds into a beat when its last reveal is done (0: a diagram or a screen, whose length its line or its clips set). */
export function shownAt(t: Pick<Timed, 'scene' | 'parts' | 'moves'>): number {
  const r = revealsOf(t)
  return r === null ? 0 : round3(revealAt(t.scene.kind, t.moves) + r.done)
}

/** Seconds into a beat when its body starts to show: its words and its screen before the camera parks, a diagram once it has. A chapter's first beat shows at once. */
export function revealAt(kind: Scene['kind'], moves: boolean): number {
  if (!moves) return 0
  return isDiagram(kind) ? MOVE : REVEAL_AT
}

/** Seconds into a beat when it has settled: the camera parked, and its heading in (a diagram's fade, a screen's, done). */
export function settledAt(t: Pick<Timed, 'scene' | 'parts' | 'moves'>): number {
  const { kind } = t.scene
  const takes = revealsOf(t)?.headingIn ?? (isDiagram(kind) ? DIAGRAM_IN : SCREEN_IN)
  return Math.max(t.moves ? MOVE : 0, revealAt(kind, t.moves) + takes)
}

/**
 * Gives every scene its first frame in the reel, its length in frames, its chapter's title beat
 * (`lead`, its chapter's first scene only), whether a move opens its beat, and the frame it settles
 * at. A compare plays A then B, so it lasts both clips. Returns the reel's length in frames.
 */
export function layout(scenes: Timed[], fps: number): number {
  let start = 0
  scenes.forEach((t, i) => {
    const opens = scenes[i - 1]?.chapter !== t.chapter
    t.lead = opens && t.scene.kind !== 'title' ? Math.round(TITLE_BEAT * fps) : 0
    t.moves = !opens || t.lead > 0
    const clipSecs = t.scene.kind === 'compare' ? [t.clips.reduce((sum, k) => sum + k.sec, 0)] : t.clips.map((k) => k.sec)
    t.frames = t.lead + Math.round(sceneSeconds({ voiceSec: t.voiceSec, clipSecs, hold: t.scene.hold, shown: shownAt(t) }) * fps)
    t.start = start
    t.settled = start + t.lead + Math.round(settledAt(t) * fps)
    start += t.frames
  })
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
