// grimoire graph · a change review's diagrams as standalone SVG documents: drawn in Node when
// change-review.mjs writes a review, and shown where no page script runs (grimoire-live's pane draws
// them with Claude Code's Svg element; a file opens in any browser). Each is self-contained: its own
// styles, light and dark (prefers-color-scheme), no script, no outside reference, under 128 KB
// (Claude Code's limit for one Svg). Two drawings:
//   flowsSvg   a user flows map with the plan or the result over it (flows-change.mjs overlayFlows):
//              proposed states and steps as ghosts, built as planned, built differently, not in the
//              plan, removed; each mark's note as a tooltip
//   tablesSvg  the tables a review touches, one card each: their columns as they are, and each planned
//              change on them (added, removed, changed, built, built differently, still to build, not
//              in the plan), now → planned in the tooltip
import { layoutFlows } from './flows.mjs'

export const MAX_SVG = 131072
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const cut = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))
const GROUP = { cyan: '#0891b2', emerald: '#059669', violet: '#7c3aed', amber: '#d97706', rose: '#e11d48', orange: '#ea580c', slate: '#64748b' }
export const MARK_WORD = { prop: 'proposed, not built', rm: 'to remove', chg: 'to change', built: 'planned and built', diff: 'built differently', unpl: 'not in the plan', gone: 'removed, not in the plan', pend: 'planned, not built', add: 'to add' }

const STYLE = `<style>
svg{font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;--ink:#1d1d1f;--muted:#6b6b72;--line:#c9c6bf;--panel:#ffffff;--ok:#15803d;--warn:#b45309;--unpl:#a21caf;--err:#b91c1c;--link:#8a8a93}
@media (prefers-color-scheme: dark){svg{--ink:#ececf1;--muted:#9a9aa6;--line:#3a3a42;--panel:#1c1c21;--ok:#4ade80;--warn:#fbbf24;--unpl:#e879f9;--err:#f87171;--link:#7a7a85}}
text{fill:var(--ink)}.muted{fill:var(--muted)}.title{font-size:13px;font-weight:600}
.box{fill:var(--panel);stroke:var(--c,var(--line));stroke-width:1.6}.inner{fill:none;stroke:var(--c,var(--line));stroke-width:1}
.st{font-size:12px;font-weight:600;text-anchor:middle}.grp{font-size:10px;fill:var(--muted)}
.conn{fill:none;stroke:var(--link);stroke-width:1.6}.ahead{fill:var(--link)}
.lab rect{fill:var(--panel);stroke:var(--line)}.lab text{font-size:10.5px;fill:var(--muted);text-anchor:middle}
.m-prop .box,.m-pend .box{stroke:var(--ok);stroke-dasharray:7 4;stroke-width:2}.m-built .box{stroke:var(--ok);stroke-width:2.8}.m-diff .box{stroke:var(--warn);stroke-width:2.6}
.m-rm .box,.m-chg .box{stroke:var(--warn);stroke-dasharray:7 4;stroke-width:2}.m-unpl .box{stroke:var(--unpl);stroke-width:2.6}.m-gone{opacity:.7}.m-gone .box{stroke:var(--err);stroke-dasharray:6 4}
.conn.m-prop,.conn.m-built{stroke:var(--ok);stroke-width:2.2}.conn.m-prop{stroke-dasharray:7 4}.conn.m-diff,.conn.m-chg,.conn.m-rm{stroke:var(--warn);stroke-width:2.2}.conn.m-chg,.conn.m-rm{stroke-dasharray:7 4}
.conn.m-unpl{stroke:var(--unpl);stroke-width:2.2}.conn.m-gone{stroke:var(--err);stroke-dasharray:6 4}
.card{fill:var(--panel);stroke:var(--line);stroke-width:1.2}.head{fill:color-mix(in srgb,var(--ok) 10%,var(--panel))}.col{font-size:11.5px}.typ{font-size:10.5px;fill:var(--muted);text-anchor:end}
.row-add .bar,.row-built .bar,.row-pend .bar{fill:var(--ok)}.row-diff .bar,.row-chg .bar,.row-rm .bar{fill:var(--warn)}.row-unpl .bar{fill:var(--unpl)}.row-gone .bar{fill:var(--err)}
.row-pend text,.row-gone text{opacity:.75}.row-rm .col,.row-gone .col{text-decoration:line-through}.sym{font-size:11px;font-weight:700}
.row-add .sym,.row-built .sym,.row-pend .sym{fill:var(--ok)}.row-diff .sym,.row-chg .sym,.row-rm .sym{fill:var(--warn)}.row-unpl .sym{fill:var(--unpl)}.row-gone .sym{fill:var(--err)}
.leg{font-size:10.5px;fill:var(--muted)}
</style>`

