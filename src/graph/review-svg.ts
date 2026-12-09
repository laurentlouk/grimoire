// grimoire graph · a change review's drawings as standalone SVG documents (spec 2026-12-09 D1, D6):
// drawn in Node when change-review.mjs writes a review, shown first on the before and after pages,
// and where no page script runs (grimoire-live's pane draws them with Claude Code's Svg element; a
// file opens in any browser). Each is self-contained: its own styles, light and dark
// (prefers-color-scheme), no script, no outside reference, under 128 KB (Claude Code's limit for one
// Svg). Three drawings, each in two forms: `change` (the default: the change drawn over what is there)
// and `today` (what is there, with no change mark and nothing the change adds):
//   tablesSvg  the tables a review touches, laid out as the Data tab lays them out (layoutErd), one
//              hop of foreign key neighbours in gray, the foreign key lines between them
//   flowsSvg   a user flows map with the plan or the result over it (flows-change.mjs overlayFlows);
//              with `focus`, each changed state and step and one step either side, the rest counted
//   archSvg    an architecture diagram with the delta's changes over it (overlayArch), focused the same way
// One colour code and one shape per mark, so a mark never rests on colour alone (D1): green and a
// solid border for new, amber and a dot for changed, red and a strike-through for removed, gray for
// what is there and unchanged. Over 128 KB a drawing drops its neighbours first, then names what it
// left out; null only when even the change alone does not fit.
// Built into tools/graph/lib/review-drawing.mjs. It imports nothing: each drawing takes the layout
// it draws with (data/layout.mjs layoutErd, flows.mjs layoutFlows, arch.mjs layoutArch) and
// overlayArch the target parser (data/delta.mjs parseArchTarget). tools/graph/lib/review-svg.mjs binds
// them, so its callers pass none.

// ── what a drawing reads ──
export type Mark = 'add' | 'prop' | 'built' | 'pend' | 'chg' | 'diff' | 'unpl' | 'rm' | 'gone'
export type Form = 'change' | 'today'
type Tone = 'new' | 'changed' | 'unplanned' | 'removed'
type Shape = 'solid' | 'ghost' | 'dot' | 'strike'
export interface Rect { x: number; y: number; w: number; h: number }

export interface ErdTable { name: string; fields: { name: string; type: string; pk: boolean }[]; rels: Fk[]; more?: number }
export interface ErdLayout { boxes: Rect[]; links: { from: number; to: number; k: number; d: string }[]; W: number; H: number }
export type LayoutErd = (tables: ErdTable[], opts?: { width?: number }) => ErdLayout

export interface FlowState { id: string; label: string; start?: boolean; end?: boolean; group?: string }
export interface FlowStep { from: string; to: string; label: string; when?: string }
export interface FlowDoc { title?: string; states: FlowState[]; steps?: FlowStep[]; groups?: { id: string; label: string; color?: string }[] }
export interface FlowsLayout { boxes: Record<string, Rect>; routes: { d: string; lx: number; ly: number; lw?: number }[]; W: number; H: number }
export type LayoutFlows = (doc: FlowDoc) => FlowsLayout
export interface FlowMarks { states?: Partial<Record<string, Mark | null>>; steps?: (Mark | null)[] }

export interface Component { id: string; label?: string; type?: string; sublabel?: string; col?: number; row?: number }
export interface Connection { from: string; to: string; label?: string }
export interface Boundary { label: string; wraps?: string[] }
export interface ArchDoc { title?: string; components: Component[]; connections?: Connection[]; boundaries?: Boundary[] }
export interface ArchRoute { d: string; lx: number; ly: number; tw: number; chars: number }
export interface ArchLayout { boxes: Rect[]; bounds: (Rect & { label: string })[]; routes: (ArchRoute | null)[]; W: number; H: number }
export type LayoutArch = (doc: ArchDoc) => ArchLayout
export interface ArchMarks { components?: Partial<Record<string, Mark | null>>; connections?: (Mark | null)[] }
export type ArchTarget = { kind: 'component'; id: string; error?: undefined } | { kind: 'connection'; from: string; to: string; label: string | null; error?: undefined } | { kind: 'boundary'; label: string; error?: undefined } | { error: string; kind?: undefined }
export type ParseArchTarget = (target: string) => ArchTarget
// an architecture change as the review lists it (change-review.mjs deltaItems)
export interface ArchItem { id: string; op: string; target: string; after?: Record<string, unknown> | null; state?: string; why?: string }
export interface ArchOverlay { file: string | null; doc: ArchDoc; marks: { components: Partial<Record<string, Mark>>; connections: (Mark | null)[] }; notes: Record<string, string> }

export interface Fk { columns: string[]; to: string; toColumns: string[]; mark?: Mark | null }
export interface Row { name: string; type?: string; pk?: boolean; nullable?: boolean; mark?: Mark | null; note?: string }
export interface Card { store: string; name: string; isNew?: boolean; neighbour?: boolean; more?: number; rows: Row[]; rels?: Fk[] }

