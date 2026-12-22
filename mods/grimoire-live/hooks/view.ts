// grimoire-live · what the drawings say, as plain functions of the snapshot (no `$`), so the
// tests read them without a surface.
import type { DiagramView, LiveReview, LiveRun, LiveSnapshot } from '../types'

export const RUNNING = new Set(['running', 'resuming', 'started'])

// 1234567 → "1.2M", 12345 → "12k"
export function short(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '?'
  const a = Math.abs(n)
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)}B`
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (a >= 1e3) return `${Math.round(n / 1e3)}k`
  return String(Math.round(n))
}

// how long ago an ISO time was, from `now` (ms): "12s", "4m", "2h", "3d"
export function ago(iso: string | null | undefined, now: number): string {
  const t = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

// The cost fuse stops a run at either cap: its effective cost against maxCost, or its output tokens
// against maxOutput. The share shown is the nearer of the two, 0..1, or null with neither cap set.
function shares(run: LiveRun): { share: number; text: string }[] {
  const c = run.cost, out: { share: number; text: string }[] = []
  if (c.maxCost && c.effective !== null) out.push({ share: c.effective / c.maxCost, text: `${short(c.effective)} / ${short(c.maxCost)} tokens${c.isCovered ? '' : ' (partial)'}` })
  if (c.maxOutput && c.output !== null) out.push({ share: c.output / c.maxOutput, text: `${short(c.output)} / ${short(c.maxOutput)} output tokens` })
  return out.sort((a, b) => b.share - a.share)
}

export function costShare(run: LiveRun): number | null {
  return shares(run)[0]?.share ?? null
}

export function costText(run: LiveRun): string {
  const top = shares(run)[0]
  if (top) return top.text
  const c = run.cost
  if (c.effective !== null) return `${short(c.effective)} tokens${c.isCovered ? '' : ' (partial)'}`
  if (c.output !== null) return `${short(c.output)} output tokens`
  return 'cost unknown'
}

export const isLive = (run: LiveRun | null): run is LiveRun => !!run && RUNNING.has(run.status)

// The status line: the run while one runs, else nothing.
export function statusLine(snap: LiveSnapshot | null): string | undefined {
  const run = snap?.run ?? null
  if (!isLive(run)) return undefined
  const t = run.tasks
  const share = costShare(run)
  const parts = [`grimoire ${run.id}`, `${t.done}/${t.total} tasks`]
  if (t.active) parts.push(`${t.active} active`)
  if (t.failed) parts.push(`${t.failed} failed`)
  parts.push(share === null ? costText(run) : `cost ${Math.round(share * 100)}%`)
  if (run.isStale) parts.push('no event for 15m+')
  const flags = snap?.watch?.flags.length ?? 0
  if (flags) parts.push(`${flags} stuck flag${flags > 1 ? 's' : ''}`)
  return parts.join(' · ')
}

// What changed between two snapshots that deserves a toast (one line each). The mod passes the
// snapshot drawn before; a session's first one is a baseline and is never toasted.
export function transitions(before: LiveSnapshot | null, after: LiveSnapshot | null): string[] {
  const out: string[] = []
  const a = before?.run ?? null, b = after?.run ?? null
  if (b && a && a.id === b.id && RUNNING.has(a.status) && !RUNNING.has(b.status)) {
    out.push(`grimoire run ${b.id} ${b.status}${b.haltReason ? `: ${b.haltReason}` : ''}`)
  }
  if (a && RUNNING.has(a.status) && (!b || b.id !== a.id)) out.push(`grimoire run ${a.id} is no longer the current run`)
  if (b && isLive(b) && !(a && a.id === b.id && RUNNING.has(a.status))) out.push(`grimoire run ${b.id} started: /grimoire-run follows it`)
  if (b && isLive(b)) {
    const was = a && a.id === b.id ? costShare(a) : null, now = costShare(b)
    if (now !== null && now >= 0.8 && (was === null || was < 0.8)) out.push(`grimoire run ${b.id}: ${Math.round(now * 100)}% of its cost cap spent`)
    if (b.isStale && !(a && a.id === b.id && a.isStale)) out.push(`grimoire run ${b.id}: no event for 15 minutes`)
  }
  const seen = new Set((before?.watch?.flags ?? []).map((f) => `${f.agent}|${f.at}`))
  for (const f of after?.watch?.flags ?? []) if (!seen.has(`${f.agent}|${f.at}`)) out.push(`grimoire stuck watch: ${f.agent} ${f.reason}`)
  return out.slice(0, 3)
}

// graph_diff's answer, read from its text: the risk and the counts beside it.
export type DiffSummary = { risk: 'high' | 'medium' | 'low'; reasons: string; reach: number | null; tests: number | null; changed: number | null }

export function textOf(output: unknown, depth = 0): string {
  if (depth > 4 || output === null || output === undefined) return ''
  if (typeof output === 'string') return output
  if (Array.isArray(output)) return output.map((x) => textOf(x, depth + 1)).join('\n')
  if (typeof output === 'object') {
    const o = output as Record<string, unknown>
    if (typeof o.text === 'string') return o.text
    if (o.content !== undefined) return textOf(o.content, depth + 1)
    if (o.result !== undefined) return textOf(o.result, depth + 1)
  }
  return ''
}

export function diffSummary(output: unknown): DiffSummary | null {
  const text = textOf(output)
  const m = /^Risk: (high|medium|low)\b:?\s*(.*)$/m.exec(text)
  if (!m) return null
  const num = (re: RegExp) => { const x = re.exec(text); return x ? Number(x[1]) : null }
  return {
    risk: m[1] as DiffSummary['risk'],
    reasons: (m[2] ?? '').slice(0, 160),
    reach: num(/^Impact \(depth \d+\): (\d+) file\(s\) reach/m),
    tests: num(/^Tests to run: (\d+) test file\(s\)/m),
    changed: num(/^Changes against .*?: (\d+) file\(s\)/m),
  }
}

export const isDiffTool = (tool: string) => tool === 'graph_diff' || /__graph_diff$/.test(tool)

// ── the change reviews ──
export const reviewKey = (r: LiveReview | null | undefined) => (r ? `${r.id}/${r.kind}` : null)
const isOpenReview = (r: LiveReview | null | undefined): r is LiveReview => !!r && (!r.acked || r.toAck.length > 0)

// The review the pane should open itself for, or null: the newest open one, once. On a session's first
// snapshot (no `before`) only a review written in the last `freshMs` opens: one finished while the
// session was closed, never an old one.
export function reviewToOpen(before: LiveSnapshot | null, after: LiveSnapshot | null, shown: string | null, now: number, freshMs = 2 * 3600e3): LiveReview | null {
  const r = after?.changes?.latest ?? null
  if (!isOpenReview(r) || reviewKey(r) === shown) return null
  if (!before) { const t = Date.parse(r.at); return Number.isFinite(t) && now - t <= freshMs ? r : null }
  return reviewKey(before.changes?.latest ?? null) === reviewKey(r) && isOpenReview(before.changes?.latest) ? null : r
}

export function reviewTitle(r: LiveReview): string {
  return `${r.kind === 'before' ? 'Before it runs' : 'What drifted'}: ${r.title}`
}

// one line: what the review counts
export function reviewLine(r: LiveReview): string {
  const k = r.counts
  if (r.kind === 'before') return `${k.changes} planned change(s) to the data model, the architecture and the user flows · ${r.toAck.length} to acknowledge`
  return `${k['planned-built'] ?? 0} built as planned · ${k.pending ?? 0} not built · ${k['built-differently'] ?? 0} built differently · ${r.drift.length} drift item(s) · ${r.toAck.length} to acknowledge`
}

export const STATE_WORD: Record<string, string> = { 'planned-built': 'built as planned', pending: 'not built yet', 'built-differently': 'built differently', unknown: 'state unknown' }

// Markdown that draws text as written: a review's text comes from the repository (a target, a reason),
// so nothing in it may become a link, an image or a heading
export const mdEsc = (s: string) => String(s).replace(/[\\`*_{}[\]()<>#+!|~-]/g, (c) => `\\${c}`).replace(/\n+/g, ' ')

