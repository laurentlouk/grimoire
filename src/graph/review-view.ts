// grimoire graph · the review tab of the before and after pages (render.mjs VIEWS). Runs in the
// browser only: render.mjs injects this function's source next to the page's helpers (plural) and
// calls it with the page's context. It reads the review change-review.mjs wrote (D.view.review), and
// opens on the change drawn (spec 2026-12-09 D1, D7), each drawing review-svg.mjs's own SVG in a
// shadow root, so its styles and the page's never meet:
//   before  The change drawn: screens (each designed screen beside today's, D5), flow, data, then the
//           architecture when it changes; the user flows rules as the plan would leave them; then,
//           folded, the plan batch by batch: each slice's tasks and what it changes, now beside planned
//   after   Built, and what drifted: the counts, the drift grouped by kind with what each kind means
//           and what to do, then planned against built drawn, each designed screen beside the
//           build's picture of its state (D9); then, folded, each batch with what was
//           built as planned, differently, or not
// Read-only: an acknowledgement is written by grimoire-live's pane, `change-review.mjs ack`, or the
// graph page served by `graph.mjs serve`.
// Built into tools/graph/lib/review-view.mjs. Everything the page runs stays inside reviewClient,
// since the page takes this one function's source; the types around it are erased.

// ── what the page hands it ──
// an element, as the page's h makes it: what this view reads of one
export interface El { innerHTML: string; attachShadow?: (init: { mode: 'open' }) => { innerHTML: string } }
type Kid = El | string | number | null | undefined | false | readonly Kid[]
type Attrs = Record<string, string | number | boolean | null | undefined | (() => void)>
type H = (tag: string, attrs: Attrs | null, ...kids: Kid[]) => El
type Slice = number | null
interface Item { id: string; part: string; op: string; target: string; why: string; guarantee?: string; slice: Slice; state: string; detail?: string[]; after?: Record<string, unknown> | null; ack?: string | null; by?: string | null }
interface Task { id: string; title?: string | null; slice?: Slice; repo?: string | null }
interface Drift { kind: string; text: string }
interface Drawing { kind: string; title: string; alt?: string; svg: string }
// one side of a designed screen: its picture inline, else why there is none
interface Side { label: string; src: string | null; why: string | null }
interface Screen { file: string; title: string; role: string; state: string | null; canvas: string | null; folder: string; designed: Side; beside: Side }
interface Review {
  id: string; title: string; at: string; base?: string | null; delta?: { shown: string; spec: string } | null
  tasks?: Task[]; items?: Item[]; drift?: Drift[]; counts?: Record<string, number>; unplanned?: unknown[]; explain?: Record<string, string>; drawings?: Drawing[]; screens?: Screen[]
}
interface Rule { id: string; holds: boolean; says: string; text: string }
interface FlowMap { title: string; rules?: Rule[]; overlay?: { plannedRules?: Rule[] | null; plannedWhy?: string | null } | null }
export interface ReviewCtx { D: { view?: { kind?: string; review?: Review | null }; flows?: FlowMap[] }; h: H; st: { tab: string }; render: () => void }

