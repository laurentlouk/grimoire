// grimoire graph · the page's Data tab. Runs in the browser only: render.mjs injects this function's
// source next to the page's helpers (esc, plural, erdBox, layoutErd) and calls it with the page's
// context. The stores arrive reconciled and laid out (render.mjs dataData, data/layout.mjs): this
// draws an ERD per SQL store (tables with their columns, keys, indexes and conflicts, a line per
// foreign key), searches table and column names, focuses a table (it and its foreign key neighbours
// lit, its passport beside: every column with the files that declare it), and lists what was found
// but not read. A store of more than 60 tables starts as names only: a focus or a search draws the
// tables it concerns with their columns, laid out by the same function render.mjs used. A relation
// the schema declares and its client enforces (`cl`: no foreign key in the database) has a line of its
// own (dash-dot-dot) and a legend entry, its column no FK mark, its own section in the passport.
//
// A key-value store (render.mjs packs it with `cards`) is drawn as a key card per table instead: its
// partition and sort keys with their attribute types, its TTL (on, off, not said), each GSI and LSI
// with its keys and projection, its attributes, billing and stream, the declarations that state it
// (a template's logical id beside its file), its conflicts with every side, and, under an overlay,
// the same marks as the ERD's (as classes on the card and its rows), before → after, and the delta
// changes it carries. A card bound to item types (data/binding.mjs) draws the item as a tree by dotted
// path (each field as each bound type stores it, the keys marked), each binding with its confidence,
// evidence and rivals (dashed below convention), and the logical table it is one declaration of with
// the conflicts across its declarations; above the cards, the item types per repository, the unbound
// badged. With access patterns (data/access.mjs, inferred: `acc`), each index shows the functions that
// query it or a lead pill, a list marks the functions reading and writing the table, and a write the
// bound item does not state joins the card's conflicts. Search narrows the cards (a function's name
// too). Everything goes through h(): text, never markup.
//
// A key-value cache's key space (render.mjs packs it `ks`, data/redis.mjs) is drawn as a key-space
// card: its header the instance the infra declares (engine, version, modules, eviction policy,
// persistence, keyspace notifications, databases, the eviction lead) or "inferred: no instance wired";
// its body the key templates as a prefix tree (each with its type badge, its fields, its lifetime or
// the no-expiry lead, the indexes covering it, a type conflict with both sides, its readers and
// writers), then the search indexes (schema, PREFIX coverage, queries or the lead), the channels (their
// publishers and subscribers) and the streams (their consumer groups). Search narrows the templates by
// name, field or function.
//
// The change overlay (render.mjs dataData packs it against the base, in Node): a toggle "Changes vs
// <base>", off by default and absent when no base resolved (the tab says why). On, a store that
// changed is drawn from its overlay tables and layout: added elements green, removed ones struck in
// red (a removed table as a ghost box among its foreign key neighbours), modified ones amber with
// before → after on their row and in the passport, possible renames linked (tables by a dashed line,
// columns and indexes by a bracket beside their rows), never decided. Base sources are cited as text.
//
// The delta overlay (render.mjs packDelta, in Node): a toggle "Delta", and a picker when several
// deltas sit beside the specs. On, the store is drawn from the delta's overlay tables and layout:
// a proposed table as a dashed ghost box among the others, a proposed column, key or index as a
// dashed row, a proposed removal struck in amber dashes, a proposed change with what it proposes;
// what is planned and built solid green, what is built differently amber with planned → built,
// what the branch changed and no change covers in its own colour, "not in the plan"; a stale
// acknowledgement badged. Each change lists its why, slice and acknowledgement (who, when) in the
// store's list and in its table's passport. Served (graph.mjs serve), each change can be
// acknowledged, or acknowledged no more, and so can every change of a store not acknowledged yet:
// the server writes the file (serve.mjs, PUT /api/delta); a static page stays read-only.
//
// The refine files (render.mjs packRefine, data/check.mjs), re-checked on every render, each fact
// labelled refined, never extracted: drift as a badge and a list (never drawn as fact), the gaps (the
// datastores client imports reach with nothing covering them), lineage across stores drawn as lines
// from one store's entity to another's with the field pairs they carry, the stores described by
// citation as cards (entities, fields, each at its path:line), and the relations, index purposes,
// bindings and equivalences listed. A refined relation within a store is a dashed line on its ERD; an
// index's purpose sits under its row; a key card says when its logical table is refined, and when no
// code uses its name.
//
// One diagram for every store kind (spec 2026-11-09 and its 2026-11-20 amendment): a key-value store
// opens as a diagram of its tables (Diagram / Cards switch; a compact box: its keys marked PK, SK, TTL,
// its GSIs and LSIs, the attributes a line attaches to or named like an id, "+ N more fields"; the
// Fields switch draws them all), its key card as the passport beside it, and a key space has a Diagram
// mode beside its tree (a key template is a box: its placeholders marked KEY, its fields, its lifetime;
// a search index is a box, a thin line to each template its PREFIX covers). Every diagram, the SQL ERDs
// included, draws one line vocabulary: a foreign key solid, a refined relation dashed, a name lead
// dotted (data/links.mjs: never a foreign key, no FK mark), an inferred join long-dashed, an extracted
// coverage thin; and a stub at its right edge for each entity of another store a link reaches (a lead,
// a refined relation, a lineage claim), clicking it opens that store on that entity. An overlay on a
// key-value store draws its cards, as before, with a note: the diagram does not draw overlays yet.
//
// A store deduced from the queries in code (render.mjs packStore `inf`, data/queries.mjs) is drawn as an
// ERD under a banner saying so ("deduced from the queries in code, not declared", its clients, why it
// is attached to no declared store): dashed table frames, each column "seen in code" (or the type the
// code casts it to), its nullability a dashed diamond (unknown), each relation a dashed line "inferred
// from a join, never a foreign key", a unique key from ON CONFLICT; its passport lists every column with
// the statements that name it, the joins, the lookup columns (a lead, never an index), and the functions
// reading and writing it. A declared store the queries attach to lists the tables only the code names,
// a column only the code names joins its table's conflicts as `[inferred]`, and its passport lists the
// functions reading and writing it.
export function dataClient(ctx) {
  const { D, h, st, render, activate, stage, nav } = ctx
  const DD = D.data || { stores: [], unread: [], failed: [] }
  const S = DD.stores || []
  const CH = DD.changes || { base: null, why: null }
  const REF = CH.base ? CH.base.ref : ''
  const DL = DD.deltas || [], SERVE = D.serve || null
  // a page reloaded after a refused acknowledgement opens as it was: the overlay, the delta, the store
  try {
    const kept = JSON.parse(sessionStorage.getItem('grimoire-delta') || 'null')
    sessionStorage.removeItem('grimoire-delta')
    if (kept) {
      const i = DL.findIndex((d) => d.shown === kept.delta)
      st.deltaSel = i >= 0 ? i : DL[kept.deltaSel] ? kept.deltaSel : null
      st.dataDelta = !!kept.dataDelta && st.deltaSel !== null
      if (Number.isInteger(kept.store) && S[kept.store]) st.data = kept.store
    }
  } catch {}
  if (st.deltaSel === null || st.deltaSel === undefined || !DL[st.deltaSel]) st.deltaSel = DL[DD.delta] ? DD.delta : 0
  function reload() {
    try { sessionStorage.setItem('grimoire-delta', JSON.stringify({ dataDelta: !!st.dataDelta, deltaSel: st.deltaSel, delta: DL[st.deltaSel] ? DL[st.deltaSel].shown : null, store: st.data })) } catch {}
    location.reload()
  }
  const delta = () => (st.dataDelta && DL[st.deltaSel] && !DL[st.deltaSel].errors.length ? DL[st.deltaSel] : null)
  // what a delta mark says: its legend word, and the class of a change's state
  const DSAY = { prop: 'proposed', rm: 'proposed removal', pend: 'proposed change', built: 'planned and built', diff: 'built differently', unpl: 'not in the plan' }
  const STATE = { 'planned-built': ['built', 'planned and built'], pending: ['pending', 'pending'], 'built-differently': ['diff', 'built differently'] }
  const SUB_MAX = 40 // tables a search draws with their columns, in a store that starts collapsed
  const ZMIN = 0.2, ZMAX = 3
  const memo = new Map(), overlays = new Map()
  // what a refine file states, labelled so wherever it is drawn
  const REFINED = (title = 'refined: an agent read the code and wrote it in a refine file beside the diagrams; re-checked on every render, never extracted') => h('span', { class: 'pill refined', title }, 'refined')
  // a relation the schema declares and its client enforces (render.mjs `cl`): no foreign key in the database
  const CLIENT_PILL = () => h('span', { class: 'pill client', title: 'declared by the schema, enforced by the client: no foreign key in the database' }, 'enforced by the client')
  const purpose = (x) => (x.pur && x.pur.length ? x.pur.map(([p, at]) => h('div', { class: 'srcline kpur', title: at || null }, REFINED(), ' ', p)) : null)
  const lower = (s) => String(s).toLowerCase()
  const CLS = { added: 'add', removed: 'del', modified: 'mod' }
  const SINCE = { added: `added since ${REF}`, removed: `removed since ${REF}`, modified: `modified since ${REF}` }
  // the store as drawn: its overlay tables and layout while an overlay is on
  const shownStore = (n) => {
    const s = S[n], d = delta(), o = d && d.stores[n]
    if (o) {
      const k = `d${st.deltaSel}:${n}`
      if (!overlays.has(k)) overlays.set(k, { ...s, tables: o.tables.map((t) => (typeof t === 'number' ? s.tables[t] : t)), layout: o.layout, dv: true, dl: o, delta: d })
      return overlays.get(k)
    }
    if (!st.dataChanges || !s.ch) return s
    if (!overlays.has(`c${n}`)) overlays.set(`c${n}`, { ...s, tables: s.ch.tables.map((t) => (typeof t === 'number' ? s.tables[t] : t)), layout: s.ch.layout, ov: true })
    return overlays.get(`c${n}`)
  }
  // a delta mark's class, its stale acknowledgement, and what it says on hover
  const stale = (s, x) => !!(s.dv && x.dl && x.dl.c.some((k) => s.delta.changes[k].ack === 'stale'))
  const dcls = (s, x) => (s.dv && x.dl ? ` d-${x.dl.s}${x.dl.gone ? ' gone' : ''}${stale(s, x) ? ' stale' : ''}` : '')
  const struckD = (s, x) => !!(s.dv && x.dl && (x.dl.s === 'rm' || x.dl.gone))
  const dTip = (s, x) => (s.dv && x.dl ? `\n${x.dl.gone && x.dl.s === 'built' ? 'removed as planned' : x.dl.gone ? 'removed, not in the plan' : DSAY[x.dl.s]}${x.dl.c.map((k) => { const c = s.delta.changes[k]; return `\n${c.text}\nwhy: ${c.why}${c.slice !== null ? ` · slice ${c.slice}` : ''}${c.ack === 'stale' ? '\nacknowledgement stale: edited since' : c.ack ? `\nacknowledged by ${c.by}` : ''}` }).join('')}${x.dl.gone && x.bsrc && x.bsrc.length ? `\nat the base: ${x.bsrc.map((p) => bsrcText(s, p)).join(' · ')}` : ''}` : '')

  // ── sources: a link to the file in the Files tab when it is indexed, else path:line as text ──
  const srcText = (s, p) => { const [shown] = s.paths[p[0]]; return p[1] ? `${shown}:${p[1]}` : shown }
  const srcEl = (s, p) => {
    const [, file, kind] = s.paths[p[0]], t = srcText(s, p)
    const el = file >= 0 ? h('a', { class: 'jump mono', href: `#file-${file}`, title: kind ? `${kind}: open the file` : 'open the file' }, t) : h('code', { title: kind || null }, t)
    return p[2] ? h('span', null, el, h('span', { class: 'muted' }, ` ${p[2]}`)) : el // how that declaration names it (a template's logical id)
  }
  const srcs = (s, list) => (list.length ? h('span', { class: 'srcs' }, list.flatMap((p, k) => (k ? [' · ', srcEl(s, p)] : [srcEl(s, p)]))) : h('span', { class: 'muted' }, 'no source'))
  // the base's sources: its lines, not the working tree's, so text, never a link to the file
  const bsrcText = (s, p) => `${(s.dv ? s.dl : s.ch).bpaths[p[0]]}${p[1] ? `:${p[1]}` : ''}`
  const bsrcs = (s, list) => h('span', { class: 'srcs' }, (list || []).flatMap((p, k) => [k ? ' · ' : null, h('code', { title: `at the base: ${CH.base ? CH.base.text : ''}` }, bsrcText(s, p))]))
  const val = (attr, v) => (attr === 'nullable' ? (v ? 'nullable' : 'not null') : attr === 'unique' ? (v ? 'unique' : 'not unique') : attr === 'partial' ? (v ? 'partial' : 'whole') : v === null || v === undefined || v === '' ? 'none' : String(v))
  const cfTip = (s, c) => `${c.attr}: ${c.values.map((v) => `${val(c.attr, v.value)} — ${v.src.map((p) => `${srcText(s, p)}${s.paths[p[0]][2] ? ` [${s.paths[p[0]][2]}]` : ''}`).join(' · ')}`).join(' | ')}`

  // ── what a store draws: its tables, a focus with its neighbours, or a search's matches ──
  const neighbours = (s, ti) => {
    const out = new Set()
    if (ti < 0) return out
    const t = s.tables[ti]
    s.tables.forEach((o, i) => { if (i !== ti && (t.rels.some((r) => r.to === o.name) || o.rels.some((r) => r.to === t.name))) out.add(i) })
    return out
  }
  const layoutOf = (s, n, list, collapsed) => {
    const key = `${n}|${s.mt || ''}|${s.ov ? 1 : s.dv ? `d${st.deltaSel}` : 0}|${collapsed ? 1 : 0}|${list.join(',')}`
    if (!memo.has(key)) { if (memo.size > 60) memo.clear(); memo.set(key, layoutErd(list.map((i) => s.tables[i]), { collapsed })) }
    return memo.get(key)
  }
  function scene(s, n) {
    const all = s.tables.map((_, i) => i)
    const q = lower(st.q.trim())
    const sel = st.dataSel === null ? -1 : s.tables.findIndex((t) => t.name === st.dataSel)
    const near = neighbours(s, sel)
    const colHit = (f) => !!q && lower(f.name).includes(q)
    const match = q ? all.filter((i) => lower(s.tables[i].name).includes(q) || s.tables[i].fields.some(colHit)) : []
    if (!s.collapsed) return { mode: 'all', list: all, L: s.layout, names: false, q, sel, near, match, colHit }
    if (sel >= 0) { const list = [sel, ...near].sort((a, b) => a - b); return { mode: 'focus', list, L: layoutOf(s, n, list, false), names: false, q, sel, near, match, colHit } }
    if (q) { const list = match.slice(0, SUB_MAX); return { mode: 'search', list, L: layoutOf(s, n, list, false), names: false, q, sel, near, match, colHit } }
    if (st.dataAll) return { mode: 'columns', list: all, L: layoutOf(s, n, all, false), names: false, q, sel, near, match, colHit }
    return { mode: 'names', list: all, L: s.layout, names: true, q, sel, near, match, colHit }
  }

  // natural size by default; Fit shows it all (at full size, the window less the passport beside it)
  const zoomOf = (L) => {
    if (st.dataZoom !== 'fit' && st.dataZoom) return st.dataZoom // unset: fit the width, never above 100%
    if (st.full === 'data') {
      const vw = window.innerWidth || 1400, w = vw - 48 - (st.dataSel !== null ? Math.min(420, vw * 0.38) + 12 : 0), hgt = (window.innerHeight || 900) - 48
      return Math.min(2, Math.max(ZMIN, Math.min(w / (L.W + 8), hgt / (L.H + 8))))
    }
    return Math.min(1, Math.max(ZMIN, ((document.getElementById('data-box') || {}).clientWidth || 1100) / (L.W + 8)))
  }
  function rerender(keep = true) {
    const b = document.getElementById('data-box')
    st.dataScroll = keep && b ? [b.scrollLeft, b.scrollTop] : null
    render()
  }

  // ── links to other stores: a stub per entity a link reaches, at the drawing's right edge (D5) ──
  const LEAD = 'a lead from the name, never checked: read the code before relying on it'
  // a relation the schema declares and its client enforces (`cl`): never drawn like a foreign key
  const CLIENT = 'declared by the schema, enforced by the client: no foreign key in the database'
  const MKSAY = { SK: 'sort key', TTL: 'time to live', KEY: 'a part of the key code fills in (a placeholder)', K: 'a key part' }
  const STUB_MAX = 12, SW = 214, SH = 38, SG = 12, STUB_TOP = 76
  const STUB_SAY = { lead: 'lead', refined: 'refined', lineage: 'mirrors · refined', fold: 'more links' }
  function stubsOf(s, sc) {
    const L0 = sc.L, list = ((s.links && s.links.st) || [])
    const at = new Map(sc.list.map((ti, j) => [s.tables[ti].name, j]))
    let links = list.filter((x) => at.has(x.from))
    if (!links.length) return { L: L0, parts: [], lines: [], ports: [], boxes: [] }
    // one box per other entity; past STUB_MAX boxes, the first STUB_MAX - (stores folded) drawn and
    // the rest folded into one box per other store, "+k" counting its entities, listed on hover
    const key = (x) => `${x.store}\u0000${x.entity}`
    const ents = [...new Set(links.map(key))]
    let kept = ents, folded = []
    if (ents.length > STUB_MAX) {
      for (let n = STUB_MAX - 1; n >= 0; n--) {
        const rest = ents.slice(n), stores = new Set(rest.map((k) => k.split('\u0000')[0]))
        if (n + stores.size <= STUB_MAX) { kept = ents.slice(0, n); folded = rest; break }
      }
    }
    const foldOf = new Map() // store → the links to its folded entities
    for (const x of links) if (folded.includes(key(x))) { if (!foldOf.has(x.store)) foldOf.set(x.store, []); foldOf.get(x.store).push(x) }
    // each stub at the height of the rows that reach it (the mean of their y), in that order, so the
    // lines cross as little as they can; the first below the drawing's zoom controls
    const srcY = (x) => { const j = at.get(x.from), A = L0.boxes[j], g = erdBox(s.tables[sc.list[j]], sc.names), fi = s.tables[sc.list[j]].fields.findIndex((f) => f.name === x.column); return A.y + (fi >= 0 && g.fieldY[fi] !== undefined ? g.fieldY[fi] : 15) }
    const meanY = (xs) => xs.reduce((a, x) => a + srcY(x), 0) / xs.length
    const boxes = [
      ...kept.map((k) => { const xs = links.filter((y) => key(y) === k), x = xs[0]; return { store: x.store, n: x.n, entity: x.entity, label: x.entity, many: null, kinds: [...new Set(xs.map((y) => y.kind))], my: meanY(xs) } }).sort((a, b) => a.my - b.my),
      ...[...foldOf].map(([store, many]) => ({ store, n: many[0].n, entity: null, label: `+${new Set(many.map((y) => y.entity)).size} more (hover)`, many, kinds: [...new Set(many.map((y) => y.kind))], my: Infinity })),
    ].map((b, i) => ({ x: L0.W + 20, y: STUB_TOP + i * (SH + SG), w: SW, h: SH, ...b }))
    const boxOf = (x) => (folded.includes(key(x)) ? boxes.findIndex((b) => b.many && b.store === x.store) : boxes.findIndex((b) => !b.many && b.store === x.store && b.entity === x.entity))
    const W = L0.W + 20 + SW + 24, H = Math.max(L0.H, STUB_TOP + boxes.length * (SH + SG) + 24)
    const parts = [], lines = [], ports = []
    const r1 = (v) => Math.round(v * 10) / 10
    for (const x of links) {
      const j = at.get(x.from), ti = sc.list[j], A = L0.boxes[j], g = erdBox(s.tables[ti], sc.names), b = boxes[boxOf(x)]
      const fi = s.tables[ti].fields.findIndex((f) => f.name === x.column)
      const y1 = A.y + (fi >= 0 && g.fieldY[fi] !== undefined ? g.fieldY[fi] : 15), x1 = A.x + A.w, x2 = b.x, y2 = b.y + SH / 2, c = Math.max(40, (x2 - x1) / 2)
      const selName = sc.sel >= 0 ? s.tables[sc.sel].name : null
      const cls = `${x.kind === 'lead' ? ' ld' : x.kind === 'lineage' ? ' rf lin' : ' rf'}${selName === null ? '' : x.from === selName ? ' on' : ' dim'}`
      const tip = `${x.kind === 'lead' ? `lead: "${x.dir === 'out' ? x.column : x.toColumn}" names ${x.stem}, ${LEAD}` : x.kind === 'lineage' ? `mirrors · refined${x.why ? `: ${x.why}` : ''}` : `refined${x.why ? `: ${x.why}` : ''}`}\n${x.dir === 'out' ? `${x.from} (${x.column || '?'}) → ${x.store}/${x.entity} (${x.toColumn || '?'})` : `${x.store}/${x.entity} (${x.toColumn || '?'}) → ${x.from} (${x.column || '?'})`}`
      const [m1, m2] = x.kind === 'lineage' ? [null, null] : x.dir === 'out' ? ['erd-many', 'erd-one'] : ['erd-one', 'erd-many']
      const d = `M${x1},${r1(y1)} C${r1(x1 + c)},${r1(y1)} ${r1(x2 - c)},${r1(y2)} ${x2},${r1(y2)}`
      ports.push(`<circle class="port${cls}" cx="${x1}" cy="${r1(y1)}" r="3"/>`)
      lines.push(`<path class="fk xs${cls}" d="M${x1},${r1(y1)} C${r1(x1 + c)},${r1(y1)} ${r1(x2 - c)},${r1(y2)} ${x2},${r1(y2)}"${m1 ? ` marker-start="url(#${m1})" marker-end="url(#${m2})"` : ''}><title>${esc(tip)}</title></path>`)
    }
    const selName = sc.sel >= 0 ? s.tables[sc.sel].name : null
    boxes.forEach((b, k) => {
      const lit = selName === null || (b.many || links.filter((y) => key(y) === `${b.store}\u0000${b.entity}`)).some((y) => y.from === selName)
      const tip = b.many ? `${b.label}:\n${b.many.map((x) => `${x.from} ${x.dir === 'out' ? '→' : '←'} ${x.entity} (${STUB_SAY[x.kind]})`).join('\n')}` : `${b.store}/${b.entity}: ${b.kinds.map((k) => STUB_SAY[k]).join(', ')}${b.n >= 0 ? '\nclick to open that store on it' : '\nthat store is not drawn'}`
      parts.push(`<g class="stub${b.kinds.includes('lead') && b.kinds.length === 1 ? ' ld' : ''}${b.n < 0 ? ' off' : ''}${lit ? '' : ' dim'}" data-stub="${k}" tabindex="0" role="button" aria-label="${esc(`${b.store}: ${b.label}`)}"><title>${esc(tip)}</title><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="8"/><text class="sst" x="${b.x + 10}" y="${b.y + 14}">${esc(b.store.length > 34 ? `${b.store.slice(0, 33)}…` : b.store)}</text><text class="sen" x="${b.x + 10}" y="${b.y + 30}">${esc(b.label.length > 28 ? `${b.label.slice(0, 27)}…` : b.label)}</text><path class="sgo" d="M${b.x + b.w - 16},${b.y + 14}l5,5l-5,5"/></g>`)
    })
    return { L: { ...L0, W, H }, parts, lines, ports, boxes }
  }
  function goStub(b) {
    if (!b || b.n < 0 || !S[b.n]) return
    if (st.repo && !S[b.n].id.startsWith(`${st.repo}:`)) st.repo = null // a filter hiding that store would leave a dead click
    st.data = b.n; st.dataSel = b.entity; st.dataAll = false; st.dataScroll = null; st.focusMain = !!b.entity
    if (b.entity && S[b.n].dialect === 'redis') st.ksMode = { ...(st.ksMode || {}), [b.n]: 'diagram' } // a template is focused in the diagram, never lost in the tree
    rerender(false)
  }

  // ── diagrams of the other store kinds, in the ERD's boxes and lines ──
  const KMK = { partition: 'PK', sort: 'SK', ttl: 'TTL' }
  const idLike = (n) => { const w = String(n).split('.').pop().replace(/\[\]/g, ''); return w.length > 2 && /([_-][iI][dD]|[a-z0-9]Id|[a-z0-9]ID)$/.test(w) }
  // a key-value store's tables as boxes: the keys marked first, then the attributes a line attaches to
  // or named like an id (all of them with Fields), then its GSIs and LSIs as rows
  function kvTables(s, every) {
    const stubCols = new Map()
    for (const x of (s.links && s.links.st) || []) if (x.column) { if (!stubCols.has(x.from)) stubCols.set(x.from, new Set()); stubCols.get(x.from).add(x.column) }
    return s.tables.map((t) => {
      const role = new Map()
      for (const k of t.keys) for (const p of k.parts) if (!role.has(p)) role.set(p, KMK[k.role] || 'K')
      const linked = new Set([...t.rels.flatMap((r) => r.columns), ...(stubCols.get(t.name) || []), ...s.tables.flatMap((o) => o.rels.filter((r) => r.to === t.name).flatMap((r) => r.toColumns))])
      const names = t.fields.map((f) => f.name)
      for (const p of role.keys()) if (!names.includes(p)) names.push(p) // a key attribute no declaration types (a TTL's)
      const rank = (n) => ({ PK: 0, SK: 1, TTL: 3 }[role.get(n)] ?? 2)
      const shown = names.filter((n) => every || role.has(n) || linked.has(n) || idLike(n)).sort((a, b) => rank(a) - rank(b))
      const byName = new Map(t.fields.map((f) => [f.name, f]))
      const fields = shown.map((n) => { const f = byName.get(n) || { name: n, type: '', src: [], cf: [] }, r = role.get(n); return { ...f, type: f.type || (r === 'TTL' ? 'epoch' : ''), pk: r === 'PK' ? 1 : 0, fk: 0, mk: r || null, nullable: r && r !== 'TTL' ? false : null } })
      const indexes = t.indexes.map((x) => ({ ...x, unique: false, label: `${x.kind === 'lsi' ? 'LSI' : 'GSI'} ${x.name} (${[...(x.partition || []), ...(x.sort || [])].join(' · ') || x.columns.join(', ')})${x.projection ? ` ${String(x.projection).toLowerCase().replace(/_/g, ' ')}` : ''}` }))
      return { ...t, kind: 'table', keys: [], fields, indexes, more: Math.max(0, names.length - shown.length) } // no pill: the store says its kind
    })
  }
  // a key space's templates and search indexes as boxes (D6)
  function ksTables(s) {
    const K = s.ks
    const ph = (n) => [...String(n).matchAll(/(?<!\\)\{([A-Za-z0-9_$]+)\}/g)].map((m) => m[1]) // an escaped brace (a hash tag) is none
    const tpl = K.tpl.map((t, i) => ({ name: t.n, kind: 'key template', tag: t.type || '?', src: t.src, cf: [], keys: [], indexes: [], rels: [], ks: ['tpl', i],
      fields: [...ph(t.n).map((p) => ({ name: p, type: 'placeholder', mk: 'KEY', pk: 0, fk: 0, nullable: false, src: t.src, cf: [] })),
        ...t.f.map(([n, how, src]) => ({ name: n, type: how === 'path' ? 'JSON path' : how === 'stream' ? 'stream field' : 'field', pk: 0, fk: 0, nullable: null, src, cf: [] })),
        { name: 'lifetime', type: t.ttl ? t.ttl[0] : t.lead ? 'no expiry (lead)' : 'not said', mk: 'TTL', pk: 0, fk: 0, nullable: null, src: t.ttl ? t.ttl[1] : [], cf: [] }] }))
    const ix = K.ix.map((x, i) => ({ name: x.n, kind: 'search index', tag: `FT ${x.on || ''}`.trim(), src: x.src, cf: [], keys: [], indexes: [], ks: ['ix', i],
      fields: x.f.map(([n, as, type, , src]) => ({ name: as || n, type: type || '?', pk: 0, fk: 0, nullable: null, src, cf: [] })),
      rels: x.covers.map((to) => ({ columns: [], to, toColumns: [], ex: 1, src: [], cf: [], why: `PREFIX ${x.pre.join(' ')} covers ${to}` })) }))
    return [...tpl, ...ix]
  }
  const derived = new Map()
  function diagramStore(s, n) {
    const every = !!(st.dataFields && st.dataFields[n])
    const key = `${n}|${s.ks ? 'ks' : every ? 'all' : 'kv'}`
    if (!derived.has(key)) {
      const tables = s.ks ? ksTables(s) : kvTables(s, every)
      const collapsed = tables.length > 60
      derived.set(key, { ...s, tables, collapsed, layout: layoutErd(tables, { collapsed }), ov: false, dv: false, kd: s.ks ? 'ks' : 'kv', mt: key })
    }
    return derived.get(key)
  }
  // the legend every diagram shares: its marks and its lines
  const lineLegend = (d) => h('div', { class: 'legend dlegend', 'data-ctl': 'data-lines' },
    !d.kd ? null : d.kd === 'kv' ? [h('span', null, h('span', { class: 'mkl k-pk' }, 'PK'), 'partition key'), h('span', null, h('span', { class: 'mkl k-sk' }, 'SK'), 'sort key'), h('span', null, h('span', { class: 'mkl k-ttl' }, 'TTL'), 'time to live')]
      : d.kd === 'ks' ? [h('span', null, h('span', { class: 'mkl k-sk' }, 'KEY'), 'a part code fills in'), h('span', null, h('span', { class: 'mkl k-ttl' }, 'TTL'), 'its lifetime')]
        : null,
    d.kd === 'kv' ? h('span', { class: 'muted' }, 'S string · N number · B binary') : null,
    d.kd ? null : h('span', null, h('i', { class: 'lnk fkl' }), 'foreign key, declared'),
    !d.kd && (d.tables || []).some((t) => t.rels.some((r) => r.cl)) ? h('span', null, h('i', { class: 'lnk cll' }), 'relation: declared by the schema, enforced by the client (no foreign key)') : null,
    h('span', null, h('i', { class: 'lnk rfl' }), 'refined: a refine file, re-checked'),
    h('span', null, h('i', { class: 'lnk ldl' }), 'lead: from a name ending in id, never checked'), d.kd === 'ks' ? h('span', null, h('i', { class: 'lnk exl' }), 'extracted: a search index covers it') : null,
    (d.links && d.links.st && d.links.st.length) ? h('span', null, h('i', { class: 'stubk' }), 'another store: click to open it') : null,
    d.kd ? h('span', { class: 'muted' }, 'a line runs from the attribute that holds the reference (many) to the key it names (one)') : null)
  // the names several tables share: no lead drawn, each listed with its rivals
  const rivalsOf = (s) => (s.links && s.links.rv && s.links.rv.length ? h('details', { class: 'problems', 'data-ctl': 'data-rivals' }, h('summary', null, `Ambiguous names (${s.links.rv.length}): several tables share the stem, so no lead is drawn`),
    h('ul', { class: 'links' }, s.links.rv.map((x) => h('li', null, h('span', { class: 'mono' }, `${x.from} (${x.column})`), h('span', { class: 'muted' }, ` names ${x.stem}: `), h('span', { class: 'mono' }, x.targets.join(' | ')))))) : null)
  // a key template's or a search index's passport
  function ksPassport(s, t) {
    const K = s.ks
    const fn = (f) => h('li', null, h('span', { class: `mkl k-${f.wr ? 'w' : 'r'}` }, f.wr && f.r ? 'RW' : f.wr ? 'W' : 'R'), ' ', h('b', { class: 'mono' }, f.n), h('span', { class: 'muted' }, ` ${f.k.join(', ')} `), srcEl(s, f.at))
    if (t.ks[0] === 'ix') {
      const x = K.ix[t.ks[1]]
      return h('div', { class: 'detail passport' }, h('h3', null, h('span', { class: 'mkl k-idx' }, 'FT'), ' ', h('span', { class: 'mono' }, x.n)),
        h('div', { class: 'muted' }, `${s.id} · search index${x.decl ? ` ON ${x.on}` : ': its creation not read'}${x.pre.length ? ` · PREFIX ${x.pre.join(' ')}` : ''}`),
        h('h2', null, `Fields (${x.f.length})`), h('ul', { class: 'links dlist' }, x.f.map(([n, as, type, , src]) => h('li', null, h('b', { class: 'mono' }, n), as ? h('span', { class: 'muted' }, ` AS ${as}`) : null, ' ', h('span', { class: 'mono muted' }, type || '?'), h('div', { class: 'srcline' }, srcs(s, src))))),
        h('h2', null, 'Covers'), h('div', { class: 'mono' }, x.covers.length ? x.covers.join(' · ') : 'no template read'),
        h('h2', null, `Queried by (${x.q.length})`), x.q.length ? h('ul', { class: 'links dlist' }, x.q.map(fn)) : h('div', { class: 'muted' }, x.lead ? K.say.noQuery : 'none read'),
        h('h2', null, x.decl ? 'Declared by code' : 'Seen'), srcs(s, x.src))
    }
    const p = K.tpl[t.ks[1]], parts = t.fields.filter((f) => f.mk === 'KEY')
    return h('div', { class: 'detail passport' }, h('h3', null, h('span', { class: `mkl k-${(p.type || 'u').split(' ')[0].toLowerCase()}` }, p.type || '?'), ' ', h('span', { class: 'mono' }, p.n)),
      h('div', { class: 'muted' }, `${s.id} · key template${parts.length ? ` · ${plural(parts.length, 'placeholder')}: ${parts.map((f) => f.name).join(', ')}` : ''}`),
      h('h2', null, 'Lifetime'), h('div', null, p.ttl ? [h('span', { class: 'mono' }, p.ttl[0]), ' ', srcs(s, p.ttl[1])] : p.lead ? h('span', { class: 'pill warn', title: K.say.noExpiry }, 'no expiry found (lead)') : h('span', { class: 'muted' }, 'not said')),
      h('h2', null, `Fields (${p.f.length})`), p.f.length ? h('ul', { class: 'links dlist' }, p.f.map(([n, how, src]) => h('li', null, h('b', { class: 'mono' }, n), h('span', { class: 'muted' }, ` ${how}`), h('div', { class: 'srcline' }, srcs(s, src))))) : h('div', { class: 'muted' }, 'none read'),
      p.ix.length ? [h('h2', null, 'Search indexes covering it'), h('div', { class: 'mono' }, p.ix.join(' · '))] : null,
      h('h2', null, `Reads and writes (${p.rw.length})`), p.rw.length ? h('ul', { class: 'links dlist' }, p.rw.map(fn)) : h('div', { class: 'muted' }, 'none read'),
      h('h2', null, 'Seen at'), srcs(s, p.src))
  }
  // a key-value store or a key space as a diagram: its own toolbar (the switches), the shared legend,
  // the passport beside it (a key card, a template's or an index's)
  function diagramView(d, n, s) {
    const sc = scene(d, n)
    const kv = d.kd === 'kv'
    const fields = !!(st.dataFields && st.dataFields[n])
    const mode = kv
      ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Drawn as' }, h('button', { 'data-ctl': 'data-kv-diagram', 'aria-pressed': 'true' }, 'Diagram'), h('button', { 'data-ctl': 'data-kv-cards', 'aria-pressed': 'false', onclick: () => { st.kvMode = { ...(st.kvMode || {}), [n]: 'cards' }; st.dataSel = null; rerender(false) } }, 'Cards'))
      : h('div', { class: 'seg', role: 'group', 'aria-label': 'Drawn as' }, h('button', { 'data-ctl': 'data-ks-tree', 'aria-pressed': 'false', onclick: () => { st.ksMode = { ...(st.ksMode || {}), [n]: 'tree' }; st.dataSel = null; rerender(false) } }, 'Tree'), h('button', { 'data-ctl': 'data-ks-diagram', 'aria-pressed': 'true' }, 'Diagram'))
    const fieldSeg = kv ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Fields drawn' }, h('button', { 'data-ctl': 'data-kv-compact', 'aria-pressed': String(!fields), onclick: () => { st.dataFields = { ...(st.dataFields || {}), [n]: false }; rerender(false) } }, 'Compact'), h('button', { 'data-ctl': 'data-kv-fields', 'aria-pressed': String(fields), onclick: () => { st.dataFields = { ...(st.dataFields || {}), [n]: true }; rerender(false) } }, 'Fields')) : null
    const sel = st.dataSel !== null && sc.sel >= 0 ? (kv ? h('div', { class: 'detail passport kvpass' }, keyCard(s, sc.sel)) : ksPassport(s, d.tables[sc.sel])) : null
    const draw = stage('data', 'Diagram', diagram(d, n, sc), zoomBar(sc), sel)
    const lines = d.tables.reduce((a, t) => a + t.rels.length, 0), stubs = ((d.links && d.links.st) || []).length
    return h('section', null,
      h('div', { class: 'toolbar' }, h('b', { class: 'mono' }, s.id), h('span', { class: 'pill' }, s.dialect), h('span', { class: 'muted' }, s.summary), mode, fieldSeg,
        h('span', { class: 'muted', 'data-ctl': 'data-diagram-count' }, `${kv ? plural(d.tables.length, 'table') : `${d.tables.length} ${d.tables.length === 1 ? 'box' : 'boxes'}`} · ${plural(lines, 'line')}${stubs ? ` · ${plural(stubs, 'link')} to other stores` : ''}`)),
      lineLegend(d), rivalsOf(s),
      sel && st.full !== 'data' ? h('section', { class: 'split rev' }, h('div', null, draw), h('aside', { class: 'side' }, sel)) : draw,
      h('p', { class: 'note' }, kv ? 'Read from the files that declare each table, never from a database. A dotted line is a lead from a name ending in id (graph_data lists them with their rivals); a dashed one a refined relation, re-checked on every render. Click a table for its key card, a stub for the other store; Cards shows every table as its card.'
        : 'Read from the commands the code sends, never from a server. A key template is a box (its placeholders, fields and lifetime), a search index a box with a thin line to each template its PREFIX covers; a stub is another store an id-like placeholder names (a lead). Tree shows the key space as its prefix tree.'))
  }

  // ── the ERD ──
  // what a change says on hover: since when, before → after, where it stood at the base
  const chTip = (s, x) => (s.ov && x.ch ? `\n${SINCE[x.ch]}${x.was ? `: ${x.was.join('; ')}` : ''}${x.bsrc && x.bsrc.length ? ` (at the base: ${x.bsrc.map((p) => bsrcText(s, p)).join(' · ')})` : ''}${x.ren !== null && x.ren !== undefined ? `\n${s.ch.renames[x.ren].text}` : ''}` : '')
  function table(s, ti, b, g, cls, sc) {
    const t = s.tables[ti], { x, y, w } = b
    const fkTo = new Map(), clTo = new Set() // (a column a relation its client enforces covers: no foreign key)
    for (const r of t.rels) r.columns.forEach((c, j) => { if (!fkTo.has(c)) { fkTo.set(c, `${r.jn ? 'joined with ' : ''}${r.to} (${r.toColumns[j] || r.toColumns[0] || '?'})`); if (r.cl) clTo.add(c) } })
    const ov = s.ov && t.ch ? ` ${CLS[t.ch]}${t.ch === 'removed' ? ' ghost' : ''}` : ''
    const dv = dcls(s, t)
    const label = `${t.name}, ${t.kind}${t.inf ? ' deduced from the queries in code' : ''}, ${plural(t.fields.length, t.inf ? 'column seen' : 'column', t.inf ? 'columns seen' : 'columns')}${g.conflicts ? `, ${plural(g.conflicts, 'conflict')}` : ''}${ov ? `, ${SINCE[t.ch]}` : ''}${dv ? `, ${t.dl.gone && t.dl.s === 'built' ? 'removed as planned' : t.dl.gone ? 'removed, not in the plan' : DSAY[t.dl.s]}${stale(s, t) ? ', acknowledgement stale' : ''}` : ''}: open its passport`
    const tip = `${t.name} · ${t.kind}${t.inf ? ' · deduced from the queries in code, not declared' : ''} · ${plural(t.fields.length, t.inf ? 'column seen' : 'column', t.inf ? 'columns seen' : 'columns')}${t.indexes.length ? ` · ${t.indexes.length} ${t.indexes.length === 1 ? 'index' : 'indexes'}` : ''}${g.conflicts ? `\n${plural(g.conflicts, 'conflict')}: the declarations disagree` : ''}${chTip(s, t)}${dTip(s, t)}${sc.names ? '\nclick to draw it with its columns and neighbours' : ''}`
    const out = [`<g class="tbl${t.kind === 'view' ? ' tview' : ''}${t.inf ? ' inf' : ''}${ov}${dv}${cls}" data-tbl="${ti}" tabindex="0" role="button" aria-label="${esc(label)}"><title>${esc(tip)}</title>`]
    const glyph = `<path class="tglyph" d="M${x + 11},${y + 10}h13v10h-13z M${x + 11},${y + 13.5}h13 M${x + 15.5},${y + 13.5}v6.5"/>`
    const struck = (s.ov && t.ch === 'removed') || struckD(s, t) ? `<line class="strike${s.dv ? ` d-${t.dl.s}` : ''}" x1="${x + 28}" x2="${Math.round(x + 32 + Math.min(g.name.length * 7.6, w - 44))}" y1="${y + 15.5}" y2="${y + 15.5}"/>` : ''
    // a stale acknowledgement: a badge beside the row or the header it concerns (outside the box)
    const staleMark = (cy) => `<g class="stalemk"><circle cx="${x + w + 10}" cy="${cy}" r="6.5"/><text x="${x + w + 10}" y="${cy + 3.5}" text-anchor="middle">!</text><title>acknowledgement stale: the change was edited after it was acknowledged</title></g>`
    if (g.collapsed) {
      out.push(`<rect class="tframe thead" x="${x}" y="${y}" width="${w}" height="${b.h}" rx="9"/>`, glyph, `<text class="tname" x="${x + 30}" y="${y + 19.5}">${esc(g.name)}</text>`, struck, stale(s, t) ? staleMark(y + 15) : '')
      let rx = x + w - 10
      out.push(`<text class="tcount" x="${rx}" y="${y + 19.5}" text-anchor="end">${esc(g.sub)}</text>`)
      rx -= g.sub.length * 6.3 + 8
      if (g.conflicts) { out.push(`<g class="cf"><rect class="cfbg" x="${rx - 28}" y="${y + 7}" width="28" height="16" rx="8"/><text class="cft" x="${rx - 14}" y="${y + 19}" text-anchor="middle">≠${g.conflicts}</text></g>`); rx -= 34 }
      if (g.pill) out.push(`<g class="tpill"><rect x="${rx - g.pw}" y="${y + 7}" width="${g.pw}" height="16" rx="8"/><text x="${rx - g.pw / 2}" y="${y + 19}" text-anchor="middle">${esc(g.pill)}</text></g>`)
      return `${out.join('')}</g>`
    }
    out.push(`<rect class="tframe" x="${x}" y="${y}" width="${w}" height="${b.h}" rx="9"/>`,
      `<path class="thead" d="M${x + 0.6},${y + 30}V${y + 9}Q${x + 0.6},${y + 0.6} ${x + 9},${y + 0.6}H${x + w - 9}Q${x + w - 0.6},${y + 0.6} ${x + w - 0.6},${y + 9}V${y + 30}Z"/>`,
      `<line class="tsep" x1="${x}" x2="${x + w}" y1="${y + 30}" y2="${y + 30}"/>`, glyph,
      `<text class="tname" x="${x + 30}" y="${y + 20}">${esc(g.name)}</text>`, struck, stale(s, t) ? staleMark(y + 15) : '')
    if (g.pill) out.push(`<g class="tpill"><rect x="${x + w - 8 - g.pw}" y="${y + 7}" width="${g.pw}" height="16" rx="8"/><text x="${x + w - 8 - g.pw / 2}" y="${y + 19}" text-anchor="middle">${esc(g.pill)}</text></g>`)
    const badge = (bd) => `<g class="cf"><rect class="cfbg" x="${x + 8}" y="${y + bd.y + 1}" width="${w - 16}" height="15" rx="4"/><text class="cft" x="${x + 16}" y="${y + bd.y + 12}">${esc(bd.text)}</text><title>${esc(bd.cf.map(([pre, c]) => pre + cfTip(s, c)).join('\n'))}</title></g>`
    const change = (c, el) => `<g class="chg${s.dv && el.dl ? ` d-${el.dl.s}` : ''}"><rect class="chgbg" x="${x + 8}" y="${y + c.y + 1}" width="${w - 16}" height="15" rx="4"/><text class="chgt" x="${x + 16}" y="${y + c.y + 12}">${esc(c.text)}</text><title>${esc(s.dv ? c.full : `was: ${c.full}${el.bsrc && el.bsrc.length ? ` (at the base: ${el.bsrc.map((p) => bsrcText(s, p)).join(' · ')})` : ''}`)}</title></g>`
    if (g.head) out.push(badge(g.head))
    if (g.headChg && (s.ov || s.dv)) out.push(change(g.headChg, t))
    if (g.divider !== null) out.push(`<line class="tsep" x1="${x + 8}" x2="${x + w - 8}" y1="${y + g.divider}" y2="${y + g.divider}"/>`)
    const mid = new Map() // a row's element → its middle, for the rename brackets
    for (const r of g.rows) {
      const ry = y + r.y, re = r.kind === 'field' ? t.fields[r.i] : r.kind === 'index' ? t.indexes[r.i] : r.kind === 'more' ? {} : t.keys[r.i]
      if (r.kind === 'more') { out.push(`<g class="xr more"><title>${esc(`${r.text}: the compact box draws the keys, the indexes, the attributes a line attaches to and those named like an id; Fields draws them all, the passport lists them`)}</title><text class="xrow" x="${x + 12}" y="${ry + 13}">${esc(r.text)}</text></g>`); continue }
      const rc = s.ov && r.ch ? ` ${CLS[r.ch]}` : dcls(s, re)
      const bar = rc ? `<rect class="chbar${rc}" x="${x + 1}" y="${ry}" width="3" height="${r.kind === 'field' ? 20 : 18}"/>` : ''
      if (stale(s, re)) out.push(staleMark(ry + (r.kind === 'field' ? 10 : 9)))
      if (r.kind === 'field') {
        const f = t.fields[r.i]
        mid.set(f, ry + 10)
        const ftip = t.inf ? `${f.name} · seen in code (${(f.seen || []).join(', ')}) · ${f.cast ? `cast to ${f.cast.join(' | ')}` : 'type unknown'} · nullability unknown · default unknown${f.lk ? ` · used in lookups (${f.lk.join(', ')}): a lead for an index` : ''}${fkTo.has(f.name) ? ` · ${fkTo.get(f.name)}` : ''}`
          : f.mk && f.mk !== 'PK' ? `${f.name} ${f.type || ''} · ${MKSAY[f.mk] || f.mk}${fkTo.has(f.name) ? ` · → ${fkTo.get(f.name)}` : ''}${f.src && f.src.length ? `\n${f.src.map((p) => srcText(s, p)).join(' · ')}` : ''}`
          : `${f.name} ${f.type} · ${f.nullable === null ? 'nullability unknown' : f.nullable ? 'nullable' : 'not null'}${f.def !== null && f.def !== undefined ? ` · default ${f.def}` : ''}${f.gen ? ` · generated ${f.gen}` : ''}${f.pk ? ' · primary key' : ''}${fkTo.has(f.name) ? ` · ${clTo.has(f.name) ? 'relation enforced by the client' : 'foreign key'} → ${fkTo.get(f.name)}` : ''}${chTip(s, f)}${dTip(s, f)}`
        out.push(`<g class="row${t.inf ? ' inf' : ''}${sc.colHit(f) ? ' hit' : ''}${rc}" data-col="${esc(f.name)}"><title>${esc(ftip)}</title><rect class="rowbg" x="${x + 1}" y="${ry}" width="${w - 2}" height="20"/>`, bar,
          f.mk || f.pk ? `<text class="mk m${esc(String(f.mk || 'PK').toLowerCase())}" x="${x + 8}" y="${ry + 13.5}">${esc(f.mk || 'PK')}</text>` : '',
          f.fk ? `<text class="mk mfk" x="${x + (f.pk || f.mk ? 25 : 8)}" y="${ry + 13.5}">FK</text>` : '',
          `<text class="cname${f.pk ? ' key' : ''}" x="${x + 43}" y="${ry + 14}">${esc(r.name)}</text><text class="ctype" x="${x + w - 24}" y="${ry + 14}" text-anchor="end">${esc(r.type)}</text>`,
          `<path class="${f.nullable === null ? 'unk' : f.nullable ? 'nul' : 'nn'}" d="M${x + w - 13},${ry + 6}l4,4l-4,4l-4,-4z"/>`,
          (r.ch === 'removed' && s.ov) || struckD(s, f) ? `<line class="strike${s.dv ? ` d-${f.dl.s}` : ''}" x1="${x + 40}" x2="${x + w - 20}" y1="${ry + 10}" y2="${ry + 10}"/>` : '', '</g>')
      } else {
        const el = r.kind === 'index' ? t.indexes[r.i] : t.keys[r.i]
        mid.set(el, ry + 9)
        out.push(`<g class="xr${rc}"><title>${esc(`${r.kind === 'index' ? `${el.unique ? 'unique index' : 'index'} ${el.name} (${el.columns.join(', ')})${el.partial ? ', partial' : ''}` : `${el.role} key (${el.parts.join(', ')})`} — ${el.src.length ? el.src.map((p) => srcText(s, p)).join(' · ') : s.dv && el.dl && el.dl.s === 'prop' ? 'proposed: not in the code yet' : 'not in the branch'}${chTip(s, el)}${dTip(s, el)}`)}</title>${bar}<text class="xrow" x="${x + 12}" y="${ry + 13}">${esc(r.text)}</text>`,
          (r.ch === 'removed' && s.ov) || struckD(s, el) ? `<line class="strike${s.dv ? ` d-${el.dl.s}` : ''}" x1="${x + 10}" x2="${Math.round(x + 14 + Math.min(r.text.length * 6.6, w - 24))}" y1="${ry + 9}" y2="${ry + 9}"/>` : '', '</g>')
      }
      if (r.badge) out.push(badge(r.badge))
      if (r.chg && (s.ov || s.dv)) out.push(change(r.chg, re))
    }
    // a possible rename inside the table: a bracket beside the two rows, from the removed to the added
    if (s.ov) {
      const els = [...t.fields, ...t.keys, ...t.indexes].filter((el) => mid.has(el) && el.ren !== null && el.ren !== undefined)
      for (const a of els.filter((el) => el.ch === 'removed')) for (const c of els.filter((el) => el.ch === 'added' && el.ren === a.ren)) {
        const y1 = mid.get(a), y2 = mid.get(c), bx = x + w + 4, cx = bx + 20
        out.push(`<path class="ren" data-ren="${a.ren}" d="M${bx},${y1} C${cx},${y1} ${cx},${y2} ${bx},${y2}"><title>${esc(s.ch.renames[a.ren].text)}</title></path>`)
      }
    }
    return `${out.join('')}</g>`
  }
  // a possible table rename: a dashed line from the removed table's box to the added one's
  function renLink(A, B, text, r) {
    let d
    if (B.x >= A.x + A.w) d = `M${A.x + A.w},${A.y + 15} C${A.x + A.w + 40},${A.y + 15} ${B.x - 40},${B.y + 15} ${B.x},${B.y + 15}`
    else if (B.x + B.w <= A.x) d = `M${A.x},${A.y + 15} C${A.x - 40},${A.y + 15} ${B.x + B.w + 40},${B.y + 15} ${B.x + B.w},${B.y + 15}`
    else { const [P, Q] = A.y <= B.y ? [A, B] : [B, A]; d = `M${P.x + P.w / 2},${P.y + P.h} C${P.x + P.w / 2},${P.y + P.h + 30} ${Q.x + Q.w / 2},${Q.y - 30} ${Q.x + Q.w / 2},${Q.y}` }
    return `<path class="ren tren" data-ren="${r}" d="${d}"><title>${esc(text)}</title></path>`
  }
  function diagram(s, n, sc) {
    const S2 = stubsOf(s, sc)
    const L = S2.L, z = zoomOf(L)
    const lit = sc.sel >= 0
    const cls = (ti) => `${ti === sc.sel ? ' sel' : sc.near.has(ti) ? ' on' : lit ? ' dim' : ''}${sc.q && sc.match.includes(ti) ? ' hit' : ''}`
    const parts = [`<svg viewBox="0 0 ${L.W} ${L.H}" width="${Math.round(L.W * z)}" height="${Math.round(L.H * z)}" class="erd${sc.names ? ' collapsed' : ''}${lit ? ' lit' : ''}${sc.q && sc.mode === 'all' ? ' q' : ''}${s.ov ? ' ov' : ''}${s.dv ? ' dv' : ''}" role="group" focusable="false" aria-label="${esc(s.id)}: ${plural(sc.list.length, 'table')}, ${plural(L.links.length, 'foreign key line')}${s.ov ? `, changes since ${esc(REF)} drawn` : ''}${s.dv ? `, the delta ${esc(s.delta.shown)} drawn` : ''}">`,
      '<defs>' + ['', '-on'].map((on) => `<marker id="erd-many${on}" viewBox="-12 -7 13 14" refX="0" refY="0" markerWidth="13" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path class="mkr${on ? ' on' : ''}" d="M-10,0L0,-5M-10,0L0,0M-10,0L0,5"/></marker>` +
        `<marker id="erd-one${on}" viewBox="-12 -7 13 14" refX="0" refY="0" markerWidth="13" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto"><path class="mkr${on ? ' on' : ''}" d="M-7,-5L-7,5"/></marker>`).join('') + '</defs>']
    const over = [] // the leads, drawn after the other lines (beneath the boxes all the same)
    for (const l of L.links) {
      const from = sc.list[l.from], to = sc.list[l.to], t = s.tables[from], r = t.rels[l.k]
      const on = lit && (from === sc.sel || to === sc.sel)
      const tip = r.ld ? `lead: ${t.name} (${r.columns.join(', ')}) → ${r.to} (${r.toColumns.join(', ')}): "${r.columns[0]}" names ${r.stem}, ${LEAD}${r.sort === 'partition' ? '\nsort key only: the item also needs its partition key' : r.sort ? '\npartition key only: the item also needs its sort key' : ''}`
        : r.ex ? `extracted: ${r.why}`
        : r.rf ? `refined: ${t.name} (${r.columns.join(', ')}) → ${r.to} (${r.toColumns.join(', ')}), no foreign key states it\n${r.why}${r.at.length ? `\n${r.at.join(' · ')}` : ''}`
        : r.cl ? `relation: ${t.name} (${r.columns.join(', ')}) → ${r.to} (${r.toColumns.join(', ')}), ${CLIENT}\n${r.onDelete === null && r.onUpdate === null ? 'no action stated: the query API\'s relation, nothing enforces it' : `on delete ${r.onDelete} · on update ${r.onUpdate}, as the client emulates them`}${r.src.length ? `\n${r.src.map((p) => srcText(s, p)).join(' · ')}` : ''}${r.cf.length ? `\n${r.cf.map((c) => cfTip(s, c)).join('\n')}` : ''}${chTip(s, r)}${dTip(s, r)}`
        : r.jn ? `inferred from a join: ${t.name} (${r.columns.join(', ')}) → ${r.to} (${r.toColumns.join(', ')}), never a foreign key${r.dir === 'as written' ? '\ndirection as written: neither side is an id' : ''}${r.src.length ? `\n${r.src.map((p) => srcText(s, p)).join(' · ')}` : ''}`
          : `${t.name} (${r.columns.join(', ')}) → ${r.to} (${r.toColumns.join(', ')})\non delete ${r.onDelete} · on update ${r.onUpdate}${r.cf.length ? `\n${r.cf.map((c) => cfTip(s, c)).join('\n')}` : ''}${chTip(s, r)}${dTip(s, r)}`
      if (r.ex) { parts.push(`<path class="fk ex${on ? ' on' : lit ? ' dim' : ''}" data-fk="${from}:${l.k}" d="${l.d}"><title>${esc(tip)}</title></path>`); continue }
      if (r.ld) { over.push(`<path class="fk ld${on ? ' on' : lit ? ' dim' : ''}" data-fk="${from}:${l.k}" d="${l.d}" marker-start="url(#erd-many${on ? '-on' : ''})" marker-end="url(#erd-one${on ? '-on' : ''})"><title>${esc(tip)}</title></path>`); continue }
      parts.push(`<path class="fk${r.rf ? ' rf' : ''}${r.ld ? ' ld' : ''}${r.jn ? ' jn' : ''}${r.cl ? ' cl' : ''}${s.ov && r.ch ? ` ${CLS[r.ch]}` : ''}${dcls(s, r)}${on ? ' on' : lit ? ' dim' : ''}" data-fk="${from}:${l.k}" d="${l.d}" marker-start="url(#erd-many${on ? '-on' : ''})" marker-end="url(#erd-one${on ? '-on' : ''})"><title>${esc(tip)}</title></path>`)
    }
    if (s.ov) sc.list.forEach((ti, j) => {
      const t = s.tables[ti]
      if (t.ch !== 'removed' || t.ren === null || t.ren === undefined) return
      sc.list.forEach((tk, k) => { const u = s.tables[tk]; if (u.ch === 'added' && u.ren === t.ren) parts.push(renLink(L.boxes[j], L.boxes[k], s.ch.renames[t.ren].text, t.ren)) })
    })
    // beneath the boxes, which let it show through: a line to a stub or a lead that crosses a table
    // reads as passing behind it; a port on the row it leaves, over the boxes, says where it starts
    parts.push(...over, ...S2.lines)
    sc.list.forEach((ti, j) => parts.push(table(s, ti, L.boxes[j], erdBox(s.tables[ti], sc.names), cls(ti), sc)))
    parts.push(...S2.ports, ...S2.parts, '</svg>')
    const box = h('div', { class: 'svgbox archbox', id: 'data-box', ...nav.attrs('data', `ERD of ${s.id}`) })
    box.innerHTML = parts.join('')
    const svg = box.firstChild
    const key = `${n}|${sc.mode}|${sc.list.length}`
    if (st.dataScroll && st.dataScrollKey === key) { const [x, y] = st.dataScroll; requestAnimationFrame(() => { box.scrollLeft = x; box.scrollTop = y }) }
    st.dataScroll = null; st.dataScrollKey = key
    // drag the background or use the arrow keys to pan; the wheel, + and − zoom in place (stage-view.mjs)
    nav.scroller(box, svg, { item: '[data-tbl]', W: L.W, H: L.H, min: ZMIN, max: ZMAX, zoom: () => zoomOf(L), set: (z) => { st.dataZoom = z }, ctl: 'data', fit: () => { st.dataZoom = 'fit'; rerender() } })
    const open = (e) => {
      const sb = e.target.closest('[data-stub]')
      if (sb) { goStub(S2.boxes[Number(sb.dataset.stub)]); return }
      const g = e.target.closest('[data-tbl]')
      if (!g) { if (st.dataSel !== null) { st.dataSel = null; rerender(!s.collapsed) } return }
      const name = s.tables[Number(g.dataset.tbl)].name
      st.dataSel = st.dataSel === name ? null : name
      st.focusMain = true // the keyboard lands on the passport
      rerender(!s.collapsed)
    }
    svg.addEventListener('click', open)
    svg.addEventListener('keydown', (e) => { if (activate(e) && (e.target.closest('[data-tbl]') || e.target.closest('[data-stub]'))) { e.preventDefault(); open(e) } })
    return box
  }

  // the functions reading and writing a table through the SQL they send (inferred): one item each
  const sqList = (s, t) => (t.sq ? [h('h2', null, `Reads and writes (${plural(t.sq.rw.length + (t.sq.more || 0), 'function')}, from ${t.sq.from || 'the SQL the code sends'}: inferred)`),
    h('ul', { class: 'links dlist', 'aria-label': `${t.name}: the functions reading and writing it` }, t.sq.rw.map((f) => h('li', null, h('div', null, h('span', { class: `mkl k-${f.wr ? 'w' : 'r'}` }, f.wr && f.r ? 'RW' : f.wr ? 'W' : 'R'), ' ', h('b', { class: 'mono' }, f.n), h('span', { class: 'muted' }, ` ${f.k.join(', ')} `), srcEl(s, f.at), f.c !== null && f.c !== undefined ? h('span', { class: 'muted' }, ` · ${plural(f.c, 'caller')}`) : null),
      h('div', { class: 'srcline' }, `${f.lines.length === 1 ? 'the call at line' : 'the calls at lines'} ${f.lines.join(', ')}${f.d ? ` · ${f.d}` : ''}`)))),
    t.sq.more ? h('p', { class: 'muted' }, `… and ${plural(t.sq.more, 'more function')} (graph_data lists the first ones)`) : null] : null)
  // a table deduced from the queries in code: what they show of it, and what stays unknown
  function inferredPassport(s, ti) {
    const t = s.tables[ti]
    const go = (name) => h('button', { class: 'linkbtn mono', onclick: () => { st.dataSel = name; st.focusMain = true; rerender(!s.collapsed) } }, name)
    const known = new Set(s.tables.map((o) => o.name))
    const by = s.tables.flatMap((o) => o.rels.filter((r) => r.jn && r.to === t.name && o !== t).map((r) => [o, r]))
    const section = (title, list, row) => [h('h2', null, `${title} (${list.length})`), list.length ? h('ul', { class: 'links dlist' }, list.map(row)) : h('div', { class: 'muted' }, 'none')]
    const more = (x) => (x.more ? h('span', { class: 'muted' }, ` and ${plural(x.more, 'more statement')}`) : null)
    return h('div', { class: 'detail passport' },
      h('h3', null, h('span', { class: 'tdot t-database' }), t.name, h('span', { class: 'pill' }, t.kind), h('span', { class: 'pill inferred', title: 'deduced from the SQL the code sends, never declared' }, 'inferred')),
      h('div', { class: 'muted' }, `${s.id} · ${s.dialect || 'dialect unknown'}`),
      h('p', { class: 'note' }, 'Deduced from the queries in code, not declared: types (but for casts), nullability, defaults and other constraints are unknown.'),
      h('h2', null, 'Seen at'), h('div', null, srcs(s, t.src), more(t)),
      section('Columns seen in code', t.fields, (f) => h('li', null, h('div', null, h('b', { class: 'mono' }, f.name), ' ', h('span', { class: 'mono muted' }, f.cast ? `cast to ${f.cast.join(' | ')}` : 'type unknown'), h('span', { class: 'muted' }, ` · seen in ${(f.seen || []).join(', ')}`), f.lk ? h('span', { class: 'pill', title: 'a lead for an index, never an index' }, `used in lookups (${f.lk.join(', ')})`) : null), h('div', { class: 'srcline' }, srcs(s, f.src), more(f)))),
      t.keys.length ? section('Unique keys from ON CONFLICT', t.keys, (k) => h('li', null, h('div', null, h('span', { class: 'mono' }, `unique (${k.parts.join(', ')})`)), h('div', { class: 'srcline' }, srcs(s, k.src)))) : null,
      section('Relations inferred from a join, never a foreign key', t.rels.filter((r) => r.jn), (r) => h('li', null, h('div', null, h('span', { class: 'mono' }, `(${r.columns.join(', ')}) → `), known.has(r.to) ? go(r.to) : h('span', { class: 'mono' }, r.to), h('span', { class: 'mono' }, ` (${r.toColumns.join(', ')})`), r.dir === 'as written' ? h('span', { class: 'muted' }, ' · direction as written') : null), h('div', { class: 'srcline' }, srcs(s, r.src)))),
      section('Joined from', by, ([o, r]) => h('li', null, go(o.name), h('span', { class: 'mono muted' }, ` (${r.columns.join(', ')}) → (${r.toColumns.join(', ')})`))),
      (t.lk || []).length ? section('Lookup columns: a lead for an index, never one', t.lk, (l) => h('li', null, h('div', null, h('span', { class: 'mono' }, l.col), h('span', { class: 'muted' }, ` · ${l.how.join(', ')}`)), h('div', { class: 'srcline' }, srcs(s, l.src)))) : null,
      sqList(s, t))
  }
  // ── a table's passport: every column with its sources, keys, indexes, foreign keys both ways ──
  function passport(s, ti) {
    const t = s.tables[ti]
    if (t.inf) return inferredPassport(s, ti)
    const go = (name) => h('button', { class: 'linkbtn mono', onclick: () => { st.dataSel = name; st.focusMain = true; rerender(!s.collapsed) } }, name)
    const known = new Set(s.tables.map((o) => o.name))
    const warn = (x) => (x.cf.length ? h('span', { class: 'pill warn', title: x.cf.map((c) => cfTip(s, c)).join('\n') }, plural(x.cf.length, 'conflict')) : null)
    const by = s.tables.flatMap((o) => o.rels.filter((r) => r.to === t.name && o !== t).map((r) => [o, r]))
    const conflicts = [[t.kind, t], ...t.fields.map((f) => [`column ${f.name}`, f]), ...t.keys.map((k) => [`${k.role} key (${k.parts.join(', ')})`, k]), ...t.indexes.map((x) => [`index ${x.name}`, x]), ...t.rels.map((r) => [`${r.cl ? 'relation' : 'foreign key'} (${r.columns.join(', ')}) → ${r.to}`, r])]
      .flatMap(([label, x]) => x.cf.map((c) => [c.inf ? `[inferred] column ${c.label}` : label, c])) // a column only the queries in code name
    const section = (title, list, row) => [h('h2', null, `${title} (${list.length})`), list.length ? h('ul', { class: 'links dlist' }, list.map(row)) : h('div', { class: 'muted' }, 'none')]
    // in the overlay: what changed since the base, its before → after, and where it stood there
    const ov = (x) => s.ov && x.ch
    const chPill = (x) => (ov(x) ? h('span', { class: `pill ${CLS[x.ch]}` }, SINCE[x.ch]) : null)
    const name = (x, cls, text) => h(cls === 'b' ? 'b' : 'span', { class: `mono${(ov(x) && x.ch === 'removed') || struckD(s, x) ? ' struck' : ''}` }, text)
    const where = (x) => (ov(x) && x.ch === 'removed' ? h('div', { class: 'srcline' }, 'at the base: ', bsrcs(s, x.bsrc))
      : s.dv && x.dl && x.dl.gone ? h('div', { class: 'srcline' }, x.dl.s === 'built' ? 'removed as planned; at the base: ' : 'removed, not in the plan; at the base: ', bsrcs(s, x.bsrc))
        : s.dv && x.dl && x.dl.s === 'prop' ? h('div', { class: 'srcline' }, 'proposed: not in the code yet') : h('div', { class: 'srcline' }, srcs(s, x.src)))
    const was = (x) => (ov(x) && x.was ? h('div', { class: 'srcline chgline' }, `was: ${x.was.join(' · ')}`, x.bsrc && x.bsrc.length ? [' — at the base: ', bsrcs(s, x.bsrc)] : null) : null)
    const dPill = (x) => (s.dv && x.dl ? h('span', { class: `pill d-${x.dl.s}` }, x.dl.gone && x.dl.s === 'built' ? 'removed as planned' : x.dl.gone ? 'removed, not in the plan' : DSAY[x.dl.s]) : null)
    const item = (x, ...head) => h('li', { class: ov(x) ? `ch-${CLS[x.ch]}` : s.dv && x.dl ? `dl-${x.dl.s}` : null }, h('div', null, ...head, chPill(x), dPill(x)), where(x), was(x))
    // the table itself only when it was added, removed, or changed its own kind (not merely its elements)
    const changed = s.ov ? [...(t.ch && (t.ch !== 'modified' || t.was) ? [[`${t.kind} ${t.name}`, t]] : []), ...t.fields.map((f) => [`column ${f.name}`, f]), ...t.keys.map((k) => [`${k.role} key (${k.parts.join(', ')})`, k]), ...t.indexes.map((x) => [`index ${x.name}`, x]), ...t.rels.map((r) => [`${r.cl ? 'relation' : 'foreign key'} (${r.columns.join(', ')}) → ${r.to}`, r])].filter(([, x]) => x.ch) : []
    const rens = s.ov ? [...new Set([t, ...t.fields, ...t.keys, ...t.indexes, ...t.rels].map((x) => x.ren).filter((r) => r !== null && r !== undefined))] : []
    // in the delta overlay: the changes this table carries, and what the branch did to it outside them
    const dks = s.dv ? s.dl.ks.filter((k) => s.delta.changes[k].tbl === ti) : [], dus = s.dv ? s.dl.us.filter((j) => s.delta.unplanned[j].tbl === ti) : []
    return h('div', { class: 'detail passport' },
      h('h3', null, h('span', { class: 'tdot t-database' }), (ov(t) && t.ch === 'removed') || struckD(s, t) ? h('span', { class: 'struck' }, t.name) : t.name, h('span', { class: 'pill' }, t.kind), conflicts.length ? h('span', { class: 'pill warn' }, plural(conflicts.length, 'conflict')) : null, chPill(t), dPill(t)),
      h('div', { class: 'muted' }, `${s.id} · ${s.dialect || 'dialect unknown'}`),
      dks.length || dus.length ? [h('h2', null, `Delta: ${plural(dks.length, 'change')}${dus.length ? `, ${dus.length} not in the plan` : ''}`),
        h('ul', { class: 'links dlist' }, dks.map((k) => deltaItem(s.delta, k, 'p')), dus.map((j) => unplItem(s.delta, j)))] : null,
      changed.length || rens.length ? [h('h2', null, `Changes since ${REF} (${changed.length})`), h('p', { class: 'note' }, `Against ${CH.base.text}. A rename is a candidate, never decided.`),
        h('ul', { class: 'links dlist' }, changed.map(([label, x]) => h('li', { class: `ch-${CLS[x.ch]}` }, h('div', null, name(x, 'b', label), chPill(x)), was(x))),
          rens.map((r) => h('li', { class: 'ch-ren' }, h('div', null, s.ch.renames[r].text))))] : null,
      h('h2', null, 'Declared at'), h('div', null, ov(t) && t.ch === 'removed' ? ['at the base: ', bsrcs(s, t.bsrc)] : s.dv && t.dl && t.dl.gone ? ['at the base: ', bsrcs(s, t.bsrc)] : s.dv && t.dl && t.dl.s === 'prop' ? h('span', { class: 'muted' }, 'proposed: not in the code yet') : srcs(s, t.src)),
      section('Columns', t.fields, (f) => item(f,
        f.pk ? h('span', { class: 'mkl pk' }, 'PK') : null, f.fk ? h('span', { class: 'mkl fk' }, 'FK') : null, name(f, 'b', f.name), ' ', h('span', { class: 'mono muted' }, f.type), ' · ', h('span', { class: 'muted' }, f.nullable ? 'nullable' : 'not null'),
        f.def !== null && f.def !== undefined ? h('span', { class: 'muted' }, ' · default ', h('code', null, String(f.def))) : null, f.gen ? h('span', { class: 'muted' }, ` · generated ${f.gen}`) : null,
        f.comp ? h('span', { class: 'muted' }, ' · computed ', h('code', null, f.comp)) : null, f.en ? h('span', { class: 'muted' }, ` · enum (${f.en.join(' | ')})`) : null, warn(f))),
      t.keys.length ? section('Keys', t.keys, (k) => item(k, name(k, 'span', `${k.role} (${k.parts.join(', ')})`), warn(k))) : null,
      section('Indexes', t.indexes, (x) => item(x, name(x, 'span', `${x.name}${x.unique ? ' unique' : ''} (${x.columns.join(', ')})${x.partial ? ' partial' : ''}`), warn(x), purpose(x))),
      section('Foreign keys', t.rels.filter((r) => !r.rf && !r.cl), (r) => item(r,
        name(r, 'span', `(${r.columns.join(', ')}) → `), known.has(r.to) ? go(r.to) : h('span', { class: 'mono' }, r.to), h('span', { class: 'mono' }, ` (${r.toColumns.join(', ')})`), h('span', { class: 'muted' }, ` · on delete ${r.onDelete} · on update ${r.onUpdate}`), warn(r))),
      // a relation the schema declares and its client enforces: its own section, never a foreign key
      t.rels.some((r) => r.cl) ? [...section('Relations enforced by the client', t.rels.filter((r) => r.cl), (r) => item(r,
        name(r, 'span', `(${r.columns.join(', ')}) → `), known.has(r.to) ? go(r.to) : h('span', { class: 'mono' }, r.to), h('span', { class: 'mono' }, ` (${r.toColumns.join(', ')})`), h('span', { class: 'muted' }, r.onDelete === null && r.onUpdate === null ? ' · no action stated' : ` · on delete ${r.onDelete} · on update ${r.onUpdate}`), CLIENT_PILL(), warn(r))),
        h('p', { class: 'note' }, 'Declared by the schema, enforced by the client: no foreign key in the database. The client emulates its actions (a query relation that states none, Drizzle\'s relations(), only joins); no migration states it.')] : null,
      t.rels.some((r) => r.rf) ? section('Relations no foreign key states', t.rels.filter((r) => r.rf), (r) => h('li', null, h('div', null, h('span', { class: 'mono' }, `(${r.columns.join(', ')}) → `), known.has(r.to) ? go(r.to) : h('span', { class: 'mono' }, r.to), h('span', { class: 'mono' }, ` (${r.toColumns.join(', ')})`), REFINED()),
        h('div', { class: 'srcline' }, r.why), r.at.length ? h('div', { class: 'srcline' }, r.at.join(' · ')) : null)) : null,
      section('Referenced by', by, ([o, r]) => h('li', null, go(o.name), h('span', { class: 'mono muted' }, ` (${r.columns.join(', ')}) → (${r.toColumns.join(', ')})`), r.rf ? REFINED() : r.cl ? CLIENT_PILL() : null)),
      sqList(s, t),
      conflicts.length ? [h('h2', null, `Conflicts (${conflicts.length})`), h('p', { class: 'note' }, `The declarations disagree${conflicts.some(([, c]) => c.inf) ? `, or the queries in code name a column they lack (inferred, never overriding them${s.q ? `; they attach as ${s.q.why}` : ''})` : ''}; each side is kept, none is resolved.`),
        conflicts.some(([, c]) => c.drift) ? h('p', { class: 'note' }, 'The code model and the migrations or snapshot disagree: a schema edited and no migration generated, or a migration edited by hand.') : null,
        h('ul', { class: 'links dlist' }, conflicts.map(([label, c]) => h('li', null, h('div', null, h('b', null, label), h('span', { class: 'muted' }, ` · ${c.attr}`)),
          c.values.map((v) => h('div', { class: 'srcline' }, h('span', { class: 'pill warn' }, val(c.attr, v.value)), ' ', srcs(s, v.src))))))] : null)
  }

  // ── a delta's changes: one item each, with its state, why, slice and acknowledgement ──
  const ackText = (c) => (c.ack === 'acked' ? `acknowledged by ${c.by} at ${c.at}` : c.ack === 'stale' ? `stale: acknowledged by ${c.by} at ${c.at}, edited since` : 'not acknowledged')
  function deltaItem(d, k, where) {
    const c = d.changes[k], [cls, word] = STATE[c.state]
    return h('li', { class: `dl-${cls}` },
      h('div', null, h('span', { class: 'mono' }, c.text), h('span', { class: `pill dl-${cls}` }, word), c.ack === 'stale' ? h('span', { class: 'pill dl-stale' }, 'stale') : null, c.origin === 'unplanned' ? h('span', { class: 'pill d-unpl' }, 'unplanned, kept') : null),
      c.after ? h('div', { class: 'srcline' }, 'as: ', h('code', null, c.after)) : null,
      c.diffs.length ? h('div', { class: 'srcline chgline' }, `planned → built: ${c.diffs.join('; ')}`) : null,
      c.proposed.length ? h('div', { class: 'srcline' }, `proposed: ${c.proposed.join('; ')}`) : null,
      c.warn ? h('div', { class: 'srcline err' }, `⚠ ${c.warn}`) : null,
      c.src.length ? h('div', { class: 'srcline' }, 'in the code: ', c.src.flatMap((x, j) => [j ? ' · ' : null, h('code', null, x)])) : null,
      h('div', { class: 'srcline' }, `why: ${c.why}`),
      h('div', { class: 'srcline' }, c.slice !== null ? `slice ${c.slice} · ` : 'no slice yet · ', h('span', { class: c.ack === 'acked' ? null : 'dlack' }, ackText(c)), ackBtn(d, [k], c.ack !== 'acked', where, c.ack === 'acked' ? 'Unacknowledge' : c.ack === 'stale' ? 'Acknowledge again' : 'Acknowledge')))
  }
  const unplItem = (d, j) => { const u = d.unplanned[j]; return h('li', { class: 'dl-unpl' }, h('div', null, h('span', { class: 'mono' }, u.target), h('span', { class: 'pill d-unpl' }, 'not in the plan')), h('div', { class: 'srcline' }, u.text), u.was.length ? h('div', { class: 'srcline' }, u.was.join('; ')) : null) }
  // served only, and only for a delta beside the specs: the server writes the acknowledgement
  // its answer is said beside it: what was written, or why not (with a Reload when the file changed)
  function ackBtn(d, ks, on, where, label) {
    if (!SERVE || !d.ackable || !ks.length) return null
    const ctl = `delta-ack-${where}${ks.length === 1 ? ks[0] : 'all'}`, said = st.dlStatus && st.dlStatus.ctl === ctl ? st.dlStatus : null
    return [h('button', { class: 'linkbtn dlbtn', 'data-ctl': ctl, title: on ? 'Write an acknowledgement into the delta: who, when, and the hash of the change as it is now' : 'Remove the acknowledgement from the delta', onclick: () => ack(d, ks, on, ctl) }, label),
      said ? h('span', { class: `dlstatus${said.conflict ? ' err' : ''}`, role: 'status', 'data-status-for': ctl }, said.text, said.conflict ? [' ', h('button', { class: 'linkbtn', 'data-ctl': 'delta-reload', title: 'Load the page again, with the delta as it is on disk now', onclick: reload }, 'Reload')] : null) : null]
  }
  async function ack(d, ks, on, ctl) {
    const say = (text, conflict = false) => { st.dlStatus = { ctl, text, conflict } }
    say('Saving…')
    try {
      const r = await fetch('/api/delta', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-grimoire-token': SERVE.token }, body: JSON.stringify({ repo: d.repo, path: d.path, base: d.hash, ids: ks.map((k) => d.changes[k].id), ack: on }) })
      const j = await r.json().catch(() => ({}))
      if (r.ok) {
        d.hash = j.hash
        for (const x of j.changes || []) { const c = d.changes.find((y) => y.id === x.id); if (c) Object.assign(c, { ack: x.ack ? 'acked' : null, by: x.ack ? x.ack.by : null, at: x.ack ? x.ack.at : null }) }
        say(`${on ? 'Acknowledged' : 'Acknowledgement removed'}: ${plural(ks.length, 'change')}, written to ${d.shown}`)
      } else if (r.status === 409) say('Not saved: the delta changed on disk since this page was loaded. Reload it to see it as it is now, then acknowledge again.', true)
      else say(`Not saved: ${j.error || `HTTP ${r.status}`}`)
    } catch (e) { say(`Not saved: the server is not answering (${e.message})`) }
    rerender()
  }
  // the delta in a store: its legend, its counts, every change it carries here, acknowledging them all
  function deltaPanel(s) {
    const d = s.delta, ks = s.dl.ks, us = s.dl.us
    const n = (st8) => ks.filter((k) => d.changes[k].state === st8).length
    const open = ks.filter((k) => d.changes[k].ack !== 'acked')
    return [
      h('div', { class: 'legend dlegend chlegend', role: 'note', 'aria-label': 'Delta legend' }, h('b', null, 'Delta:'),
        h('span', null, h('i', { class: 'chsw d-prop' }), 'proposed (dashed)'), h('span', null, h('i', { class: 'chsw d-rm' }), h('s', null, 'proposed removal')), h('span', null, h('i', { class: 'chsw d-pend' }), 'proposed change: now → planned'),
        h('span', null, h('i', { class: 'chsw d-built' }), 'planned and built'), h('span', null, h('i', { class: 'chsw d-diff' }), 'built differently: planned → built'),
        h('span', null, h('i', { class: 'chsw d-unpl' }), 'not in the plan'), h('span', null, h('i', { class: 'chsw dl-stale' }), 'acknowledgement stale')),
      h('div', { class: 'toolbar' }, h('span', { class: 'muted' }, `${n('planned-built')} planned and built · ${n('pending')} pending · ${n('built-differently')} built differently${d.unplWhy ? '' : ` · ${us.length} not in the plan`} · ${ks.length - open.length} of ${ks.length} acknowledged`),
        open.length ? ackBtn(d, open, true, 's', `Acknowledge all ${plural(open.length, 'change')} not acknowledged in this store`) : null),
      h('details', { class: 'problems dlchanges', open: st.dlOpen === false ? null : 'open', ontoggle: (e) => { st.dlOpen = e.target.open } }, h('summary', null, `Changes in this store (${ks.length})${us.length ? `, and ${us.length} not in the plan` : ''}`),
        h('ul', { class: 'links dlist' }, ks.map((k) => deltaItem(d, k, 'l')), us.map((j) => unplItem(d, j))))]
  }
  // the delta as a whole, above the stores: which, for which design, and what cannot be drawn
  function deltaHead(d) {
    if (d.errors.length) return h('div', { class: 'callout callout-danger banner' }, h('div', { class: 'callout-title' }, `${d.shown} does not validate (${plural(d.errors.length, 'problem')}): nothing drawn`), h('ul', { class: 'links' }, d.errors.map((e) => h('li', null, e))))
    const outside = d.changes.map((c, k) => [c, k]).filter(([c]) => c.store < 0)
    const k = (f) => d.changes.filter(f).length
    return h('div', { class: 'callout banner dlhead' },
      h('div', { class: 'callout-title' }, 'Delta ', h('span', { class: 'mono' }, d.shown)),
      h('p', null, 'For ', h('code', null, d.spec), `: ${plural(d.changes.length, 'change')} · ${k((c) => c.state === 'planned-built')} planned and built · ${k((c) => c.state === 'pending')} pending · ${k((c) => c.state === 'built-differently')} built differently${d.unplWhy ? '' : ` · ${d.unplanned.length} not in the plan`} · ${k((c) => c.ack === 'acked')} acknowledged · ${k((c) => c.ack === 'stale')} stale`),
      d.unplWhy ? h('p', { class: 'note' }, `Not in the plan: not listed, ${d.unplWhy}.`) : null,
      !SERVE ? h('p', { class: 'note' }, 'Read-only snapshot. To acknowledge changes, serve the page: ', h('code', null, 'graph.mjs serve')) : !d.ackable ? h('p', { class: 'note' }, 'This delta is not beside the specs of a repository (docs/specs/<name>.delta.json): acknowledge it by editing the file.') : null,
      outside.length ? [h('p', { class: 'note' }, `Not drawn: their store is not in the model (${outside.length})`), h('ul', { class: 'links dlist' }, outside.map(([, i]) => deltaItem(d, i, 'o')))] : null)
  }

  // ── a store's declarations, and the change overlay's head (its legend, its counts), for both drawings ──
  function declList(s) {
    return [h('ul', { class: 'links decls' }, s.decls.map((d) => h('li', null, h('span', { class: 'pill' }, d.kind), ' ', h('span', { class: 'mono muted' }, d.extractor), ' · ',
      d.stopped ? h('span', { class: 'err' }, 'replayed to ', srcEl(s, d.stopped), `: ${d.error}`) : d.status === 'not-read' ? h('span', { class: 'err' }, `not read: ${d.label}`) : d.label, ' · ', srcEl(s, d.at),
      d.notes && d.notes.length ? h('div', { class: 'note' }, d.notes.join(' · ')) : null))),
      // the enums a code model declares
      s.enums && s.enums.length ? h('ul', { class: 'links decls' }, s.enums.map((en) => h('li', null, h('span', { class: 'pill' }, 'enum'), ' ', h('b', { class: 'mono' }, en.name), h('span', { class: 'mono muted' }, ` ${en.values.join(' | ')}`), ' · ', srcs(s, en.src)))) : null]
  }
  function changesHead(s, ghost) {
    if (!s.ov) return null
    const k = s.ch.n
    return [
      h('div', { class: 'legend dlegend chlegend', role: 'note', 'aria-label': 'Change overlay legend' }, h('b', null, `Changes since ${REF}:`),
        h('span', null, h('i', { class: 'chsw add' }), 'added'), h('span', null, h('i', { class: 'chsw del' }), h('s', null, 'removed'), ` ${ghost}`),
        h('span', null, h('i', { class: 'chsw mod' }), 'modified: before → after'), h('span', null, h('i', { class: 'chsw ren' }), 'possible rename, linked, never decided')),
      h('div', { class: 'toolbar' }, s.ch.store === 'added' ? h('span', { class: 'pill add' }, `store added since ${REF}`) : null, h('span', { class: 'muted' }, `${k.added} added · ${k.removed} removed · ${k.modified} modified · ${plural(k.renames, 'possible rename')}`), ...s.ch.attrs.map((a) => h('span', { class: 'pill mod' }, a))),
      s.ch.renames.length ? h('ul', { class: 'links renames' }, s.ch.renames.map((r) => h('li', { class: 'ch-ren' }, r.text))) : null]
  }

  // ── a key-value store: a key card per table, not an ERD (no foreign key to draw; keys, indexes,
  // TTL and stream to show). A card holds what a passport would: each element with the files that
  // declare it (on hover), the table's declarations linked, its conflicts with both sides, and under an
  // overlay its marks (the ERD's classes, on rows), its before → after, the delta changes it carries.
  const ROLE = { partition: 'PK', sort: 'SK', ttl: 'TTL', primary: 'PK', unique: 'UQ' }
  const onOff = (v) => (v === true ? 'on' : v === false ? 'off' : 'not said')
  const projOf = (x) => (x.projection === 'INCLUDE' && x.include && x.include.length ? `INCLUDE (${x.include.join(', ')})` : x.projection || 'projection not said')
  // a value no file states (a Terraform value from another configuration's output, the environment, a
  // data source), kept as its expression: drawn as unknown
  const UNK = 'unknown: no file states it (another configuration\'s output, the environment, a data source…): shown as its expression, never guessed'
  const mark = (v) => (typeof v === 'string' && v.includes('${') ? h('span', { class: 'unk', title: UNK }, v) : v)
  function keyCard(s, ti) {
    const t = s.tables[ti]
    const declared = t.fields.filter((f) => !f.code) // what the declarations type; the item's own fields apart
    const types = new Map(declared.map((f) => [f.name, f.type]))
    const typed = (a) => `${a} ${types.get(a) || '?'}`
    const ov = (x) => !!(s.ov && x.ch)
    const cls = (x) => (ov(x) ? ` ch-${CLS[x.ch]}` : s.dv && x.dl ? ` dl-${x.dl.s}${x.dl.gone ? ' gone' : ''}` : '')
    const struck = (x) => (ov(x) && x.ch === 'removed') || struckD(s, x)
    const dWord = (x) => (x.dl.gone && x.dl.s === 'built' ? 'removed as planned' : x.dl.gone ? 'removed, not in the plan' : DSAY[x.dl.s])
    const cfs = (x) => x.cf || []
    const pills = (x) => [ov(x) ? h('span', { class: `pill ${CLS[x.ch]}` }, SINCE[x.ch]) : null, s.dv && x.dl ? h('span', { class: `pill d-${x.dl.s}` }, dWord(x)) : null, stale(s, x) ? h('span', { class: 'pill dl-stale', title: 'acknowledgement stale: the change was edited after it was acknowledged' }, 'stale') : null,
      cfs(x).length ? h('span', { class: 'pill warn', title: cfs(x).map((c) => cfTip(s, c)).join('\n') }, `≠ ${cfs(x).map((c) => c.attr).join(', ')}`) : null]
    const was = (x) => (x.was && x.was.length && (s.ov || s.dv) ? h('div', { class: 'srcline chgline' }, s.ov ? `was: ${x.was.join(' · ')}` : x.was.join(' · ')) : null)
    const where = (x) => ((x.src || []).length ? x.src.map((p) => srcText(s, p)).join(' · ') : x.bsrc && x.bsrc.length ? `at the base: ${x.bsrc.map((p) => bsrcText(s, p)).join(' · ')}` : s.dv && x.dl && x.dl.s === 'prop' ? 'proposed: not in the code yet' : null)
    const row = (x, mk, ...body) => rowWith(x, mk, null, ...body)
    const rowWith = (x, mk, extra, ...body) => h('li', { class: `krow${cls(x)}`, title: where(x) }, h('span', { class: `mkl k-${mk.toLowerCase()}` }, mk), h('span', { class: `mono${struck(x) ? ' struck' : ''}` }, ...body), ...pills(x), was(x), extra)
    const keys = t.keys.map((k) => row(k, ROLE[k.role] || k.role, mark(k.role === 'ttl' ? `${k.parts.length ? k.parts.join(', ') : 'no attribute'} · ${typeof k.enabled === 'string' ? k.enabled : onOff(k.enabled)}` : k.parts.map(typed).join(' + '))))
    // the access patterns (data/access.mjs, inferred): each index with the functions querying it, or a lead
    const A = t.acc || null
    const HOW = (DD.access && DD.access.how) || []
    const howOf = (f) => (f.h || []).map((i) => HOW[i]).join(' · ')
    const fnEl = (f) => h('span', { class: 'kfn', title: `${howOf(f)}${f.lines.length ? `\n${f.lines.length === 1 ? 'the call at line' : 'the calls at lines'} ${f.lines.join(', ')}` : ''}${f.c !== null && f.c !== undefined ? `\n${plural(f.c, 'caller')} in the index` : ''}` }, h('b', { class: 'mono' }, f.n), h('span', { class: 'muted' }, ` ${f.ops.join(' · ')}${f.w.length ? ` (writes ${f.w.join(', ')}${f.wm ? ` and ${f.wm} more` : ''})` : ''} `), srcEl(s, f.at), f.test ? h('span', { class: 'muted' }, ' (test code)') : null)
    const FAN = (n) => `${plural(n, 'call')} name${n === 1 ? 's' : ''} it but could reach too many tables to say which: counted, not attributed`
    const accOf = (x) => {
      const ix = A && A.ix.find((i) => i.n === x.name)
      if (!ix || (!ix.q.length && !ix.lead && !ix.sp)) return null
      return h('div', { class: `srcline kacc${ix.lead && !ix.q.length ? ' lead' : ''}` }, ix.lead ? h('span', { class: 'pill warn', title: ix.lead }, ix.q.length ? 'no access outside test code (lead)' : 'no access found (lead)') : null,
        ix.q.length ? [h('span', { class: 'muted' }, ix.lead ? ' queried by ' : 'queried by '), ...ix.q.flatMap((f, k) => [k ? ' · ' : null, fnEl(f)]), ix.more ? h('span', { class: 'muted' }, ` and ${plural(ix.more, 'more function')}`) : null]
          : ix.lead ? h('span', { class: 'muted' }, ` ${ix.lead.replace(/^[^:]*: /, '')}`) : null,
        ix.sp ? h('span', { class: 'muted' }, `${ix.q.length || ix.lead ? ' · ' : ''}${FAN(ix.sp)}`) : null)
    }
    const idx = t.indexes.map((x) => rowWith(x, x.kind === 'lsi' ? 'LSI' : x.kind === 'gsi' ? 'GSI' : 'IDX', [accOf(x), ...(purpose(x) || [])], mark(x.name), h('span', { class: 'muted' }, mark(` · ${[x.partition && x.partition.length ? `PK ${x.partition.map(typed).join(' + ')}` : null, x.sort && x.sort.length ? `SK ${x.sort.map(typed).join(' + ')}` : null, x.kind ? projOf(x) : `(${x.columns.join(', ')})`].filter(Boolean).join(' · ')}`))))
    const rwMark = (f) => (f.wr && f.r ? 'RW' : f.wr ? 'W' : f.r ? 'R' : '?')
    const rw = A ? A.rw.map((f) => h('li', { class: `krow kfnrow${f.test ? ' test' : ''}` }, h('span', { class: `mkl k-${f.wr ? 'w' : f.r ? 'r' : 'u'}`, title: f.u ? 'a call of unknown kind: neither a read nor a write said' : null }, rwMark(f)), fnEl(f), h('span', { class: 'muted' }, ` · ${howOf(f)}`))) : []
    const attrs = declared.map((f) => row(f, 'A', mark(f.name), h('span', { class: 'muted' }, ` ${f.type || '?'}`)))
    // the item: the bound types' fields as stored, a tree by dotted path, each key attribute marked
    const keyOf = new Map(t.keys.filter((k) => k.role !== 'ttl').flatMap((k) => k.parts.map((p) => [p, ROLE[k.role] || k.role])))
    const said = (i) => `${i.raw || i.kind}${i.nul ? ' · nullable' : ''}${i.def ? ` · default ${i.def}` : ''}${i.vals && !/^['"]/.test(i.raw || '') ? ` (${i.vals.join(' | ')})` : ''}`
    const shapeMark = (i) => (i.kind === 'list' ? '[ ]' : i.kind === 'map' ? '{ }' : i.kind === 'object' ? '{…}' : i.kind === 'enum' ? 'E' : '·')
    const items = t.fields.filter((f) => f.it).map((f) => {
      const depth = Math.min(6, f.name.split('.').length - 1), leaf = depth ? f.name.slice(f.name.lastIndexOf('.') + 1) : f.name
      return h('li', { class: `krow d${depth}${cls(f)}`, title: `${f.name}${where(f) ? `\n${where(f)}` : ''}` }, h('span', { class: `mkl k-${keyOf.has(f.name) ? keyOf.get(f.name).toLowerCase() : 'i'}` }, keyOf.get(f.name) || shapeMark(f.it[0])),
        h('span', { class: `mono${struck(f) ? ' struck' : ''}` }, leaf), h('span', { class: 'muted' }, ` ${f.it.length === 1 ? said(f.it[0]) : f.it.map((i) => `${i.t}: ${said(i)}`).join(' · ')}`), ...pills(f), was(f))
    })
    const itemTypes = [...new Set(t.fields.flatMap((f) => (f.it || []).map((i) => i.t)))]
    // how code pairs each type with this table: below convention dashed, its rivals listed
    const binds = (t.bound || []).map((b) => h('div', { class: `kbind${b.dash ? ' dash' : ''}`, 'data-conf': b.conf },
      h('div', null, h('b', { class: 'mono' }, b.type), ' ', h('span', { class: `pill c-${b.conf}`, title: b.dash ? 'below convention: a lead, read the code before relying on it' : 'a convention the code and the infra both state' }, b.conf), h('span', { class: 'muted' }, ` ${b.how}${b.sites > 1 ? ` · ${b.sites} sites` : ''}`)),
      h('div', { class: 'srcline' }, h('span', { class: 'muted' }, 'declared '), srcEl(s, b.at)),
      b.ev.map((x) => h('div', { class: 'srcline' }, h('span', { class: 'muted' }, `${x.what} `), h('span', { class: 'mono' }, x.text), ' ', srcEl(s, x.src), x.test ? h('span', { class: 'muted' }, ' (test code)') : null)),
      b.riv.length ? h('div', { class: 'srcline' }, h('span', { class: 'muted' }, 'rivals: '), b.riv.flatMap((r, k) => [k ? ' · ' : '', h('span', { class: 'mono' }, r.table), h('span', { class: 'muted' }, ` (${r.conf}, ${r.how})`)])) : null))
    const lg = t.lg
    const lgConflicts = lg ? lg.cf : []
    const conflicts = [...[[`table ${t.name}`, t], ...t.fields.map((f) => [`attribute ${f.name}`, f]), ...t.keys.map((k) => [`${ROLE[k.role] || k.role} (${k.parts.join(', ')})`, k]), ...t.indexes.map((x) => [`index ${x.name}`, x])].flatMap(([label, x]) => cfs(x).map((c) => [label, c])),
      ...(A ? A.cf.map((c) => [`written ${c.label.slice(t.name.length + 1)} (inferred)`, c]) : [])]
    const as = [...new Set((t.src || []).map((p) => p[2]).filter(Boolean))]
    const dks = s.dv ? s.dl.ks.filter((k) => s.delta.changes[k].tbl === ti) : [], dus = s.dv ? s.dl.us.filter((j) => s.delta.unplanned[j].tbl === ti) : []
    return h('article', { class: `kcard${cls(t)}`, 'data-tbl': String(ti), 'aria-label': `${t.name}: ${plural(t.keys.length, 'key')}, ${plural(t.indexes.length, 'index', 'indexes')}, ${plural(t.fields.length, 'attribute')}${conflicts.length ? `, ${plural(conflicts.length, 'conflict')}` : ''}` },
      h('header', { class: 'khead' }, h('span', { class: 'tdot t-database' }), h('b', { class: `kname mono${struck(t) ? ' struck' : ''}` }, t.name),
        t.nt ? h('span', { class: 'pill unk', title: 'a part of the name is unknown (each {…}): its template, the literal parts kept, never guessed' }, 'name template') : null,
        lg ? h('span', { class: `pill${lgConflicts.length ? ' warn' : ''}`, title: `one logical table with ${lg.members.join(', ')} (${lg.via})${lgConflicts.length ? `: ${plural(lgConflicts.length, 'conflict')} across them` : ''}` }, `≡ ${plural(lg.members.length, 'declaration')}`) : null,
        lg && lg.rf ? REFINED('one logical table by a refine file\'s equivalence: re-checked on every render, never extracted') : null,
        h('span', { class: 'pill' }, mark(t.billing || 'billing not said')), h('span', { class: 'pill' }, mark(t.stream ? `stream ${t.stream}` : 'no stream')),
        conflicts.length ? h('span', { class: 'pill warn', title: 'the declarations disagree: each side is kept, none is resolved' }, `≠${conflicts.length}`) : null, ...pills(t).slice(0, 3)),
      as.length ? h('div', { class: 'kas muted' }, as.join(' · ')) : null,
      was(t),
      h('ul', { class: 'krows' }, keys),
      t.indexes.length ? [h('div', { class: 'ksub' }, `Indexes (${t.indexes.length})`), h('ul', { class: 'krows' }, idx)] : null,
      h('div', { class: 'ksub' }, `Attributes (${declared.length})`), h('ul', { class: 'krows kattrs' }, attrs),
      items.length ? [h('div', { class: 'ksub' }, `Item (${plural(items.length, 'field')}, as ${itemTypes.join(' and ')} ${itemTypes.length === 1 ? 'stores it' : 'store them'})`), h('ul', { class: 'krows kitem', 'aria-label': `${t.name}: the item's fields` }, items)] : null,
      binds.length ? [h('div', { class: 'ksub' }, `Bound item types (${binds.length})`), ...binds] : null,
      A ? [h('div', { class: 'ksub' }, `Reads and writes (${plural(rw.length + (A.rwMore || 0), 'function')}, from their key-value calls: inferred)`), rw.length ? h('ul', { class: 'krows kaccess', 'aria-label': `${t.name}: the functions reading and writing it` }, rw) : h('p', { class: 'muted' }, 'no key-value call found reaching this table'),
        A.rwMore ? h('p', { class: 'muted' }, `… and ${plural(A.rwMore, 'more function')} (graph_data lists the first ones)`) : null,
        A.sp ? h('p', { class: 'muted' }, `+ ${plural(A.sp, 'call')} that could reach this table among too many to say which: counted, not listed`) : null, A.note ? h('p', { class: 'note' }, A.note) : null] : null,
      t.lnote ? h('p', { class: 'note' }, t.lnote) : null,
      t.un ? h('p', { class: 'note unused' }, t.un) : null,
      lg ? [h('div', { class: `ksub${lgConflicts.length ? ' warn' : ''}` }, `One logical table: ${plural(lg.members.length, 'declaration')}${lgConflicts.length ? `, ${plural(lgConflicts.length, 'conflict')} across them` : ''}`),
        h('div', { class: 'srcline' }, `${lg.members.join(' + ')} (${lg.via}): their differences are conflicts, each side kept`),
        lgConflicts.length ? h('ul', { class: 'links dlist' }, lgConflicts.map((c) => h('li', null, h('div', null, h('b', null, c.label), h('span', { class: 'muted' }, ` · ${c.attr}`)),
          c.values.map((v) => h('div', { class: 'srcline' }, h('span', { class: 'pill warn' }, val(c.attr, v.value)), ' ', srcs(s, v.src)))))) : null] : null,
      h('div', { class: 'ksub' }, 'Declared at'), h('div', { class: 'srcline' }, ov(t) && t.ch === 'removed' ? ['at the base: ', bsrcs(s, t.bsrc)] : s.dv && t.dl && (t.dl.gone || t.dl.s === 'prop') ? (t.dl.gone ? ['at the base: ', bsrcs(s, t.bsrc)] : 'proposed: not in the code yet') : srcs(s, t.src)),
      conflicts.length ? [h('div', { class: 'ksub warn' }, `Conflicts (${conflicts.length}): each side kept, none resolved`),
        h('ul', { class: 'links dlist' }, conflicts.map(([label, c]) => h('li', null, h('div', null, h('b', null, label), h('span', { class: 'muted' }, ` · ${c.attr}`)),
          c.values.map((v) => h('div', { class: 'srcline' }, h('span', { class: 'pill warn' }, val(c.attr, v.value)), ' ', srcs(s, v.src)))))),
        A && A.cfMore ? h('p', { class: 'muted' }, `… and ${A.cfMore} more written attribute${A.cfMore === 1 ? '' : 's'} the item does not state`) : null] : null,
      dks.length || dus.length ? [h('div', { class: 'ksub' }, `Delta: ${plural(dks.length, 'change')}${dus.length ? `, ${dus.length} not in the plan` : ''}`), h('ul', { class: 'links dlist' }, dks.map((k) => deltaItem(s.delta, k, 'p')), dus.map((j) => unplItem(s.delta, j)))] : null)
  }
  function cardsView(s, n) {
    const back = h('div', { class: 'seg', role: 'group', 'aria-label': 'Drawn as' }, h('button', { 'data-ctl': 'data-kv-diagram', 'aria-pressed': 'false', disabled: s.ov || s.dv ? 'disabled' : null, title: s.ov || s.dv ? 'the diagram does not draw an overlay yet: turn it off to see the diagram' : null, onclick: () => { st.kvMode = { ...(st.kvMode || {}), [n]: 'diagram' }; st.dataSel = null; rerender(false) } }, 'Diagram'), h('button', { 'data-ctl': 'data-kv-cards', 'aria-pressed': 'true' }, 'Cards'))
    const q = lower(st.q.trim())
    const hit = (t) => !q || lower(t.name).includes(q) || t.fields.some((f) => lower(f.name).includes(q)) || t.indexes.some((x) => lower(x.name).includes(q)) || (t.bound || []).some((b) => lower(b.type).includes(q)) || (t.acc ? t.acc.rw : []).some((f) => lower(f.n).includes(q))
    const shown = s.tables.map((t, i) => [t, i]).filter(([t]) => hit(t))
    const legend = h('div', { class: 'legend dlegend' }, h('span', null, h('span', { class: 'mkl k-pk' }, 'PK'), 'partition key'), h('span', null, h('span', { class: 'mkl k-sk' }, 'SK'), 'sort key (several attributes: a multi-attribute key)'),
      h('span', null, h('span', { class: 'mkl k-ttl' }, 'TTL'), 'time to live: on, off or not said'), h('span', null, h('span', { class: 'mkl k-gsi' }, 'GSI'), h('span', { class: 'mkl k-lsi' }, 'LSI'), 'global and local secondary indexes, with their keys and projection'),
      h('span', null, h('span', { class: 'pill warn' }, 'a ≠ b'), ' the declarations disagree, both values kept'))
    return h('section', null,
      h('div', { class: 'toolbar' }, h('b', { class: 'mono' }, s.id), h('span', { class: 'pill' }, s.dialect), h('span', { class: 'muted' }, s.summary), back, q ? h('span', { class: 'muted' }, `${plural(shown.length, 'table')} of ${s.tables.length} match “${st.q.trim()}”`) : null),
      s.ov || s.dv ? h('p', { class: 'note', 'data-ctl': 'data-kv-overlay' }, 'The overlay is drawn on the cards: the diagram does not draw an overlay yet.') : null,
      h('details', { class: 'problems' }, h('summary', null, `Read from ${plural(s.decls.length, 'declaration')}: each a table declaration (a CreateTable input, a template's table resource, a Terraform module as a Terragrunt configuration or a tfvars file sets it), references kept unresolved, unknown values never guessed`), declList(s)),
      legend, changesHead(s, '(a removed table drawn as a struck card)'), s.dv ? deltaPanel(s) : null,
      h('div', { class: 'kcards', id: 'data-cards', role: 'list', 'aria-label': `${s.id}: ${plural(shown.length, 'key card')}` }, shown.map(([, i]) => keyCard(s, i))),
      h('p', { class: 'note' }, 'Read from the files that declare each table (CreateTable inputs, CloudFormation, SAM and Serverless templates, Terraform modules evaluated with the Terragrunt inputs or tfvars that set them), never from a database. A table two files declare is one card citing both; where they disagree, both values are kept. A reference (!Ref, !Sub, ${…}) is shown as written, never evaluated; a Terraform value no file states (another configuration\'s output, the environment) is shown as ${its expression}, and a name with such a part as its template ({…} for each unknown part), never guessed. Hover a row for the path:line that declares it. A map, not the database: read the code at the path:line.'))
  }

  // the selected delta's changes on a key space, with their states (no overlay is drawn on its card)
  const KS_STATE = { 'planned-built': 'planned and built', pending: 'pending', 'built-differently': 'built differently' }
  function ksDelta(n) {
    const d = DL[st.deltaSel]
    if (!d || (d.errors && d.errors.length)) return null
    const rs = (d.changes || []).filter((c) => c.store === n), us = (d.unplanned || []).filter((u) => u.store === n)
    if (!rs.length && !us.length) return null
    return [h('div', { class: 'ksub' }, `Delta ${d.shown}: ${plural(rs.length, 'change')}${us.length ? `, ${us.length} not in the plan` : ''}`),
      h('ul', { class: 'links dlist', 'data-ctl': 'data-ks-delta' }, rs.map((c) => h('li', null, h('span', { class: `pill d-${(STATE[c.state] || ['pend'])[0]}` }, KS_STATE[c.state] || c.state), ' ', h('b', { class: 'mono' }, c.id), ' ', h('span', { class: 'mono' }, c.text), c.diffs && c.diffs.length ? h('div', { class: 'srcline muted' }, c.diffs.join(' · ')) : null, c.warn ? h('div', { class: 'srcline warn' }, c.warn) : null)),
        us.map((u) => h('li', null, h('span', { class: 'pill warn' }, 'not in the plan'), ' ', h('span', { class: 'mono' }, u.text))))]
  }

  // ── a key-value cache's key space: a card, its templates as a prefix tree ──
  function keyspaceView(s, n) {
    const K = s.ks
    const q = lower(st.q.trim())
    const fnEl = (f) => h('span', { class: 'kfn', title: `${f.k.join(', ')}${f.lines.length ? `\n${f.lines.length === 1 ? 'the call at line' : 'the calls at lines'} ${f.lines.join(', ')}` : ''}${f.c !== null && f.c !== undefined ? `\n${plural(f.c, 'caller')} in the index` : ''}` }, h('span', { class: `mkl k-${f.wr ? 'w' : 'r'}` }, f.wr && f.r ? 'RW' : f.wr ? 'W' : 'R'), ' ', h('b', { class: 'mono' }, f.n), h('span', { class: 'muted' }, ` ${f.k.join(', ')} `), srcEl(s, f.at), f.c !== null && f.c !== undefined ? h('span', { class: 'muted' }, ` · ${plural(f.c, 'caller')}`) : null)
    const hit = (t) => !q || lower(t.n).includes(q) || t.f.some(([n]) => lower(n).includes(q)) || t.rw.some((f) => lower(f.n).includes(q)) || (t.type && lower(t.type).includes(q))
    const shown = new Set(K.tpl.map((t, i) => [t, i]).filter(([t]) => hit(t)).map(([, i]) => i))
    const I = K.inst
    const val = (v) => (v === null || v === undefined ? 'not stated' : typeof v === 'object' && v.expr ? v.expr : String(v))
    const unk = (v) => (v && typeof v === 'object' && v.expr ? h('span', { class: 'unk', title: UNK }, v.expr) : val(v))
    const head = I
      ? h('header', { class: 'khead kshead' }, h('span', { class: 'tdot t-database' }), h('b', { class: 'kname mono' }, I.label), h('span', { class: 'pill' }, I.kind),
        h('span', { class: 'pill' }, 'engine ', unk(I.engine), I.version ? [' ', unk(I.version)] : null), h('span', { class: 'pill' }, `modules ${I.modules.length ? I.modules.join(', ') : 'none stated'}`),
        h('span', { class: `pill${I.lead ? ' warn' : ''}`, title: I.lead || null }, 'maxmemory-policy ', unk(I.eviction)), h('span', { class: 'pill' }, 'persistence ', unk(I.persistence)),
        I.notifications !== null ? h('span', { class: 'pill' }, 'keyspace notifications ', unk(I.notifications)) : null, I.databases !== null ? h('span', { class: 'pill' }, 'databases ', unk(I.databases)) : null)
      : h('header', { class: 'khead kshead' }, h('span', { class: 'tdot t-database' }), h('b', { class: 'kname mono' }, s.id), h('span', { class: 'pill inferred', title: 'no infrastructure or Compose file wires an instance to this repository: its own key space, inferred' }, 'inferred: no instance wired'))
    // a template's row: its prefix-tree segment, type badge, fields, lifetime or lead, indexes, conflict
    const tplRow = (seg, depth, ti) => {
      const t = ti >= 0 ? K.tpl[ti] : null
      if (!t) return h('li', { class: `krow kseg d${Math.min(depth, 6)}` }, h('span', { class: 'mono muted' }, seg))
      const cfTitle = t.cf.map((c) => `${c.attr}: ${c.values.map((v) => `${v.value} (${v.src.map((p) => srcText(s, p)).join(', ')})`).join(' ≠ ')}`).join('\n')
      return h('li', { class: `krow ktpl d${Math.min(depth, 6)}${t.cf.length ? ' cf' : ''}`, 'data-tpl': String(ti), title: `${t.n}\n${t.src.map((p) => srcText(s, p)).join(' · ')}` },
        h('span', { class: `mkl k-${(t.type || 'u').split(' ')[0].toLowerCase()}` }, t.type || '?'), h('span', { class: 'mono' }, seg), h('span', { class: 'mono muted' }, `  ${t.n}`),
        t.cf.length ? h('span', { class: 'pill warn', title: `the commands disagree on its type (WRONGTYPE at run time): ${cfTitle}` }, `≠ ${t.cf.map((c) => c.values.map((v) => v.value).join(' ≠ ')).join('; ')}`) : null,
        t.ttl ? h('span', { class: 'pill', title: t.ttl[1].map((p) => srcText(s, p)).join(' · ') }, `TTL ${t.ttl[0]}`) : t.lead ? h('span', { class: 'pill warn', title: K.say.noExpiry }, 'no expiry found (lead)') : null,
        t.ix.length ? h('span', { class: 'pill', title: 'search indexes whose PREFIX covers it' }, `indexed: ${t.ix.join(', ')}`) : null,
        t.f.length ? h('div', { class: 'srcline kfields' }, h('span', { class: 'muted' }, 'fields '), t.f.flatMap(([n, how, src], k) => [k ? ' · ' : null, h('span', { class: 'mono', title: `${how === 'path' ? 'JSON path' : how === 'stream' ? 'stream entry field' : 'hash field'}: ${src.map((p) => srcText(s, p)).join(' · ')}` }, n)])) : null,
        t.gr.length ? h('div', { class: 'srcline' }, h('span', { class: 'muted' }, 'consumer groups '), t.gr.flatMap(([n, cons, made, src], k) => [k ? ' · ' : null, h('span', { class: 'mono', title: src.map((p) => srcText(s, p)).join(' · ') }, n), cons.length ? h('span', { class: 'muted' }, ` (${cons.join(', ')})`) : null])) : null,
        t.globs.length ? h('div', { class: 'srcline muted' }, `read by globs ${t.globs.join(', ')}`) : null,
        t.rw.length ? h('ul', { class: 'links kaccess', 'aria-label': `${t.n}: the functions reading and writing it` }, t.rw.map((f) => h('li', null, fnEl(f)))) : null,
        t.cf.length ? h('ul', { class: 'links dlist' }, t.cf.map((c) => h('li', null, h('b', null, c.attr), c.values.map((v) => h('div', { class: 'srcline' }, h('span', { class: 'pill warn' }, v.value), ' ', srcs(s, v.src)))))) : null)
    }
    const rows = K.tree.filter(([, , ti]) => ti < 0 ? K.tree.some(([, , tj]) => tj >= 0 && shown.has(tj)) : shown.has(ti)).map(([seg, depth, ti]) => tplRow(seg, depth, ti))
    const ixCard = (x) => h('article', { class: `kcard kix${x.lead ? ' lead' : ''}`, 'aria-label': `index ${x.n}` },
      h('header', { class: 'khead' }, h('span', { class: 'mkl k-idx' }, 'FT'), h('b', { class: 'kname mono' }, x.n), x.decl ? h('span', { class: 'pill' }, `ON ${x.on}`) : h('span', { class: 'pill inferred' }, 'its creation not read'),
        x.pre.length ? h('span', { class: 'pill' }, `PREFIX ${x.pre.join(' ')}`) : null, x.filter ? h('span', { class: 'pill', title: 'its expression is not kept' }, 'FILTER') : null,
        x.lead ? h('span', { class: 'pill warn', title: K.say.noQuery }, 'no access found (lead)') : h('span', { class: 'pill' }, plural(x.q.length, 'function querying it', 'functions querying it')), x.cf.length ? h('span', { class: 'pill warn' }, `≠${x.cf.length}`) : null),
      x.f.length ? h('ul', { class: 'krows' }, x.f.map(([n, as, type, opts, src]) => h('li', { class: 'krow', title: src.map((p) => srcText(s, p)).join(' · ') }, h('span', { class: 'mkl k-a' }, type || '?'), h('span', { class: 'mono' }, n), as ? h('span', { class: 'muted' }, ` AS ${as}`) : null, opts.length ? h('span', { class: 'muted' }, ` ${opts.join(' ')}`) : null))) : h('p', { class: 'muted' }, 'schema not read'),
      x.asm ? h('p', { class: 'note' }, K.say.assembled) : null, x.past ? h('p', { class: 'muted' }, `… and ${plural(x.past, 'more field')}`) : null,
      h('div', { class: 'srcline' }, h('span', { class: 'muted' }, 'covers '), x.covers.length ? h('span', { class: 'mono' }, x.covers.join(' · ')) : h('span', { class: 'muted' }, 'no template read')),
      x.q.length ? h('ul', { class: 'links kaccess' }, x.q.map((f) => h('li', null, fnEl(f)))) : null,
      x.cf.length ? h('ul', { class: 'links dlist' }, x.cf.map((c) => h('li', null, h('b', null, c.attr), c.values.map((v) => h('div', { class: 'srcline' }, h('span', { class: 'pill warn' }, v.value), ' ', srcs(s, v.src)))))) : null,
      h('div', { class: 'srcline' }, h('span', { class: 'muted' }, x.decl ? 'declared by code ' : 'seen '), srcs(s, x.src)))
    const chRow = (c) => h('li', { class: 'krow kch' }, h('span', { class: 'mkl k-ch' }, c.pat ? 'PSUB' : 'CH'), h('span', { class: 'mono' }, c.n), c.repos.length > 1 ? h('span', { class: 'pill', title: 'one end in each repository' }, `across ${c.repos.join(', ')}`) : null,
      c.psub.length ? h('span', { class: 'muted' }, ` matched by ${c.psub.join(', ')}`) : null,
      h('div', { class: 'srcline' }, h('span', { class: 'muted' }, `${plural(c.pub.length, 'publisher')}: `), c.pub.length ? c.pub.map((f) => fnEl(f)) : h('span', { class: 'muted' }, 'none read')),
      h('div', { class: 'srcline' }, h('span', { class: 'muted' }, `${plural(c.sub.length, 'subscriber')}: `), c.sub.length ? c.sub.map((f) => fnEl(f)) : h('span', { class: 'muted' }, 'none read')))
    return h('section', null,
      h('div', { class: 'toolbar' }, h('b', { class: 'mono' }, s.id), h('span', { class: 'pill' }, s.dialect), h('span', { class: 'muted' }, s.summary),
        h('div', { class: 'seg', role: 'group', 'aria-label': 'Drawn as' }, h('button', { 'data-ctl': 'data-ks-tree', 'aria-pressed': 'true' }, 'Tree'), h('button', { 'data-ctl': 'data-ks-diagram', 'aria-pressed': 'false', onclick: () => { st.ksMode = { ...(st.ksMode || {}), [n]: 'diagram' }; st.dataSel = null; rerender(false) } }, 'Diagram')),
        q ? h('span', { class: 'muted' }, `${plural(shown.size, 'template')} of ${K.tpl.length} match “${st.q.trim()}”`) : null),
      K.deduced && K.files ? h('div', { class: 'callout callout-warning banner', 'data-ctl': 'data-keyspace' }, h('div', { class: 'callout-title' }, 'Read from the commands in code, not declared'),
        h('p', null, `Read from ${plural(K.commands, 'command')} the code sends, in ${plural(K.files, 'file')}${K.clients.length ? `, reached through ${K.clients.join(', ')}` : ''}${K.dyn ? `; ${plural(K.dyn, 'key')} code builds wholly counted, never named` : ''}. ${K.unknown}`)) : null,
      h('article', { class: 'kcard kspace', 'aria-label': `${s.id}: key space` },
        head,
        I && I.lead ? h('p', { class: 'note unused' }, I.lead) : null,
        K.wired.length ? h('div', { class: 'srcline' }, h('span', { class: 'muted' }, 'wired to '), K.wired.flatMap((w, k) => [k ? ' · ' : null, h('b', { class: 'mono' }, w.repo), h('span', { class: 'muted' }, ` through ${w.env} `), w.at ? srcEl(s, w.at) : null])) : null,
        I ? h('div', { class: 'srcline' }, h('span', { class: 'muted' }, 'declared '), srcEl(s, I.at)) : null,
        K.dbs.length ? h('div', { class: 'srcline' }, h('span', { class: 'muted' }, 'database '), K.dbs.flatMap((d, k) => [k ? ' · ' : null, h('b', { class: 'mono' }, String(d.db)), ' ', srcEl(s, d.at)])) : null,
        h('div', { class: 'ksub' }, `Key templates (${K.tpl.length}), as a prefix tree`),
        rows.length ? h('ul', { class: 'krows ktree', id: 'data-cards', role: 'list', 'aria-label': `${s.id}: key templates` }, rows) : h('p', { class: 'muted' }, K.tpl.length ? 'no template matches the search' : 'no template read'),
        K.ix.length ? [h('div', { class: 'ksub' }, `Search indexes (${K.ix.length})`), h('div', { class: 'kcards' }, K.ix.map(ixCard))] : null,
        K.ch.length ? [h('div', { class: 'ksub' }, `Channels (${K.ch.length})`), h('ul', { class: 'krows' }, K.ch.map(chRow))] : null,
        ksDelta(n),
        K.st.length ? [h('div', { class: 'ksub' }, `Streams (${K.st.length})`), h('ul', { class: 'krows' }, K.st.map((ti) => { const t = K.tpl[ti]; return h('li', { class: 'krow' }, h('span', { class: 'mkl k-stream' }, 'XS'), h('span', { class: 'mono' }, t.n), h('span', { class: 'muted' }, t.gr.length ? ` groups ${t.gr.map(([n, cons]) => `${n}${cons.length ? ` (${cons.join(', ')})` : ''}`).join(' · ')}` : ' no consumer group read'), ' ', srcs(s, t.src.slice(0, 3))) }))] : null),
      h('p', { class: 'note' }, 'Read from the commands the code sends (key templates, types, fields, lifetimes, channels, streams) and from a literal FT.CREATE (a declaration code makes), never from a server; no value is kept. A type two commands disagree on is a conflict; a template written with no lifetime is a lead, never a verdict.'))
  }

  // ── the tab ──
  function zoomBar(sc) {
    const cur = st.dataZoom === 'fit' ? 'fit' : st.dataZoom || 1
    const zoom = (z) => { st.dataZoom = z; rerender() }
    const by = (d) => () => zoom(nav.step(zoomOf(sc.L), d, ZMIN, ZMAX)) // from the zoom as it is now: the wheel or a key may have changed it
    return h('div', { class: 'seg', role: 'group', 'aria-label': 'Zoom' },
      h('button', { 'data-ctl': 'data-fit', 'aria-pressed': String(cur === 'fit'), title: 'Fit the drawing to the page (0)', onclick: () => zoom('fit') }, 'Fit'),
      h('button', { 'data-ctl': 'data-out', title: 'Zoom out (−)', 'aria-label': 'Zoom out', onclick: by(-1) }, '−'),
      h('button', { 'data-ctl': 'data-100', 'aria-pressed': String(cur === 1), title: 'Natural size', onclick: () => zoom(1) }, `${Math.round((cur === 'fit' ? zoomOf(sc.L) : cur) * 100)}%`),
      h('button', { 'data-ctl': 'data-in', title: 'Zoom in (+)', 'aria-label': 'Zoom in', onclick: by(1) }, '+'))
  }
  function storeView(s, n) {
    if (s.ks) return (st.ksMode || {})[n] === 'diagram' ? diagramView(diagramStore(s, n), n, s) : keyspaceView(s, n)
    // a key-value store opens as its diagram; an overlay is drawn on its cards (the diagram draws none yet)
    if (s.cards) return !s.ov && !s.dv && (st.kvMode || {})[n] !== 'cards' ? diagramView(diagramStore(s, n), n, s) : cardsView(s, n)
    const sc = scene(s, n)
    const zoomSeg = zoomBar(sc)
    const total = s.tables.length
    const back = (label) => h('button', { class: 'linkbtn', 'data-ctl': 'data-all-tables', onclick: () => { st.dataSel = null; rerender(false) } }, label)
    const what = sc.mode === 'focus' ? h('span', null, h('b', { class: 'mono' }, st.dataSel), ` and its ${plural(sc.near.size, 'foreign key neighbour')}, of ${plural(total, 'table')} · `, back('all tables'))
      : sc.mode === 'search' ? h('span', { class: 'muted' }, `${plural(sc.match.length, 'table')} of ${total} match “${st.q.trim()}”${sc.match.length > SUB_MAX ? `: the first ${SUB_MAX} drawn, narrow the search` : ''}`)
        : sc.mode === 'names' || sc.mode === 'columns' ? h('span', { class: 'muted' }, sc.mode === 'names' ? `${plural(total, 'table')}, drawn as names: click a table or search to see its columns` : `${plural(total, 'table')} with their columns`)
          : sc.q ? h('span', { class: 'muted' }, `${plural(sc.match.length, 'table')} match “${st.q.trim()}”`) : null
    const cols = s.collapsed && (sc.mode === 'names' || sc.mode === 'columns') ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Tables drawn as' },
      h('button', { 'data-ctl': 'data-names', 'aria-pressed': String(!st.dataAll), onclick: () => { st.dataAll = false; rerender(false) } }, 'Names'),
      h('button', { 'data-ctl': 'data-columns', 'aria-pressed': String(!!st.dataAll), onclick: () => { st.dataAll = true; rerender(false) } }, 'Columns')) : null
    const HOW = { stated: 'stated at ', sniffed: 'sniffed: ', client: 'its client: ', repository: 'the repository\'s client: ', hint: 'a type naming it: ' }
    const how = s.how ? (s.how.how === 'supabase' ? ['Supabase migrations are Postgres'] : s.how.how === 'folder' ? ['its folder\'s name: ' + s.how.marker] : HOW[s.how.how] ? [HOW[s.how.how], s.how.how === 'stated' ? null : `${s.how.marker} at `, s.how.at ? srcEl(s, s.how.at) : null] : ['set in grimoire.config.json (graph.data.migrations)']) : ['unknown']
    const decls = declList(s)
    const inf = s.inf || null
    const legend = inf ? h('div', { class: 'legend dlegend' }, h('span', null, h('i', { class: 'infbox' }), 'a table the queries name (dashed: deduced, not declared)'), h('span', null, h('span', { class: 'mono muted' }, 'seen in code'), ' a column a statement names, its type unknown (a cast says what the code casts it to)'),
      h('span', null, h('i', { class: 'dia unk' }), 'nullability unknown'), h('span', null, h('i', { class: 'jnline' }), 'inferred from a join, never a foreign key'), h('span', { class: 'muted' }, 'unique (…): an ON CONFLICT target'))
      : h('div', { class: 'legend dlegend' }, h('span', null, h('span', { class: 'mkl pk' }, 'PK'), 'primary key'), h('span', null, h('span', { class: 'mkl fk' }, 'FK'), 'foreign key'),
        h('span', null, h('i', { class: 'dia nn' }), 'not null'), h('span', null, h('i', { class: 'dia nul' }), 'nullable'), h('span', null, h('span', { class: 'pill warn' }, 'a ≠ b'), ' the declarations disagree, both values shown'),
        h('span', { class: 'muted' }, 'a line runs from the referencing column (many) to the column it references (one)'))
    // a store deduced from the queries in code: said before anything is drawn
    const banner = inf ? h('div', { class: 'callout callout-warning banner', 'data-ctl': 'data-inferred' }, h('div', { class: 'callout-title' }, 'Deduced from the queries in code, not declared'),
      h('p', null, `Read from ${plural(inf.statements, 'statement')} the code sends, in ${plural(inf.files, 'file')}${inf.clients.length ? `, reached through ${inf.clients.join(', ')}` : ''}. No migration, snapshot, dump or schema declares this store: ${inf.unknown.replace(/^not declared: deduced from the SQL the code sends; /, '')}.`),
      inf.why ? h('p', { class: 'note' }, inf.why) : null, inf.notes.filter((x) => x !== inf.why).map((x) => h('p', { class: 'note' }, x))) : null
    // the tables the queries in code name that the declarations lack: [inferred] conflicts of the store
    const qcf = s.q && s.q.cf.length ? h('div', { class: 'callout callout-warning banner', 'data-ctl': 'data-inferred-conflicts' }, h('div', { class: 'callout-title' }, `Named in code, absent from the declarations (${s.q.cf.length + (s.q.more || 0)}): [inferred] conflicts`),
      h('ul', { class: 'links' }, s.q.cf.map((c) => h('li', null, h('b', { class: 'mono' }, c.label), ' ', srcs(s, c.src), c.more ? h('span', { class: 'muted' }, ` and ${plural(c.more, 'more')}`) : null))),
      h('p', null, `The queries in code attach to this store (${s.q.why}); where they name what no declaration states, both sides are kept, never resolved.`)) : null
    const overlay = changesHead(s, '(a removed table drawn as a ghost)')
    const sel = st.dataSel !== null && sc.sel >= 0 ? passport(s, sc.sel) : null
    const draw = stage('data', 'ERD', diagram(s, n, sc), zoomSeg, sel)
    return h('section', null,
      h('div', { class: 'toolbar' }, h('b', { class: 'mono' }, s.id), h('span', { class: 'pill' }, s.dialect || 'dialect unknown'), inf ? h('span', { class: 'pill inferred' }, 'inferred') : null, h('span', { class: 'muted' }, s.summary), cols, what),
      banner, qcf,
      h('details', { class: 'problems' }, h('summary', null, inf ? `Deduced from ${plural(inf.statements, 'statement')} in ${plural(inf.files, 'file')} · dialect: ` : `Read from ${plural(s.decls.length, 'declaration')} · dialect: `, ...how), decls),
      legend, lineLegend(s), rivalsOf(s), overlay, s.dv ? deltaPanel(s) : null,
      sel && st.full !== 'data' ? h('section', { class: 'split rev' }, h('div', null, draw), h('aside', { class: 'side' }, sel)) : draw,
      h('p', { class: 'note' }, inf ? 'Deduced from the SQL the code sends, never from a database and never run. Scroll to zoom, drag to pan; with the drawing focused, the arrow keys pan (Shift: a page), + and − zoom, 0 fits. Click a table for its passport: every column with the statements that name it, its joins, lookups, readers and writers. A map, not the database: read the code at the path:line.'
        : 'Read from migrations and schema snapshots, never from a database. Scroll to zoom, drag to pan; with the drawing focused, the arrow keys pan (Shift: a page), + and − zoom, 0 fits. Click a table for its passport: every column with the files that declare it, and its foreign keys both ways. Search names tables and columns. A map, not the database: read the code at the path:line.'))
  }
  function view() {
    const inRepo = (id) => !st.repo || id.startsWith(`${st.repo}:`)
    const list = S.map((s, i) => [s, i]).filter(([s]) => inRepo(s.id))
    const unread = (DD.unread || []).filter((u) => inRepo(u.store)), failed = (DD.failed || []).filter((f) => !st.repo || f.repo === st.repo)
    const gone = CH.base ? (CH.removed || []).filter((g) => inRepo(g.id)) : []
    const RF = DD.refine || null
    if (!list.length && !unread.length && !failed.length && !gone.length && !RF) return h('section', null, h('p', { class: 'muted' }, 'No data store found: no folder of SQL migrations (.sql files that create or alter tables), no schema snapshot and no table declaration (a CreateTable input, a table resource of a template) in the indexed repositories. The data model is read from what declares it in the code, never from a database.'))
    if (list.length && !list.some(([, i]) => i === st.data)) open(list[0][1])
    const pick = (i) => () => { open(i); rerender(false) }
    const on = !!st.dataChanges && !!CH.base
    const dsel = DL[st.deltaSel] || null, don = !!st.dataDelta && !!dsel
    const dcount = (i) => { const o = delta() && delta().stores[i]; if (!o) return null; const d = delta(), c = (x) => o.ks.filter((k) => d.changes[k].state === x).length; return h('span', { class: 'dchg' }, `✓${c('planned-built')} · ${c('pending')} pending · ≠${c('built-differently')}${o.us.length ? ` · ${o.us.length} not in the plan` : ''}`) }
    const counts = (s, i) => (on && s.ch ? h('span', { class: 'dchg' }, `+${s.ch.n.added} −${s.ch.n.removed} ~${s.ch.n.modified}${s.ch.n.renames ? ` · ${plural(s.ch.n.renames, 'possible rename')}` : ''}`) : don ? dcount(i) : null)
    const picker = list.length ? h('div', { class: 'dstores', role: 'group', 'aria-label': 'Data stores' }, list.map(([s, i]) => h('button', { class: 'dstore', 'data-ctl': `data-store-${i}`, 'aria-pressed': String(i === st.data), onclick: pick(i) },
      h('b', null, s.id), h('span', null, `${s.dialect || 'dialect unknown'} · ${s.summary}`), counts(s, i)))) : null
    // the overlay's switch: off by default; absent, with the reason, when no base resolved
    const n = CH.n || { added: 0, removed: 0, modified: 0, renames: 0 }
    // the overlays' switches, one on at a time: the branch against its base, a design's delta
    const toggle = CH.base || DL.length ? h('div', { class: 'toolbar dchanges' },
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Overlay' },
        CH.base ? h('button', { 'data-ctl': 'data-changes', 'aria-pressed': String(on), title: `Draw what changed against ${CH.base.text}`, onclick: () => { st.dataChanges = !st.dataChanges; st.dataDelta = false; rerender(false) } }, `Changes vs ${REF}`) : null,
        DL.length ? h('button', { 'data-ctl': 'data-delta', 'aria-pressed': String(don), title: 'Draw a design\'s proposed changes over the model, each with its state against the code', onclick: () => { st.dataDelta = !st.dataDelta; st.dataChanges = false; rerender(false) } }, 'Delta') : null),
      DL.length > 1 ? h('select', { 'data-ctl': 'data-delta-file', 'aria-label': 'Which delta', onchange: (e) => { st.deltaSel = Number(e.target.value); st.dataDelta = true; st.dataChanges = false; st.dlStatus = null; rerender(false) } }, DL.map((x, i) => h('option', { value: String(i), selected: i === st.deltaSel ? 'selected' : null }, x.shown))) : null,
      h('span', { class: 'muted' }, on ? `${n.added} added · ${n.removed} removed · ${n.modified} modified · ${plural(n.renames, 'possible rename')}, against ${CH.base.text}` : don ? `the delta ${dsel.shown} over the model` : `off: ${CH.base ? `Changes draws what changed against ${CH.base.text}` : ''}${CH.base && DL.length ? '; ' : ''}${DL.length ? `Delta draws ${DL.length === 1 ? DL[0].shown : 'a design\'s delta'} over the model` : ''}`)) : null
    const why = CH.base || CH.quiet ? null : h('p', { class: 'note' }, `No change overlay: ${CH.why || 'no base was resolved'}.`) // quiet: the discovery page draws today's model only
    const base = on ? [
      gone.length ? h('div', { class: 'callout callout-danger banner' }, h('div', { class: 'callout-title' }, `Stores removed since ${REF} (${gone.length})`),
        h('ul', { class: 'links' }, gone.map((g) => h('li', null, h('b', { class: 'mono struck' }, g.id), h('span', { class: 'pill del' }, g.why), ' ', g.tables.map(([t, at, line], j) => [j ? ', ' : '', h('span', { class: 'mono' }, t), ' ', h('code', { title: `at the base: ${CH.base.text}` }, `${at}${line ? `:${line}` : ''}`)]))))) : null,
      (CH.skipped || []).length ? h('p', { class: 'note' }, `Not compared: ${CH.skipped.map((x) => `${x.name} (${x.why})`).join(', ')}.`) : null,
      (CH.failed || []).length ? h('p', { class: 'note err' }, `At the base, extractor failures leave facts out of the comparison: ${CH.failed.map((f) => `${f.extractor} on ${f.at}: ${f.error}`).join('; ')}`) : null] : null
    const path = (u) => (u.file >= 0 ? h('a', { class: 'jump mono', href: `#file-${u.file}` }, u.at) : h('code', null, u.at))
    const found = unread.length ? h('div', { class: 'callout callout-warning banner' }, h('div', { class: 'callout-title' }, `Found, not read (${unread.length})`),
      h('ul', { class: 'links' }, unread.map((u) => h('li', null, h('b', { class: 'mono' }, u.store), h('span', { class: 'pill' }, u.dialect || 'dialect unknown'), ` ${u.reason}${u.files ? ` · ${plural(u.files, 'file')}` : ''} · `, path(u)))),
      h('p', null, 'Listed so the map never pretends to be complete: these folders hold schema statements no reader has drawn yet.')) : null
    const fails = failed.length ? h('div', { class: 'callout callout-danger banner' }, h('div', { class: 'callout-title' }, `Extractor failures (${failed.length}): their facts are missing`),
      h('ul', { class: 'links' }, failed.map((f) => h('li', null, h('span', { class: 'mono' }, `${f.extractor} on `), path(f), `: ${f.error}`)))) : null
    // the item types code converts, per repository: each bound table, and the unbound ones listed
    const its = (DD.items || []).filter((it) => !st.repo || it.repo === st.repo)
    const unbound = its.filter((it) => !it.bound.length)
    const itemsErr = DD.itemsError ? h('p', { class: 'note err' }, `Item shapes: ${DD.itemsError}; the stores are drawn as declared.`) : null
    const itemsList = its.length ? h('details', { class: 'problems', 'data-ctl': 'data-items' }, h('summary', null, `Item types (${its.length}), from code: ${its.length - unbound.length} bound to a table, ${unbound.length} unbound`),
      h('ul', { class: 'links' }, its.map((it) => h('li', { title: (it.notes || []).join('\n') || null }, h('b', { class: 'mono' }, it.id), ' ',
        it.bound.length ? it.bound.flatMap((b, k) => [k ? ' | ' : '', h('span', { class: `pill c-${b.conf}` }, b.conf), ' ', b.cards.length ? h('a', { class: 'jump mono', href: `#data-${b.cards[0][0]}` }, b.table) : h('span', { class: 'mono' }, b.table)])
          : h('span', { class: 'pill warn', title: 'no table name and no environment variable the infra sets pairs with its conversions' }, 'unbound'),
        h('span', { class: 'muted' }, ` · ${plural(it.fields, 'field')} · `), path(it)))),
      h('p', null, 'An item type is one the code converts to or from an item; its binding is how the code names the table where it converts it (an environment variable the infra sets, a name the table\'s template matches, in one function or one file), with a confidence. Below convention, a binding is a lead.')) : null
    // the access patterns, in one line: each key card says the rest
    const AC = DD.access
    const accLine = DD.accessError ? h('p', { class: 'note err' }, `Access patterns: ${DD.accessError}.`) : AC ? h('p', { class: 'note', 'data-ctl': 'data-access' }, `Access patterns, inferred from ${plural(AC.calls, 'key-value SDK call')} in ${plural(AC.files, 'file')} (${AC.placed} reaching a table): each index lists the functions that query it, or ${plural(AC.leads, 'lead')} "no access found" (it may be reached through a constant built elsewhere, another repository, or a script). Leads, never verdicts.`) : null
    // the SQL the code sends, in one line: each store says the rest
    const Q = DD.queries
    const qLine = DD.queriesError ? h('p', { class: 'note err' }, `Queries in code: ${DD.queriesError}.`) : Q ? h('p', { class: 'note', 'data-ctl': 'data-queries' }, `Queries in code, inferred from ${plural(Q.statements, 'statement')} in ${plural(Q.files, 'file')}: ${plural(Q.deduced, 'store')} deduced from them (dashed, never declared), ${plural(Q.attached, 'declared store')} they attach to (what they name that the declarations lack is an [inferred] conflict)${Q.tests ? `; ${plural(Q.tests, 'call')} in test code not read` : ''}. Leads, never verdicts.`) : null
    const Z = DD.drizzle
    const zLine = DD.drizzleError ? h('p', { class: 'note err' }, `Drizzle queries in code: ${DD.drizzleError}.`) : Z ? h('p', { class: 'note', 'data-ctl': 'data-drizzle' }, `Drizzle queries in code, inferred from ${plural(Z.calls, 'query-builder or relational call')} in ${plural(Z.files, 'file')}: each table's passport lists the functions reading and writing it${Z.unresolved ? `; ${plural(Z.unresolved, 'table name')} no schema table resolves` : ''}${Z.ambiguous ? `; ${plural(Z.ambiguous, 'name')} several schemas declare` : ''}${Z.tests ? `; ${plural(Z.tests, 'call')} in test code not read` : ''}. Leads, never verdicts.`) : null
    return h('section', null, toggle, why, base, don ? deltaHead(dsel) : null, picker, found, fails, itemsErr, itemsList, accLine, qLine, zLine, refineView(RF, pick), list.length ? storeView(shownStore(st.data), st.data) : h('p', { class: 'muted' }, 'No store with tables to draw for this selection.'))
  }
  // ── the refine files (render.mjs packRefine): refined facts, re-checked on every render, never
  // extracted; drift listed and never drawn; the gaps
  function refineView(RF, pick) {
    if (!RF) return null
    const P = RF.paths || []
    const cite = (p) => {
      if (!p) return null
      const [shownPath, file] = P[p[0]] || ['?', -1], text = `${shownPath}:${p[1]}${p[2] && p[2] !== p[1] ? `-${p[2]}` : ''}`
      return file >= 0 ? h('a', { class: 'jump mono', href: `#file-${file}` }, text) : h('code', null, text)
    }
    const cites = (list) => (list || []).filter(Boolean).flatMap((p, k) => [k ? ' · ' : null, cite(p)])
    const nDrift = RF.drift.length, bad = RF.files.filter((f) => f.errors.length)
    const claims = RF.lineage.length + RF.relations.length + RF.indexes.length + RF.bindings.length + RF.equivalences.length + RF.stores.length
    const drift = nDrift ? h('div', { class: 'callout callout-danger banner', 'data-ctl': 'data-drift' }, h('div', { class: 'callout-title' }, `Drift (${nDrift}): refined claims the code no longer supports, never trusted`),
      h('ul', { class: 'links' }, RF.drift.map((d) => h('li', null, h('span', { class: 'pill warn' }, 'drift'), h('span', { class: 'mono' }, ` ${d.file} ${d.at}${d.line ? ` (line ${d.line})` : ''}`), h('span', { class: 'muted' }, ` · ${d.kind} · `), h('span', { class: 'mono' }, d.text),
        h('div', { class: 'srcline' }, d.why.join('; '))))),
      h('p', null, 'Each claim is re-checked on every render: its cited lines must exist and name what it states, and it must agree with the extracted model. Fix the refine file (/grimoire:data-model), then `graph.mjs data check`.')) : null
    const errors = bad.length ? h('div', { class: 'callout callout-danger banner' }, h('div', { class: 'callout-title' }, `Refine files that do not validate (${bad.length}): not read`),
      h('ul', { class: 'links' }, bad.map((f) => h('li', null, h('b', { class: 'mono' }, f.file), h('div', { class: 'srcline' }, f.errors.slice(0, 8).join(' · ')))))) : null
    const gaps = RF.gaps.length ? h('div', { class: 'callout callout-warning banner', 'data-ctl': 'data-gaps' }, h('div', { class: 'callout-title' }, `Gaps (${RF.gaps.length}): datastores the code reaches, with no extractor and no refine entry`),
      h('ul', { class: 'links' }, RF.gaps.map((g) => h('li', null, h('b', null, g.label), h('span', { class: 'mono muted' }, ` ${g.sources.join(', ')}`), ' · ',
        g.files.flatMap(([at, file], k) => [k ? ' · ' : null, file >= 0 ? h('a', { class: 'jump mono', href: `#file-${file}` }, at) : h('code', null, at)]), g.n > g.files.length ? h('span', { class: 'muted' }, ` and ${g.n - g.files.length} more`) : null))),
      h('p', null, 'Listed so the map never pretends to be complete: no extractor reads these stores yet, and no refine file describes them (/grimoire:data-model can, by citation).')) : null
    if (!RF.files.length) return [gaps]
    const item = (text, why, src, notes = []) => h('li', null, h('div', null, h('span', { class: 'mono' }, text), REFINED(), notes.length ? h('span', { class: 'muted' }, ` (${notes.join('; ')})`) : null), why ? h('div', { class: 'srcline' }, why) : null, src && src.some(Boolean) ? h('div', { class: 'srcline' }, cites(src)) : null)
    const list = (title, xs, row) => (xs.length ? [h('h2', null, `${title} (${xs.length})`), h('ul', { class: 'links dlist' }, xs.map(row))] : null)
    const storeCard = (s) => h('article', { class: 'kcard rstore', 'aria-label': `${s.id}: described by citation, ${plural(s.entities.length, 'entity', 'entities')}` },
      h('header', { class: 'khead' }, h('span', { class: 'tdot t-database' }), h('b', { class: 'kname mono' }, s.id), h('span', { class: 'pill' }, s.kind), REFINED('a store no extractor reads yet, described by citation in a refine file: each entity and field re-checked at its line on every render')),
      s.label ? h('div', { class: 'kas muted' }, s.label) : null, s.why ? h('p', { class: 'note' }, s.why) : null,
      s.imports.length ? h('div', { class: 'srcline' }, `reached through ${s.imports.join(', ')}`) : null,
      s.entities.flatMap((e) => [h('div', { class: 'rent' }, h('span', { class: 'mono' }, e.name), e.kind ? h('span', { class: 'muted' }, ` · ${e.kind}`) : null, ' ', cite(e.src)), e.note ? h('div', { class: 'srcline' }, e.note) : null,
        h('ul', { class: 'krows', 'aria-label': `${e.name}: its fields` }, e.fields.map((f) => h('li', { class: 'krow' }, h('span', { class: 'mkl k-i' }, '·'), h('span', { class: 'mono' }, f.name), f.type ? h('span', { class: 'muted' }, ` ${f.type}`) : null, ' ', cite(f.src), f.note ? h('span', { class: 'muted' }, ` (${f.note})`) : null)))]),
      h('div', { class: 'srcline' }, `described in ${s.file}`))
    let lineage = null
    if (RF.lineage.length) {
      lineage = h('div', { class: 'svgbox lineagebox', id: 'data-lineage' })
      lineage.innerHTML = lineageSvg(RF.lineage)
      const svg = lineage.firstChild
      if (svg && svg.addEventListener) svg.addEventListener('click', (e) => { const g = e.target.closest && e.target.closest('[data-store]'); if (g) pick(Number(g.dataset.store))() })
    }
    return [drift, errors, gaps,
      h('details', { class: 'problems refine', open: 'open', 'data-ctl': 'data-refine' },
        h('summary', null, 'Refined ', REFINED(), ` ${plural(claims, 'claim')} holding, from ${RF.files.map((f) => f.file).join(', ')}`, nDrift ? h('span', { class: 'pill warn', 'data-ctl': 'data-drift-badge', title: 'refined claims the code no longer supports: listed above, never drawn' }, `⚠ ${plural(nDrift, 'drift')}`) : h('span', { class: 'pill ok' }, 'no drift')),
        h('p', { class: 'note' }, 'What no file declares, written by an agent that read the code, each claim with the path:line that shows it and re-checked against the code and the extracted model on every render. Refined, never extracted: a claim that fails is drift, listed above and never drawn.'),
        RF.lineage.length ? [h('h2', null, `Lineage across stores (${RF.lineage.length})`), lineage,
          h('ul', { class: 'links dlist' }, RF.lineage.map((l) => item(`${l.from} → ${l.to}`, l.why, l.src)))] : null,
        RF.stores.length ? [h('h2', null, `Stores described by citation (${RF.stores.length})`), h('div', { class: 'kcards' }, RF.stores.map(storeCard))] : null,
        list('Relations no foreign key states', RF.relations, (x) => item(x.text, x.why, x.src, x.notes)),
        list('What indexes are for', RF.indexes, (x) => item(`${x.entity} · ${x.index}`, x.purpose, x.src)),
        list('Bindings', RF.bindings, (x) => item(x.text, x.why, x.src, x.notes)),
        list('Equivalences: one logical table, their differences conflicts', RF.equivalences, (x) => item(x.text, `${x.why}${x.group ? ` · one logical table ${x.group}, ${plural(x.conflicts, 'conflict')} across its declarations` : ''}`, x.src))),
    ]
  }
  // lineage: each claim a row, its two entities as boxes (the store's when it is drawn here, a refined
  // store's marked), a line from the one that mirrors to the one mirrored, the field pairs under it
  function lineageSvg(rows) {
    const W = 880, BW = 230, GAP = 14, x2 = W - 8 - BW
    const parts = []
    let y = 8
    const box = (x, y0, id, pk, refined) => {
      const k = id.lastIndexOf("/"), name = id.slice(k + 1), store = id.slice(0, k)
      pk = Number.isInteger(pk) ? pk : -1
      return `<g class="lbox${refined ? ' rf' : ''}${pk >= 0 ? ' go' : ''}"${pk >= 0 ? ` data-store="${pk}"` : ''}><rect x="${x}" y="${y0}" width="${BW}" height="40" rx="8"/><text class="ln" x="${x + 12}" y="${y0 + 17}">${esc(cut(name, 28))}</text><text class="ls" x="${x + 12}" y="${y0 + 32}">${esc(cut(store, 32))}${refined ? ' · described' : ''}</text><title>${esc(`${id}${pk >= 0 ? ' (click: its store)' : ''}`)}</title></g>`
    }
    for (const l of rows) {
      const hgt = Math.max(40, 30 + 15 * l.fields.length), ym = y + 20
      parts.push(box(8, y, l.from, l.fs, l.fr), box(x2, y, l.to, l.ts, l.tr))
      parts.push(`<path class="lin" d="M${8 + BW},${ym} L${x2 - 3},${ym}" marker-end="url(#lin-to)"><title>${esc(`refined: ${l.from} mirrors ${l.to}\n${l.why}`)}</title></path>`)
      parts.push(`<text class="lt" x="${W / 2}" y="${ym - 6}" text-anchor="middle">mirrors · refined</text>`)
      l.fields.forEach(([a, b], k) => parts.push(`<text class="lf" x="${W / 2}" y="${ym + 16 + 15 * k}" text-anchor="middle">${esc(cut(`${a} → ${b}`, 56))}<title>${esc(`${a} → ${b}`)}</title></text>`))
      y += hgt + GAP
    }
    return `<svg viewBox="0 0 ${W} ${y}" width="${W}" height="${y}" class="lineage" role="img" aria-label="Lineage across stores: ${plural(rows.length, 'refined line')}"><defs><marker id="lin-to" viewBox="0 -5 10 10" refX="9" refY="0" markerWidth="9" markerHeight="9" orient="auto"><path d="M0,-4L9,0L0,4" class="linm"/></marker></defs>${parts.join('')}</svg>`
  }

  function open(n) { if (st.data !== n) { st.data = n; st.dataSel = null; st.dataAll = false; st.dataScroll = null } }
  return { view, has: (n) => !!S[n], open }
}
