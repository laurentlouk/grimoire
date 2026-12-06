// reel · the scene templates: plain HTML and CSS, written once. Their colours and faces are CSS
// variables (a look's tokens), so a project's own look changes the tokens and never the templates.
// Every animation is a CSS animation, so the engine pauses them and seeks each frame: nothing reads
// the real clock. A page loads nothing: no font, image or style is fetched. A stills scene's pictures
// are read from their files and carried in the page, as data: URLs, up to 16 MB each.
import { readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { FPS, PAGE_HEIGHT, PAGE_WIDTH, VOICE_AT } from './timing.ts'
import type { Mark, Reel, Scene, Still, StillsScene, Timed, Tone } from './types.ts'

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
}

/** Grimoire's own look: its colours, and the system font stack, as the graph page uses (no face is fetched or bundled). */
export const GRIMOIRE_LOOK: Look = {
  name: 'grimoire',
  bg: '#10191e',
  panel: '#172630',
  deep: '#0b1216',
  ink: '#e9eef0',
  mute: '#9fb1b9',
  rule: '#2a3b44',
  red: '#ff5a4f',
  slate: '#7ab8d6',
  amber: '#f2b84b',
  green: '#6fd3a2',
  violet: '#c9a2ff',
  // the background on each tone: 5.8:1 on the red at the least
  onRed: '#10191e',
  onSlate: '#10191e',
  onAmber: '#10191e',
  onGreen: '#10191e',
  onViolet: '#10191e',
  onMute: '#10191e',
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  serif: 'ui-serif, "New York", "Iowan Old Style", Georgia, serif',
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)
// A small inline markup for emphasis: *word* becomes a highlight.
const md = (s: string): string => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>')

const TONE: Record<Tone, string> = { red: 'var(--red)', slate: 'var(--slate)', amber: 'var(--amber)', green: 'var(--green)', violet: 'var(--violet)', mute: 'var(--mute)' }
/** What is drawn on each tone. */
const ON_TONE: Record<Tone, string> = { red: 'var(--on-red)', slate: 'var(--on-slate)', amber: 'var(--on-amber)', green: 'var(--on-green)', violet: 'var(--on-violet)', mute: 'var(--on-mute)' }
/** A pill: its text on its tone. */
const pillOf = (text: string, tone: Tone, delay: number): string => `<span class="pill pop" style="background:${TONE[tone]};color:${ON_TONE[tone]};--d:${delay}s">${esc(text)}</span>`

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

const BASE = `
@property --n{syntax:'<integer>';inherits:false;initial-value:0}
*{box-sizing:border-box;margin:0}
html,body{width:${PAGE_WIDTH}px;height:${PAGE_HEIGHT}px;overflow:hidden;background:var(--bg);color:var(--ink);font:400 32px/1.35 var(--sans);-webkit-font-smoothing:antialiased}
h1,h2,.serif{font-family:var(--serif);font-weight:600;letter-spacing:-.01em;text-wrap:balance}
em{font-style:normal;color:var(--red)}
.top{position:absolute;left:140px;right:140px;top:52px;display:flex;justify-content:space-between;font-size:22px;color:var(--mute)}
.top b{color:var(--ink);font-weight:600}
.track{position:absolute;left:140px;right:140px;top:96px;height:3px;background:var(--rule)}
.track i{position:absolute;inset:0 auto 0 0;background:var(--red)}
.stage{position:absolute;left:140px;right:140px;top:150px;bottom:190px;display:flex;flex-direction:column;justify-content:center}
.label{font-size:24px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--slate);margin-bottom:18px}
h2{font-size:68px;line-height:1.08;max-width:1500px;margin-bottom:34px}
.who{position:absolute;left:140px;bottom:62px;display:flex;align-items:center;gap:16px;width:380px}
.who i{width:20px;height:20px;border-radius:50%;flex:none}
.who b{display:block;font-size:26px;font-weight:600}.who span{display:block;font-size:20px;color:var(--mute)}
.cap{position:absolute;left:560px;right:140px;bottom:50px;height:110px;font-size:27px;line-height:1.36;color:var(--ink)}
.cap span{position:absolute;left:0;right:0;bottom:0;animation:capin .18s ease-out var(--a) both,capout .18s ease-in var(--b) forwards}
.cap span.last{animation:capin .18s ease-out var(--a) both}
@keyframes capin{from{opacity:0}to{opacity:1}}@keyframes capout{from{opacity:1}to{opacity:0}}
.in{animation:rise .62s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i,0) * 110ms + 80ms)}
.slide{animation:slide .48s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i,0) * 150ms + 350ms)}
.pop{animation:pop .36s cubic-bezier(.3,1.5,.5,1) both;animation-delay:var(--d,1s)}
.fade{animation:fade .5s ease-out both;animation-delay:var(--d,.3s)}
@keyframes rise{from{opacity:0;transform:translateY(30px)}}
@keyframes slide{from{opacity:0;transform:translateX(-32px)}}
@keyframes pop{from{opacity:0;transform:scale(.82)}}
@keyframes fade{from{opacity:0}}
@keyframes grow{from{width:0}}
@keyframes count{from{--n:0}}
.num{counter-reset:n var(--n);animation:count .9s cubic-bezier(.2,.8,.2,1) both;animation-delay:var(--d,.2s)}
.num::after{content:counter(n)}
.pill{display:inline-block;padding:10px 22px;font-size:24px;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
`