export const MAX_SVG = 131072
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
const cut = (s: unknown, n: number): string => (String(s).length > n ? `${String(s).slice(0, Math.max(1, n - 1))}…` : String(s))
const plural = (k: number, one: string, many = `${one}s`): string => `${k} ${k === 1 ? one : many}`
const names = (xs: string[]): string => `${xs.slice(0, 6).join(', ')}${xs.length > 6 ? `, and ${xs.length - 6} more` : ''}`
const GROUP: Record<string, string> = { cyan: '#0891b2', emerald: '#059669', violet: '#7c3aed', amber: '#d97706', rose: '#e11d48', orange: '#ea580c', slate: '#64748b' }
export const MARK_WORD: Record<Mark, string> = { prop: 'proposed, not built', rm: 'to remove', chg: 'to change', built: 'planned and built', diff: 'built differently', unpl: 'not in the plan', gone: 'removed, not in the plan', pend: 'planned, not built', add: 'to add' }
// each mark's tone (its colour) and its shape (D1); a ghost is new and not built yet: a dashed border
export const MARK_FORM: Record<Mark, { tone: Tone; shape: Shape }> = {
  add: { tone: 'new', shape: 'solid' }, prop: { tone: 'new', shape: 'solid' }, built: { tone: 'new', shape: 'solid' }, pend: { tone: 'new', shape: 'ghost' },
  chg: { tone: 'changed', shape: 'dot' }, diff: { tone: 'changed', shape: 'dot' }, unpl: { tone: 'unplanned', shape: 'dot' },
  rm: { tone: 'removed', shape: 'strike' }, gone: { tone: 'removed', shape: 'strike' },
}
const shapeOf = (m: Mark | null | undefined): Shape | null => (m ? MARK_FORM[m].shape : null)
const isNew = (m: Mark | null | undefined): boolean => !!m && MARK_FORM[m].tone === 'new'

const STYLE = `<style>
svg{font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;--ink:#1d1d1f;--muted:#6b6b72;--line:#c9c6bf;--gray:#a3a3ab;--panel:#ffffff;--ok:#15803d;--warn:#b45309;--unpl:#a21caf;--err:#b91c1c;--link:#8a8a93}
@media (prefers-color-scheme: dark){svg{--ink:#ececf1;--muted:#9a9aa6;--line:#3a3a42;--gray:#5c5c66;--panel:#1c1c21;--ok:#4ade80;--warn:#fbbf24;--unpl:#e879f9;--err:#f87171;--link:#7a7a85}}
text{fill:var(--ink)}.muted{fill:var(--muted)}.title{font-size:13px;font-weight:600}
.box{fill:var(--panel);stroke:var(--c,var(--line));stroke-width:1.6}.inner{fill:none;stroke:var(--c,var(--line));stroke-width:1}
.st{font-size:12px;font-weight:600;text-anchor:middle}.grp{font-size:10px;fill:var(--muted)}.ty{font-size:10px;fill:var(--muted);text-anchor:middle}
.conn{fill:none;stroke:var(--link);stroke-width:1.6}.ahead{fill:var(--link)}
.lab rect{fill:var(--panel);stroke:var(--line)}.lab text{font-size:10.5px;fill:var(--muted);text-anchor:middle}
.bound rect{fill:none;stroke:var(--line);stroke-width:1.2;stroke-dasharray:7 5}.bound text{font-size:10.5px;fill:var(--muted)}
.nb .box{stroke:var(--gray);stroke-width:1.3}.nb text{fill:var(--muted)}
.m-add .box,.m-prop .box,.m-built .box{stroke:var(--ok);stroke-width:2.6}.m-built .box{stroke-width:3}.m-pend .box{stroke:var(--ok);stroke-dasharray:7 4;stroke-width:2}
.m-chg .box,.m-diff .box{stroke:var(--warn);stroke-width:2.4}.m-unpl .box{stroke:var(--unpl);stroke-width:2.4}
.m-rm .box,.m-gone .box{stroke:var(--err);stroke-width:2.2;stroke-dasharray:6 4}.m-gone{opacity:.75}
.conn.m-add,.conn.m-prop,.conn.m-built{stroke:var(--ok);stroke-width:2.4}.conn.m-pend{stroke:var(--ok);stroke-width:2.2;stroke-dasharray:7 4}
.conn.m-chg,.conn.m-diff{stroke:var(--warn);stroke-width:2.4}.conn.m-unpl{stroke:var(--unpl);stroke-width:2.4}.conn.m-rm,.conn.m-gone{stroke:var(--err);stroke-width:2.2;stroke-dasharray:6 4}
.lab.m-add rect,.lab.m-prop rect,.lab.m-built rect,.lab.m-pend rect{stroke:var(--ok)}.lab.m-chg rect,.lab.m-diff rect{stroke:var(--warn)}.lab.m-unpl rect{stroke:var(--unpl)}.lab.m-rm rect,.lab.m-gone rect{stroke:var(--err)}
.dot{stroke:var(--panel);stroke-width:1.5;fill:var(--warn)}.strike{stroke:var(--err);stroke-width:1.6}
.m-unpl .dot{fill:var(--unpl)}
.card{fill:var(--panel);stroke:var(--line);stroke-width:1.2}.head{fill:color-mix(in srgb,var(--ink) 5%,var(--panel))}.col{font-size:11.5px}.typ{font-size:10.5px;fill:var(--muted);text-anchor:end}
.t-new .card{stroke:var(--ok);stroke-width:2.6}.t-new .head{fill:color-mix(in srgb,var(--ok) 12%,var(--panel))}
.t-chg .card{stroke:var(--warn);stroke-width:1.8}
.t-rm .card{stroke:var(--err);stroke-width:2;stroke-dasharray:6 4}
.nb .card{stroke:var(--gray);stroke-dasharray:4 3}.nb .head{fill:var(--panel)}
.fk{fill:none;stroke:var(--link);stroke-width:1.5}.mkr{fill:none;stroke:var(--link);stroke-width:1.4;stroke-linecap:round}.fk.m-add,.fk.m-prop,.fk.m-built{stroke:var(--ok);stroke-width:2.2}.fk.m-rm,.fk.m-gone{stroke:var(--err);stroke-dasharray:5 4}
.row-add .bar,.row-prop .bar,.row-built .bar,.row-pend .bar{fill:var(--ok)}.row-chg .bar,.row-diff .bar{fill:var(--warn)}.row-unpl .bar{fill:var(--unpl)}.row-rm .bar,.row-gone .bar{fill:var(--err)}
.row-pend text,.row-gone text{opacity:.75}.sym{font-size:11px;font-weight:700}
.row-add .sym,.row-prop .sym,.row-built .sym,.row-pend .sym{fill:var(--ok)}.row-rm .sym,.row-gone .sym{fill:var(--err)}.row-unpl .dot{fill:var(--unpl)}
.more rect{fill:var(--panel);stroke:var(--gray);stroke-dasharray:4 3}.more text{font-size:11px;fill:var(--muted);text-anchor:middle}
.leg{font-size:10.5px;fill:var(--muted)}
</style>`

