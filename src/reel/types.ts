// reel · the storyboard (reel.json) as data, and its check. The model writes words into this file and
// nothing else; every step after it (voices, scenes, capture, assembly) runs with no model.

export type Tone = 'red' | 'slate' | 'amber' | 'green' | 'violet' | 'mute'
const TONES: readonly Tone[] = ['red', 'slate', 'amber', 'green', 'violet', 'mute']

export type Persona = {
  id: string
  name: string
  role: string
  voice: string // a Kitten voice, e.g. grace
  color: string // a CSS colour for the persona's chip
  speed?: number // 1 = Kitten's normal pace
}

type Base = {
  id?: string
  persona?: string // who speaks this scene's line
  say?: string // the line, read by the persona's voice
  hold?: number // seconds: a minimum length for the scene
}

/** A title scene. `prompt`: data, not words (video in's intent): typed live into a prompt line, which then lifts into the title. */
export type TitleScene = Base & { kind: 'title'; tab: string; heading: string; sub?: string; prompt?: string }
export type PointsScene = Base & { kind: 'points'; label?: string; heading: string; points: string[]; pill?: { text: string; tone: Tone } }
export type DecisionScene = Base & {
  kind: 'decision'
  label: string
  question: string
  choice: string
  why: string[]
  rejected?: { name: string; why: string }[]
  oneWay?: boolean // true: a one-way door that waits for you; false: easy to undo
  yours?: boolean // not one-way, but your call all the same
}
export type BarsScene = Base & { kind: 'bars'; label?: string; heading: string; rows: { label: string; value: number; tone?: Tone }[] }
export type FlowScene = Base & { kind: 'flow'; label?: string; heading: string; steps: { title: string; note?: string; you?: boolean }[] }
export type Clip = { label: string; clip: string }
export type CompareScene = Base & { kind: 'compare'; label?: string; heading: string; a: Clip; b: Clip }
export type ClipScene = Base & { kind: 'clip'; label?: string; heading: string; clip: string; notes?: string[] }
/**
 * One side of a stills scene: its label, and its picture: a PNG from the storyboard's folder, or an
 * artboard of a Claude Design canvas (`.dc.html`, from the storyboard's folder, inside its project),
 * drawn into a picture while the video renders, then deleted. Neither: an empty frame, its label saying why.
 */
export type Still = { label: string; image?: string; canvas?: string }

/** Whether a stills side shows a picture: a PNG, or an artboard drawn into one. */
export const stillShown = (still: Still): boolean => still.image !== undefined || still.canvas !== undefined
/**
 * Two pictures: a screen before and after a change, or one state in A and in B. `ring: false`: two
 * different screens, one after the other: nothing is compared or ringed, and a clip after them gets its own beat.
 */
export type StillsScene = Base & { kind: 'stills'; label?: string; heading: string; a: Still; b: Still; ring?: false }
export type Mark = 'done' | 'other' | 'missing' | 'extra' | 'hard' | 'stop'
const MARKS: readonly Mark[] = ['done', 'other', 'missing', 'extra', 'hard', 'stop']
export type StatusScene = Base & { kind: 'status'; label?: string; heading: string; rows: { mark: Mark; text: string; why?: string }[] }
export type StatsScene = Base & { kind: 'stats'; label?: string; heading?: string; items: { value: string; unit?: string; label: string; tone?: Tone }[] }
export type AskScene = Base & { kind: 'ask'; heading: string; items: string[]; footer?: string }
export type HtmlScene = Base & { kind: 'html'; html: string; css?: string }

export type Scene = TitleScene | PointsScene | DecisionScene | BarsScene | FlowScene | CompareScene | ClipScene | StillsScene | StatusScene | StatsScene | AskScene | HtmlScene

export type Chapter = { id: string; title: string; scenes: Scene[] }

export type Reel = {
  title: string // shown in every scene's top bar
  fps?: number // 30 by default
  width?: number // 1920 by default; the scenes are laid out at 1920 × 1080 and scaled to it
  height?: number // 1080 by default; width × 9/16
  captions?: boolean // the spoken line shown at the bottom (default true)
  personas?: Persona[] // override the engine's five by id, or add to them
  chapters: Chapter[]
}

