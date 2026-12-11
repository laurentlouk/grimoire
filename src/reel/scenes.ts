// reel · the scene templates and a chapter's page: plain HTML and CSS, written once. Their colours and
// faces are CSS variables (a look's tokens), so a project's own look changes the tokens and never the
// templates. A chapter is one page (spec D1): the set behind, the field the camera moves across, its
// beats placed by the director (stage.ts), and the captions' strip fixed in front (D8). Each beat's
// body is timed from its reveal: the page script shifts its animations there. The words move on the
// voice (D3): a heading word by word, its marked word in the accent, then the items on the line's
// sentences; a decision pulls focus from its question to its choice and strikes what it rejected; a
// title's prompt is typed live, then lifts into the title (D6). A diagram is still, one plain fade
// once the camera parks (D4). A screen fills the frame above the strip, with no window around it
// (D5): its heading reveals on the set, the camera pushes into it, and the heading shrinks into its
// label; a before wipes to its after, then a cursor rings what changed. The page finds what changed
// itself, comparing the two pictures on a canvas before any frame is drawn. A clip right after its
// stills cuts in over them, in the after's frame. A clip's first and last frames wait in its screen
// before and after it plays, so a screen is never an empty frame. Every animation is a CSS
// animation, so the engine pauses them and seeks each frame: nothing reads the real clock. A page
// loads nothing: no font, image or style is fetched. A stills scene's pictures are read from their
// files and carried in the page, as data: URLs, up to 16 MB each.
import { readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { GLASS, GRIMOIRE_SET, STAGE_CSS, cameraRig, focusOf, setCss, stage } from './stage.ts'
import type { StageBeat, StageSet } from './stage.ts'
import { CURSOR_MOVE, DIAGRAM_IN, FADE, FPS, HEADING_AT, ITEM_IN, LIFT, PAGE_HEIGHT, PAGE_WIDTH, POP, PULL, PUSH_IN, RING_IN, STRIKE, VOICE_AT, WIPE, WORD_RISE, clipAt, inPlace, isDiagram, isScreen, promptChars, revealAt, revealsOf, round3, wordTimes } from './timing.ts'
import type { Reveals } from './timing.ts'
import type { Mark, Persona, Reel, Scene, StillsScene, Timed, Tone } from './types.ts'

/** A look: the tokens every template reads. */
export type Look = {
  name: string
  bg: string // the page
  panel: string // a card on the page
  deep: string // a clip's slot, and the pad around a clip
  ink: string // text
  mute: string // secondary text
  rule: string // lines and tracks
  red: string // the accent
  slate: string
  amber: string
  green: string
  violet: string
  // what is drawn on each tone (a pill's text, a mark): each its own, so a light tone and a dark one both read
  onRed: string
  onSlate: string
  onAmber: string
  onGreen: string
  onViolet: string
  onMute: string
  sans: string // the body's face
  serif: string // the headings' face
  faces?: string // a look's own faces, as @font-face rules (look.ts reads them from the repository); grimoire's has none
  set?: StageSet // the set its tokens light (look.ts derives it when a render reads a look file); grimoire's when absent
}

/** The system font stack: no face is fetched or bundled. */
const SYSTEM_FACES = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'

/**
 * Grimoire's own look (spec D7): a calm light set. A warm off-white field, white glass, dark ink and
 * the system fonts; grimoire's red, darkened to read on white, is the one accent. Every tone reads at
 * 4.5:1 or more on the field, and white reads at 5:1 or more on every tone.
 */
export const GRIMOIRE_LOOK: Look = {
  name: 'grimoire',
  bg: '#f4f1ec',
  panel: '#ffffff',
  deep: '#e8e4dc',
  ink: '#191c21',
  mute: '#5b616c',
  rule: '#d9d4cb',
  red: '#c8372e',
  slate: '#067596',
  amber: '#8f6500',
  green: '#007c51',
  violet: '#7d55c2',
  onRed: '#ffffff',
  onSlate: '#ffffff',
  onAmber: '#ffffff',
  onGreen: '#ffffff',
  onViolet: '#ffffff',
  onMute: '#ffffff',
  sans: SYSTEM_FACES,
  serif: SYSTEM_FACES,
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)
// A small inline markup for emphasis: *word* becomes a highlight.
const md = (s: string): string => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>')

const TONE: Record<Tone, string> = { red: 'var(--red)', slate: 'var(--slate)', amber: 'var(--amber)', green: 'var(--green)', violet: 'var(--violet)', mute: 'var(--mute)' }
/** What is drawn on each tone. */
const ON_TONE: Record<Tone, string> = { red: 'var(--on-red)', slate: 'var(--on-slate)', amber: 'var(--on-amber)', green: 'var(--on-green)', violet: 'var(--on-violet)', mute: 'var(--on-mute)' }
/** A second from a beat's reveal, as a CSS time. */
const at = (sec: number): string => `${sec.toFixed(3)}s`
/** A pill: its text on its tone, popping in at its second. */
const pillOf = (text: string, tone: Tone, delay: number): string => `<span class="pill pop" style="background:${TONE[tone]};color:${ON_TONE[tone]};--d:${at(delay)}">${esc(text)}</span>`

/** The look's tokens as CSS variables, after its own faces. A value is a CSS value, so a `;`, `{` or `}` in one is dropped. */
export function lookCss(look: Look): string {
  const clean = (v: string) => v.replace(/[;{}<>]/g, '')
  const vars: [string, string][] = [
    ['bg', look.bg], ['panel', look.panel], ['deep', look.deep], ['ink', look.ink], ['mute', look.mute], ['rule', look.rule],
    ['red', look.red], ['slate', look.slate], ['amber', look.amber], ['green', look.green], ['violet', look.violet],
    ['on-red', look.onRed], ['on-slate', look.onSlate], ['on-amber', look.onAmber], ['on-green', look.onGreen], ['on-violet', look.onViolet],
    ['on-mute', look.onMute], ['sans', look.sans], ['serif', look.serif],
  ]
  return `${look.faces ?? ''}:root{${vars.map(([k, v]) => `--${k}:${clean(v)}`).join(';')}}`
}

/** A box on a beat, in pixels: a screen's frame, or the area it is fitted into. */
type Box = { x: number; y: number; w: number; h: number }
/** A screen's area (spec D5): the whole frame below its tag and above the captions' strip (its top is at 928), or down to the frame's foot with no strip. */
const SCREEN_X = 40
const SCREEN_TOP = 108
const SCREEN_BOTTOM = 904
const SCREEN_BOTTOM_BARE = PAGE_HEIGHT - 36
const areaOf = (strip: boolean): Box => ({ x: SCREEN_X, y: SCREEN_TOP, w: PAGE_WIDTH - 2 * SCREEN_X, h: (strip ? SCREEN_BOTTOM : SCREEN_BOTTOM_BARE) - SCREEN_TOP })
/** A picture of w × h, as large as the box allows, centred in it. */
function fit(w: number, h: number, box: Box): Box {
  const k = Math.min(box.w / w, box.h / h)
  const fw = Math.round(w * k)
  const fh = Math.round(h * k)
  return { x: box.x + Math.round((box.w - fw) / 2), y: box.y + Math.round((box.h - fh) / 2), w: fw, h: fh }
}
const boxCss = (b: Box): string => `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`
/** The smallest box around two. */
const unionOf = (a: Box, b: Box): Box => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)]
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
/** A box, from the top left of another. */
const within = (b: Box, of: Box): Box => ({ x: b.x - of.x, y: b.y - of.y, w: b.w, h: b.h })