/** A picture taller than this many times its width is a full-length page: it pans in its frame, from its top to its bottom. */
export const STILLS_PAN_RATIO = 3
/** The largest picture a page carries (16 MB): a larger one is an empty frame that says so, never base64 in the page. */
export const STILLS_MAX_BYTES = 16 * 1024 * 1024
/** Seconds into a stills scene when a full-length page starts to pan (once its frame has settled), and before its end when it stops. */
const PAN_AT = 1
const PAN_TAIL = 0.6
const PAN_MIN = 1

const KIND: Record<Scene['kind'], string> = {
  title: `.tab{display:inline-block;background:var(--red);color:var(--on-red);font-size:24px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;padding:8px 18px;margin-bottom:40px;align-self:flex-start}
h1{font-size:104px;line-height:1.02;max-width:1560px}.sub{font-size:38px;color:var(--mute);margin-top:34px;max-width:1300px}`,
  points: `ul{list-style:none;padding:0;display:grid;gap:22px;max-width:1450px}li{position:relative;padding-left:46px;font-size:38px}
li::before{content:"";position:absolute;left:0;top:.42em;width:18px;height:18px;background:var(--slate)}.pill{margin-top:40px;align-self:flex-start}`,
  decision: `.q{font-size:30px;color:var(--mute);margin-bottom:12px}.card{background:var(--panel);padding:44px 52px;max-width:1640px}
.card h2{font-size:60px;margin-bottom:26px}.why{list-style:none;padding:0;display:grid;gap:14px}.why li{position:relative;padding-left:40px;font-size:33px}
.why li::before{content:"";position:absolute;left:0;top:.45em;width:16px;height:16px;background:var(--slate)}
.rej{display:flex;flex-wrap:wrap;gap:12px 40px;margin-top:30px;font-size:26px;color:var(--mute)}.rej s{color:var(--ink);text-decoration-color:var(--red);text-decoration-thickness:3px}
.pill{margin-top:30px;align-self:flex-start}`,
  bars: `.rows{display:grid;grid-template-columns:auto 1fr;gap:26px 40px;align-items:center;max-width:1500px}.rl{font-size:36px}
.bar{display:flex;align-items:center;gap:24px}.bar i{display:block;height:44px;animation:grow .9s cubic-bezier(.2,.8,.2,1) both;animation-delay:var(--d)}
.bar .num,.bar .num-text{font:600 52px var(--serif)}`,
  flow: `.steps{display:grid;grid-template-columns:repeat(var(--k),1fr);gap:26px}.step{border-top:6px solid var(--slate);padding-top:22px}
.step.you{border-color:var(--red)}.step b{display:block;font:600 34px/1.15 var(--serif);margin-bottom:12px}
.step span{display:block;font-size:24px;color:var(--mute)}.step small{display:block;font-size:22px;font-weight:600;color:var(--slate);margin-bottom:10px}.step.you small{color:var(--red)}`,
  compare: `.pair{display:grid;grid-template-columns:1fr 1fr;gap:48px}.pair p{font-size:28px;font-weight:600;margin-bottom:14px}.pair p.b{color:var(--red)}
.slot{width:100%;aspect-ratio:16/10;background:var(--deep);outline:2px solid var(--rule)}h2{font-size:56px;margin-bottom:28px}`,
  clip: `.stage{top:140px}.row{display:grid;grid-template-columns:920px 1fr;gap:56px;align-items:center}.slot{width:920px;aspect-ratio:16/10;background:var(--deep);outline:2px solid var(--rule)}
ul{list-style:none;padding:0;display:grid;gap:20px}li{font-size:30px;padding-left:34px;position:relative}li::before{content:"";position:absolute;left:0;top:.45em;width:14px;height:14px;background:var(--slate)}h2{font-size:56px;margin-bottom:28px}
.tall{position:absolute;left:0;right:0;top:-10px;bottom:-25px;display:grid;grid-template-columns:auto 1fr;grid-template-rows:100%;gap:72px;align-items:center}.tall .slot{width:auto;height:100%;max-width:900px}.tall .side{padding-bottom:40px}`,
  stills: `.pair{display:grid;grid-template-columns:1fr 1fr;gap:56px}.pair p{font-size:28px;font-weight:600;margin-bottom:14px}.pair p.b{color:var(--red)}
.shot{height:540px;background:var(--deep);outline:2px solid var(--rule);overflow:hidden}.shot.none{background:none;outline:2px dashed var(--rule);display:grid;place-items:center}
.shot.none span{font-size:26px;color:var(--mute);padding:0 40px;text-align:center}
.shot img{display:block;width:100%;height:100%;object-fit:contain}.shot.pan img{object-fit:cover;object-position:50% 0;animation:pan var(--pan) linear ${PAN_AT}s both}
@keyframes pan{to{object-position:50% 100%}}h2{font-size:56px;margin-bottom:28px}`,
  status: `.rows{display:grid;gap:20px;max-width:1600px}.r{display:grid;grid-template-columns:64px 1fr;gap:22px;align-items:start}
.m{width:56px;height:56px;border-radius:50%;display:grid;place-items:center}
.r b{display:block;font-size:34px;font-weight:500}.r span{display:block;font-size:25px;color:var(--mute);margin-top:4px}`,
  stats: `.grid{display:grid;grid-template-columns:repeat(var(--k),1fr);gap:40px}.v{font:600 116px/1 var(--serif)}
.v small{font-size:44px;margin-left:8px;color:var(--mute)}.l{font-size:28px;color:var(--mute);margin-top:16px;max-width:520px}.stat{border-top:6px solid var(--k2,var(--slate));padding-top:26px}`,
  ask: `h2{font-size:80px}ul{list-style:none;padding:0;display:grid;gap:22px;max-width:1500px}li{display:flex;gap:26px;align-items:center;font-size:38px}
li i{width:38px;height:38px;border:3px solid var(--ink);flex:none}.foot{margin-top:46px;color:var(--red);font-size:32px;font-weight:600}`,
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

const labelOf = (label: string | undefined): string => (label ? `<div class="label in">${esc(label)}</div>` : '')

const IMAGE_MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }

/** A PNG's size, from its header; null for any other file. */
export function pngSize(bytes: Buffer): { width: number; height: number } | null {
  return bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString('latin1', 12, 16) === 'IHDR' ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : null
}

/** One side of a stills scene: its label, then its picture carried in the page, or an empty frame. A full-length page pans over the scene (`sec`). */
function stillOf(side: Still, file: string | undefined, sec: number, i: number, accent: boolean): string {
  const label = `<p${accent ? ' class="b"' : ''}>${esc(side.label)}</p>`
  if (file === undefined) return `<figure class="in" style="--i:${i}">${label}<div class="shot none"></div></figure>`
  if (statSync(file).size > STILLS_MAX_BYTES) return `<figure class="in" style="--i:${i}">${label}<div class="shot none"><span>The picture is over ${STILLS_MAX_BYTES / 1024 / 1024} MB: too large to show</span></div></figure>`
  const bytes = readFileSync(file)
  const size = pngSize(bytes)
  const pan = size !== null && size.height > size.width * STILLS_PAN_RATIO ? ` pan" style="--pan:${Math.max(PAN_MIN, sec - PAN_AT - PAN_TAIL).toFixed(3)}s` : ''
  return `<figure class="in" style="--i:${i}">${label}<div class="shot${pan}"><img src="data:${IMAGE_MIME[extname(file).toLowerCase()] ?? 'image/png'};base64,${bytes.toString('base64')}" alt=""></div></figure>`
}