/** When a sentence of a line is spoken, in seconds from the line's start. */
export type Part = { text: string; start: number; end: number }

/** What the engine computes for each scene before it captures anything. */
export type Timed = {
  n: number // the scene's number across the whole reel, from 0
  chapter: number // the chapter's index
  path: string // where the scene sits in the storyboard: chapters[c].scenes[s]
  scene: Scene
  persona?: Persona
  voice?: string // the wav file of the line, when it has a voice
  silent?: string // why a line has no voice
  voiceSec: number // how long the line lasts: its wav, or its reading time when silent
  parts: Part[] // when each sentence is spoken
  clips: { slot: string; file: string; sec: number; w?: number; h?: number; first?: string; last?: string }[] // w, h: the clip's picture, once probed; first, last: its first and last frames, as JPEG files, once the render has made them
  stills?: { slot: string; file: string; canvas?: string; why?: string }[] // a stills scene's pictures, from the storyboard's folder: the page carries them; canvas: the artboard its picture is drawn from, as the render starts; why: why it could not be
  frames: number // the scene's length in frames, its chapter's title beat included when it opens the chapter
  start: number // its first frame in the reel
  lead: number // the frames of its chapter's title beat, before its own beat: its chapter's first scene only, else 0
  moves: boolean // a move of the camera opens its beat: every beat but its chapter's first
  settled: number // the frame at which the camera has parked on its beat and its heading is in
}

/** The engine's five personas (spec D3). A storyboard's own `personas` replace one by its id, or add one. */
export const DEFAULT_PERSONAS: readonly Persona[] = [
  { id: 'po', name: 'Ava', role: 'Product owner', voice: 'grace', color: '#ff5a4f' },
  { id: 'design', name: 'Iris', role: 'Designer', voice: 'iris', color: '#c9a2ff' },
  { id: 'arch', name: 'Marc', role: 'Architect', voice: 'vincent', color: '#7ab8d6' },
  { id: 'lead', name: 'Leo', role: 'Delivery lead', voice: 'danny', color: '#f2b84b' },
  { id: 'qa', name: 'Nora', role: 'QA', voice: 'diana', color: '#6fd3a2' },
]

/** The personas a storyboard speaks with: the defaults, each replaced by the storyboard's persona of the same id, then its new ones. */
export function personasOf(reel: Reel): Persona[] {
  const own = reel.personas ?? []
  const byId = new Map(own.map((p) => [p.id, p]))
  return [...DEFAULT_PERSONAS.map((p) => byId.get(p.id) ?? p), ...own.filter((p) => !DEFAULT_PERSONAS.some((d) => d.id === p.id))]
}

// ── The check: every problem with the path of its field, e.g. chapters[1].scenes[0].points[2] ──

type Field = (value: unknown, at: string, out: string[]) => void

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const text: Field = (value, at, out) => {
  if (typeof value !== 'string' || value.trim() === '') out.push(`${at}: must be a non-empty string`)
}
const anyText: Field = (value, at, out) => {
  if (typeof value !== 'string') out.push(`${at}: must be a string`)
}
const flag: Field = (value, at, out) => {
  if (typeof value !== 'boolean') out.push(`${at}: must be true or false`)
}
const numberIn =
  (min: number, max: number): Field =>
  (value, at, out) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) out.push(`${at}: must be a number from ${min} to ${max}`)
  }
const wholeIn =
  (min: number, max: number): Field =>
  (value, at, out) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) out.push(`${at}: must be a whole number from ${min} to ${max}`)
  }
const oneOf =
  (values: readonly string[]): Field =>
  (value, at, out) => {
    if (typeof value !== 'string' || !values.includes(value)) out.push(`${at}: must be one of ${values.join(', ')}`)
  }
const listOf =
  (item: Field, min = 0): Field =>
  (value, at, out) => {
    if (!Array.isArray(value)) {
      out.push(`${at}: must be an array`)
      return
    }
    if (value.length < min) out.push(`${at}: must hold at least ${min} item${min === 1 ? '' : 's'}`)
    value.forEach((x, i) => item(x, `${at}[${i}]`, out))
  }