/** A screen's corners, in pixels of the page: its frame's, and the clip FFmpeg lays in it (cli.ts). */
export const SCREEN_RADIUS = 20
/** The wipe from a before to its after, and from a compare's A to its B: left to right, eased in and out. */
export const WIPE_EASE = 'cubic-bezier(.65,0,.35,1)'
/**
 * A screen's lead-in (spec D5): its heading on the set, its top LEAD_TOP px down the frame. As the
 * camera pushes into the screen, the heading shrinks into its label at the top left: to LEAD_SCALE of
 * its size (its 68 px to the label's 26 px), its top left moved to the label's text. The screen grows
 * from PUSH_FROM of its size, and its label fades in over the push's second half.
 */
const LEAD_TOP = 400
const LEAD_SCALE = 0.38
const LEAD_TO = { x: -76, y: -356 }
const PUSH_FROM = 0.72
const LABEL_IN = round3(PUSH_IN / 2)
/**
 * The cursor's ring (spec D5): what changed between a before and its after, found in the page. A pixel
 * differs when its red, green, blue and alpha differ by more than RING_THRESHOLD in all, of 1020. The
 * picture is read in cells of RING_CELL × RING_CELL pixels: a cell with fewer than RING_NOISE pixels
 * that differ is noise (an edge smoothed, a dithered gradient), and left out. The box around the rest
 * is what changed. A box over RING_WHOLE of the picture is the whole screen: no ring.
 */
export const RING_THRESHOLD = 60
export const RING_CELL = 8
export const RING_NOISE = 4
export const RING_WHOLE = 0.5
/** The most pixels the page reads of a picture: a larger one is compared at a smaller scale, both pictures alike. */
const RING_PIXELS = 8_000_000
/** The ring around what changed: RING_PAD px of the page around it, RING_MIN px a side at least. The cursor's tip, in its own pixels. */
const RING_PAD = 14
const RING_MIN = 72
const CURSOR_TIP = 4
/**
 * Pixels past a wipe's box that its clip reaches, so a screen's shadow is wiped with it. Its edge, a
 * line of the accent, travels with the wipe.
 */
const WIPE_MARGIN = 180
/** Why a screen has no ring: the report's `ring`, when there is none. */
export const NO_RING = {
  noBefore: 'there is no before: a new state',
  noAfter: 'there is no after',
  large: 'a picture is over 16 MB: too large to show',
  pans: 'the page pans: it is more than 3 times as tall as it is wide',
  size: 'the two pictures differ in size',
  unread: 'a picture could not be read',
  same: 'the two pictures are the same',
  whole: 'more than half the picture differs: the whole screen changed',
  clip: 'a clip: there are no two pictures to compare',
  two: 'two screens, not one before and after: nothing to compare',
  notDrawn: 'an artboard could not be drawn',
} as const
/** A screen's ring, as the report gives it: the box around what changed, in the picture's own pixels, or why there is none. */
export type Ring = { x: number; y: number; w: number; h: number } | { why: string }

/** Seconds a sentence's caption stays after it is said; seconds before a beat ends when its last caption and its speaker leave. */
const CAPTION_HOLD = 0.12
const LEAVE = 0.2