// The drift, each kind with what it means and what to do, then its items.
export function driftMarkdown(r: LiveReview): string {
  const kinds = [...new Set(r.drift.map((d) => d.kind))]
  return kinds.map((k) => {
    const items = r.drift.filter((d) => d.kind === k).map((d) => `- ${mdEsc(d.text)}`).join('\n')
    const why = r.explain?.[k]
    return `**${mdEsc(k.replace(/-/g, ' '))}**${why ? `: ${mdEsc(why)}` : ''}\n\n${items}`
  }).join('\n\n')
}

// A diagram the pane may read: a standalone SVG a change review wrote beside its report
export const isReviewSvg = (p: string) => p.startsWith('/') && p.endsWith('.svg') && p.includes('/.grimoire/changes/') && !/(^|\/)\.\.?(\/|$)/.test(p)

// ── a diagram's zoom ──
// The desktop app draws an Svg as a picture the width of the pane at most, at its own size; and in a
// frame of 300 by 150 pixels when it is interactive, sized by nothing it is given but `width` and
// `height`, which a pane cannot know in pixels. So the pane draws a picture, and zooms by drawing a part
// of it: the root's viewBox set to the part that shows, its size left as it is.

// The drawing's box, in its own units: the root's viewBox, else its width and height; null without them.
export type SvgBox = { x: number; y: number; w: number; h: number }
// the root's opening tag, its quoted values read whole (a `>` inside one does not end it)
const ROOT_TAG = /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/
export function svgBox(svg: string): SvgBox | null {
  const tag = ROOT_TAG.exec(svg)?.[0]
  if (!tag) return null
  const attr = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1] ?? null
  const vb = (attr('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2]! > 0 && vb[3]! > 0) return { x: vb[0]!, y: vb[1]!, w: vb[2]!, h: vb[3]! }
  // a size in user units (a number, or px) alone: a share of the page (%) or another unit says nothing
  // of the drawing's own box
  const size = (v: string | null) => (v !== null && /^\s*[\d.]+(?:px)?\s*$/.test(v) ? Number.parseFloat(v) : NaN)
  const w = size(attr('width')), h = size(attr('height'))
  return w > 0 && h > 0 ? { x: 0, y: 0, w, h } : null
}

// How a diagram is shown (types DiagramView): zoomed in by `zoom` (1: all of it), around the point
// (cx, cy), each a share of the drawing's width and height.
export const FIT: DiagramView = { zoom: 1, cx: 0.5, cy: 0.5 }
export const ZOOMS = [1, 1.5, 2, 3, 4, 6]
export type DiagramMove = 'in' | 'out' | 'fit' | 'left' | 'right' | 'up' | 'down'

// The centre kept where the part that shows stays inside the drawing
const clampView = (v: DiagramView): DiagramView => {
  const half = 0.5 / v.zoom
  const keep = (c: number) => Math.min(1 - half, Math.max(half, c))
  return { zoom: v.zoom, cx: keep(v.cx), cy: keep(v.cy) }
}

// The view after a press: a zoom step in or out about the centre, all of it, or half of what shows
// moved one way.
export function stepView(v: DiagramView, move: DiagramMove): DiagramView {
  if (move === 'fit') return FIT
  if (move === 'in' || move === 'out') {
    const zoom = move === 'in' ? ZOOMS.find((z) => z > v.zoom) ?? v.zoom : [...ZOOMS].reverse().find((z) => z < v.zoom) ?? 1
    return zoom === 1 ? FIT : clampView({ ...v, zoom })
  }
  const step = 0.5 / v.zoom
  const [dx, dy] = move === 'left' ? [-step, 0] : move === 'right' ? [step, 0] : move === 'up' ? [0, -step] : [0, step]
  return clampView({ ...v, cx: v.cx + dx, cy: v.cy + dy })
}

// Which ways a zoomed view can still move: none at the drawing's edge
export function canMove(v: DiagramView): Record<'left' | 'right' | 'up' | 'down', boolean> {
  const half = 0.5 / v.zoom, e = 1e-9
  return { left: v.cx - half > e, right: v.cx + half < 1 - e, up: v.cy - half > e, down: v.cy + half < 1 - e }
}

// four decimals: a viewBox of 1 by 1 shown at ×6 still off by less than a thousandth of what shows
const num = (n: number) => String(Math.round(n * 1e4) / 1e4)

// The diagram as the view shows it: the part of the drawing that shows as its root's viewBox, its width
// and height kept (written from the box when the root had none), so the picture keeps its size and
// draws that part across it. The whole drawing, as it came, at zoom 1; null when it has no box.
export function zoomedSvg(svg: string, v: DiagramView): string | null {
  const box = svgBox(svg)
  const tag = ROOT_TAG.exec(svg)?.[0]
  if (!box || !tag) return null
  if (v.zoom <= 1) return svg
  const c = clampView(v), w = box.w / c.zoom, h = box.h / c.zoom
  const vb = [box.x + c.cx * box.w - w / 2, box.y + c.cy * box.h - h / 2, w, h].map(num).join(' ')
  let next = tag.replace(/\sviewBox\s*=\s*["'][^"']*["']/, '')
  if (!/\swidth\s*=/.test(next)) next = next.replace(/^<svg\b/, `<svg width="${num(box.w)}"`)
  if (!/\sheight\s*=/.test(next)) next = next.replace(/^<svg\b/, `<svg height="${num(box.h)}"`)
  next = next.replace(/^<svg\b/, `<svg viewBox="${vb}"`)
  return svg.replace(tag, () => next)
}

// The page's tab that draws a diagram's whole model, with the plan over it (change-review.mjs TAB_OF),
// and what its button says
export const TAB_OF: Record<string, { tab: string; label: string }> = {
  tables: { tab: 'data', label: 'Open the data model' },
  arch: { tab: 'architecture', label: 'Open the architecture' },
  flows: { tab: 'flows', label: 'Open the user flows' },
}

// graph_changes' answer with a delta, read from its text: each part's summary (the data model, the
// architecture, the user flows), summed. Null without a delta (no summary line to read).
export type ChangesSummary = { built: number; pending: number; differently: number; unplanned: number | null; unacked: number; parts: { part: string; built: number; pending: number; differently: number; unplanned: number | null }[] }
export function changesSummary(output: unknown): ChangesSummary | null {
  const text = textOf(output)
  const parts: ChangesSummary['parts'] = []
  let part = 'data model', unacked = 0
  for (const line of text.split('\n')) {
    if (/^Architecture: /.test(line)) part = 'architecture'
    else if (/^User flows/.test(line)) part = 'user flows'
    const m = /^Summary: (\d+) planned and built · (\d+) pending · (\d+) built differently(?: · (\d+) unplanned)?(?:.*?· (\d+) not acknowledged)?/.exec(line)
    if (m) { parts.push({ part, built: Number(m[1] ?? 0), pending: Number(m[2] ?? 0), differently: Number(m[3] ?? 0), unplanned: m[4] === undefined ? null : Number(m[4]) }); unacked += m[5] ? Number(m[5]) : 0 }
  }
  if (!parts.length) return null
  const sum = (k: 'built' | 'pending' | 'differently') => parts.reduce((a, p) => a + p[k], 0)
  const un = parts.every((p) => p.unplanned === null) ? null : parts.reduce((a, p) => a + (p.unplanned ?? 0), 0)
  return { built: sum('built'), pending: sum('pending'), differently: sum('differently'), unplanned: un, unacked, parts }
}

export const isChangesTool = (tool: string) => tool === 'graph_changes' || /__graph_changes$/.test(tool)