// two lines at most, cut on a word
function wrap(s: string, n: number): string[] {
  const words = String(s).split(/\s+/), lines = ['']
  for (const w of words) { const c = lines[lines.length - 1] ?? ''; if (!c || (c + ' ' + w).length <= n) lines[lines.length - 1] = c ? `${c} ${w}` : w; else lines.push(w) }
  return lines.length > 2 ? [lines[0] ?? '', cut(lines.slice(1).join(' '), n)] : lines
}
const head = (W: number, H: number, title: string): string[] => [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">`, STYLE,
  '<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto"><path d="M0,1L9,5L0,9z" class="ahead"/></marker>',
  '<marker id="many" viewBox="-12 -7 13 14" refX="0" refY="0" markerWidth="13" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path class="mkr" d="M-10,0L0,-5M-10,0L0,0M-10,0L0,5"/></marker>',
  '<marker id="one" viewBox="-12 -7 13 14" refX="0" refY="0" markerWidth="13" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto"><path class="mkr" d="M-7,-5L-7,5"/></marker></defs>',
  `<text x="12" y="20" class="title">${esc(cut(title, 90))}</text>`]
// a box's shape for its mark: a dot in its top right corner, or a line struck through its label
const boxShape = (m: Mark | null, b: Rect, midY: number): string => (shapeOf(m) === 'dot' ? `<circle class="dot" cx="${b.x + b.w - 11}" cy="${b.y + 11}" r="5"/>` : shapeOf(m) === 'strike' ? `<line class="strike" x1="${b.x + 14}" y1="${midY}" x2="${b.x + b.w - 14}" y2="${midY}"/>` : '')
// a line's label, with its mark's shape: a dot before it, or the label struck through
function label(m: Mark | null, lx: number, ly: number, text: string, w: number): string {
  const x0 = lx - w / 2
  return `<g class="lab${m ? ` m-${m}` : ''}"><rect x="${x0}" y="${ly - 9}" width="${w}" height="16" rx="5"/><text x="${lx}" y="${ly + 3}">${esc(text)}</text>${shapeOf(m) === 'dot' ? `<circle class="dot" cx="${x0 - 2}" cy="${ly - 1}" r="4"/>` : shapeOf(m) === 'strike' ? `<line class="strike" x1="${x0 + 5}" y1="${ly - 1}" x2="${x0 + w - 5}" y2="${ly - 1}"/>` : ''}</g>`
}
// the "+N states" mark, naming what it stands for in its tooltip
function morePill(W: number, n: number, word: string, left: string[]): string {
  if (!n) return ''
  const t = `+${plural(n, word)}`, w = 22 + t.length * 6.4
  return `<g class="more"><title>${esc(`left out: ${names(left)}`)}</title><rect x="${W - w - 12}" y="7" width="${w}" height="20" rx="10"/><text x="${W - w / 2 - 12}" y="21">${esc(t)}</text></g>`
}
// the legend: each mark used, with its shape, and gray when the drawing has it; a line of its own
// for what a size cap left out
function legend(H: number, W: number, used: Mark[], gray: string | null, left: string | null): string {
  const out: string[] = []
  let x = 12, y = H - (left ? 26 : 10)
  for (const m of used) {
    const w = 30 + MARK_WORD[m].length * 5.6
    if (x + w > W && x > 12) { x = 12; y += 16 }
    const sw = { x, y: y - 9, w: 18, h: 11 }
    out.push(`<g class="m-${m}"><rect class="box" x="${sw.x}" y="${sw.y}" width="${sw.w}" height="${sw.h}" rx="3"/>${shapeOf(m) === 'dot' ? `<circle class="dot" cx="${sw.x + sw.w}" cy="${sw.y}" r="3.5"/>` : shapeOf(m) === 'strike' ? `<line class="strike" x1="${sw.x - 2}" y1="${sw.y + 5.5}" x2="${sw.x + sw.w + 2}" y2="${sw.y + 5.5}"/>` : ''}<text class="leg" x="${x + 24}" y="${y}">${esc(MARK_WORD[m])}</text></g>`)
    x += w
  }
  if (gray) out.push(`<g class="nb"><rect class="box" x="${x}" y="${y - 9}" width="18" height="11" rx="3"/><text class="leg" x="${x + 24}" y="${y}">${esc(gray)}</text></g>`)
  if (left) out.push(`<text class="leg" x="12" y="${H - 8}">${esc(cut(`Left out to stay under 128 KB: ${left}`, 220))}</text>`)
  return out.join('')
}
const fits = (svg: string): boolean => svg.length <= MAX_SVG
const marksIn = (xs: (Mark | null | undefined)[]): Mark[] => [...new Set(xs.filter((m): m is Mark => !!m))]
interface Part { keep: Set<string>; focused: boolean }
interface Drawn<M> { marks: M; notes: Record<string, string>; title: string; today: boolean; left: string | null }