const EASE = 'cubic-bezier(.2,.8,.2,1)'
const BASE = `
*{box-sizing:border-box;margin:0}
html,body{width:${PAGE_WIDTH}px;height:${PAGE_HEIGHT}px;overflow:hidden;background:var(--bg);color:var(--ink);font:400 32px/1.35 var(--sans);-webkit-font-smoothing:antialiased}
h1,h2,.serif{font-family:var(--serif);font-weight:650;letter-spacing:-.03em;text-wrap:balance}
em,.acc{font-style:normal;color:var(--red)}
.stage{position:absolute;left:140px;right:140px;top:110px;bottom:200px;display:flex;flex-direction:column;justify-content:center}
.bare .stage{bottom:110px}
.label{font-size:24px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--slate);margin-bottom:18px}
h2{font-size:68px;line-height:1.08;max-width:1500px;margin-bottom:34px}
.glass{background:color-mix(in srgb,var(--panel) ${GLASS}%,transparent);backdrop-filter:blur(24px) saturate(1.2);border:1px solid color-mix(in srgb,var(--panel) 90%,transparent);box-shadow:0 30px 80px rgba(30,45,80,.12),0 8px 24px rgba(30,45,80,.06);border-radius:28px}
.in{animation:rise .62s ${EASE} both;animation-delay:calc(var(--i,0) * 110ms + 80ms)}
.slide{animation:slide .48s ${EASE} both;animation-delay:calc(var(--i,0) * 150ms + 350ms)}
.item{animation:slide ${ITEM_IN}s ${EASE} var(--d) both}
.pop{animation:pop ${POP}s cubic-bezier(.3,1.5,.5,1) both;animation-delay:var(--d,1s)}
.fade{animation:fade ${FADE}s ease-out both;animation-delay:var(--d,.3s)}
@keyframes rise{from{opacity:0;transform:translateY(30px)}}
@keyframes slide{from{opacity:0;transform:translateX(-32px)}}
@keyframes pop{from{opacity:0;transform:scale(.82)}}
@keyframes fade{from{opacity:0}}
.dim{animation:dim ${PULL}s ease-out var(--p) forwards}.pull{animation:focus ${PULL}s ease-out var(--p) both}
@keyframes strike{from{transform:scaleX(0)}}@keyframes grey{to{color:var(--mute)}}
.up{animation:rise ${WORD_RISE}s ${EASE} var(--d) both}
@keyframes key{from{font-size:0}}@keyframes lift{to{opacity:0;transform:translateY(-150px) scale(.92);filter:blur(8px)}}@keyframes press{50%{transform:scale(.86)}}
.pill{display:inline-block;padding:10px 24px;border-radius:30px;font-size:24px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
.chap h1{font-size:118px;line-height:1.02;letter-spacing:-.04em;max-width:1600px}
.kick{font-size:24px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:var(--mute);margin-bottom:30px}
.w{display:inline-block;animation:word ${WORD_RISE}s ${EASE} var(--w) both}
@keyframes word{from{opacity:0;transform:translateY(30px);filter:blur(10px)}}
.still{animation:fade ${DIAGRAM_IN}s ease-out both}
.screen{position:absolute;inset:0}
@keyframes cut{to{opacity:0}}@keyframes later{from{opacity:0}}
.lead{position:absolute;left:140px;right:140px;top:${LEAD_TOP}px;transform-origin:0 0;animation:shrink ${PUSH_IN}s ${EASE} var(--o) forwards}
.lead h2{margin:0}
@keyframes shrink{to{opacity:0;transform:translate(${LEAD_TO.x}px,${LEAD_TO.y}px) scale(${LEAD_SCALE})}}
.shot{position:absolute;inset:0;transform-origin:50% 47%;animation:push ${PUSH_IN}s ${EASE} var(--p) both}.shot.here{animation:none}
@keyframes push{from{opacity:0;transform:scale(${PUSH_FROM})}}
.tag{position:absolute;left:${SCREEN_X}px;top:36px;display:inline-flex;align-items:center;gap:14px;padding:8px 24px;border-radius:30px;font-size:26px;font-weight:600;line-height:1.35;animation:fade ${LABEL_IN}s ease-out var(--ti) both}
.tag.cut{animation:fade ${LABEL_IN}s ease-out var(--ti) both,cut .001s linear var(--c) forwards}
.tag.later{animation:later .001s linear var(--c) both}
.tag b{color:var(--mute)}.tag b.acc{color:var(--red)}.tag i{font-style:normal;color:var(--mute)}
.tag .all{display:none;color:var(--mute)}[data-all] .tag .all{display:inline}
.scr{position:absolute;border-radius:${SCREEN_RADIUS}px;overflow:hidden;background:var(--deep);box-shadow:0 46px 110px rgba(30,45,80,.2),0 10px 28px rgba(30,45,80,.08)}
.scr img{display:block;width:100%;height:100%;object-fit:contain}
.scr .poster{position:absolute;left:0;top:0}.poster.later{animation:later .001s linear var(--c) both}
.scr.tall img{object-fit:cover;object-position:50% 0}.scr.pan img{animation:pan var(--pan) linear var(--pd) both}
@keyframes pan{to{object-position:50% 100%}}
.wipe,.unwipe{position:absolute}
.wipe{animation:wipe ${WIPE}s ${WIPE_EASE} var(--w) backwards}.unwipe{animation:unwipe ${WIPE}s ${WIPE_EASE} var(--w) forwards}
@keyframes wipe{from{clip-path:inset(-${WIPE_MARGIN}px calc(100% + ${WIPE_MARGIN}px) -${WIPE_MARGIN}px -${WIPE_MARGIN}px)}to{clip-path:inset(-${WIPE_MARGIN}px)}}
@keyframes unwipe{from{clip-path:inset(-${WIPE_MARGIN}px)}to{clip-path:inset(-${WIPE_MARGIN}px -${WIPE_MARGIN}px -${WIPE_MARGIN}px calc(100% + ${WIPE_MARGIN}px))}}
.edge{position:absolute;width:4px;margin-left:-2px;border-radius:2px;background:var(--red);box-shadow:0 0 18px var(--red);animation:edge ${WIPE}s ${WIPE_EASE} var(--w) both,edgeop ${WIPE}s linear var(--w) both}
@keyframes edge{from{transform:translateX(-${WIPE_MARGIN}px)}to{transform:translateX(var(--ew))}}@keyframes edgeop{0%,100%{opacity:0}12%,88%{opacity:1}}
.ring{position:absolute;border:4px solid var(--red);border-radius:16px;box-shadow:0 0 0 8px color-mix(in srgb,var(--red) 18%,transparent);animation:ring ${RING_IN}s cubic-bezier(.3,1.4,.5,1) var(--r) both}
@keyframes ring{from{opacity:0;transform:scale(1.25)}}
.cur{position:absolute;left:0;top:0;animation:cursor ${CURSOR_MOVE}s cubic-bezier(.45,0,.2,1) var(--c) both}
@keyframes cursor{from{opacity:0;transform:translate(var(--x0),var(--y0))}to{opacity:1;transform:translate(var(--x1),var(--y1))}}
.cur svg{display:block;transform-origin:${CURSOR_TIP}px ${CURSOR_TIP}px;animation:press .3s ease-in-out var(--k) both}
.scr.none{background:none;box-shadow:none;border:3px dashed var(--rule);display:grid;place-items:center}
.scr.none span{font-size:30px;color:var(--mute);padding:0 60px;text-align:center}
.strip{position:absolute;left:40px;right:40px;bottom:32px;height:120px;display:flex;align-items:center;padding:0 40px;border-radius:26px}
.spk{position:relative;width:330px;height:100%;flex:none}
.who{position:absolute;inset:0;display:flex;align-items:center;gap:16px}
.who i{width:18px;height:18px;border-radius:50%;flex:none}
.who b{display:block;font-size:24px;font-weight:600}.who span{display:block;font-size:19px;color:var(--mute)}
.capt{position:relative;flex:1;height:100%;border-left:1px solid color-mix(in srgb,var(--ink) 12%,transparent);margin-left:6px}
.capt span{position:absolute;left:34px;right:0;top:50%;transform:translateY(-50%);font-size:29px;line-height:1.35;animation:capin .18s ease-out var(--a) both,capout .18s ease-in var(--b) forwards}
.capt span.last{animation:capin .18s ease-out var(--a) both}
@keyframes capin{from{opacity:0}to{opacity:1}}@keyframes capout{from{opacity:1}to{opacity:0}}
`

/** A picture taller than this many times its width is a full-length page: it pans in its frame, from its top to its bottom. */
export const STILLS_PAN_RATIO = 3
/** The largest picture a page carries (16 MB): a larger one is an empty frame that says so, never base64 in the page. */
export const STILLS_MAX_BYTES = 16 * 1024 * 1024
/**
 * Draws an artboard of a Claude Design canvas (a `.dc.html` file, loaded from the disk) as the canvas
 * draws it, with no runtime: the frames of a stills scene from the changes canvas (spec D5 of the
 * sigma-canvas design). Run in the artboard's page once it has loaded. A model drew its frame in
 * plain markup, its styles inline (skills/sigma/draw.md): no instance to mount, no script to run.
 * The helmet's styles go to the head. It waits for the fonts and the pictures, and resolves to the
 * size of the artboard's first element, its frame: what the render then takes a picture of.
 */
export const ARTBOARD_SCRIPT = `(async () => {
  const dc = document.querySelector('x-dc')
  if (!dc) throw new Error('no <x-dc>: not an artboard')
  for (const helmet of [...dc.querySelectorAll('helmet')]) {
    for (const child of [...helmet.children]) document.head.appendChild(child)
    helmet.remove()
  }
  if (!dc.firstElementChild) throw new Error('its <x-dc> holds no frame: not an artboard')
  dc.style.display = 'contents'
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((done) => { img.onload = img.onerror = done }))))
  const box = dc.firstElementChild.getBoundingClientRect()
  return { w: Math.ceil(box.width), h: Math.ceil(box.height) }
})()`

/** Seconds after a full-length page shows when it starts to pan, and before its beat ends when it stops; the shortest pan. */
const PAN_LEAD = 0.3
const PAN_TAIL = 0.6
const PAN_MIN = 1