// two lines at most, cut on a word
function wrap(s, n) {
  const words = String(s).split(/\s+/), lines = ['']
  for (const w of words) { const c = lines[lines.length - 1]; if (!c || (c + ' ' + w).length <= n) lines[lines.length - 1] = c ? `${c} ${w}` : w; else lines.push(w) }
  return lines.length > 2 ? [lines[0], cut(lines.slice(1).join(' '), n)] : lines
}
const finish = (parts) => {
  const svg = parts.join('')
  return svg.length <= MAX_SVG ? svg : null // too large to show: the caller says so and links the page
}

// A map with its marks: { doc, marks?: { states: { id: mark }, steps: [mark] }, notes?, title }
// → an SVG document, or null when it would pass Claude Code's limit
export function flowsSvg({ doc, marks = { states: {}, steps: [] }, notes = {}, title = '' }) {
  const L = layoutFlows(doc)
  const top = 34, W = Math.max(L.W, 420), H = L.H + top + 26
  const groupOf = new Map((doc.groups || []).map((g) => [g.id, g]))
  const used = new Set([...Object.values(marks.states || {}), ...(marks.steps || []).filter(Boolean)])
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title || doc.title)}">`, STYLE,
    '<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto"><path d="M0,1L9,5L0,9z" class="ahead"/></marker></defs>',
    `<text x="12" y="20" class="title">${esc(cut(title || doc.title, 90))}</text>`, `<g transform="translate(0 ${top})">`]
  const labels = []
  ;(doc.steps || []).forEach((s, k) => {
    const r = L.routes[k], m = marks.steps ? marks.steps[k] : null
    const text = `${s.label}${s.when ? ` [${s.when}]` : ''}`
    parts.push(`<path class="conn${m ? ` m-${m}` : ''}" d="${r.d}" marker-end="url(#a)"><title>${esc(`${text}${m ? ` (${MARK_WORD[m]})` : ''}${notes[`step:${k}`] ? `\n${notes[`step:${k}`]}` : ''}`)}</title></path>`)
    const t = cut(text, 40), w = r.lw || Math.min(260, 12 + t.length * 6.1)
    labels.push(`<g class="lab"><rect x="${r.lx - w / 2}" y="${r.ly - 9}" width="${w}" height="16" rx="5"/><text x="${r.lx}" y="${r.ly + 3}">${esc(t)}</text></g>`)
  })
  for (const s of doc.states) {
    const b = L.boxes[s.id], g = groupOf.get(s.group), m = (marks.states || {})[s.id]
    const lines = wrap(s.label, 24)
    parts.push(`<g class="${m ? `m-${m}` : ''}" style="--c:${GROUP[(g && g.color) || ''] || 'var(--line)'}"><title>${esc(`${s.label}${m ? `: ${MARK_WORD[m]}` : ''}${notes[`state:${s.id}`] ? `\n${notes[`state:${s.id}`]}` : ''}`)}</title>`)
    parts.push(`<rect class="box" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="14"/>`)
    if (s.end) parts.push(`<rect class="inner" x="${b.x + 4}" y="${b.y + 4}" width="${b.w - 8}" height="${b.h - 8}" rx="11"/>`)
    lines.forEach((ln, i) => parts.push(`<text class="st" x="${b.x + b.w / 2}" y="${b.y + b.h / 2 + (i - (lines.length - 1) / 2) * 15 + 4}">${esc(ln)}</text>`))
    if (g) parts.push(`<text class="grp" x="${b.x + 10}" y="${b.y - 5}">${esc(g.label)}</text>`)
    if (s.start) parts.push(`<path class="conn" d="M ${b.x - 30} ${b.y + b.h / 2} L ${b.x - 4} ${b.y + b.h / 2}" marker-end="url(#a)"/>`)
    parts.push('</g>')
  }
  parts.push(...labels, '</g>')
  let x = 12
  for (const m of [...used]) { parts.push(`<g class="m-${m}"><rect class="box" x="${x}" y="${H - 18}" width="16" height="11" rx="3"/><text class="leg" x="${x + 21}" y="${H - 9}">${esc(MARK_WORD[m])}</text></g>`); x += 30 + MARK_WORD[m].length * 5.6 }
  parts.push('</svg>')
  return finish(parts)
}