const shape =
  (required: Record<string, Field>, optional: Record<string, Field> = {}): Field =>
  (value, at, out) => {
    if (!isRecord(value)) {
      out.push(`${at}: must be an object`)
      return
    }
    for (const [key, field] of Object.entries(required)) {
      if (value[key] === undefined) out.push(`${at}.${key}: is missing`)
      else field(value[key], `${at}.${key}`, out)
    }
    for (const [key, field] of Object.entries(optional)) if (value[key] !== undefined) field(value[key], `${at}.${key}`, out)
    for (const key of Object.keys(value)) if (!Object.hasOwn(required, key) && !Object.hasOwn(optional, key)) out.push(`${at}.${key}: is not a field here`)
  }

const voiceId: Field = (value, at, out) => {
  if (typeof value !== 'string' || !/^[a-z]+$/.test(value)) out.push(`${at}: must be a Kitten voice, like grace`)
}
const personaField = shape({ id: text, name: text, role: text, voice: voiceId, color: text }, { speed: numberIn(0.5, 2) })
const clipField = shape({ label: text, clip: text })
const stillShape = shape({ label: text }, { image: text, canvas: text })
const stillField: Field = (value, at, out) => {
  stillShape(value, at, out)
  if (isRecord(value) && value.image !== undefined && value.canvas !== undefined) out.push(`${at}: has an image or a canvas, not both`)
  if (isRecord(value) && typeof value.canvas === 'string' && !value.canvas.endsWith('.dc.html')) out.push(`${at}.canvas: must name an artboard, a .dc.html file`)
}
const sceneBase = { id: text, persona: text, say: text, hold: numberIn(0, 600) }

/** Each scene kind's fields: required, then optional (the base's `id`, `persona`, `say` and `hold` are optional everywhere). */
const KINDS: Record<Scene['kind'], [Record<string, Field>, Record<string, Field>]> = {
  title: [{ tab: text, heading: text }, { sub: text, prompt: text }],
  points: [{ heading: text, points: listOf(text, 1) }, { label: text, pill: shape({ text, tone: oneOf(TONES) }) }],
  decision: [{ label: text, question: text, choice: text, why: listOf(text, 1) }, { rejected: listOf(shape({ name: text, why: text })), oneWay: flag, yours: flag }],
  bars: [{ heading: text, rows: listOf(shape({ label: text, value: numberIn(0, 1e12) }, { tone: oneOf(TONES) }), 1) }, { label: text }],
  flow: [{ heading: text, steps: listOf(shape({ title: text }, { note: text, you: flag }), 1) }, { label: text }],
  compare: [{ heading: text, a: clipField, b: clipField }, { label: text }],
  clip: [{ heading: text, clip: text }, { label: text, notes: listOf(text) }],
  stills: [{ heading: text, a: stillField, b: stillField }, { label: text, ring: flag }],
  status: [{ heading: text, rows: listOf(shape({ mark: oneOf(MARKS), text }, { why: text }), 1) }, { label: text }],
  stats: [{ items: listOf(shape({ value: text, label: text }, { unit: text, tone: oneOf(TONES) }), 1) }, { label: text, heading: text }],
  ask: [{ heading: text, items: listOf(text, 1) }, { footer: text }],
  html: [{ html: text }, { css: anyText }],
}
export const SCENE_KINDS = Object.keys(KINDS) as Scene['kind'][]

const sceneField: Field = (value, at, out) => {
  if (!isRecord(value)) {
    out.push(`${at}: must be an object`)
    return
  }
  const kind = value.kind
  if (typeof kind !== 'string' || !Object.hasOwn(KINDS, kind)) {
    out.push(`${at}.kind: must be one of ${SCENE_KINDS.join(', ')}`)
    return
  }
  const [required, optional] = KINDS[kind as Scene['kind']]
  shape({ kind: text, ...required }, { ...sceneBase, ...optional })(value, at, out)
}

const chapterField = shape({ id: text, title: text, scenes: listOf(sceneField, 1) })