/** Each kind's own CSS, kept to its beats by a scope. A screen's is the base's: a screen is a frame, its wipe, its ring and its label. */
const KIND: Record<Scene['kind'], string> = {
  title: `.tab{display:inline-block;background:var(--red);color:var(--on-red);font-size:24px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;padding:8px 20px;border-radius:30px;margin-bottom:40px;align-self:flex-start}
h1{font-size:104px;line-height:1.02;letter-spacing:-.04em;max-width:1560px}.sub{font-size:38px;color:var(--mute);margin-top:34px;max-width:1300px}
.hero{display:flex;flex-direction:column;align-items:center;text-align:center}.hero .tab{align-self:center}
.ask{position:absolute;inset:0;display:grid;place-items:center}
.prompt{display:flex;align-items:center;gap:28px;width:1100px;min-height:104px;padding:18px 20px 18px 46px;border-radius:52px;animation:rise ${FADE}s ${EASE} 0s both,lift ${LIFT}s cubic-bezier(.6,0,.2,1) var(--l) forwards}
.typed{flex:1;font-size:38px;line-height:1.3}.k{animation:key .01s steps(1) var(--k) both}
.caret{display:inline-block;width:3px;height:1.1em;margin-left:3px;vertical-align:-.2em;background:var(--red)}
.send{flex:none;width:64px;height:64px;border-radius:50%;display:grid;place-items:center;background:var(--red);color:var(--on-red);animation:press .3s ease-in-out var(--d) both}`,
  points: `ul{list-style:none;padding:0;display:grid;gap:22px;max-width:1450px}li{position:relative;padding-left:46px;font-size:38px}
li::before{content:"";position:absolute;left:0;top:.42em;width:16px;height:16px;border-radius:50%;background:var(--slate)}.pill{margin-top:40px;align-self:flex-start}`,
  decision: `.q{font:650 56px/1.08 var(--serif);letter-spacing:-.03em;max-width:1500px;margin-bottom:30px;text-wrap:balance}.card{padding:44px 52px;max-width:1640px}
.card h2{font-size:60px;margin-bottom:26px}.why{list-style:none;padding:0;display:grid;gap:14px}.why li{position:relative;padding-left:40px;font-size:33px}
.why li::before{content:"";position:absolute;left:0;top:.45em;width:14px;height:14px;border-radius:50%;background:var(--slate)}
.rej{display:flex;flex-wrap:wrap;gap:12px 40px;margin-top:30px;font-size:26px;color:var(--mute)}
.rej s{position:relative;text-decoration:none;color:var(--ink);animation:grey ${STRIKE}s ease-out var(--s) forwards}.rej s i{position:absolute;left:-4px;right:-4px;top:54%;height:3px;border-radius:2px;background:var(--red);transform-origin:0 50%;animation:strike ${STRIKE}s cubic-bezier(.6,0,.2,1) var(--s) both}
.pill{margin-top:30px;align-self:flex-start}`,
  bars: `.rows{display:grid;grid-template-columns:auto 1fr;gap:26px 40px;align-items:center;max-width:1500px}.rl{font-size:36px}
.bar{display:flex;align-items:center;gap:24px}.bar i{display:block;height:44px;border-radius:8px}.bar b{font:650 52px var(--serif);letter-spacing:-.02em}`,
  flow: `.steps{display:grid;grid-template-columns:repeat(var(--k),1fr);gap:26px}.step{border-top:6px solid var(--slate);padding-top:22px}
.step.you{border-color:var(--red)}.step b{display:block;font:650 34px/1.15 var(--serif);letter-spacing:-.02em;margin-bottom:12px}
.step span{display:block;font-size:24px;color:var(--mute)}.step small{display:block;font-size:22px;font-weight:600;color:var(--slate);margin-bottom:10px}.step.you small{color:var(--red)}`,
  compare: '',
  clip: '',
  stills: '',
  status: `.rows{display:grid;gap:20px;max-width:1600px}.r{display:grid;grid-template-columns:64px 1fr;gap:22px;align-items:start}
.m{width:56px;height:56px;border-radius:50%;display:grid;place-items:center}
.r b{display:block;font-size:34px;font-weight:500}.r span{display:block;font-size:25px;color:var(--mute);margin-top:4px}`,
  stats: `.grid{display:grid;grid-template-columns:repeat(var(--k),1fr);gap:40px}.v{font:650 116px/1 var(--serif);letter-spacing:-.04em}
.v small{font-size:44px;margin-left:8px;color:var(--mute);letter-spacing:0}.l{font-size:28px;color:var(--mute);margin-top:16px;max-width:520px}.stat{border-top:6px solid var(--k2,var(--slate));padding-top:26px}`,
  ask: `h2{font-size:80px}ul{list-style:none;padding:0;display:grid;gap:22px;max-width:1500px}li{display:flex;gap:26px;align-items:center;font-size:38px}
li i{width:38px;height:38px;border:3px solid var(--ink);border-radius:8px;flex:none}.foot{margin-top:46px;color:var(--red);font-size:32px;font-weight:600}`,
  html: '',
}

/** Each mark: its drawing, in the on-colour (`currentColor`), and the tone it sits on. */
const MARK: Record<Mark, [string, Tone]> = {
  done: ['<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'green'],
  other: ['<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19 4.5V9h-4.5"/>', 'amber'],
  missing: ['<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>', 'red'],
  extra: ['<path d="M12 5v14M5 12h14"/>', 'violet'],
  hard: ['<path d="M12 5.5v8"/><path d="M12 18.2v.1"/>', 'amber'],
  stop: ['<rect x="7" y="7" width="10" height="10" fill="currentColor" stroke="none"/>', 'red'],
}
const markOf = (mark: Mark): string => {
  const [d, tone] = MARK[mark]
  return `<i class="m" style="background:${TONE[tone]}"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="${ON_TONE[tone]}" style="color:${ON_TONE[tone]}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg></i>`
}

/** A scene's small label above its heading: rising with it, or still on a diagram. */
const labelOf = (label: string | undefined, rises = true): string => (label ? `<div class="label${rises ? ' in' : ''}">${esc(label)}</div>` : '')

const IMAGE_MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }
/** A picture the page carries, as a data: URL. */
const dataOf = (file: string, bytes: Buffer = readFileSync(file)): string => `data:${IMAGE_MIME[extname(file).toLowerCase()] ?? 'image/png'};base64,${bytes.toString('base64')}`

/** A PNG's size, from its header; null for any other file. */
export function pngSize(bytes: Buffer): { width: number; height: number } | null {
  return bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString('latin1', 12, 16) === 'IHDR' ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : null
}

/** A stills side's picture: carried in the page, with its size (null: not a PNG), the frame it fills (null: the area's, its size unknown) and whether it pans; or the reason it is not carried. */
type Shot = { img: string; size: { width: number; height: number } | null; box: Box | null; pan: boolean } | { why: string; ring?: string }

/** The label of a stills side whose artboard could not be drawn, before why. */
export const ARTBOARD_NOT_DRAWN = 'Not drawn'

function shotOf(file: string | undefined, area: Box, notDrawn?: string): Shot {
  if (notDrawn !== undefined) return { why: notDrawn, ring: NO_RING.notDrawn }
  if (file === undefined) return { why: '' }
  if (statSync(file).size > STILLS_MAX_BYTES) return { why: `The picture is over ${STILLS_MAX_BYTES / 1024 / 1024} MB: too large to show` }
  const bytes = readFileSync(file)
  const size = pngSize(bytes)
  const img = dataOf(file, bytes)
  if (size === null || size.width === 0 || size.height === 0) return { img, size: null, box: null, pan: false }
  if (size.height <= size.width * STILLS_PAN_RATIO) return { img, size, box: fit(size.width, size.height, area), pan: false }
  // a full-length page pans in a frame of the area's height, as wide as a portrait screen or as the page, whichever is wider
  const w = Math.min(area.w, Math.max(Math.round((area.h * 9) / 16), size.width))
  return { img, size, box: { x: area.x + Math.round((area.w - w) / 2), y: area.y, w, h: area.h }, pan: true }
}

