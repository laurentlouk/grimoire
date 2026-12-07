// reel · the director (spec D1, D2, D4): where each beat of a chapter sits on its field, and how the
// camera moves from one beat to the next. A pure function of the chapter's timed scenes, by rules,
// so a storyboard always stages the same way and no model decides it.
//   - The beats lie on the field in reading order, left to right. A chapter that does not open on a
//     title scene opens on its title beat. Each beat is a full frame, so the parked camera shows one.
//   - A move opens each beat but the first. It is a pan, a push or a pull. A move onto a diagram is a
//     straight pan, level. After the title beat the camera pushes in; onto a screen it pushes; onto
//     words it pushes and pulls in turn.
//   - The beat the camera leaves loses focus, and the beat it reaches gains it, over the move.
// Also the set behind the field and the camera's CSS. Each move is its own short animation on its
// own nested wrapper, so the frame plan sees the moves only and holds a parked camera's frames.
import { MOVE, PAGE_HEIGHT, PAGE_WIDTH, isDiagram, isScreen, revealAt, round3 } from './timing.ts'
import type { Scene, Timed } from './types.ts'

/** Pixels between two beats on the field. */
export const BEAT_GAP = 380
/** Pixels a push or a pull moves the next beat up or down: a pan stays level. */
export const BEAT_RISE = 300
/** The camera's scale halfway through a push: it backs off, then pushes in, so the beat reached grows into the frame. */
export const PUSH_SCALE = 0.86
/** The camera's scale halfway through a pull: it closes in, then pulls back, so the beat reached settles from larger. */
export const PULL_SCALE = 1.12
/** Pixels of blur on a beat out of focus: the one left, and the one reached until the camera arrives. */
export const FOCUS_BLUR = 14
/** A focus pull inside a beat (a decision's, from its question to its choice): what it leaves dims, softer than a beat the camera leaves. */
export const DIM_BLUR = 1.5
export const DIM_OPACITY = 0.38
/** Keyframes per move: the camera's path is sampled, each step linear. */
const MOVE_STEPS = 24

export type MoveKind = 'pan' | 'push' | 'pull'
/**
 * A beat on the field: a scene's (`scene`, its number in the reel), or the chapter's title (null).
 * Its place in pixels of the field; its times in seconds of the chapter: its start, its end, when its
 * body shows, when the camera arrives (its move's start) and when it leaves (the next move's).
 */
export type StageBeat = { scene: number | null; kind: Scene['kind'] | 'chapter'; x: number; y: number; start: number; end: number; reveal: number; arrive: number | null; leave: number | null }
/** A move of the camera, from one beat to the next (their indexes), at a second of the chapter. */
export type CameraMove = { kind: MoveKind; at: number; sec: number; from: number; to: number }
export type Staging = { beats: StageBeat[]; moves: CameraMove[] }

/** The director: a chapter's timed scenes, in order (layout has run), to its beats and its moves. */
export function stage(scenes: readonly Timed[], fps: number): Staging {
  const first = scenes[0]
  if (!first) return { beats: [], moves: [] }
  const sec = (frame: number): number => round3((frame - first.start) / fps)
  const beats: StageBeat[] = []
  if (first.lead > 0) beats.push({ scene: null, kind: 'chapter', x: 0, y: 0, start: 0, end: sec(first.start + first.lead), reveal: 0, arrive: null, leave: null })
  for (const t of scenes) {
    const start = sec(t.start + t.lead)
    beats.push({ scene: t.n, kind: t.scene.kind, x: 0, y: 0, start, end: sec(t.start + t.frames), reveal: round3(start + revealAt(t.scene.kind, t.moves)), arrive: null, leave: null })
  }
  const moves: CameraMove[] = []
  beats.forEach((b, i) => {
    const prev = beats[i - 1]
    if (!prev) return
    const kind: MoveKind = isDiagram(b.kind) ? 'pan' : prev.kind === 'chapter' || isScreen(b.kind) ? 'push' : moves.at(-1)?.kind === 'push' ? 'pull' : 'push'
    b.x = prev.x + PAGE_WIDTH + BEAT_GAP
    b.y = kind === 'pan' ? prev.y : prev.y === 0 ? BEAT_RISE : 0
    b.arrive = b.start
    prev.leave = b.start
    moves.push({ kind, at: b.start, sec: MOVE, from: i - 1, to: i })
  })
  return { beats, moves }
}