// Cards: [{ store, name, isNew?, rows: [{ name, type, pk?, nullable?, mark?, note? }] }] → an SVG
// document, or null when it would pass Claude Code's limit
export function tablesSvg(cards, { title = '' } = {}) {
  const CW = 300, RH = 20, HEAD = 30, GAP = 22, PER = 2, top = 34
  const heights = cards.map((c) => HEAD + Math.max(1, c.rows.length) * RH + 10)
  const rowsOf = []
  for (let i = 0; i < cards.length; i += PER) rowsOf.push(cards.slice(i, i + PER).map((c, j) => ({ c, h: heights[i + j] })))
  const W = Math.max(420, Math.min(cards.length, PER) * (CW + GAP) + GAP)
  let y = top + 8
  const placed = rowsOf.map((row) => { const at = y; y += Math.max(...row.map((x) => x.h)) + GAP; return { at, row } })
  const used = new Set(cards.flatMap((c) => c.rows.map((r) => r.mark).filter(Boolean)))
  const H = y + 20
  const SYM = { add: '+', built: '✓', pend: '◌', diff: '≠', chg: '~', rm: '−', unpl: '✦', gone: '−' }
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">`, STYLE,
    `<text x="12" y="20" class="title">${esc(cut(title, 90))}</text>`]
  for (const { at, row } of placed) {
    row.forEach(({ c, h }, j) => {
      const x = GAP + j * (CW + GAP)
      parts.push(`<g><title>${esc(`${c.store} · ${c.name}${c.isNew ? ' (a new table)' : ''}`)}</title><rect class="card" x="${x}" y="${at}" width="${CW}" height="${h}" rx="10"/>`,
        `<rect class="head" x="${x + 1}" y="${at + 1}" width="${CW - 2}" height="${HEAD - 4}" rx="9"/>`,
        `<text class="title" x="${x + 12}" y="${at + 19}">${esc(cut(c.name, 30))}</text><text class="typ" x="${x + CW - 10}" y="${at + 19}">${esc(cut(c.store, 26))}${c.isNew ? ' · new' : ''}</text></g>`)
      if (!c.rows.length) parts.push(`<text class="col muted" x="${x + 14}" y="${at + HEAD + 14}">no column read</text>`)
      c.rows.forEach((r, k) => {
        const ry = at + HEAD + k * RH
        parts.push(`<g class="${r.mark ? `row-${r.mark}` : ''}"><title>${esc(`${r.name} ${r.type || ''}${r.nullable === false ? ' not null' : ''}${r.mark ? `: ${MARK_WORD[r.mark]}` : ''}${r.note ? `\n${r.note}` : ''}`)}</title>`)
        if (r.mark) parts.push(`<rect class="bar" x="${x + 1}" y="${ry + 2}" width="4" height="${RH - 4}" rx="2"/><text class="sym" x="${x + 10}" y="${ry + 14}">${SYM[r.mark] || ''}</text>`)
        parts.push(`<text class="col" x="${x + 24}" y="${ry + 14}">${r.pk ? 'PK ' : ''}${esc(cut(r.name, 26))}</text><text class="typ" x="${x + CW - 10}" y="${ry + 14}">${esc(cut(`${r.type || ''}${r.nullable === false ? ' · not null' : ''}`, 22))}</text></g>`)
      })
    })
  }
  let x = 12
  for (const m of [...used]) { parts.push(`<g class="row-${m}"><rect class="bar" x="${x}" y="${H - 17}" width="4" height="11" rx="2"/><text class="leg" x="${x + 9}" y="${H - 8}">${esc(MARK_WORD[m])}</text></g>`); x += 22 + MARK_WORD[m].length * 5.6 }
  parts.push('</svg>')
  return finish(parts)
}