/** A full-length page's pan: from PAN_LEAD after it shows (`from`, from the reveal) to PAN_TAIL before the beat's end, PAN_MIN at least. */
function panOf(from: number, end: number): string {
  const at = round3(from + PAN_LEAD)
  return `;--pd:${at.toFixed(3)}s;--pan:${round3(Math.max(PAN_MIN, end - PAN_TAIL - at)).toFixed(3)}s`
}

/**
 * A picture in its frame, or an empty frame that says why there is none. `pic`: the page compares it,
 * as the before (a) or the after (b). `pan`: its pan, if it is a full-length page that pans; one that
 * does not shows its top.
 */
function frameOf(shot: Shot, box: Box, pic: 'a' | 'b' | null, pan: string | null): string {
  if ('why' in shot) return `<div class="scr none" style="${boxCss(box)}">${shot.why ? `<span>${esc(shot.why)}</span>` : ''}</div>`
  const cls = !shot.pan ? 'scr' : pan === null ? 'scr tall' : 'scr tall pan'
  return `<div class="${cls}" style="${boxCss(box)}${shot.pan && pan !== null ? pan : ''}"><img src="${shot.img}" alt=""${pic ? ` data-pic="${pic}"` : ''}></div>`
}

/**
 * A wipe over `box`, `w` seconds from the reveal: what leaves (`out`) is cut away from the left as
 * what arrives (`into`) is revealed in its place. Their frames are placed from the box's top left.
 */
const wipeOf = (out: string, into: string, box: Box, w: number): string => {
  const style = `${boxCss(box)};--w:${at(w)}`
  return `<div class="unwipe" style="${style}">${out}</div><div class="wipe" style="${style}">${into}</div><i class="edge" style="left:${box.x}px;top:${box.y}px;height:${box.h}px;--w:${at(w)};--ew:${box.w + WIPE_MARGIN}px"></i>`
}

/** The cursor: an arrow in the ink, outlined in the panel, its tip CURSOR_TIP px from its top left. */
const CURSOR = `<svg width="44" height="44" viewBox="0 0 22 22"><path d="M2 2v17.5l4.8-4.6 3 6.8 3.2-1.4-3-6.7h6.7z" fill="var(--ink)" stroke="var(--panel)" stroke-width="1.2" stroke-linejoin="round"/></svg>`

/**
 * The ring and the cursor that goes to it, over the after's frame. The page places both once it has
 * compared the pictures (PAGE_SCRIPT), or removes them. The cursor sets off from the frame's lower
 * right at `c` seconds from the reveal, and the ring is drawn as it arrives.
 */
function ringOf(frame: Box, c: number): string {
  const x = frame.x + Math.round(frame.w * 0.8) - CURSOR_TIP
  const y = frame.y + Math.round(frame.h * 0.9) - CURSOR_TIP
  const there = at(round3(c + CURSOR_MOVE))
  return `<div class="ring" data-frame="${frame.x},${frame.y},${frame.w},${frame.h}" style="--r:${there}"></div><div class="cur" style="--c:${at(c)};--k:${there};--x0:${x}px;--y0:${y}px;--x1:${x}px;--y1:${y}px">${CURSOR}</div>`
}

/**
 * A screen's label, top left: its side's label, a dot, then the scene's heading. It fades in over the
 * push's second half, as the heading shrinks into it. `cls` and `style`: when it gives way to the next,
 * or takes over from the last. `all`: the note the page shows when the whole screen changed.
 */
function tagOf(label: string, heading: string, accent: boolean, cls: string, style: string, all = false): string {
  if (!label && !heading) return ''
  const side = label ? `<b${accent ? ' class="acc"' : ''}>${esc(label)}</b>${heading ? '<i>·</i>' : ''}` : ''
  return `<div class="tag glass${cls}" style="${style}">${side}${md(heading)}${all ? '<span class="all">· the whole screen changed</span>' : ''}</div>`
}

/**
 * A screen's beat (spec D5): the shot the camera pushes into at `push`, then its heading's lead-in on
 * the set, which shrinks away as the push starts, then its labels. `why`: why it has no ring, or empty
 * when the page compares its pictures.
 */
function screenOf(heading: string, r: Reveals, why: string, shot: string, tags: string): string {
  // a clip in its still's place has no push: it is there at once
  if (r.push === null) return `<div class="shot here" data-ring="${esc(why)}">${shot}</div>${tags}`
  const push = at(r.push)
  const lead = r.words.length ? `<div class="lead" style="--o:${push}"><h2>${wordsOf(heading, r.words)}</h2></div>` : ''
  return `<div class="shot" data-ring="${esc(why)}" style="--p:${push}">${shot}</div>${lead}${tags}`
}

/** Why a stills scene has no ring, as far as its scene and files tell (the page tells the rest); null: the page compares them. */
function ringWhy(s: StillsScene, a: Shot, z: Shot): string | null {
  if ('why' in a) return a.ring ?? (a.why ? NO_RING.large : NO_RING.noBefore)
  if ('why' in z) return z.ring ?? (z.why ? NO_RING.large : NO_RING.noAfter)
  if (s.ring === false) return NO_RING.two
  if (a.pan || z.pan) return NO_RING.pans
  if (a.size && z.size && (a.size.width !== z.size.width || a.size.height !== z.size.height)) return NO_RING.size
  return null
}

/** A stills scene's pictures, and the frames they fill: each its own, or the other's when it has no picture, else the area. */
function stillsShots(t: Timed, area: Box): { a: Shot; z: Shot; aBox: Box; zBox: Box } {
  const side = (slot: string) => t.stills?.find((k) => k.slot === slot)
  const [a, z] = [shotOf(side('a')?.file, area, side('a')?.why), shotOf(side('b')?.file, area, side('b')?.why)]
  const own = (x: Shot): Box | null => ('img' in x ? (x.box ?? area) : null)
  return { a, z, aBox: own(a) ?? own(z) ?? area, zBox: own(z) ?? own(a) ?? area }
}

/**
 * A stills scene (spec D5). Its before fills the frame once the push is done; a wipe then reveals the
 * after in its place, and the cursor goes to what changed and rings it. With no before, the after
 * shows alone, labelled New. A side with no picture is an empty frame the size of the other. Two
 * different screens (`ring: false`) wipe the same way, and nothing is compared or ringed.
 */
function stillsBody(s: StillsScene, t: Timed, b: StageBeat, area: Box, r: Reveals): string {
  const { a, z, aBox, zBox } = stillsShots(t, area)
  const end = round3(b.end - b.reveal)
  const ti = `--ti:${at(round3((r.push ?? 0) + LABEL_IN))}`
  const why = ringWhy(s, a, z)
  if (r.wipe === null) return screenOf(s.heading, r, why ?? NO_RING.noBefore, frameOf(z, zBox, null, panOf(r.headingIn, end)), tagOf('New', s.heading, true, '', ti))
  const box = unionOf(aBox, zBox)
  const pics = why === null
  const shot =
    wipeOf(frameOf(a, within(aBox, box), pics ? 'a' : null, null), frameOf(z, within(zBox, box), pics ? 'b' : null, panOf(round3(r.wipe + WIPE), end)), box, r.wipe) +
    (pics && r.cursor !== null ? ringOf(zBox, r.cursor) : '')
  const mid = `--c:${at(round3(r.wipe + WIPE / 2))}`
  return screenOf(s.heading, r, why ?? '', shot, tagOf(s.a.label, s.heading, false, ' cut', `${ti};${mid}`) + tagOf(s.b.label, s.heading, true, ' later', mid, pics))
}