// ── the user flows ──
// What a map draws: every state, or (focus) each changed state and step, `hops` steps either side
function flowsPart(doc: FlowDoc, marks: FlowMarks, hops: number | null): Part {
  const steps = doc.steps ?? [], ms = marks.states ?? {}, mk = marks.steps ?? []
  const all = new Set(doc.states.map((s) => s.id))
  let keep = all
  if (hops !== null) {
    const changed = new Set(Object.keys(ms).filter((id) => ms[id] && all.has(id)))
    steps.forEach((s, k) => { if (mk[k]) { changed.add(s.from); changed.add(s.to) } })
    if (changed.size) {
      keep = new Set(changed)
      if (hops) for (const s of steps) { if (changed.has(s.from) && all.has(s.to)) keep.add(s.to); if (changed.has(s.to) && all.has(s.from)) keep.add(s.from) }
    }
  }
  return { keep, focused: keep !== all }
}
function drawFlows(doc: FlowDoc, layout: LayoutFlows, { keep, focused }: Part, { marks, notes, title, today, left }: Drawn<FlowMarks>): string {
  const steps = doc.steps ?? []
  const stateMark = (id: string): Mark | null => (today ? null : (marks.states ?? {})[id] ?? null)
  const stepMark = (k: number): Mark | null => (today ? null : (marks.steps ?? [])[k] ?? null)
  let states = doc.states.filter((s) => keep.has(s.id))
  if (today) states = states.filter((s) => !isNew((marks.states ?? {})[s.id]))
  const ids = new Set(states.map((s) => s.id))
  const idx = steps.map((_, k) => k).filter((k) => { const s = steps[k]; return !!s && ids.has(s.from) && ids.has(s.to) && !(today && isNew((marks.steps ?? [])[k])) })
  const stepAt = (k: number): FlowStep => steps[k] as FlowStep
  const into = new Set(idx.map((k) => stepAt(k).to))
  // a focused map lays out from the states nothing kept leads into; the start arrow stays the map's own
  const lay: FlowDoc = { states: states.map((s) => ({ ...s, start: !!s.start || (focused && !into.has(s.id)) })), steps: idx.map(stepAt) }
  const first = lay.states[0]
  if (first && !lay.states.some((s) => s.start)) first.start = true
  const L = layout(lay)
  const out = doc.states.filter((s) => !keep.has(s.id)).map((s) => s.label)
  const hasMark = !today && (states.some((s) => stateMark(s.id)) || idx.some((k) => stepMark(k)))
  const top = 34, W = Math.max(L.W, 420), H = L.H + top + 26 + (left ? 16 : 0)
  const groupOf = new Map((doc.groups ?? []).map((g) => [g.id, g]))
  const used = marksIn([...states.map((s) => stateMark(s.id)), ...idx.map(stepMark)])
  const parts = [...head(W, H, title || doc.title || ''), morePill(W, out.length, 'state', out), `<g transform="translate(0 ${top})">`]
  const labels: string[] = []
  idx.forEach((k, j) => {
    const s = stepAt(k), r = L.routes[j], m = stepMark(k)
    if (!r) return
    const text = `${s.label}${s.when ? ` [${s.when}]` : ''}`
    const note = today ? null : notes[`step:${k}`]
    parts.push(`<path class="conn${m ? ` m-${m}` : ''}" data-step="${k}" d="${r.d}" marker-end="url(#a)"><title>${esc(`${text}${m ? ` (${MARK_WORD[m]})` : ''}${note ? `\n${note}` : ''}`)}</title></path>`)
    const t = cut(text, 40)
    labels.push(label(m, r.lx, r.ly, t, r.lw || Math.min(260, 12 + t.length * 6.1)))
  })
  for (const s of states) {
    const b = L.boxes[s.id], g = s.group ? groupOf.get(s.group) : undefined, m = stateMark(s.id)
    if (!b) continue
    const lines = wrap(s.label, 24)
    const note = today ? null : notes[`state:${s.id}`]
    const cls = m ? `m-${m}` : hasMark ? 'nb' : null
    parts.push(`<g${cls ? ` class="${cls}"` : ''} data-id="${esc(s.id)}" style="--c:${GROUP[(g && g.color) || ''] || 'var(--line)'}"><title>${esc(`${s.label}${m ? `: ${MARK_WORD[m]}` : ''}${note ? `\n${note}` : ''}`)}</title>`)
    parts.push(`<rect class="box" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="14"/>`)
    if (s.end) parts.push(`<rect class="inner" x="${b.x + 4}" y="${b.y + 4}" width="${b.w - 8}" height="${b.h - 8}" rx="11"/>`)
    lines.forEach((ln, i) => parts.push(`<text class="st" x="${b.x + b.w / 2}" y="${b.y + b.h / 2 + (i - (lines.length - 1) / 2) * 15 + 4}">${esc(ln)}</text>`))
    parts.push(boxShape(m, b, b.y + b.h / 2))
    if (g) parts.push(`<text class="grp" x="${b.x + 10}" y="${b.y - 5}">${esc(g.label)}</text>`)
    if (s.start) parts.push(`<path class="conn" d="M ${b.x - 30} ${b.y + b.h / 2} L ${b.x - 4} ${b.y + b.h / 2}" marker-end="url(#a)"/>`)
    parts.push('</g>')
  }
  parts.push(...labels, '</g>', legend(H, W, used, hasMark && states.some((s) => !stateMark(s.id)) ? 'unchanged' : null, left), '</svg>')
  return parts.join('')
}
// A map with its marks → an SVG document, or null when even the change alone would pass Claude
// Code's limit. `layout`: flows.mjs layoutFlows.
export function flowsSvg({ doc, marks = { states: {}, steps: [] }, notes = {}, title = '', focus = false, form = 'change', layout }: { doc: FlowDoc; marks?: FlowMarks; notes?: Record<string, string>; title?: string; focus?: boolean; form?: Form; layout: LayoutFlows }): string | null {
  const today = form === 'today'
  const tries = focus ? [1, 0] : [null, 1, 0]
  let wider: Part | null = null
  for (const hops of tries) {
    const part = flowsPart(doc, marks, hops)
    if (hops === 0 && wider && wider.keep.size === part.keep.size) continue
    const left = hops === 0 && wider && wider.focused ? `the ${plural(wider.keep.size - part.keep.size, 'state')} one step around the change` : null
    const svg = drawFlows(doc, layout, part, { marks, notes, title, today, left })
    if (fits(svg)) return svg
    if (hops === 1) wider = part
  }
  return null
}