function stillsBody(s: StillsScene, t: Timed, fps: number): string {
  const file = (slot: string) => t.stills?.find((k) => k.slot === slot)?.file
  const sec = t.frames / fps
  return `${labelOf(s.label)}<h2 class="in" style="--i:1">${md(s.heading)}</h2>
<div class="pair">${stillOf(s.a, file('a'), sec, 2, false)}${stillOf(s.b, file('b'), sec, 3, true)}</div>`
}

function sceneBody(s: Scene, t: Timed, fps: number): string {
  switch (s.kind) {
    case 'title':
      return `<span class="tab in" style="--i:0">${esc(s.tab)}</span><h1 class="in" style="--i:1">${md(s.heading)}</h1>${s.sub ? `<p class="sub fade" style="--d:.45s">${md(s.sub)}</p>` : ''}`
    case 'points':
      return `${labelOf(s.label)}<h2 class="in" style="--i:1">${md(s.heading)}</h2>
<ul>${s.points.map((p, i) => `<li class="slide" style="--i:${i}">${md(p)}</li>`).join('')}</ul>
${s.pill ? pillOf(s.pill.text, s.pill.tone, 0.45 + s.points.length * 0.15) : ''}`
    case 'decision': {
      const d = 0.6 + s.why.length * 0.15
      const pill = s.yours
        ? pillOf('Your call', 'amber', d)
        : s.oneWay === undefined
          ? ''
          : s.oneWay
            ? pillOf('One-way door: yours to decide', 'red', d)
            : pillOf('Easy to undo: the factory decides', 'slate', d)
      return `${labelOf(s.label)}<p class="q in" style="--i:1">${md(s.question)}</p>
<div class="card in" style="--i:2"><h2>${md(s.choice)}</h2><ul class="why">${s.why.map((w, i) => `<li class="slide" style="--i:${i + 1}">${md(w)}</li>`).join('')}</ul></div>
${s.rejected?.length ? `<div class="rej fade" style="--d:${0.55 + s.why.length * 0.15}s">${s.rejected.map((r) => `<span><s>${esc(r.name)}</s> ${md(r.why)}</span>`).join('')}</div>` : ''}${pill}`
    }
    case 'bars': {
      const max = Math.max(...s.rows.map((r) => r.value), 1)
      return `${labelOf(s.label)}<h2 class="in" style="--i:1">${md(s.heading)}</h2><div class="rows">${s.rows
        .map((r, i) => {
          const d = 0.3 + i * 0.12
          const whole = Number.isInteger(r.value) && r.value < 1e9
          const value = whole ? `<span class="num" style="--n:${r.value};--d:${d}s"></span>` : `<span class="num-text fade" style="--d:${d}s">${r.value}</span>`
          return `<div class="rl in" style="--i:${i + 2}">${md(r.label)}</div><div class="bar"><i style="width:${Math.round((r.value / max) * 980)}px;background:${TONE[r.tone ?? 'slate']};--d:${d}s"></i>${value}</div>`
        })
        .join('')}</div>`
    }
    case 'flow':
      return `${labelOf(s.label)}<h2 class="in" style="--i:1">${md(s.heading)}</h2>
<div class="steps" style="--k:${s.steps.length}">${s.steps.map((st, i) => `<div class="step in${st.you ? ' you' : ''}" style="--i:${i + 2}"><small>${i + 1}</small><b>${md(st.title)}</b>${st.note ? `<span>${md(st.note)}</span>` : ''}</div>`).join('')}</div>`
    case 'compare':
      return `${labelOf(s.label)}<h2 class="in" style="--i:1">${md(s.heading)}</h2>
<div class="pair"><div class="in" style="--i:2"><p>${esc(s.a.label)}</p><div class="slot" data-slot="a"></div></div><div class="in" style="--i:3"><p class="b">${esc(s.b.label)}</p><div class="slot" data-slot="b"></div></div></div>`
    case 'clip': {
      const notes = s.notes?.length ? `<ul>${s.notes.map((n, i) => `<li class="slide" style="--i:${i + 2}">${md(n)}</li>`).join('')}</ul>` : '<div></div>'
      // a portrait clip (a phone's screen) takes the stage's full height, its words beside it: from below the
      // chapter's track (130) to above the captions (915), whatever its width
      const k = t.clips[0]
      if (k?.w && k.h && k.h > k.w) return `<div class="tall"><div class="slot in" style="--i:2;aspect-ratio:${k.w}/${k.h}" data-slot="clip"></div><div class="side">${labelOf(s.label)}<h2 class="in" style="--i:1">${md(s.heading)}</h2>${notes}</div></div>`
      return `${labelOf(s.label)}<h2 class="in" style="--i:1">${md(s.heading)}</h2>
<div class="row"><div class="slot in" style="--i:2" data-slot="clip"></div>${notes}</div>`
    }
    case 'stills':
      return stillsBody(s, t, fps)
    case 'status':
      return `${labelOf(s.label)}<h2 class="in" style="--i:1">${md(s.heading)}</h2><div class="rows">${s.rows
        .map((r, i) => `<div class="r slide" style="--i:${i}">${markOf(r.mark)}<div><b>${md(r.text)}</b>${r.why ? `<span>${md(r.why)}</span>` : ''}</div></div>`)
        .join('')}</div>`
    case 'stats':
      return `${labelOf(s.label)}${s.heading ? `<h2 class="in" style="--i:1">${md(s.heading)}</h2>` : ''}<div class="grid" style="--k:${s.items.length}">${s.items
        .map((it, i) => {
          const v = /^\d+$/.test(it.value) ? `<span class="num" style="--n:${it.value};--d:${0.3 + i * 0.15}s"></span>` : esc(it.value)
          return `<div class="stat in" style="--i:${i + 2};--k2:${TONE[it.tone ?? 'slate']}"><div class="v">${v}${it.unit ? `<small>${esc(it.unit)}</small>` : ''}</div><div class="l">${md(it.label)}</div></div>`
        })
        .join('')}</div>`
    case 'ask':
      return `<h2 class="in">${md(s.heading)}</h2><ul>${s.items.map((it, i) => `<li class="slide" style="--i:${i}"><i></i>${md(it)}</li>`).join('')}</ul>${s.footer ? `<p class="foot fade" style="--d:${0.5 + s.items.length * 0.15}s">${md(s.footer)}</p>` : ''}`
    case 'html':
      return s.html
  }
}