/** A clip's frame: fitted to its picture once probed, else to a 16:9 one. */
const clipBox = (k: Timed['clips'][number] | undefined, area: Box): Box => (k?.w && k.h ? fit(k.w, k.h, area) : fit(PAGE_WIDTH, PAGE_HEIGHT, area))

/**
 * A clip's slot, where FFmpeg lays it (cli.ts), at its place in a box. Its posters, once the render
 * has made them (`first`, `last`): the clip's first frame until it plays at `from` (seconds from the
 * reveal), then its last, under the clip as it plays and after. So the screen is never an empty
 * frame: not during the push, the wipe or the move away.
 */
function slotOf(name: string, box: Box, k?: Timed['clips'][number], from = 0): string {
  const posters = k?.first && k.last ? `<img class="poster" src="${dataOf(k.first)}" alt=""><img class="poster later" style="--c:${at(from)}" src="${dataOf(k.last)}" alt="">` : ''
  return `<div class="scr" style="${boxCss(box)}" data-slot="${name}">${posters}</div>`
}

/** Seconds after a prompt's last character when its send key is pressed, and the key: an arrow drawn in its on-colour. */
const SEND_AFTER = 0.1
const SEND_KEY = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/></svg>'

/** A beat's body, timed from its reveal: words rise, a diagram stays still, a screen is a frame. `prev`: the scene before it in its chapter. */
function sceneBody(s: Scene, t: Timed, b: StageBeat, area: Box, prev: Timed | undefined): string {
  const r: Reveals = revealsOf(t) ?? { typed: [], lift: null, words: [], pull: null, headingIn: 0, items: [], struck: [], last: null, done: 0, push: null, wipe: null, cursor: null }
  const item = (i: number): string => `style="--d:${at(r.items[i] ?? 0)}"`
  switch (s.kind) {
    case 'title': {
      const sub = s.sub ? `<p class="sub fade" style="--d:${at(r.last ?? 0)}">${md(s.sub)}</p>` : ''
      if (r.lift === null) return `<span class="tab in" style="--i:0">${esc(s.tab)}</span><h1>${wordsOf(s.heading, r.words)}</h1>${sub}`
      // the prompt typed live, a character at a time, then its line lifts and the title rises in its place
      const keys = promptChars(s.prompt ?? '').map((c, i) => `<span class="k" style="--k:${at(r.typed[i] ?? 0)}">${esc(c)}</span>`).join('')
      const send = `<b class="send" style="--d:${at(round3((r.typed.at(-1) ?? 0) + SEND_AFTER))}">${SEND_KEY}</b>`
      return `<div class="hero"><span class="tab up" style="--d:${at(r.words[0] ?? 0)}">${esc(s.tab)}</span><h1>${wordsOf(s.heading, r.words)}</h1>${sub}</div><div class="ask"><div class="prompt glass" style="--l:${at(r.lift)}"><p class="typed">${keys}<i class="caret"></i></p>${send}</div></div>`
    }
    case 'points':
      return `${labelOf(s.label)}<h2>${wordsOf(s.heading, r.words)}</h2>
<ul>${s.points.map((p, i) => `<li class="item" ${item(i)}>${md(p)}</li>`).join('')}</ul>
${s.pill ? pillOf(s.pill.text, s.pill.tone, r.last ?? 0) : ''}`
    case 'decision': {
      // its question, then a focus pull to its choice; its reasons on the voice, its rejected options struck one by one, its pill last
      const pull = `style="--p:${at(r.pull ?? 0)}"`
      const last = r.last ?? 0
      const pill = s.yours
        ? pillOf('Your call', 'amber', last)
        : s.oneWay === undefined
          ? ''
          : s.oneWay
            ? pillOf('One-way door: yours to decide', 'red', last)
            : pillOf('Easy to undo: the factory decides', 'slate', last)
      return `${labelOf(s.label)}<p class="q dim" ${pull}>${wordsOf(s.question, r.words)}</p>
<div class="card glass pull" ${pull}><h2>${md(s.choice)}</h2><ul class="why">${s.why.map((w, i) => `<li class="item" ${item(i)}>${md(w)}</li>`).join('')}</ul></div>
${s.rejected?.length ? `<div class="rej fade" style="--d:${at(r.pull ?? 0)}">${s.rejected.map((x, j) => `<span><s style="--s:${at(r.struck[j] ?? 0)}">${esc(x.name)}<i></i></s> ${md(x.why)}</span>`).join('')}</div>` : ''}${pill}`
    }
    case 'bars': {
      const max = Math.max(...s.rows.map((r) => r.value), 1)
      return `${labelOf(s.label, false)}<h2>${md(s.heading)}</h2><div class="rows">${s.rows
        .map((r) => `<div class="rl">${md(r.label)}</div><div class="bar"><i style="width:${Math.round((r.value / max) * 980)}px;background:${TONE[r.tone ?? 'slate']}"></i><b>${r.value}</b></div>`)
        .join('')}</div>`
    }
    case 'flow':
      return `${labelOf(s.label, false)}<h2>${md(s.heading)}</h2><div class="steps" style="--k:${s.steps.length}">${s.steps
        .map((st, i) => `<div class="step${st.you ? ' you' : ''}"><small>${i + 1}</small><b>${md(st.title)}</b>${st.note ? `<span>${md(st.note)}</span>` : ''}</div>`)
        .join('')}</div>`
    case 'compare': {
      // A, then a wipe to B in its place once A has played: each fitted to its own clip
      const [ka, kb] = t.clips
      const [aBox, bBox] = [clipBox(ka, area), clipBox(kb, area)]
      const box = unionOf(aBox, bBox)
      const from = round3(clipAt(t) - revealAt(s.kind, t.moves))
      const wipe = round3(from + (ka?.sec ?? 0))
      const mid = `--c:${at(round3(wipe + WIPE / 2))}`
      const ti = `--ti:${at(round3((r.push ?? 0) + LABEL_IN))}`
      return screenOf(s.heading, r, NO_RING.clip, wipeOf(slotOf('a', within(aBox, box), ka, from), slotOf('b', within(bBox, box), kb, round3(wipe + WIPE)), box, wipe), tagOf(s.a.label, s.heading, false, ' cut', `${ti};${mid}`) + tagOf(s.b.label, s.heading, true, ' later', mid))
    }
    case 'clip': {
      const from = round3(clipAt(t) - revealAt(s.kind, t.moves))
      // in its still's place, the after's frame exactly, its label at once
      if (inPlace(t) && prev?.scene.kind === 'stills') return screenOf(s.heading, r, NO_RING.clip, slotOf('clip', stillsShots(prev, area).zBox, t.clips[0], from), tagOf(s.label ?? '', s.heading, false, ' later', '--c:0.000s'))
      // a phone's portrait clip takes the full height, centred
      return screenOf(s.heading, r, NO_RING.clip, slotOf('clip', clipBox(t.clips[0], area), t.clips[0], from), tagOf(s.label ?? '', s.heading, false, '', `--ti:${at(round3((r.push ?? 0) + LABEL_IN))}`))
    }
    case 'stills':
      return stillsBody(s, t, b, area, r)
    case 'status':
      return `${labelOf(s.label)}<h2>${wordsOf(s.heading, r.words)}</h2><div class="rows">${s.rows
        .map((row, i) => `<div class="r item" ${item(i)}>${markOf(row.mark)}<div><b>${md(row.text)}</b>${row.why ? `<span>${md(row.why)}</span>` : ''}</div></div>`)
        .join('')}</div>`
    case 'stats':
      return `${labelOf(s.label, false)}${s.heading ? `<h2>${md(s.heading)}</h2>` : ''}<div class="grid" style="--k:${s.items.length}">${s.items
        .map((it) => `<div class="stat" style="--k2:${TONE[it.tone ?? 'slate']}"><div class="v">${esc(it.value)}${it.unit ? `<small>${esc(it.unit)}</small>` : ''}</div><div class="l">${md(it.label)}</div></div>`)
        .join('')}</div>`
    case 'ask':
      return `<h2>${wordsOf(s.heading, r.words)}</h2><ul>${s.items.map((it, i) => `<li class="item" ${item(i)}><i></i>${md(it)}</li>`).join('')}</ul>${s.footer ? `<p class="foot fade" style="--d:${at(r.last ?? 0)}">${md(s.footer)}</p>` : ''}`
    case 'html':
      return s.html
  }
}

