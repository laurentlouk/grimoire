// grimoire graph · the page's User flows tab. Runs in the browser only: render.mjs injects this
// function's source next to the page's helpers (esc, cut, plural) and calls it with the page's context.
// The maps arrive checked and laid out (flows.mjs: analyze, layoutFlows); this draws them: the states a
// user sees as boxes coloured by their group, a start marked with an arrow in, an end with a double
// border, the steps as labelled arrows (a step back an arc below). A rule the map breaks marks the
// state it ends in; choosing a rule draws its path. A state opens its passport: its screen, feature and
// sources, and the steps in and out of it.
export function flowsClient(ctx) {
  const { D, h, st, render, activate, stage, nav } = ctx
  const M = D.flows || []
  const ix = () => Math.min(Math.max(0, st.flows | 0), Math.max(0, M.length - 1))
  const ZMIN = 0.2, ZMAX = 3
  const zoomOf = (L) => {
    if (st.flowZoom !== 'fit') return st.flowZoom || 1
    if (st.full === 'flows') return Math.min(2, Math.max(ZMIN, Math.min(((window.innerWidth || 1400) - 48) / (L.W + 8), ((window.innerHeight || 900) - 48) / (L.H + 8))))
    return Math.min(1, Math.max(ZMIN, ((document.getElementById('flows-box') || {}).clientWidth || 1100) / (L.W + 8)))
  }
  function rerender() {
    const b = document.getElementById('flows-box')
    if (b) st.flowScroll = [b.scrollLeft, b.scrollTop]
    render()
  }
  // two lines at most, cut on a word
  const wrap = (s, n) => {
    const words = String(s).split(/\s+/), lines = ['']
    for (const w of words) {
      const cur = lines[lines.length - 1]
      if (!cur || (cur + ' ' + w).length <= n) lines[lines.length - 1] = cur ? `${cur} ${w}` : w
      else lines.push(w)
    }
    return lines.length > 2 ? [lines[0], cut(lines.slice(1).join(' '), n)] : lines
  }
  const stepLabel = (s) => `${s.label}${s.when ? ` [${s.when}]` : ''}`

  function drawing(m) {
    const L = m.layout, z = zoomOf(L)
    const rule = st.flowRule ? m.rules.find((r) => r.id === st.flowRule) : null
    const litSteps = new Set(rule && rule.path ? rule.path : [])
    const litStates = new Set()
    if (rule && rule.path) { if (rule.path.length) { litStates.add(m.steps[rule.path[0]].from); for (const k of rule.path) litStates.add(m.steps[k].to) } else if (rule.at) litStates.add(rule.at) }
    const sel = st.flowSel
    const touch = (k) => sel && (m.steps[k].from === sel || m.steps[k].to === sel)
    const breaks = new Map()
    for (const r of m.rules) if (!r.holds && r.at) breaks.set(r.at, [...(breaks.get(r.at) || []), r])
    const groupOf = new Map((m.groups || []).map((g) => [g.id, g]))
    // the before and after pages: the delta's changes and the branch's unplanned ones, marked
    const ov = st.flowsOverlay && m.overlay ? m.overlay : null
    const MARK = { prop: 'proposed', rm: 'to remove', chg: 'to change', built: 'planned and built', diff: 'built differently', unpl: 'not in the plan', gone: 'removed, not in the plan' }
    const smark = (id) => (ov && ov.marks.states[id] ? ov.marks.states[id] : null), kmark = (k) => (ov && ov.marks.steps[k] ? ov.marks.steps[k] : null)
    const note = (key) => (ov && ov.notes[key] ? `\n${ov.notes[key]}` : '')
    const parts = [`<svg viewBox="0 0 ${L.W} ${L.H}" width="${Math.round(L.W * z)}" height="${Math.round(L.H * z)}" class="arch flows${rule || sel ? ' lit' : ''}" role="group" focusable="false" aria-label="${esc(m.title)}: ${plural(m.states.length, 'state')}, ${plural(m.steps.length, 'step')}">`,
      '<defs><marker id="fl-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto"><path d="M0,1L9,5L0,9z" class="ahead"/></marker>' +
      '<marker id="fl-arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto"><path d="M0,1L9,5L0,9z" class="ahead on"/></marker></defs>']
    // the steps first, under the boxes; their labels after the boxes, over everything
    const labels = []
    m.steps.forEach((s, k) => {
      const r = L.routes[k], on = litSteps.has(k) || touch(k)
      const mk = kmark(k)
      const cls = `conn${s.by === 'app' ? ' v-async' : ''}${on ? ' on' : ''}${mk ? ` d-${mk}` : ''}`
      parts.push(`<path class="${cls}" data-step="${k}" d="${r.d}" marker-end="url(#fl-arrow${on ? '-on' : ''})"><title>${esc(`${stepLabel(s)}${mk ? ` (${MARK[mk]})` : ''}${note(`step:${k}`)}`)}</title></path>`)
      const t = cut(stepLabel(s), 40), w = r.lw || Math.min(260, 12 + t.length * 6.1)
      labels.push(`<g class="clab${on ? ' on' : ''}"><rect x="${r.lx - w / 2}" y="${r.ly - 9}" width="${w}" height="16" rx="5"/><text x="${r.lx}" y="${r.ly + 3}" text-anchor="middle">${esc(t)}</text></g>`)
    })
    for (const s of m.states) {
      const b = L.boxes[s.id], g = groupOf.get(s.group)
      const on = litStates.has(s.id) || sel === s.id
      const bad = breaks.get(s.id)
      const lines = wrap(s.label, 24)
      const mk = smark(s.id)
      parts.push(`<g class="comp flow c-${esc((g && g.color) || 'slate')}${on ? ' on' : ''}${s.end ? ' end' : ''}${mk ? ` d-${mk}` : ''}" data-state="${esc(s.id)}" tabindex="0" role="button" aria-label="${esc(s.label)}${s.start ? ', a start' : ''}${s.end ? ', an end' : ''}${mk ? `, ${MARK[mk]}` : ''}${bad ? `, breaks ${bad.map((r) => r.id).join(', ')}` : ''}">`)
      if (mk) parts.push(`<title>${esc(`${s.label}: ${MARK[mk]}${note(`state:${s.id}`)}`)}</title>`)
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="14"/>`)
      if (s.end) parts.push(`<rect class="inner" x="${b.x + 4}" y="${b.y + 4}" width="${b.w - 8}" height="${b.h - 8}" rx="11"/>`)
      lines.forEach((ln, i) => parts.push(`<text x="${b.x + b.w / 2}" y="${b.y + b.h / 2 + (i - (lines.length - 1) / 2) * 15 + 4}" text-anchor="middle" class="fstate">${esc(ln)}</text>`))
      if (g) parts.push(`<text x="${b.x + 10}" y="${b.y - 5}" class="fgroup">${esc(g.label)}</text>`)
      if (s.start) parts.push(`<path class="startmk" d="M ${b.x - 30} ${b.y + b.h / 2} L ${b.x - 4} ${b.y + b.h / 2}" marker-end="url(#fl-arrow)"/><circle class="startdot" cx="${b.x - 33}" cy="${b.y + b.h / 2}" r="4"/>`)
      if (bad) parts.push(`<g class="stalemk breakmk"><circle cx="${b.x + b.w - 4}" cy="${b.y + 4}" r="8"/><text x="${b.x + b.w - 4}" y="${b.y + 8}" text-anchor="middle">!</text><title>${esc(bad.map((r) => `breaks ${r.id}: ${r.says}`).join('\n'))}</title></g>`)
      parts.push('</g>')
    }
    parts.push(...labels, '</svg>')
    const box = h('div', { class: 'svgbox archbox', id: 'flows-box', ...nav.attrs('flows', `${m.title} map`) })
    box.innerHTML = parts.join('')
    const svg = box.firstChild
    if (st.flowScroll) { const [x, y] = st.flowScroll; st.flowScroll = null; requestAnimationFrame(() => { box.scrollLeft = x; box.scrollTop = y }) }
    nav.scroller(box, svg, { item: '[data-state]', W: L.W, H: L.H, min: ZMIN, max: ZMAX, zoom: () => zoomOf(L), set: (zz) => { st.flowZoom = zz }, ctl: 'flows', fit: () => { st.flowZoom = 'fit'; rerender() } })
    const open = (e) => {
      const g = e.target.closest('[data-state]')
      if (!g) { if (st.flowSel) { st.flowSel = null; rerender() } return }
      st.flowSel = st.flowSel === g.dataset.state ? null : g.dataset.state
      st.focusMain = true
      rerender()
    }
    svg.addEventListener('click', open)
    svg.addEventListener('keydown', (e) => { if (activate(e) && e.target.closest('[data-state]')) { e.preventDefault(); open(e) } })
    return box
  }

  function passport(m, id) {
    const s = m.states.find((x) => x.id === id)
    if (!s) return null
    const name = (x) => (m.states.find((o) => o.id === x) || { label: x }).label
    const go = (x) => h('button', { class: 'linkbtn', onclick: () => { st.flowSel = x; rerender() } }, name(x))
    const ins = m.steps.filter((x) => x.to === id), outs = m.steps.filter((x) => x.from === id)
    const bad = m.rules.filter((r) => !r.holds && r.at === id)
    return h('div', { class: 'passport detail' },
      h('h3', null, s.label),
      h('p', { class: 'muted' }, [s.start ? 'a start' : null, s.end ? 'an end' : null, s.group ? `in ${((m.groups || []).find((g) => g.id === s.group) || {}).label || s.group}` : null].filter(Boolean).join(' · ') || 'a state'),
      s.note ? h('p', null, s.note) : null,
      bad.length ? h('div', { class: 'callout callout-danger' }, h('div', { class: 'callout-title' }, 'Breaks a rule'), h('ul', null, bad.map((r) => h('li', null, `${r.id}: ${r.says}`)))) : null,
      h('table', null,
        s.screen ? h('tr', null, h('th', null, 'screen'), h('td', { class: 'mono' }, s.screen)) : null,
        s.feature ? h('tr', null, h('th', null, 'feature'), h('td', { class: 'mono' }, s.feature)) : null,
        (s.sources || []).length ? h('tr', null, h('th', null, 'code'), h('td', { class: 'mono' }, s.sources.join(', '))) : null),
      h('h4', null, `Into it (${ins.length})`), ins.length ? h('ul', { class: 'links' }, ins.map((x) => h('li', null, go(x.from), ` — ${stepLabel(x)}`))) : h('p', { class: 'muted' }, s.start ? 'Where the user comes in.' : 'No step reaches it.'),
      h('h4', null, `Out of it (${outs.length})`), outs.length ? h('ul', { class: 'links' }, outs.map((x) => h('li', null, `${stepLabel(x)} → `, go(x.to)))) : h('p', { class: 'muted' }, s.end ? 'The user may stop here.' : 'A dead end.'))
  }

  function view() {
    if (!M.length) {
      return h('section', null, h('h2', null, 'User flows'),
        h('p', null, 'No user flows map yet. A map draws the product from the user\'s side: the states they see, the steps that move them, and the rules the team agrees to, each checked against the code.'),
        h('p', null, h('code', null, '/grimoire:user-flows'), ' writes one in ', h('code', null, 'docs/architecture/<name>.flows.json'), '; ', h('code', null, 'graph.mjs flows draft'), ' drafts one from the screens the graph found.'))
    }
    const k = ix(), m = M[k]
    const seg = M.length > 1 ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Map' }, M.map((x, i) => h('button', { 'data-ctl': `flows-${i}`, 'aria-pressed': String(i === k), onclick: () => { st.flows = i; st.flowSel = null; st.flowRule = null; render() } }, x.title))) : null
    if (m.error) return h('section', null, seg, h('div', { class: 'callout callout-danger banner' }, h('div', { class: 'callout-title' }, m.file), h('p', null, m.error)))
    const broken = m.rules.filter((r) => !r.holds)
    const head = h('div', { class: 'toolbar' }, seg, h('span', { class: 'muted' }, `${plural(m.states.length, 'state')} · ${plural(m.steps.length, 'step')} · ${plural(m.rules.length, 'rule')}${broken.length ? `, ${broken.length} broken` : m.rules.length ? ', all hold' : ''}`))
    const problems = m.errors.length || m.warnings.length ? h('details', { class: 'problems', open: m.errors.length ? '' : null }, h('summary', null, `The check: ${plural(m.errors.length, 'error')}, ${plural(m.warnings.length, 'warning')}`),
      h('ul', null, m.errors.map((e) => h('li', { class: 'err' }, e)), m.warnings.map((w) => h('li', null, w)), m.info.map((w) => h('li', { class: 'muted' }, w)))) : m.info.length ? h('p', { class: 'note' }, m.info.join(' · ')) : null
    const rules = m.rules.length ? h('div', { class: 'toolbar dchanges' }, h('span', { class: 'muted' }, 'Rules:'),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Draw a rule\'s path' }, m.rules.map((r) => h('button', { 'data-ctl': `flows-rule-${r.id}`, 'aria-pressed': String(st.flowRule === r.id), class: r.holds ? null : 'bad', title: `${r.says}: ${r.text}`, onclick: () => { st.flowRule = st.flowRule === r.id ? null : r.id; rerender() } }, `${r.holds ? '✓' : '✗'} ${r.id}`)))) : null
    const O = m.overlay || null
    const ovOn = !!(st.flowsOverlay && O)
    const MW = { prop: 'proposed, not built', rm: 'to remove', chg: 'to change', built: 'planned and built', diff: 'built differently', unpl: 'not in the plan', gone: 'removed, not in the plan' }
    const ovBar = O ? h('div', { class: 'toolbar dchanges' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Overlay' },
      h('button', { 'data-ctl': 'flows-overlay', 'aria-pressed': String(ovOn), title: 'Draw the plan\'s user flows changes (and the branch\'s unplanned ones) over the map', onclick: () => { st.flowsOverlay = !st.flowsOverlay; rerender() } }, 'The plan over the map')),
      h('span', { class: 'muted' }, `${plural(O.changes.length, 'planned change')}${O.unplanned.length ? ` · ${plural(O.unplanned.length, 'change')} not in the plan` : ''}`)) : null
    const ovLegend = ovOn ? h('div', { class: 'fleg' }, [...new Set([...Object.values(O.marks.states), ...O.marks.steps.filter(Boolean)])].map((k) => h('span', { class: `ovk ov-${k}` }, MW[k]))) : null
    const ovList = ovOn && (O.changes.length || O.unplanned.length) ? h('details', { class: 'problems', open: '' }, h('summary', null, `The plan for this map: ${plural(O.changes.length, 'change')}${O.unplanned.length ? `, ${O.unplanned.length} not in the plan` : ''}`),
      h('ul', null, O.changes.map((c) => h('li', null, h('b', null, c.id), ` ${c.op} `, h('code', null, c.target), ` · ${c.state.replace('-', ' ')}${c.slice !== null ? ` · batch ${c.slice}` : ''} · ${c.why}`)),
        O.unplanned.map((u) => h('li', { class: 'err' }, `not in the plan: ${u.text}`)))) : null
    const plannedNote = ovOn && O.plannedRules && O.plannedRules.some((r) => !r.holds) ? h('div', { class: 'callout callout-danger banner' }, h('div', { class: 'callout-title' }, 'Once the plan is built, a rule breaks'),
      h('ul', null, O.plannedRules.filter((r) => !r.holds).map((r) => h('li', null, `${r.id}: "${r.says}": ${r.text}`)))) : null
    const ruleSel = st.flowRule ? m.rules.find((r) => r.id === st.flowRule) : null
    const ruleNote = ruleSel ? h('div', { class: `callout ${ruleSel.holds ? 'callout-note' : 'callout-danger'} banner` }, h('div', { class: 'callout-title' }, `${ruleSel.id}: ${ruleSel.says}`), h('p', null, ruleSel.holds ? 'Holds on the map: no path from a start breaks it. The runtime verifier still tries to break it in the app.' : `Broken on the map: ${ruleSel.text}. Replay it in the app: if it happens, it is a bug; if it does not, the map is wrong.`)) : null
    const legend = h('div', { class: 'fleg' }, (m.groups || []).map((g) => h('span', null, h('i', { class: `c-${g.color || 'slate'}` }), g.label)), h('span', null, '●→ where the user comes in · double border: they may stop there · dashed arrow: the app acts, not the user'))
    const sel = st.flowSel && m.states.some((s) => s.id === st.flowSel) ? passport(m, st.flowSel) : null
    const by = (d) => () => { st.flowZoom = nav.step(zoomOf(m.layout), d, ZMIN, ZMAX); rerender() }
    const cur = st.flowZoom === 'fit' ? 'fit' : st.flowZoom || 1
    const zoomSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Zoom' },
      h('button', { 'data-ctl': 'flows-fit', 'aria-pressed': String(cur === 'fit'), title: 'Fit the map to the page (0)', onclick: () => { st.flowZoom = 'fit'; rerender() } }, 'Fit'),
      h('button', { 'data-ctl': 'flows-out', title: 'Zoom out (−)', 'aria-label': 'Zoom out', onclick: by(-1) }, '−'),
      h('button', { 'data-ctl': 'flows-100', 'aria-pressed': String(cur === 1), title: 'Natural size', onclick: () => { st.flowZoom = 1; rerender() } }, cur === 'fit' ? `${Math.round(zoomOf(m.layout) * 100)}%` : `${Math.round(cur * 100)}%`),
      h('button', { 'data-ctl': 'flows-in', title: 'Zoom in (+)', 'aria-label': 'Zoom in', onclick: by(1) }, '+'))
    const draw = stage('flows', 'Map', drawing(m), zoomSeg, sel)
    const hidden = (m.hidden || []).length ? h('p', { class: 'note' }, `Left out of the drawing: ${m.hidden.join('; ')}`) : null
    const note = h('p', { class: 'note' }, `${m.file} · Click a state for its passport; choose a rule to draw the path that breaks it. Scroll to zoom, drag to pan.`)
    return h('section', null, head, m.summary ? h('p', { class: 'summary' }, m.summary) : null, ovBar, ovLegend, plannedNote, ovList, problems, rules, ruleNote, legend,
      sel && st.full !== 'flows' ? h('section', { class: 'split rev' }, h('div', null, draw), h('aside', { class: 'side' }, sel)) : draw, hidden, note)
  }
  return { view, has: (i) => i >= 0 && i < M.length }
}