export function reviewClient(ctx: ReviewCtx): { view: () => El } {
  const { D, h, st, render } = ctx
  const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
  const V = D.view || {}
  const R = V.review || null
  const PART: Record<string, [string, string | null]> = { data: ['Data model', 'data'], architecture: ['Architecture', 'architecture'], flows: ['User flows', 'flows'], reach: ['Reach', null] } // the reach has no tab: its entries are code to read
  const UNKNOWN: [string, string] = ['state unknown', 'muted']
  const STATE: Record<string, [string, string]> = { 'planned-built': ['built as planned', 'ok'], pending: [V.kind === 'before' ? 'to build' : 'not built', V.kind === 'before' ? 'muted' : 'warn'], 'built-differently': ['built differently', 'warn'], unknown: UNKNOWN }
  const EXPLAIN: Record<string, string> = (R && R.explain) || {}
  const ackText = (i: Item): string => (i.ack === 'acked' ? `acknowledged by ${i.by}` : i.ack === 'stale' ? 'acknowledgement stale: edited since' : 'not acknowledged')
  const go = (tab: string): El => h('button', { class: 'linkbtn', 'data-ctl': `review-go-${tab}`, onclick: () => { st.tab = tab; render() } }, `explore it in ${PART[tab] ? PART[tab][0] : tab} →`)
  // the change drawn (D1's order): each drawing in a shadow root, under a one-line caption
  const DRAWN: Drawing[] = (R && R.drawings) || []
  const figure = (d: Drawing): El => {
    const box = h('div', { class: 'rvsvg', role: 'img', 'aria-label': d.alt || d.title })
    if (box.attachShadow) box.attachShadow({ mode: 'open' }).innerHTML = d.svg
    else box.innerHTML = d.svg
    return h('figure', { class: 'rvfig' }, box, h('figcaption', { class: 'muted' }, d.title))
  }
  const place = (name: string, key: string, xs: Drawing[], empty: string, tab: string | null): El => h('section', { class: 'rvplace', 'data-place': key }, h('h3', null, name, ' ', tab ? go(tab) : null), xs.length ? xs.map(figure) : h('p', { class: 'muted' }, empty))
  // a designed screen beside today's (before) or the build's (recap): two pictures, or a card saying why
  // one is missing; a designed side not drawn names its artboard in the design and on the canvas
  const SCREENS: Screen[] = (R && R.screens) || []
  const side = (s: Screen, x: Side, designed: boolean): El => h('figure', { class: 'rvside', 'data-side': x.label.toLowerCase() },
    x.src ? h('img', { src: x.src, alt: `${s.title}: ${x.label.toLowerCase()}` })
      : h('div', { class: 'rvmissing' }, h('b', null, designed ? 'Not drawn' : 'Missing'), h('p', null, x.why || 'no picture'),
        designed ? h('p', { class: 'muted mono' }, `${s.folder}/${s.file}${s.canvas ? ` · canvas ${s.canvas}` : ''}`) : null),
    h('figcaption', { class: 'muted' }, x.label))
  const screen = (s: Screen): El => h('div', { class: 'rvscreen', 'data-screen': s.file },
    h('h4', null, s.title, h('span', { class: 'muted' }, ` · ${s.role}${s.state ? ` · ${s.state}` : ''}`)),
    h('div', { class: 'rvpair' }, side(s, s.designed, true), side(s, s.beside, false)))
  const screensPlace = (): El => h('section', { class: 'rvplace', 'data-place': 'screens' }, h('h3', null, 'Screens'),
    SCREENS.length ? SCREENS.map(screen) : h('p', { class: 'muted' }, 'No designed screen yet: the screens this change touches show here once its design has them.'))
  const drawings = (screens: boolean): El => h('section', { class: 'rvdraw' },
    screens ? screensPlace() : null,
    place('Flow', 'flow', DRAWN.filter((d) => d.kind === 'flows'), (D.flows || []).length ? 'This change touches no user flow.' : 'This project keeps no user flows map.', 'flows'),
    place('Data', 'data', DRAWN.filter((d) => d.kind === 'tables'), 'This change touches no stored data.', 'data'),
    DRAWN.some((d) => d.kind === 'arch') ? place('Architecture', 'architecture', DRAWN.filter((d) => d.kind === 'arch'), '', 'architecture') : null)
  const sliceKey = (s: Slice | undefined): string => (s === null || s === undefined ? 'no batch' : `batch ${s}`)
  // what a change plans, in words: { type: 'TEXT', nullable: true } → type TEXT · nullable
  const fmt = (o: Record<string, unknown> | null | undefined): string => Object.entries(o || {}).map(([k, v]) => (v === true ? k : v === false ? `not ${k}` : `${k} ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)).join(' · ')
  const change = (i: Item): El => {
    const [word, tone] = STATE[i.state] || UNKNOWN
    return h('li', { class: 'rvchange' },
      h('div', null, h('span', { class: `pill rv-${tone}` }, word), ' ', h('b', null, i.op), ' ', h('code', null, i.target), h('span', { class: 'muted' }, ` · ${i.id} · ${ackText(i)}`)),
      (i.detail || []).length ? h('ul', { class: 'rvdetail' }, (i.detail || []).map((d) => h('li', { class: 'mono' }, d))) : i.after ? h('div', { class: 'rvdetail' }, 'planned: ', h('span', { class: 'mono' }, fmt(i.after))) : null,
      i.guarantee ? h('div', { class: 'muted' }, `guarantee: ${i.guarantee}`) : null,
      h('div', { class: 'muted' }, `why: ${i.why}`))
  }
  const parts = (items: Item[]): (El | null)[] => Object.keys(PART).map((p) => {
    const xs = items.filter((i) => i.part === p), part = PART[p]
    return xs.length && part ? h('div', { class: 'rvpart' }, h('h4', null, `${part[0]} (${xs.length}) `, part[1] ? go(part[1]) : null), h('ul', { class: 'rvlist' }, xs.map(change))) : null
  })
  const tiles = (xs: [number | string, string, (string | null)?][]): El => h('div', { class: 'cards' }, xs.map(([v, l, c]) => h('div', { class: `card${c ? ` rv-${c}` : ''}` }, h('b', null, String(v)), h('span', null, l))))
  // the user flows rules: as the maps stand, and (before) as the plan would leave them
  const flowRules = (): El | null => {
    const maps = (D.flows || []).filter((m) => (m.rules || []).length || (m.overlay && m.overlay.plannedRules))
    if (!maps.length) return null
    return h('section', null, h('h3', null, 'User flows rules'), maps.map((m) => {
      const after = m.overlay && m.overlay.plannedRules
      return h('div', { class: 'rvpart' }, h('h4', null, m.title, ' ', go('flows')),
        h('ul', { class: 'rvlist' }, (m.rules || []).map((r) => {
          const a = after ? after.find((x) => x.id === r.id) : null
          const broken = a && !a.holds ? a : null
          return h('li', null, h('span', { class: `pill rv-${r.holds && !broken ? 'ok' : 'warn'}` }, r.holds ? (broken ? 'the plan breaks it' : 'holds') : 'breaks now'), ' ', h('b', null, r.id), `: ${r.says}`,
            broken ? h('div', { class: 'muted' }, `once the plan is built: ${broken.text}`) : !r.holds ? h('div', { class: 'muted' }, r.text) : null)
        })),
        m.overlay && m.overlay.plannedWhy ? h('p', { class: 'note' }, `The map as the plan leaves it does not validate: ${m.overlay.plannedWhy}`) : null)
    }))
  }
  // the page of one review
  function page(R: Review): El {
    const groups = (): { slice: Slice; tasks: Task[]; items: Item[] }[] => {
      const m = new Map<string, { slice: Slice; tasks: Task[]; items: Item[] }>()
      const add = (s: Slice | undefined): { slice: Slice; tasks: Task[]; items: Item[] } => { const k = sliceKey(s); let g = m.get(k); if (!g) { g = { slice: s ?? null, tasks: [], items: [] }; m.set(k, g) } return g }
      for (const t of R.tasks || []) add(t.slice).tasks.push(t)
      for (const i of R.items || []) add(i.slice).items.push(i)
      return [...m.values()].sort((a, b) => Number(a.slice === null) - Number(b.slice === null) || (a.slice !== null && b.slice !== null ? (a.slice > b.slice ? 1 : a.slice < b.slice ? -1 : 0) : 0))
    }
    const head = (): El => h('div', { class: 'rvhead' },
      h('h2', null, R.title),
      h('p', { class: 'muted' }, `${R.at.slice(0, 16).replace('T', ' ')} UTC · against ${R.base || 'no base'}${R.delta ? ` · the delta ${R.delta.shown}, design ${R.delta.spec}` : ' · no delta: the design planned no change to the data model, the architecture or the user flows'}`))
    const howToAck = (): El => h('p', { class: 'note' }, 'To acknowledge a change: the grimoire-live pane (it opens by itself when a review is written), ', h('code', null, `change-review.mjs ack --id ${R.id} --change <id>`), ' (or --all), or the Data and Architecture tabs of the page served by ', h('code', null, 'graph.mjs serve'), '. This page is a snapshot: it reads nothing back.')
    function before(): El {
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
    function after(): El {
      const k = R.counts || {}, drift = R.drift || []
      const kinds = [...new Set(drift.map((d) => d.kind))]
      // a task did not land when the drift names it: never landed, needs attention, or blocked
      const NOT_LANDED: Record<string, string> = { 'task-not-done': 'not landed', 'needs-attention': 'needs attention', blocked: 'blocked' }
      const notLanded = (t: Task): string | null => { const d = drift.find((x) => NOT_LANDED[x.kind] && x.text.startsWith(`task ${t.id}:`)); return d ? NOT_LANDED[d.kind] || null : null }
      const landed = (R.tasks || []).filter((t) => !notLanded(t)).length
      const unplanned = (R.unplanned || []).length
      return h('section', { class: 'review' }, head(),
        h('p', null, 'What this run built against what it planned: the drift first, each kind with what it means and what to do, then planned against built drawn.'),
        tiles([[k['planned-built'] || 0, 'built as planned', 'ok'], [k['built-differently'] || 0, 'built differently', k['built-differently'] ? 'warn' : null], [k.pending || 0, 'not built', k.pending ? 'warn' : null], [unplanned, 'changed outside the plan', unplanned ? 'warn' : null], [`${Math.max(0, landed)}/${(R.tasks || []).length}`, 'tasks landed']]),
        h('section', null, h('h3', null, drift.length ? `What drifted (${drift.length})` : 'Nothing drifted'),
          drift.length ? kinds.map((kind) => h('div', { class: 'rvpart rvdrift' }, h('h4', null, kind.replace(/-/g, ' ')), EXPLAIN[kind] ? h('p', { class: 'muted' }, EXPLAIN[kind]) : null,
            h('ul', { class: 'rvlist' }, drift.filter((d) => d.kind === kind).map((d) => h('li', null, d.text))))) : h('p', null, 'Everything planned was built as planned, and nothing else changed.')),
        h('h3', null, 'Planned against built'),
        drawings(SCREENS.length > 0),
        flowRules(),
        h('details', { class: 'rvfold' }, h('summary', null, `Each batch, against the plan (${plural(groups().length, 'batch', 'batches')})`),
          groups().map((g) => h('section', { class: 'rvbatch' }, h('h4', null, g.slice === null ? 'Not in a batch' : `Batch ${g.slice}`),
            g.tasks.length ? h('ul', { class: 'rvtasks' }, g.tasks.map((t) => { const no = notLanded(t); return h('li', null, h('b', null, t.id), t.title ? `: ${t.title}` : '', no ? h('span', { class: 'pill rv-warn' }, no) : h('span', { class: 'pill rv-ok' }, 'landed')) })) : null,
            g.items.length ? parts(g.items) : null))),
        howToAck())
    }
    return V.kind === 'after' ? after() : before()
  }
  function view(): El {
    if (!R) return h('section', null, h('p', { class: 'muted' }, 'No review on this page.'))
    return page(R)
  }
  return { view }
}