/** A scene's beat: its section on the field, in focus while the camera is on it, its body timed from its reveal (`data-t0`). */
function sceneBeat(t: Timed, b: StageBeat, area: Box, prev: Timed | undefined): string {
  const kind = t.scene.kind
  const main = isScreen(kind) ? 'screen' : isDiagram(kind) ? 'stage still' : 'stage'
  return `<section class="beat k-${kind}" data-beat="${t.n}" style="left:${b.x}px;top:${b.y}px${focusOf(b)}"><main class="${main}" data-t0="${b.reveal.toFixed(3)}">${sceneBody(t.scene, t, b, area, prev)}</main></section>`
}

/** A line revealed word by word, each word rising out of a blur at its time (`wordTimes`); a word marked `*so*` takes the accent. */
function wordsOf(line: string, times: readonly number[]): string {
  let accent = false
  return line
    .split(/\s+/)
    .filter(Boolean)
    .map((raw, i) => {
      let word = raw
      if (word.startsWith('*')) {
        accent = true
        word = word.slice(1)
      }
      const close = /^(.*?)\*([^*]*)$/.exec(word)
      if (close) word = `${close[1]}${close[2]}`
      const span = `<span class="${accent ? 'w acc' : 'w'}" style="--w:${(times[i] ?? 0).toFixed(3)}s">${esc(word)}</span>`
      if (close) accent = false
      return span
    })
    .join(' ')
}

/** A line's words from `at`, at their times. */
const headingWords = (line: string, at: number): string => wordsOf(line, wordTimes(line, at))

/** A chapter's title beat: the reel and where the chapter sits in it, then its title word by word. */
function titleBeat(reel: Reel, c: number, b: StageBeat): string {
  return `<section class="beat chap" style="left:${b.x}px;top:${b.y}px${focusOf(b)}"><main class="stage"><p class="kick fade" style="--d:.1s">${esc(reel.title)} · Chapter ${c + 1} of ${reel.chapters.length}</p><h1>${headingWords(reel.chapters[c]?.title ?? '', HEADING_AT)}</h1></main></section>`
}

/**
 * The captions' strip, fixed outside the camera (spec D8): the speaker of each run of beats with the
 * same persona, from the run's start (the chapter's, for the first) to just before it ends; each
 * sentence of a line from when it is said. A beat's last sentence stays until just before the beat
 * ends, and the chapter's last until the cut.
 */
function stripOf(scenes: readonly Timed[], beats: readonly StageBeat[]): string {
  const runs: { persona: Persona | undefined; from: number; to: number }[] = []
  const caps: string[] = []
  scenes.forEach((t, i) => {
    const b = beats.find((x) => x.scene === t.n)
    if (!b) return
    const run = runs.at(-1)
    if (run && run.persona?.id === t.persona?.id) run.to = b.end
    else runs.push({ persona: t.persona, from: i === 0 ? 0 : b.start, to: b.end })
    t.parts.forEach((p, j) => {
      const a = `--a:${(b.start + VOICE_AT + p.start).toFixed(3)}s`
      if (j < t.parts.length - 1) caps.push(`<span style="${a};--b:${(b.start + VOICE_AT + p.end + CAPTION_HOLD).toFixed(3)}s">${esc(p.text)}</span>`)
      else if (i === scenes.length - 1) caps.push(`<span class="last" style="${a}">${esc(p.text)}</span>`)
      else caps.push(`<span style="${a};--b:${(b.end - LEAVE).toFixed(3)}s">${esc(p.text)}</span>`)
    })
  })
  const who = runs
    .map((r, i) => {
      if (!r.persona) return ''
      const shown = [...(r.from > 0 ? [`capin .2s ease-out ${r.from.toFixed(3)}s both`] : []), ...(i < runs.length - 1 ? [`capout .2s ease-in ${(r.to - LEAVE).toFixed(3)}s forwards`] : [])]
      return `<div class="who"${shown.length ? ` style="animation:${shown.join(',')}"` : ''}><i style="background:${esc(r.persona.color)}"></i><div><b>${esc(r.persona.name)}</b><span>${esc(r.persona.role)}</span></div></div>`
    })
    .join('')
  return `<div class="strip glass"><div class="spk">${who}</div><div class="capt">${caps.join('')}</div></div>`
}

/** An html scene's own CSS, kept to its beat: its keyframes lifted out (a scope holds style rules), the rest in a scope on the beat. */
function scopedCss(css: string, n: number): string {
  const lifted: string[] = []
  let rest = ''
  let i = 0
  for (;;) {
    const at = css.indexOf('@keyframes', i)
    const open = at < 0 ? -1 : css.indexOf('{', at)
    let end = -1
    for (let j = open, depth = 0; open >= 0 && j < css.length; j++) {
      if (css[j] === '{') depth++
      else if (css[j] === '}' && --depth === 0) {
        end = j
        break
      }
    }
    if (end < 0) {
      rest += css.slice(i)
      break
    }
    rest += css.slice(i, at)
    lifted.push(css.slice(at, end + 1))
    i = end + 1
  }
  return `${lifted.join('')}${rest.trim() ? `@scope ([data-beat="${n}"]){${rest}}` : ''}`
}

/**
 * The page the engine reads after loading a chapter. `ready` waits for the pictures, places each
 * screen's ring (`rings`), then pauses every animation, shifts each one inside a beat's body by the
 * body's reveal (`data-t0`), and says what animates when, and each screen's ring. `slots(n)` is where
 * beat n's clips go; `seek` sets the clock. The animations are kept: one done and not filling
 * forwards leaves `document.getAnimations()`, and a seek back needs it.
 *
 * `rings` reads each screen's ring before any frame is drawn: the reason its files gave
 * (`data-ring`), or the box around what changed, from `compare` (spec D5). A ring is placed over the
 * after as the page draws it; a screen with no ring loses its ring and its cursor. `compare` reads
 * the two pictures on a canvas: they are data: URLs, so the canvas can.
 */
