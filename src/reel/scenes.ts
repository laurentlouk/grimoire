// reel · the scene templates and a chapter's page: plain HTML and CSS, written once. Their colours and
// faces are CSS variables (a look's tokens), so a project's own look changes the tokens and never the
// templates. A chapter is one page (spec D1): the set behind, the field the camera moves across, its
// beats placed by the director (stage.ts), and the captions' strip fixed in front (D8). Each beat's
// body is timed from its reveal: the page script shifts its animations there. The words move on the
// voice (D3): a heading word by word, its marked word in the accent, then the items on the line's
// sentences; a decision pulls focus from its question to its choice and strikes what it rejected; a
// title's prompt is typed live, then lifts into the title (D6). A diagram is still, one plain fade
// once the camera parks (D4); a screen fills the frame above the strip, with no window around it (D5). Every animation is a CSS animation, so the engine pauses
// them and seeks each frame: nothing reads the real clock. A page loads nothing: no font, image or
// style is fetched. A stills scene's pictures are read from their files and carried in the page, as
// data: URLs, up to 16 MB each.
import { readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { GLASS, GRIMOIRE_SET, STAGE_CSS, cameraRig, focusOf, setCss, stage } from './stage.ts'
import type { StageBeat, StageSet } from './stage.ts'
import { CLIP_AT, DIAGRAM_IN, FADE, FPS, HEADING_AT, ITEM_IN, LIFT, MOVE, PAGE_HEIGHT, PAGE_WIDTH, POP, PULL, SCREEN_IN, STRIKE, VOICE_AT, WORD_RISE, isDiagram, isScreen, promptChars, revealAt, revealsOf, round3, wordTimes } from './timing.ts'
import type { Reveals } from './timing.ts'
import type { Mark, Persona, Reel, Scene, Still, StillsScene, Timed, Tone } from './types.ts'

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
.screen{position:absolute;inset:0;animation:fade ${SCREEN_IN}s ease-out both}
.side{position:absolute;inset:0}
.side.cut{animation:cut .001s linear var(--c) forwards}
.side.later{animation:later .001s linear var(--c) both}
@keyframes cut{to{opacity:0}}@keyframes later{from{opacity:0}}
.tag{position:absolute;left:${SCREEN_X}px;top:36px;display:inline-flex;align-items:center;gap:14px;padding:8px 24px;border-radius:30px;font-size:26px;font-weight:600;line-height:1.35}
.tag b{color:var(--mute)}.tag b.acc{color:var(--red)}
.scr{position:absolute;border-radius:20px;overflow:hidden;background:var(--deep);box-shadow:0 46px 110px rgba(30,45,80,.2),0 10px 28px rgba(30,45,80,.08)}
.scr img{display:block;width:100%;height:100%;object-fit:contain}
.scr.pan img{object-fit:cover;object-position:50% 0;animation:pan var(--pan) linear var(--pd) both}
@keyframes pan{to{object-position:50% 100%}}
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
/** Seconds after a side shows (and the camera has parked) when a full-length page starts to pan, and before the side gives way when it stops; the shortest pan. */
const PAN_LEAD = 0.3
const PAN_TAIL = 0.6
const PAN_MIN = 1

/** Each kind's own CSS, kept to its beats by a scope. A screen's is the base's: a screen is a frame and its tag. */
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

/** A PNG's size, from its header; null for any other file. */
export function pngSize(bytes: Buffer): { width: number; height: number } | null {
  return bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString('latin1', 12, 16) === 'IHDR' ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : null
}

/** A stills side's picture: carried in the page, with the frame it fills (null: the area's, its size unknown), or the reason it is not. */
type Shot = { img: string; box: Box | null; pan: boolean } | { why: string }

function shotOf(file: string | undefined, area: Box): Shot {
  if (file === undefined) return { why: '' }
  if (statSync(file).size > STILLS_MAX_BYTES) return { why: `The picture is over ${STILLS_MAX_BYTES / 1024 / 1024} MB: too large to show` }
  const bytes = readFileSync(file)
  const size = pngSize(bytes)
  const img = `data:${IMAGE_MIME[extname(file).toLowerCase()] ?? 'image/png'};base64,${bytes.toString('base64')}`
  if (size === null || size.width === 0 || size.height === 0) return { img, box: null, pan: false }
  if (size.height <= size.width * STILLS_PAN_RATIO) return { img, box: fit(size.width, size.height, area), pan: false }
  // a full-length page pans in a frame of the area's height, as wide as a portrait screen or as the page, whichever is wider
  const w = Math.min(area.w, Math.max(Math.round((area.h * 9) / 16), size.width))
  return { img, box: { x: area.x + Math.round((area.w - w) / 2), y: area.y, w, h: area.h }, pan: true }
}

/** A screen's tag, top left above it: its side's label, then the scene's heading. */
const tagOf = (label: string | undefined, heading: string, after: boolean): string => `<div class="tag glass">${label ? `<b${after ? ' class="acc"' : ''}>${esc(label)}</b>` : ''}${md(heading)}</div>`

/** One side of a stills scene: its tag and its frame. `from` and `to` are when it shows, from the reveal: a full-length page pans between them. */
function sideOf(side: Still, shot: Shot, box: Box, heading: string, after: boolean, cut: number, from: number, to: number): string {
  let frame: string
  if ('why' in shot) frame = `<div class="scr none" style="${boxCss(box)}">${shot.why ? `<span>${esc(shot.why)}</span>` : ''}</div>`
  else if (shot.pan) {
    const at = round3(from + PAN_LEAD)
    frame = `<div class="scr pan" style="${boxCss(box)};--pd:${at.toFixed(3)}s;--pan:${round3(Math.max(PAN_MIN, to - PAN_TAIL - at)).toFixed(3)}s"><img src="${shot.img}" alt=""></div>`
  } else frame = `<div class="scr" style="${boxCss(box)}"><img src="${shot.img}" alt=""></div>`
  return `<div class="side ${after ? 'later' : 'cut'}" style="--c:${cut.toFixed(3)}s">${tagOf(side.label, heading, after)}${frame}</div>`
}

/** Seconds from a beat's reveal until the camera parks on it. */
const parkOf = (t: Timed): number => round3((t.moves ? MOVE : 0) - revealAt(t.scene.kind, t.moves))

/** A stills scene: a full frame, then b cut in its place halfway through the rest of the beat once the camera has parked. A side with no picture is an empty frame the size of the other. */
function stillsBody(s: StillsScene, t: Timed, b: StageBeat, area: Box): string {
  const file = (slot: string) => t.stills?.find((k) => k.slot === slot)?.file
  const [a, z] = [shotOf(file('a'), area), shotOf(file('b'), area)]
  const own = (x: Shot): Box | null => ('img' in x ? (x.box ?? area) : null)
  const park = parkOf(t)
  const end = round3(b.end - b.reveal)
  const cut = round3(park + (end - park) / 2)
  return sideOf(s.a, a, own(a) ?? own(z) ?? area, s.heading, false, cut, park, cut) + sideOf(s.b, z, own(z) ?? own(a) ?? area, s.heading, true, cut, cut, end)
}

/** A clip's frame: fitted to its picture once probed, else to a 16:9 one. */
const clipBox = (k: Timed['clips'][number] | undefined, area: Box): Box => (k?.w && k.h ? fit(k.w, k.h, area) : fit(PAGE_WIDTH, PAGE_HEIGHT, area))

/** Seconds after a prompt's last character when its send key is pressed, and the key: an arrow drawn in its on-colour. */
const SEND_AFTER = 0.1
const SEND_KEY = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/></svg>'

/** A beat's body, timed from its reveal: words rise, a diagram stays still, a screen is a frame. */
function sceneBody(s: Scene, t: Timed, b: StageBeat, area: Box): string {
  const r: Reveals = revealsOf(t) ?? { typed: [], lift: null, words: [], pull: null, headingIn: 0, items: [], struck: [], last: null, done: 0 }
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
      // A, then B in its place once A has played: each fitted to its own clip
      const [ka, kb] = t.clips
      const cut = round3(CLIP_AT + (ka?.sec ?? 0) - revealAt(s.kind, t.moves))
      return `<div class="side cut" style="--c:${cut.toFixed(3)}s">${tagOf(s.a.label, s.heading, false)}<div class="scr" style="${boxCss(clipBox(ka, area))}" data-slot="a"></div></div><div class="side later" style="--c:${cut.toFixed(3)}s">${tagOf(s.b.label, s.heading, true)}<div class="scr" style="${boxCss(clipBox(kb, area))}" data-slot="b"></div></div>`
    }
    case 'clip':
      // a phone's portrait clip takes the full height, centred
      return `${tagOf(s.label, s.heading, false)}<div class="scr" style="${boxCss(clipBox(t.clips[0], area))}" data-slot="clip"></div>`
    case 'stills':
      return stillsBody(s, t, b, area)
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
function sceneBeat(t: Timed, b: StageBeat, area: Box): string {
  const kind = t.scene.kind
  const main = isScreen(kind) ? 'screen' : isDiagram(kind) ? 'stage still' : 'stage'
  return `<section class="beat k-${kind}" data-beat="${t.n}" style="left:${b.x}px;top:${b.y}px${focusOf(b)}"><main class="${main}" data-t0="${b.reveal.toFixed(3)}">${sceneBody(t.scene, t, b, area)}</main></section>`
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
 * The page the engine reads after loading a chapter. `ready` pauses every animation, shifts each one
 * inside a beat's body by the body's reveal (`data-t0`), and says what animates when. `slots(n)` is
 * where beat n's clips go; `seek` sets the clock. The animations are kept: one done and not filling
 * forwards leaves `document.getAnimations()`, and a seek back needs it.
 */
const PAGE_SCRIPT = `window.__reel={
  anims:[],
  async ready(){
    await document.fonts.ready;
    await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const a=document.getAnimations();a.forEach(x=>x.pause());
    for(const x of a){const el=x.effect&&x.effect.target;const at=el&&el.closest&&el.closest('[data-t0]');
      if(at){const tm=x.effect.getTiming();x.effect.updateTiming({delay:(tm.delay||0)+Number(at.dataset.t0)*1000})}}
    this.anims=a;
    let end=0;const spans=[];
    for(const x of a){const tm=x.effect.getTiming(),ct=x.effect.getComputedTiming();const s0=tm.delay||0,e0=s0+ct.activeDuration;
      if(!Number.isFinite(e0)){end=-1;break}spans.push([s0,e0]);end=Math.max(end,e0)}
    return{end,spans,anims:a.length};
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
    const t = scenes.find((x) => x.n === b.scene)
    return t ? sceneBeat(t, b, area) : titleBeat(reel, c, b)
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