const easeInOut = (u: number): number => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2)
const px = (v: number): string => `${Number(v.toFixed(2))}px`

/**
 * The camera: one wrapper per move, nested, the field inside the last. Before its move a wrapper is
 * still; after it, it holds the move's offset, so the wrappers together frame the beat reached. A move
 * is sampled from the camera's path: the frame's centre travels eased from beat to beat while the
 * scale swells for a pull, dips for a push, and stays 1 for a pan. Parked, every scale is 1.
 */
export function cameraRig(staging: Staging): { css: string; open: string; close: string } {
  const cx = PAGE_WIDTH / 2
  const cy = PAGE_HEIGHT / 2
  let css = ''
  let open = ''
  let close = ''
  staging.moves.forEach((m, i) => {
    const a = staging.beats[m.from]
    const b = staging.beats[m.to]
    if (!a || !b) return
    const top = m.kind === 'pan' ? 1 : m.kind === 'push' ? PUSH_SCALE : PULL_SCALE
    const steps: string[] = []
    for (let j = 0; j <= MOVE_STEPS; j++) {
      const u = j / MOVE_STEPS
      const e = easeInOut(u)
      const s = 1 + (top - 1) * Math.sin(Math.PI * u) ** 2
      // the parked view on a beat shows field point p at p - (x, y); this wrapper's transform composes
      // with the outer ones (the beat left's offset) into the view at u, scaled about the frame's centre
      const ox = -(a.x + e * (b.x - a.x))
      const oy = -(a.y + e * (b.y - a.y))
      const dx = s * (ox - cx) + cx + a.x
      const dy = s * (oy - cy) + cy + a.y
      steps.push(`${Number(((100 * j) / MOVE_STEPS).toFixed(3))}%{transform:translate(${px(dx)},${px(dy)}) scale(${Number(s.toFixed(5))})}`)
    }
    css += `@keyframes cam${i}{${steps.join('')}}`
    open += `<div class="cam" style="animation:cam${i} ${m.sec.toFixed(3)}s linear ${m.at.toFixed(3)}s both">`
    close += '</div>'
  })
  return { css, open, close }
}

/** A beat's focus: it comes into focus over the move that reaches it, and loses it over the move that leaves it. */
export function focusOf(b: StageBeat): string {
  const parts = [
    ...(b.arrive === null ? [] : [`focus ${MOVE.toFixed(3)}s ease-out ${b.arrive.toFixed(3)}s backwards`]),
    ...(b.leave === null ? [] : [`defocus ${MOVE.toFixed(3)}s ease-in ${b.leave.toFixed(3)}s forwards`]),
  ]
  return parts.length ? `;animation:${parts.join(',')}` : ''
}

/**
 * The stage's CSS: the set, fixed behind everything, drawn from the look's tokens (a field of the
 * background, lit softly by the accent and two tones), the camera's wrappers, the beats, and focus:
 * a beat's, and a pull's inside a beat (`focus` for what it reaches, `dim` for what it leaves).
 * Nothing is fetched: gradients only.
 */
export const STAGE_CSS = `
.set{position:absolute;inset:0;background:
radial-gradient(1150px 800px at 12% 4%,color-mix(in srgb,var(--red) 16%,transparent),transparent 66%),
radial-gradient(1100px 900px at 94% 16%,color-mix(in srgb,var(--slate) 20%,transparent),transparent 64%),
radial-gradient(1100px 760px at 60% 112%,color-mix(in srgb,var(--green) 18%,transparent),transparent 64%),
linear-gradient(180deg,color-mix(in srgb,var(--panel) 40%,var(--bg)),var(--bg))}
.cam{position:absolute;left:0;top:0;width:${PAGE_WIDTH}px;height:${PAGE_HEIGHT}px;transform-origin:0 0}
.field{position:absolute;left:0;top:0}
.beat{position:absolute;width:${PAGE_WIDTH}px;height:${PAGE_HEIGHT}px}
@keyframes focus{from{filter:blur(${FOCUS_BLUR}px);opacity:.35}to{filter:blur(0px);opacity:1}}
@keyframes defocus{from{filter:blur(0px);opacity:1}to{filter:blur(${FOCUS_BLUR}px);opacity:.12}}
@keyframes dim{to{filter:blur(${DIM_BLUR}px);opacity:${DIM_OPACITY}}}
`