/** The page the engine reads after loading a scene: what animates, and where the clip slots are. */
const PAGE_SCRIPT = `window.__reel={
  async ready(){
    await document.fonts.ready;
    await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const a=document.getAnimations();a.forEach(x=>x.pause());
    let end=0;const spans=[];
    for(const x of a){const tm=x.effect.getTiming(),ct=x.effect.getComputedTiming();const s0=tm.delay||0,e0=s0+ct.activeDuration;
      if(!Number.isFinite(e0)){end=-1;break}spans.push([s0,e0]);end=Math.max(end,e0)}
    return{end,spans,anims:a.length};
  },
  slots(){return[...document.querySelectorAll('[data-slot]')].map(e=>{const r=e.getBoundingClientRect();return{name:e.dataset.slot,x:r.x,y:r.y,w:r.width,h:r.height}})},
  async seek(ms){for(const x of document.getAnimations())x.currentTime=ms;await new Promise(r=>requestAnimationFrame(r));}
};`

/** A scene's page: the top bar, the scene, the persona's chip and the line's captions, in a look. */
export function sceneHtml(reel: Reel, t: Timed, chapters: number, look: Look = GRIMOIRE_LOOK): string {
  const s = t.scene
  const ch = reel.chapters[t.chapter]
  const css = lookCss(look) + BASE + KIND[s.kind] + (s.kind === 'html' ? (s.css ?? '') : '')
  const p = t.persona
  const parts = reel.captions !== false ? t.parts : []
  const cap = parts
    .map((part, i) => `<span class="${i === parts.length - 1 ? 'last' : ''}" style="--a:${(VOICE_AT + part.start).toFixed(3)}s;--b:${(VOICE_AT + part.end + 0.12).toFixed(3)}s">${esc(part.text)}</span>`)
    .join('')
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<style>${css}</style></head><body>
<div class="top"><span><b>${esc(reel.title)}</b> · ${esc(ch?.title ?? '')}</span><span>Chapter ${t.chapter + 1} of ${chapters}</span></div>
<div class="track"><i style="width:${(((t.chapter + 1) / chapters) * 100).toFixed(2)}%"></i></div>
<main class="stage">${sceneBody(s, t, reel.fps ?? FPS)}</main>
${p ? `<div class="who fade" style="--d:.1s"><i style="background:${esc(p.color)}"></i><div><b>${esc(p.name)}</b><span>${esc(p.role)}</span></div></div>` : ''}
${cap ? `<p class="cap">${cap}</p>` : ''}
<script>${PAGE_SCRIPT}</script></body></html>`
}