// ── the architecture ──
// The delta's architecture changes over the saved diagrams, as overlayFlows does for the maps: each
// change marked where it is drawn, a proposed component or line added where it will be.
//   docs: [{ file, doc } | { file, error }] (arch-change.mjs currentDiagrams); items: the review's
//   architecture items. With no saved diagram, the proposed components are drawn alone.
//   → a diagram only when a change concerns it. `parse`: data/delta.mjs parseArchTarget.
export function overlayArch(docs: { file: string | null; doc?: ArchDoc | null }[], items: ArchItem[], parse: ParseArchTarget): ArchOverlay[] {
  const list = (items ?? []).map((i) => ({ i, t: parse(i.target) }))
  if (!list.some((x) => !x.t.error)) return []
  const valid = (docs ?? []).filter((d): d is { file: string | null; doc: ArchDoc } => !!d && !!d.doc && Array.isArray(d.doc.components))
  const maps = valid.length ? valid : [{ file: null, doc: { title: 'Architecture', components: [], connections: [] } }]
  const markOf = (i: ArchItem): Mark => (i.state === 'planned-built' ? 'built' : i.state === 'built-differently' ? 'diff' : i.op === 'add' ? 'prop' : i.op === 'remove' ? 'rm' : 'chg')
  const str = (o: Record<string, unknown>, k: string): string | undefined => (typeof o[k] === 'string' ? o[k] : undefined)
  const noteOf = (i: ArchItem): string => `${i.id}: ${i.op}${i.op === 'rename' && i.after ? ` to ${str(i.after, 'id') ?? str(i.after, 'label') ?? ''}` : ''} · ${String(i.state || 'pending').replace('-', ' ')} · ${i.why || ''}`
  const out: ArchOverlay[] = []
  // where a proposed component goes: the diagram holding the other end of a line the delta draws to it, else the first
  const home = (id: string): number => {
    const ends = list.flatMap(({ t }) => (t.kind === 'connection' && (t.from === id || t.to === id) ? [t.from === id ? t.to : t.from] : []))
    const at = maps.findIndex((o) => o.doc.components.some((c) => ends.includes(c.id)))
    return at < 0 ? 0 : at
  }
  const order = [...list].sort((a, b) => (a.t.kind === 'component' ? 0 : 1) - (b.t.kind === 'component' ? 0 : 1))
  maps.forEach((m, n) => {
    const doc = JSON.parse(JSON.stringify(m.doc)) as ArchDoc
    const conns: Connection[] = Array.isArray(doc.connections) ? doc.connections : []
    doc.connections = conns
    const marks: ArchOverlay['marks'] = { components: {}, connections: conns.map(() => null) }, notes: Record<string, string> = {}
    const has = (id: string): boolean => doc.components.some((c) => c.id === id)
    let any = false
    for (const { i, t } of order) {
      const mark = markOf(i), after: Record<string, unknown> = i.after && typeof i.after === 'object' ? i.after : {}
      if (t.kind === 'component') {
        if (!has(t.id)) {
          if (mark !== 'prop' || home(t.id) !== n) continue
          const type = str(after, 'type'), sublabel = str(after, 'sublabel')
          doc.components.push({ id: t.id, label: str(after, 'label') ?? t.id, ...(type ? { type } : {}), ...(sublabel ? { sublabel } : {}) })
        }
        marks.components[t.id] = mark; notes[`component:${t.id}`] = noteOf(i); any = true
      } else if (t.kind === 'connection') {
        if (!has(t.from) || !has(t.to)) continue
        let k = conns.findIndex((c) => c.from === t.from && c.to === t.to && (!t.label || c.label === t.label))
        if (k < 0) {
          if (mark !== 'prop') continue
          const lab = str(after, 'label')
          conns.push({ from: t.from, to: t.to, ...(lab ? { label: lab } : {}) }); marks.connections.push(null); k = conns.length - 1
        }
        marks.connections[k] = mark; notes[`connection:${k}`] = noteOf(i); any = true
      }
    }
    if (any) out.push({ file: m.file, doc, marks, notes })
  })
  return out
}
function archPart(doc: ArchDoc, marks: ArchMarks, hops: number | null): Part {
  const conns = doc.connections ?? [], mc = marks.components ?? {}, mk = marks.connections ?? []
  const all = new Set(doc.components.map((c) => c.id))
  let keep = all
  if (hops !== null) {
    const changed = new Set(Object.keys(mc).filter((id) => mc[id] && all.has(id)))
    conns.forEach((c, k) => { if (mk[k] && all.has(c.from) && all.has(c.to)) { changed.add(c.from); changed.add(c.to) } })
    if (changed.size) {
      keep = new Set(changed)
      if (hops) for (const c of conns) { if (changed.has(c.from) && all.has(c.to)) keep.add(c.to); if (changed.has(c.to) && all.has(c.from)) keep.add(c.from) }
    }
  }
  return { keep, focused: keep !== all }
}
function drawArch(doc: ArchDoc, layout: LayoutArch, { keep, focused }: Part, { marks, notes, title, today, left }: Drawn<ArchMarks>): string {
  const conns = doc.connections ?? []
  const compMark = (id: string): Mark | null => (today ? null : (marks.components ?? {})[id] ?? null)
  const connMark = (k: number): Mark | null => (today ? null : (marks.connections ?? [])[k] ?? null)
  let comps = doc.components.filter((c) => keep.has(c.id))
  if (today) comps = comps.filter((c) => !isNew((marks.components ?? {})[c.id]))
  const ids = new Set(comps.map((c) => c.id))
  const idx = conns.map((_, k) => k).filter((k) => { const c = conns[k]; return !!c && ids.has(c.from) && ids.has(c.to) && c.from !== c.to && !(today && isNew((marks.connections ?? [])[k])) })
  const connAt = (k: number): Connection => conns[k] as Connection
  // a focused diagram is laid out afresh: the saved columns and rows would leave holes where the rest stood
  const strip = (c: Component): Component => { if (!focused) return c; const { col: _col, row: _row, ...rest } = c; return rest }
  const lay: ArchDoc = { components: comps.map(strip), connections: idx.map(connAt), boundaries: (doc.boundaries ?? []).map((b) => ({ ...b, wraps: (b.wraps ?? []).filter((w) => ids.has(w)) })).filter((b) => b.wraps.length) }
  const L = layout(lay)
  const out = doc.components.filter((c) => !keep.has(c.id)).map((c) => c.label || c.id)
  const hasMark = !today && (comps.some((c) => compMark(c.id)) || idx.some((k) => connMark(k)))
  // a line's label sits at its middle, clear of other labels but not of the boxes it crosses: moved to
  // the nearest place below or above where it covers no box and no label, so it never hides a name
  const placed: { x: number; y: number; w: number }[] = []
  const clear = (x: number, y: number, w: number): boolean => !L.boxes.some((b) => Math.abs(x - (b.x + b.w / 2)) * 2 < w + b.w && y + 9 > b.y && y - 9 < b.y + b.h) && !placed.some((o) => Math.abs(o.x - x) * 2 < o.w + w && Math.abs(o.y - y) < 18)
  const spots = idx.map((k, j) => {
    const c = connAt(k), r = L.routes[j], m = connMark(k), text = String(c.label || '')
    if (!r || (!text && !m)) return null
    const t = cut(text || (m ? MARK_WORD[m] : ''), r.chars), w = Math.max(30, Math.min(r.tw, 12 + t.length * 6.2))
    const steps = Array.from({ length: 25 }, (_, i) => (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 18)
    const y = r.ly + (steps.find((d) => r.ly + d >= 9 && clear(r.lx, r.ly + d, w)) ?? 0)
    placed.push({ x: r.lx, y, w })
    return { t, y, w }
  })
  const top = 34, W = Math.max(L.W, 420), H = Math.max(L.H, ...placed.map((p) => p.y + 20)) + top + 26 + (left ? 16 : 0)
  const used = marksIn([...comps.map((c) => compMark(c.id)), ...idx.map(connMark)])
  const parts = [...head(W, H, title || doc.title || ''), morePill(W, out.length, 'component', out), `<g transform="translate(0 ${top})">`]
  L.bounds.forEach((b) => parts.push(`<g class="bound"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="12"/><text x="${b.x + 10}" y="${b.y + 15}">${esc(cut(b.label, 60))}</text></g>`))
  const labels: string[] = []
  idx.forEach((k, j) => {
    const c = connAt(k), r = L.routes[j], m = connMark(k)
    if (!r) return
    const text = String(c.label || '')
    const note = today ? null : notes[`connection:${k}`]
    parts.push(`<path class="conn${m ? ` m-${m}` : ''}" data-conn="${k}" d="${r.d}" marker-end="url(#a)"><title>${esc(`${c.from} → ${c.to}${text ? `: ${text}` : ''}${m ? ` (${MARK_WORD[m]})` : ''}${note ? `\n${note}` : ''}`)}</title></path>`)
    const at = spots[j]
    if (at) labels.push(label(m, r.lx, at.y, at.t, at.w))
  })
  comps.forEach((c, j) => {
    const b = L.boxes[j], m = compMark(c.id)
    if (!b) return
    const lines = wrap(c.label || c.id, 22)
    const note = today ? null : notes[`component:${c.id}`]
    const cls = m ? `m-${m}` : hasMark ? 'nb' : null
    parts.push(`<g${cls ? ` class="${cls}"` : ''} data-id="${esc(c.id)}"><title>${esc(`${c.label || c.id}${c.type ? ` (${c.type})` : ''}${m ? `: ${MARK_WORD[m]}` : ''}${note ? `\n${note}` : ''}`)}</title>`)
    parts.push(`<rect class="box" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="10"/>`)
    const mid = b.y + (c.type ? b.h / 2 - 5 : b.h / 2)
    lines.forEach((ln, i) => parts.push(`<text class="st" x="${b.x + b.w / 2}" y="${mid + (i - (lines.length - 1) / 2) * 14 + 4}">${esc(ln)}</text>`))
    if (c.type) parts.push(`<text class="ty" x="${b.x + b.w / 2}" y="${b.y + b.h - 9}">${esc(cut(c.type, 28))}</text>`)
    parts.push(boxShape(m, b, mid), '</g>')
  })
  parts.push(...labels, '</g>', legend(H, W, used, hasMark && comps.some((c) => !compMark(c.id)) ? 'unchanged' : null, left), '</svg>')
  return parts.join('')
}
// A diagram with its marks (overlayArch) → an SVG document, or null when even the change alone would
// pass Claude Code's limit. `layout`: arch.mjs layoutArch.
export function archSvg({ doc, marks = { components: {}, connections: [] }, notes = {}, title = '', focus = true, form = 'change', layout }: { doc: ArchDoc; marks?: ArchMarks; notes?: Record<string, string>; title?: string; focus?: boolean; form?: Form; layout: LayoutArch }): string | null {
  const today = form === 'today'
  const d: ArchDoc = { ...doc, components: Array.isArray(doc.components) ? doc.components : [], connections: Array.isArray(doc.connections) ? doc.connections : [] }
  const tries = focus ? [1, 0] : [null, 1, 0]
  let wider: Part | null = null
  for (const hops of tries) {
    const part = archPart(d, marks, hops)
    if (hops === 0 && wider && wider.keep.size === part.keep.size) continue
    const left = hops === 0 && wider && wider.focused ? `the ${plural(wider.keep.size - part.keep.size, 'component')} one step around the change` : null
    const svg = drawArch(d, layout, part, { marks, notes, title, today, left })
    if (fits(svg)) return svg
    if (hops === 1) wider = part
  }
  return null
}

// ── the tables ──
const SYM: Partial<Record<Mark, string>> = { add: '+', prop: '+', built: '✓', pend: '◌', rm: '−', gone: '−' }
const validFks = (c: Card): Fk[] => (c.rels ?? []).filter((r) => !!r && Array.isArray(r.columns) && r.columns.length > 0 && !!r.to)
const cardTone = (c: Card): 'nb' | 't-new' | 't-rm' | 't-chg' | null => (c.neighbour ? 'nb' : c.isNew ? 't-new' : c.rows.length && c.rows.every((r) => !!r.mark && MARK_FORM[r.mark].tone === 'removed') ? 't-rm' : c.rows.some((r) => r.mark) || (c.rels ?? []).some((r) => r.mark) ? 't-chg' : null)
function drawTables(cards: Card[], layout: LayoutErd, { title, left }: { title: string; left: string | null }): string {
  const CH = 6.9, TH = 6.2
  const stores = [...new Set(cards.map((c) => c.store))]
  let oy = 0
  const groups = stores.map((st) => {
    const cs = cards.filter((c) => c.store === st)
    const tables: ErdTable[] = cs.map((c) => ({
      name: c.name,
      fields: (c.rows.length ? c.rows : [{ name: 'no column read' }]).map((r: Row) => ({ name: String(r.name), type: String(r.type || ''), pk: !!r.pk })),
      rels: validFks(c).map((r) => ({ columns: r.columns, to: r.to, toColumns: Array.isArray(r.toColumns) ? r.toColumns : [] })),
      ...(c.more ? { more: c.more } : {}),
    }))
    const L = layout(tables, { width: 760 }), at = oy
    oy += L.H - 16
    return { st, cs, L, at }
  })
  const W = Math.max(420, ...groups.map((g) => g.L.W)), H = oy + 30 + 26 + (left ? 16 : 0)
  const gray = cards.some((c) => c.neighbour)
  const used = marksIn(cards.flatMap((c) => c.rows.map((r) => r.mark)))
  const parts = head(W, H, title)
  for (const { st, cs, L, at } of groups) {
    parts.push(`<g transform="translate(0 ${at})">`)
    if (stores.length > 1 || st) parts.push(`<text class="grp" x="24" y="44">${esc(cut(st, 80))}</text>`)
    for (const l of L.links) {
      const a = cs[l.from], b = cs[l.to]
      const r = a ? validFks(a)[l.k] : undefined
      if (!a || !b || !r) continue
      parts.push(`<path class="fk${r.mark ? ` m-${r.mark}` : ''}" data-fk="${esc(a.name)}>${esc(b.name)}" d="${l.d}" marker-start="url(#many)" marker-end="url(#one)"><title>${esc(`${a.name} (${r.columns.join(', ')}) → ${b.name} (${(r.toColumns ?? []).join(', ')})${r.mark ? `: ${MARK_WORD[r.mark]}` : ''}`)}</title></path>`)
    }
    cs.forEach((c, j) => {
      const b = L.boxes[j]
      if (!b) return
      const { x, y, w } = b, tone = cardTone(c)
      const side = c.neighbour ? 'neighbour' : c.isNew ? 'new' : tone === 't-rm' ? 'removed' : ''
      const nameX = tone === 't-chg' ? x + 24 : x + 12, nameText = cut(c.name, Math.floor((w - (nameX - x) - 12 - side.length * TH) / 7.4))
      parts.push(`<g class="tbl${tone ? ` ${tone}` : ''}" data-tbl="${esc(c.name)}"><title>${esc(`${c.store} · ${c.name}${c.isNew ? ': a new table' : c.neighbour ? ': a neighbour, unchanged, one foreign key away' : tone === 't-rm' ? ': to remove' : ''}`)}</title>`,
        `<rect class="card" x="${x}" y="${y}" width="${w}" height="${b.h}" rx="10"/><rect class="head" x="${x + 1}" y="${y + 1}" width="${w - 2}" height="26" rx="9"/>`,
        tone === 't-chg' ? `<circle class="dot" cx="${x + 13}" cy="${y + 15}" r="4.5"/>` : '',
        `<text class="title" x="${nameX}" y="${y + 19}">${esc(nameText)}</text>`,
        tone === 't-rm' ? `<line class="strike" x1="${nameX - 3}" y1="${y + 15}" x2="${nameX + 3 + nameText.length * 7.4}" y2="${y + 15}"/>` : '',
        side ? `<text class="typ" x="${x + w - 10}" y="${y + 19}">${side}</text>` : '')
      if (!c.rows.length) parts.push(`<text class="col muted" x="${x + 24}" y="${y + 44}">no column read</text>`)
      c.rows.forEach((r, k) => {
        const ry = y + 30 + k * 20, m = r.mark || null
        const typ = cut(`${r.type || ''}${r.nullable === false ? ' · not null' : ''}`, 22)
        const nm = cut(`${r.pk ? 'PK ' : ''}${r.name}`, Math.max(4, Math.floor((w - 34 - typ.length * TH - 10) / CH)))
        parts.push(`<g${m ? ` class="row-${m}"` : ''}><title>${esc(`${r.name} ${r.type || ''}${r.nullable === false ? ' not null' : ''}${m ? `: ${MARK_WORD[m]}` : ''}${r.note ? `\n${r.note}` : ''}`)}</title>`)
        if (m) parts.push(`<rect class="bar" x="${x + 1}" y="${ry + 2}" width="4" height="16" rx="2"/>`, shapeOf(m) === 'dot' ? `<circle class="dot" cx="${x + 14}" cy="${ry + 10}" r="4"/>` : `<text class="sym" x="${x + 10}" y="${ry + 14}">${SYM[m] ?? ''}</text>`)
        parts.push(`<text class="col" x="${x + 24}" y="${ry + 14}">${esc(nm)}</text>`)
        if (shapeOf(m) === 'strike') parts.push(`<line class="strike" x1="${x + 22}" y1="${ry + 10}" x2="${x + 26 + nm.length * CH}" y2="${ry + 10}"/>`)
        parts.push(`<text class="typ" x="${x + w - 10}" y="${ry + 14}">${esc(typ)}</text></g>`)
      })
      if (c.more) parts.push(`<text class="col muted" x="${x + 24}" y="${y + 30 + Math.max(1, c.rows.length) * 20 + 13}">+ ${c.more} more</text>`)
      parts.push('</g>')
    })
    parts.push('</g>')
  }
  parts.push(legend(H, W, used, gray ? 'gray: a neighbour, unchanged, one foreign key away' : null, left), '</svg>')
  return parts.join('')
}
// Cards → an SVG document, or null when even one table would not fit. A neighbour is a table one
// foreign key away from a touched one, unchanged, drawn gray. `layout`: data/layout.mjs layoutErd.
export function tablesSvg(cards: Card[], { title = '', form = 'change', layout }: { title?: string; form?: Form; layout: LayoutErd }): string | null {
  const today = form === 'today'
  const list: Card[] = today
    ? cards.filter((c) => !c.isNew).map((c) => ({ ...c, rows: c.rows.filter((r) => !isNew(r.mark)).map(({ mark: _mark, note: _note, ...r }) => r), rels: (c.rels ?? []).filter((r) => !isNew(r.mark)).map(({ mark: _mark, ...r }) => r) }))
    : cards
  const touched = list.filter((c) => !c.neighbour), near = list.filter((c) => c.neighbour)
  let svg = drawTables([...touched, ...near], layout, { title, left: null })
  if (fits(svg)) return svg
  const nearText = near.length ? `${plural(near.length, 'neighbour table')} (${names(near.map((c) => c.name))})` : ''
  for (let n = touched.length; n >= 1; n--) {
    const gone = touched.slice(n)
    const left = [nearText, gone.length ? `${plural(gone.length, 'changed table')} (${names(gone.map((c) => c.name))})` : ''].filter(Boolean).join('; ')
    svg = drawTables(touched.slice(0, n), layout, { title, left })
    if (fits(svg)) return svg
  }
  return null
}
