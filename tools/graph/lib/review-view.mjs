// grimoire graph · the review tab of the before and after pages (render.mjs VIEWS). Runs in the
// browser only: render.mjs injects this function's source next to the page's helpers (plural) and
// calls it with the page's context. It reads the review change-review.mjs wrote (D.view.review), and
// opens on the change drawn (spec 2026-12-09 D1, D7), each drawing review-svg.mjs's own SVG in a
// shadow root, so its styles and the page's never meet:
//   before  The change drawn: screens (a place for the designed screens), flow, data, then the
//           architecture when it changes; the user flows rules as the plan would leave them; then,
//           folded, the plan batch by batch: each slice's tasks and what it changes, now beside planned
//   after   Built, and what drifted: the counts, the drift grouped by kind with what each kind means
//           and what to do, then planned against built drawn; then, folded, each batch with what was
//           built as planned, differently, or not
// Read-only: an acknowledgement is written by grimoire-live's pane, `change-review.mjs ack`, or the
// graph page served by `graph.mjs serve`.
export function reviewClient(ctx) {
  const { D, h, st, render } = ctx
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const V = D.view || {}
  const R = V.review || null
  const PART = { data: ['Data model', 'data'], architecture: ['Architecture', 'architecture'], flows: ['User flows', 'flows'], reach: ['Reach', null] } // the reach has no tab: its entries are code to read
  const STATE = { 'planned-built': ['built as planned', 'ok'], pending: [V.kind === 'before' ? 'to build' : 'not built', V.kind === 'before' ? 'muted' : 'warn'], 'built-differently': ['built differently', 'warn'], unknown: ['state unknown', 'muted'] }
  const EXPLAIN = (R && R.explain) || {}
  const ackText = (i) => (i.ack === 'acked' ? `acknowledged by ${i.by}` : i.ack === 'stale' ? 'acknowledgement stale: edited since' : 'not acknowledged')
  const go = (tab) => h('button', { class: 'linkbtn', 'data-ctl': `review-go-${tab}`, onclick: () => { st.tab = tab; render() } }, `explore it in ${PART[tab] ? PART[tab][0] : tab} →`)
  // the change drawn (D1's order): each drawing in a shadow root, under a one-line caption
  const DRAWN = (R && R.drawings) || []
  const figure = (d) => {
    const box = h('div', { class: 'rvsvg', role: 'img', 'aria-label': d.alt || d.title })
    if (box.attachShadow) box.attachShadow({ mode: 'open' }).innerHTML = d.svg
    else box.innerHTML = d.svg
    return h('figure', { class: 'rvfig' }, box, h('figcaption', { class: 'muted' }, d.title))
  }
  const place = (name, key, xs, empty, tab) => h('section', { class: 'rvplace', 'data-place': key }, h('h3', null, name, ' ', tab ? go(tab) : null), xs.length ? xs.map(figure) : h('p', { class: 'muted' }, empty))
  const drawings = (screens) => h('section', { class: 'rvdraw' },
    screens ? place('Screens', 'screens', [], 'No designed screen yet: the screens this change touches show here once its design has them.', null) : null,
    place('Flow', 'flow', DRAWN.filter((d) => d.kind === 'flows'), (D.flows || []).length ? 'This change touches no user flow.' : 'This project keeps no user flows map.', 'flows'),
    place('Data', 'data', DRAWN.filter((d) => d.kind === 'tables'), 'This change touches no stored data.', 'data'),
    DRAWN.some((d) => d.kind === 'arch') ? place('Architecture', 'architecture', DRAWN.filter((d) => d.kind === 'arch'), '', 'architecture') : null)
  const sliceKey = (s) => (s === null || s === undefined ? 'no batch' : `batch ${s}`)
  const groups = () => {
    const m = new Map()
    const add = (s) => { const k = sliceKey(s); if (!m.has(k)) m.set(k, { slice: s, tasks: [], items: [] }); return m.get(k) }
    for (const t of R.tasks || []) add(t.slice).tasks.push(t)
    for (const i of R.items || []) add(i.slice).items.push(i)
    return [...m.values()].sort((a, b) => (a.slice === null) - (b.slice === null) || (a.slice > b.slice ? 1 : a.slice < b.slice ? -1 : 0))
  }
  // what a change plans, in words: { type: 'TEXT', nullable: true } → type TEXT · nullable
  const fmt = (o) => Object.entries(o || {}).map(([k, v]) => (v === true ? k : v === false ? `not ${k}` : `${k} ${typeof v === 'object' ? JSON.stringify(v) : v}`)).join(' · ')
  const change = (i) => h('li', { class: 'rvchange' },
    h('div', null, h('span', { class: `pill rv-${(STATE[i.state] || STATE.unknown)[1]}` }, (STATE[i.state] || STATE.unknown)[0]), ' ', h('b', null, i.op), ' ', h('code', null, i.target), h('span', { class: 'muted' }, ` · ${i.id} · ${ackText(i)}`)),
    (i.detail || []).length ? h('ul', { class: 'rvdetail' }, i.detail.map((d) => h('li', { class: 'mono' }, d))) : i.after ? h('div', { class: 'rvdetail' }, 'planned: ', h('span', { class: 'mono' }, fmt(i.after))) : null,
    h('div', { class: 'muted' }, `why: ${i.why}`))
  const parts = (items) => Object.keys(PART).map((p) => {
    const xs = items.filter((i) => i.part === p)
    return xs.length ? h('div', { class: 'rvpart' }, h('h4', null, `${PART[p][0]} (${xs.length}) `, PART[p][1] ? go(PART[p][1]) : null), h('ul', { class: 'rvlist' }, xs.map(change))) : null
  })
  const head = () => h('div', { class: 'rvhead' },
    h('h2', null, R.title),
    h('p', { class: 'muted' }, `${R.at.slice(0, 16).replace('T', ' ')} UTC · against ${R.base || 'no base'}${R.delta ? ` · the delta ${R.delta.shown}, design ${R.delta.spec}` : ' · no delta: the design planned no change to the data model, the architecture or the user flows'}`))
  const tiles = (xs) => h('div', { class: 'cards' }, xs.map(([v, l, c]) => h('div', { class: `card${c ? ` rv-${c}` : ''}` }, h('b', null, String(v)), h('span', null, l))))
  // the user flows rules: as the maps stand, and (before) as the plan would leave them
  const flowRules = () => {
    const maps = (D.flows || []).filter((m) => (m.rules || []).length || (m.overlay && m.overlay.plannedRules))
    if (!maps.length) return null
    return h('section', null, h('h3', null, 'User flows rules'), maps.map((m) => {
      const after = m.overlay && m.overlay.plannedRules
      return h('div', { class: 'rvpart' }, h('h4', null, m.title, ' ', go('flows')),
        h('ul', { class: 'rvlist' }, (m.rules || []).map((r) => {
          const a = after ? after.find((x) => x.id === r.id) : null
          const breaks = a && !a.holds
          return h('li', null, h('span', { class: `pill rv-${r.holds && !breaks ? 'ok' : 'warn'}` }, r.holds ? (breaks ? 'the plan breaks it' : 'holds') : 'breaks now'), ' ', h('b', null, r.id), `: ${r.says}`,
            breaks ? h('div', { class: 'muted' }, `once the plan is built: ${a.text}`) : !r.holds ? h('div', { class: 'muted' }, r.text) : null)
        })),
        m.overlay && m.overlay.plannedWhy ? h('p', { class: 'note' }, `The map as the plan leaves it does not validate: ${m.overlay.plannedWhy}`) : null)
    }))
  }
  function before() {
    const k = R.counts || {}
    return h('section', { class: 'review' }, head(),
      drawings(true),
      flowRules(),
      h('details', { class: 'rvfold' }, h('summary', null, `The plan, batch by batch (${plural(groups().length, 'batch', 'batches')}, ${plural(k.changes || 0, 'planned change')}, ${k.unacked || 0} to acknowledge)`),
        h('p', null, 'Each batch\'s tasks, and what it changes in the data model, the architecture and the user flows, with what is there now beside what is planned.'),
        tiles([[k.changes || 0, 'planned changes'], [(R.tasks || []).length, 'tasks'], [groups().length, 'batches'], [k.unacked || 0, 'to acknowledge', k.unacked ? 'warn' : 'ok']]),
        groups().map((g) => h('section', { class: 'rvbatch' }, h('h3', null, g.slice === null ? 'Not in a batch' : `Batch ${g.slice}`),
          g.tasks.length ? h('ul', { class: 'rvtasks' }, g.tasks.map((t) => h('li', null, h('b', null, t.id), t.repo ? h('span', { class: 'muted' }, ` (${t.repo})`) : null, t.title ? `: ${t.title}` : ''))) : h('p', { class: 'muted' }, 'No task named for this batch.'),
          g.items.length ? parts(g.items) : h('p', { class: 'muted' }, 'It changes nothing the design\'s delta tracks.')))),
      howToAck())
  }
  function after() {
    const k = R.counts || {}, drift = R.drift || []
    const kinds = [...new Set(drift.map((d) => d.kind))]
    // a task did not land when the drift names it: never landed, needs attention, or blocked
    const NOT_LANDED = { 'task-not-done': 'not landed', 'needs-attention': 'needs attention', blocked: 'blocked' }
    const notLanded = (t) => { const d = drift.find((x) => NOT_LANDED[x.kind] && x.text.startsWith(`task ${t.id}:`)); return d ? NOT_LANDED[d.kind] : null }
    const landed = (R.tasks || []).filter((t) => !notLanded(t)).length
    return h('section', { class: 'review' }, head(),
      h('p', null, 'What this run built against what it planned: the drift first, each kind with what it means and what to do, then planned against built drawn.'),
      tiles([[k['planned-built'] || 0, 'built as planned', 'ok'], [k['built-differently'] || 0, 'built differently', k['built-differently'] ? 'warn' : null], [k.pending || 0, 'not built', k.pending ? 'warn' : null], [(R.unplanned || []).length, 'changed outside the plan', (R.unplanned || []).length ? 'warn' : null], [`${Math.max(0, landed)}/${(R.tasks || []).length}`, 'tasks landed']]),
      h('section', null, h('h3', null, drift.length ? `What drifted (${drift.length})` : 'Nothing drifted'),
        drift.length ? kinds.map((kind) => h('div', { class: 'rvpart rvdrift' }, h('h4', null, kind.replace(/-/g, ' ')), EXPLAIN[kind] ? h('p', { class: 'muted' }, EXPLAIN[kind]) : null,
          h('ul', { class: 'rvlist' }, drift.filter((d) => d.kind === kind).map((d) => h('li', null, d.text))))) : h('p', null, 'Everything planned was built as planned, and nothing else changed.')),
      h('h3', null, 'Planned against built'),
      drawings(false),
      flowRules(),
      h('details', { class: 'rvfold' }, h('summary', null, `Each batch, against the plan (${plural(groups().length, 'batch', 'batches')})`),
        groups().map((g) => h('section', { class: 'rvbatch' }, h('h4', null, g.slice === null ? 'Not in a batch' : `Batch ${g.slice}`),
          g.tasks.length ? h('ul', { class: 'rvtasks' }, g.tasks.map((t) => h('li', null, h('b', null, t.id), t.title ? `: ${t.title}` : '', notLanded(t) ? h('span', { class: 'pill rv-warn' }, notLanded(t)) : h('span', { class: 'pill rv-ok' }, 'landed')))) : null,
          g.items.length ? parts(g.items) : null))),
      howToAck())
  }
  const howToAck = () => h('p', { class: 'note' }, 'To acknowledge a change: the grimoire-live pane (it opens by itself when a review is written), ', h('code', null, `change-review.mjs ack --id ${R.id} --change <id>`), ' (or --all), or the Data and Architecture tabs of the page served by ', h('code', null, 'graph.mjs serve'), '. This page is a snapshot: it reads nothing back.')
  function view() {
    if (!R) return h('section', null, h('p', { class: 'muted' }, 'No review on this page.'))
    return V.kind === 'after' ? after() : before()
  }
  return { view }
}