const PAGE_SCRIPT = `window.__reel={
  anims:[],
  async ready(){
    await document.fonts.ready;
    await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));
    const rings=this.rings();
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const a=document.getAnimations();a.forEach(x=>x.pause());
    for(const x of a){const el=x.effect&&x.effect.target;const at=el&&el.closest&&el.closest('[data-t0]');
      if(at){const tm=x.effect.getTiming();x.effect.updateTiming({delay:(tm.delay||0)+Number(at.dataset.t0)*1000})}}
    this.anims=a;
    let end=0;const spans=[];
    for(const x of a){const tm=x.effect.getTiming(),ct=x.effect.getComputedTiming();const s0=tm.delay||0,e0=s0+ct.activeDuration;
      if(!Number.isFinite(e0)){end=-1;break}spans.push([s0,e0]);end=Math.max(end,e0)}
    return{end,spans,anims:a.length,rings};
  },
  rings(){
    const out=[];
    for(const shot of document.querySelectorAll('.shot[data-ring]')){
      const beat=shot.closest('[data-beat]');if(!beat)continue;
      const b=beat.querySelector('[data-pic="b"]');
      const ring=shot.dataset.ring?{why:shot.dataset.ring}:this.compare(beat.querySelector('[data-pic="a"]'),b);
      const mark=shot.querySelector('.ring'),cur=shot.querySelector('.cur');
      if('why' in ring||!mark||!cur){
        if(ring.why===${JSON.stringify(NO_RING.whole)})shot.closest('[data-t0]').dataset.all='';
        if(mark)mark.remove();if(cur)cur.remove();
      }else{
        const [fx,fy,fw,fh]=mark.dataset.frame.split(',').map(Number);
        const k=Math.min(fw/b.naturalWidth,fh/b.naturalHeight),ox=fx+(fw-b.naturalWidth*k)/2,oy=fy+(fh-b.naturalHeight*k)/2;
        const w=Math.max(${RING_MIN},ring.w*k+${2 * RING_PAD}),h=Math.max(${RING_MIN},ring.h*k+${2 * RING_PAD});
        const cx=ox+(ring.x+ring.w/2)*k,cy=oy+(ring.y+ring.h/2)*k;
        Object.assign(mark.style,{left:(cx-w/2).toFixed(1)+'px',top:(cy-h/2).toFixed(1)+'px',width:w.toFixed(1)+'px',height:h.toFixed(1)+'px'});
        cur.style.setProperty('--x1',(cx-${CURSOR_TIP}).toFixed(1)+'px');cur.style.setProperty('--y1',(cy-${CURSOR_TIP}).toFixed(1)+'px');
      }
      out.push({n:Number(beat.dataset.beat),ring});
    }
    return out;
  },
  compare(a,b){
    if(!a||!b||!a.naturalWidth||!a.naturalHeight||!b.naturalWidth||!b.naturalHeight)return{why:${JSON.stringify(NO_RING.unread)}};
    const w=a.naturalWidth,h=a.naturalHeight;
    if(w!==b.naturalWidth||h!==b.naturalHeight)return{why:${JSON.stringify(NO_RING.size)}};
    const s=Math.min(1,Math.sqrt(${RING_PIXELS}/(w*h))),cw=Math.max(1,Math.round(w*s)),ch=Math.max(1,Math.round(h*s));
    const c=document.createElement('canvas');c.width=cw;c.height=ch;const g=c.getContext('2d',{willReadFrequently:true});
    const read=i=>{g.clearRect(0,0,cw,ch);g.drawImage(i,0,0,cw,ch);return g.getImageData(0,0,cw,ch).data};
    const p=read(a),q=read(b),C=${RING_CELL},gw=Math.ceil(cw/C),cells=new Uint32Array(gw*Math.ceil(ch/C)),hit=new Uint8Array(cw*ch);
    for(let y=0,i=0;y<ch;y++)for(let x=0;x<cw;x++,i+=4){
      if(Math.abs(p[i]-q[i])+Math.abs(p[i+1]-q[i+1])+Math.abs(p[i+2]-q[i+2])+Math.abs(p[i+3]-q[i+3])>${RING_THRESHOLD}){hit[y*cw+x]=1;cells[((y/C)|0)*gw+((x/C)|0)]++}}
    let x0=cw,y0=ch,x1=-1,y1=-1;
    for(let y=0;y<ch;y++)for(let x=0;x<cw;x++)if(hit[y*cw+x]&&cells[((y/C)|0)*gw+((x/C)|0)]>=${RING_NOISE}){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
    if(x1<0)return{why:${JSON.stringify(NO_RING.same)}};
    const X=Math.floor(x0/s),Y=Math.floor(y0/s),box={x:X,y:Y,w:Math.min(w,Math.ceil((x1+1)/s))-X,h:Math.min(h,Math.ceil((y1+1)/s))-Y};
    return box.w*box.h>${RING_WHOLE}*w*h?{why:${JSON.stringify(NO_RING.whole)}}:box;
  },
  slots(n){return[...document.querySelectorAll('[data-beat="'+n+'"] [data-slot]')].map(e=>{const r=e.getBoundingClientRect();return{name:e.dataset.slot,x:r.x,y:r.y,w:r.width,h:r.height}})},
  async seek(ms){for(const x of this.anims)x.currentTime=ms;await new Promise(r=>requestAnimationFrame(r));}
};`

/**
 * A chapter's page, in a look (spec D1): the set behind; the field inside the camera's wrappers, one
 * per move, with the chapter's title beat (unless it opens on a title scene) and each scene as a beat;
 * then the captions' strip, fixed outside the camera, unless the captions are off. `scenes` are the
 * chapter's, laid out (`layout`); its times are the chapter's, from its first frame.
 */
export function chapterHtml(reel: Reel, scenes: readonly Timed[], look: Look = GRIMOIRE_LOOK): string {
  const staging = stage(scenes, reel.fps ?? FPS)
  const rig = cameraRig(staging)
  const strip = reel.captions !== false
  const area = areaOf(strip)
  const c = scenes[0]?.chapter ?? 0
  const kinds = [...new Set(scenes.map((t) => t.scene.kind))]
  const own = scenes.map((t) => (t.scene.kind === 'html' && t.scene.css ? scopedCss(t.scene.css, t.n) : ''))
  const css = lookCss(look) + BASE + setCss(look.set ?? GRIMOIRE_SET) + STAGE_CSS + kinds.map((k) => (KIND[k] ? `@scope (.k-${k}){${KIND[k]}}` : '')).join('') + own.join('') + rig.css
  const beats = staging.beats.map((b) => {
    const i = scenes.findIndex((x) => x.n === b.scene)
    const t = scenes[i]
    return t ? sceneBeat(t, b, area, scenes[i - 1]) : titleBeat(reel, c, b)
  })
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<style>${css}</style></head><body${strip ? '' : ' class="bare"'}>
<div class="set"></div>
${rig.open}<div class="field">
${beats.join('\n')}
</div>${rig.close}
${strip ? stripOf(scenes, staging.beats) : ''}
<script>${PAGE_SCRIPT}</script></body></html>`
}