const rootField = shape(
  { title: text, chapters: listOf(chapterField, 1) },
  { fps: wholeIn(1, 60), width: wholeIn(16, 7680), height: wholeIn(16, 4320), captions: flag, personas: listOf(personaField) },
)

/**
 * Checks a parsed reel.json. Returns the storyboard when it holds, else every problem, each starting
 * with the path of its field (`chapters[1].scenes[0].persona: …`).
 */
export function checkReel(raw: unknown): { reel: Reel | null; problems: string[] } {
  const problems: string[] = []
  if (!isRecord(raw)) return { reel: null, problems: ['the storyboard: must be a JSON object'] }
  rootField(raw, '', problems)
  const at = (path: string) => path.replace(/^\./, '')
  const out = problems.map(at)
  if (out.length > 0) return { reel: null, problems: out }
  const reel = raw as Reel
  const width = reel.width ?? 1920
  const height = reel.height ?? 1080
  if (width % 2 !== 0 || height % 2 !== 0) out.push(`${reel.width === undefined ? 'height' : 'width'}: must be even (the video's colour format halves it)`)
  else if (width * 9 !== height * 16) out.push(`height: must be width × 9/16 (the scenes are laid out at 16:9), so ${(width * 9) / 16} for a width of ${width}`)
  const seen = new Map<string, number>()
  ;(reel.personas ?? []).forEach((p, i) => {
    const first = seen.get(p.id)
    if (first !== undefined) out.push(`personas[${i}].id: repeats personas[${first}].id (${p.id})`)
    else seen.set(p.id, i)
  })
  const ids = new Set(personasOf(reel).map((p) => p.id))
  const chapterIds = new Map<string, number>()
  reel.chapters.forEach((chapter, c) => {
    const first = chapterIds.get(chapter.id)
    if (first !== undefined) out.push(`chapters[${c}].id: repeats chapters[${first}].id (${chapter.id})`)
    else chapterIds.set(chapter.id, c)
    chapter.scenes.forEach((scene, s) => {
      const path = `chapters[${c}].scenes[${s}]`
      if (scene.persona !== undefined && !ids.has(scene.persona)) out.push(`${path}.persona: no persona is called ${scene.persona} (${[...ids].join(', ')})`)
      if (scene.say !== undefined && scene.persona === undefined) out.push(`${path}.say: a line needs a persona to read it`)
    })
  })
  return out.length > 0 ? { reel: null, problems: out } : { reel, problems: [] }
}

/** A walk: a page scrolled to given places at given times, every frame captured, as a clip. */
export type Walk = { url: string; width: number; height: number; fps?: number; seconds: number; steps: { at: number; to: string | number; offset?: number }[] }

const stepTo: Field = (value, at, out) => {
  if (typeof value === 'number') numberIn(0, 1e7)(value, at, out)
  else text(value, at, out)
}
const walkField = shape(
  { url: text, width: wholeIn(16, 7680), height: wholeIn(16, 4320), seconds: numberIn(0.1, 600), steps: listOf(shape({ at: numberIn(0, 600), to: stepTo }, { offset: numberIn(-1e5, 1e5) }), 1) },
  { fps: wholeIn(1, 60) },
)

/** Checks a parsed walk.json, as checkReel does a storyboard. */
export function checkWalk(raw: unknown): { walk: Walk | null; problems: string[] } {
  if (!isRecord(raw)) return { walk: null, problems: ['the walk: must be a JSON object'] }
  const problems: string[] = []
  walkField(raw, '', problems)
  const out = problems.map((p) => p.replace(/^\./, ''))
  if (out.length > 0) return { walk: null, problems: out }
  const walk = raw as Walk
  if (walk.width % 2 !== 0 || walk.height % 2 !== 0) out.push('width and height: must be even (the video\'s colour format halves them)')
  walk.steps.forEach((step, i) => {
    if (i > 0 && step.at <= (walk.steps[i - 1]?.at ?? 0)) out.push(`steps[${i}].at: must come after steps[${i - 1}].at`)
  })
  return out.length > 0 ? { walk: null, problems: out } : { walk, problems: [] }
}
