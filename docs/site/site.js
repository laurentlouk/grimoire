// grimoire map: draws the page from the JSON block scripts/build-site.mjs embeds (docs/site/map.json for
// the layout, the repository's own files for the facts). A board of stages, groups and nodes with the
// arrows between them, zoomable and pannable; a dialog with the details of whatever is clicked.
// No dependencies; every string goes in as text.
(() => {
  'use strict'
  const { map, facts } = JSON.parse(document.getElementById('data').textContent)
  const REPO = facts.repository
  const TEAM = map.teamAgent && map.teamAgent.name
  const NEUTRAL = '#8b949e'
  const AGENT = '#6e7681'
  const skills = new Map(facts.skills.map((s) => [s.name, s]))
  const agents = new Map(facts.agents.map((a) => [a.name, a]))
  const tools = new Map((facts.graphTools || []).map((t) => [t.name, t]))
  // Inside a build: each step, its phase, and its brief's row in the closed run (dispatch, model). `led`
  // says who does that step when the build is led in conversations, and how.
  const steps = new Map()
  for (const ph of (map.loop && map.loop.phases) || []) for (const st of ph.steps) steps.set(st.id, { ...st, phase: ph })
  const briefRow = new Map((facts.briefRows || []).map((b) => [b.name, b]))
  const stepModel = (st) => (st.inScript ? 'in the engine' : (briefRow.get(st.brief)?.model || '').replace(/\s*\(.*\)$/, ''))
  const entry = (name) => (map.skills && map.skills[name]) || {}

  // ── small helpers ───────────────────────────────────────
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue
      if (k === 'class') el.className = v
      else if (k === 'text') el.textContent = v
      else if (k === 'style') el.style.cssText = v
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
      else el.setAttribute(k, v === true ? '' : v)
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid)
    return el
  }
  const svg = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v)
    return el
  }
  const blob = (p) => `${REPO}/blob/main/${p}`
  const tree = (p) => `${REPO}/tree/main/${p}`
  // `code`, **bold** and [text](link): the only Markdown the sources use inline. Links stay on safe ground:
  // http(s) as is, a repository path to its page on GitHub, an in-page anchor as plain text.
  function inline(text) {
    const frag = document.createDocumentFragment()
    const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
    let at = 0, m
    const src = String(text || '')
    while ((m = re.exec(src))) {
      if (m.index > at) frag.append(src.slice(at, m.index))
      if (m[1] !== undefined) frag.append(h('code', { text: m[1] }))
      else if (m[2] !== undefined) frag.append(h('strong', {}, inline(m[2])))
      else {
        const url = m[4]
        const href = /^https?:\/\//.test(url) ? url : url.startsWith('#') ? null : blob(url.replace(/^\.\//, ''))
        frag.append(href ? h('a', { href, rel: 'noopener' }, inline(m[3])) : inline(m[3]))
      }
      at = re.lastIndex
    }
    if (at < src.length) frag.append(src.slice(at))
    return frag
  }
  const firstSentence = (s) => { const m = /^(.+?[.!?])(\s|$)/.exec(String(s || '')); return m ? m[1] : String(s || '') }
  const restAfterFirst = (s) => String(s || '').slice(firstSentence(s).length).trim()
  // Capitalize a sentence's first word when it is a plain word (never `graph_diff`, `maxCost` or a path).
  const cap = (s) => (/^[a-z][a-z'’-]*(\s|,|$)/.test(s) ? s.charAt(0).toUpperCase() + s.slice(1) : s)
  const tidy = (s) => cap(String(s || '').trim().replace(/[;.]$/, '')) + '.'
  const changelogAnchor = (v, title) => `${v} — ${title}`.toLowerCase().replace(/[^\p{L}\p{N}\- _]/gu, '').replace(/ /g, '-')
  async function copy(btn, text) {
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied' } catch { btn.textContent = 'Select and copy' }
    setTimeout(() => { btn.textContent = 'Copy' }, 1600)
  }
  const copyButton = (text, label) => h('button', { class: 'copy', type: 'button', 'aria-label': `Copy ${label || text}`, onclick: (e) => { e.stopPropagation(); copy(e.currentTarget, text) } }, 'Copy')
  const pane = (source, href, ...body) => h('div', { class: 'pane' },
    h('div', { class: 'strip' }, h('a', { class: 'src', href, title: `Read ${source} on GitHub` }, source)),
    h('div', { class: 'pane-body' }, ...body),
  )

  // Where each skill sits, its color, and which skills call on each agent.
  const stageOf = new Map() // skill → { index, chapter }
  map.chapters.forEach((c, i) => (c.groups || []).forEach((g) => g.skills.forEach((s) => stageOf.set(s, { index: i, chapter: c }))))
  const anytimeOf = new Map()
  ;(map.anytime || []).forEach((g) => g.skills.forEach((s) => anytimeOf.set(s, g)))
  const colorOf = (s) => stageOf.get(s)?.chapter.color || NEUTRAL
  const placeOf = (s) => stageOf.has(s) ? `Stage ${stageOf.get(s).index + 1}, ${stageOf.get(s).chapter.name}` : anytimeOf.has(s) ? `Any time, ${anytimeOf.get(s).name.toLowerCase()}` : 'Skill'
  const calledBy = new Map()
  for (const [name, e] of Object.entries(map.skills || {})) for (const a of e.callsOn || []) {
    if (!calledBy.has(a)) calledBy.set(a, [])
    calledBy.get(a).push(name)
  }
  const searchable = [] // { el, hay }
  const nodes = new Map() // "kind/id" → node element

  // ── top bar and intro ───────────────────────────────────
  const themeBtn = h('button', { class: 'tb-btn', type: 'button', onclick: () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') })
  document.getElementById('topbar').append(
    h('a', { class: 'brand', href: '#intro' }, h('span', { class: 'star', 'aria-hidden': 'true' }, '✦'), 'grimoire'),
    h('nav', { class: 'tb-nav', 'aria-label': 'Sections' },
      h('a', { href: '#board-wrap' }, 'Map'), h('a', { href: '#conduct' }, 'In conversations'), h('a', { href: '#order' }, 'In order'), h('a', { href: '#learns' }, 'How it learns'), h('a', { href: '#seatbelts' }, 'Seatbelts'),
    ),
    h('div', { class: 'tb-right' }, h('a', { class: 'tb-btn', href: REPO }, 'GitHub'), themeBtn),
  )
  function setTheme(t) {
    document.documentElement.dataset.theme = t
    try { localStorage.setItem('grimoire-theme', t) } catch {}
    themeBtn.textContent = t === 'dark' ? 'Light theme' : 'Dark theme'
  }
  setTheme(document.documentElement.dataset.theme || 'dark')

  const sha = facts.commit && facts.commit.sha
  document.getElementById('intro').append(
    h('div', { class: 'title-row' },
      h('h1', {}, 'grimoire map'),
      h('span', { class: 'pill-version', text: `plugin ${facts.version || ''}`.trim() }),
    ),
    h('p', { class: 'lede', text: map.lede }),
    h('ol', { class: 'install', 'aria-label': 'Install it in Claude Code' }, (map.install || []).map((i) => h('li', { title: i.label },
      h('code', { text: i.command }), copyButton(i.command, i.label.toLowerCase()),
    ))),
  )

  // ── the board ───────────────────────────────────────────
  // A node: a button on the board, bordered in its stage's color, that opens the details.
  function node(kind, id, { name, desc, color, badges = [], dashed = false }) {
    const el = h('button', { class: `node${dashed ? ' dashed' : ''}`, type: 'button', style: `--c:${color}`, 'data-kind': kind, 'data-id': id, onclick: () => open(kind, id) },
      h('span', { class: 'step', 'aria-hidden': 'true' }),
      h('span', { class: 'path-tag', 'aria-hidden': 'true' }),
      badges.length ? h('span', { class: 'badges' }, badges) : null,
      h('span', { class: 'nm', text: name }),
      desc ? h('span', { class: 'ds' }, inline(desc)) : null,
    )
    nodes.set(`${kind}/${id}`, el)
    return el
  }
  function skillNode(name, color) {
    const e = entry(name)
    const el = node('skill', name, { name, desc: e.tagline, color, badges: e.start ? [h('span', { class: 'badge start', text: 'start' })] : [] })
    searchable.push({ el, hay: [name, e.tagline, skills.get(name)?.description, ...(e.when || [])].join(' ').toLowerCase() })
    return el
  }
  function agentNode(name) {
    const a = agents.get(name)
    const el = node('agent', name, {
      name, desc: map.agents?.[name]?.tagline, color: AGENT,
      badges: [a.writes ? h('span', { class: 'badge writes', text: 'writes' }) : null, a.model ? h('span', { class: `badge model ${a.model}`, text: a.model }) : null].filter(Boolean),
    })
    searchable.push({ el, hay: [name, map.agents?.[name]?.tagline, a.description, a.model].join(' ').toLowerCase() })
    return el
  }
  function group(g, color, makeNode) {
    const layout = g.layout || 'stack'
    return h('div', { class: 'grp', style: `--c:${color}` },
      g.name ? h('h4', { text: g.name }) : null,
      g.summary ? h('p', { class: 'grp-sub', text: g.summary }) : null,
      h('div', { class: `nodes ${layout}`, style: `--n:${Math.max(1, g.items.length - 1)}${g.cols ? `;--cols:${g.cols}` : ''}` }, g.items.map(makeNode)),
    )
  }

  const world = h('div', { class: 'world' })
  const edges = svg('svg', { class: 'edges', 'aria-hidden': 'true' })
  world.append(edges)

  // The pipeline: one column per stage, a colored rule under the heads, the arrow from Learn back to Design.
  const heads = new Map()
  const stagesEl = h('div', { class: 'stages' }, map.chapters.map((c, i) => {
    const head = h('div', { class: 'stage-head', title: c.summary },
      h('span', { class: 'num', text: String(i + 1) }),
      h('span', {}, h('b', { text: c.name }), h('small', { text: `Stage ${i + 1}` })),
      c.loopsWith ? h('span', { class: 'loop', title: `${c.name} and ${map.chapters.find((x) => x.id === c.loopsWith)?.name} go back and forth ${map.loopLabel || ''}`.trim() }, '⇄') : null,
    )
    heads.set(c.id, head)
    return h('div', { class: 'stage', style: `--c:${c.color || NEUTRAL}` },
      head,
      (c.groups || []).map((g) => group({ ...g, items: g.skills }, c.color || NEUTRAL, (s) => skillNode(s, c.color || NEUTRAL))),
      c.note ? h('p', { class: 'stage-note' }, inline(c.note)) : null,
    )
  }))
  world.append(h('section', { class: 'band pipeline' }, stagesEl))

  const band = (glyph, title, sub, ...body) => h('section', { class: 'band' },
    h('h3', { class: 'band-title' }, h('span', { class: 'glyph', 'aria-hidden': 'true', text: glyph }), title, sub ? h('small', { text: sub }) : null),
    h('div', { class: 'grps' }, ...body),
  )
  if (map.loop) {
    const c = colorOf(map.loop.skill)
    const stepNode = (id) => {
      const st = steps.get(id), model = stepModel(st)
      const el = node('step', id, { name: id, desc: st.tagline, color: c, dashed: !!st.inScript, badges: model ? [h('span', { class: `badge model ${model.split(' ')[0]}`, text: model })] : [] })
      searchable.push({ el, hay: [id, st.tagline, st.phase.name, briefRow.get(st.brief)?.dispatch, ...(st.agents || []), st.skill, st.led?.by, st.led?.how, map.loop.skill, st.led ? map.loop.led : '', 'loop'].join(' ').toLowerCase() })
      return el
    }
    world.append(band('⟳', map.loop.title || `Inside ${map.loop.skill}`, map.loop.sub || '', map.loop.phases.map((ph) => group({ name: ph.name, summary: ph.summary, items: ph.steps.map((st) => st.id) }, c, stepNode))))
  }
  world.append(band('∞', 'Any time', 'outside the pipeline', (map.anytime || []).map((g) => group({ ...g, items: g.skills }, NEUTRAL, (s) => skillNode(s, NEUTRAL)))))

  const team = map.teamAgent
  const teamGroup = team && group({ name: 'Team agents', summary: 'One per repository, created by setup.', items: [team.name] }, AGENT, () => {
    const el = node('team', team.name, { name: team.name, desc: team.tagline, color: '#a371f7', dashed: true, badges: [h('span', { class: 'badge writes', text: 'writes' })] })
    searchable.push({ el, hay: [team.name, team.tagline, team.description, 'team agent'].join(' ').toLowerCase() })
    return el
  })
  world.append(band('◈', 'The roster', 'the agents the skills dispatch', teamGroup, (map.roster || []).map((g) => group({ ...g, items: g.agents }, AGENT, agentNode))))

  world.append(band('⌗', 'The code graph', `${tools.size} tools served over MCP, a language server beside them`, group({ name: 'Research where, never what', layout: 'grid', cols: 6, items: [...tools.keys()] }, AGENT, (name) => {
    const t = tools.get(name)
    const el = node('tool', name, { name, desc: firstSentence(t.description), color: '#30363d' })
    el.classList.add('tool')
    searchable.push({ el, hay: [name, t.description].join(' ').toLowerCase() })
    return el
  })))

  // The board's chrome: search, the paths, zoom, fit, full screen.
  const searchInput = h('input', { type: 'search', placeholder: 'Search skills, agents, tools', 'aria-label': 'Search the map', autocomplete: 'off', spellcheck: 'false' })
  const searchHint = h('kbd', { 'aria-hidden': 'true' }, '/')
  const pathNote = h('p', { class: 'path-note', 'aria-live': 'polite' })
  const segButtons = []
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Highlight a path through the pipeline' },
    [{ id: 'all', name: 'Everything' }, ...(map.paths || [])].map((p) => {
      const b = h('button', { type: 'button', 'aria-pressed': p.id === 'all' ? 'true' : 'false', onclick: () => setPath(p.id) }, p.name)
      segButtons.push([p.id, b])
      return b
    }),
  )
  const zoomLabel = h('span', { class: 'zoom-label', 'aria-live': 'polite' })
  const fullBtn = h('button', { class: 'tool-btn', type: 'button', onclick: () => toggleFull() }, 'Full screen')
  const sizer = h('div', { class: 'sizer' }, world)
  const board = h('div', { class: 'board', id: 'board', tabindex: '0', 'aria-label': 'The map: drag to move, Ctrl or ⌘ and scroll to zoom' }, sizer)
  const wrap = document.getElementById('board-wrap')
  wrap.append(
    h('div', { class: 'toolbar' },
      h('div', { class: 'search', role: 'search' }, searchInput, searchHint),
      seg,
      h('div', { class: 'zoom' },
        h('button', { class: 'tool-btn sq', type: 'button', 'aria-label': 'Zoom out', onclick: () => zoomBy(1 / 1.2) }, '−'),
        zoomLabel,
        h('button', { class: 'tool-btn sq', type: 'button', 'aria-label': 'Zoom in', onclick: () => zoomBy(1.2) }, '+'),
        h('button', { class: 'tool-btn', type: 'button', onclick: () => fit() }, 'Fit'),
        h('button', { class: 'tool-btn', type: 'button', onclick: () => reset() }, 'Reset layout'),
        fullBtn,
      ),
    ),
    pathNote,
    board,
    h('p', { class: 'board-hint' }, 'Drag to move. Zoom with the buttons, or Ctrl or ⌘ and scroll. Select anything to open its details.'),
  )

  // ── zoom and pan ────────────────────────────────────────
  // The board is a native scroll container (touch, keyboard and focus scroll it for free); zoom scales the
  // world and resizes the sizer to the scaled size, so the scrollbars always match what is drawn.
  let k = 1
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
  function apply(next) {
    k = clamp(next, 0.25, 2)
    world.style.transform = `scale(${k})`
    sizer.style.width = `${world.offsetWidth * k}px`
    sizer.style.height = `${world.offsetHeight * k}px`
    zoomLabel.textContent = `${Math.round(k * 100)}%`
  }
  function zoomAt(next, px, py) {
    const wx = (board.scrollLeft + px - sizer.offsetLeft) / k, wy = (board.scrollTop + py - sizer.offsetTop) / k
    apply(next)
    board.scrollLeft = wx * k + sizer.offsetLeft - px
    board.scrollTop = wy * k + sizer.offsetTop - py
  }
  const zoomBy = (f) => zoomAt(k * f, board.clientWidth / 2, board.clientHeight / 2)
  function fit() { apply(Math.min(board.clientWidth / world.offsetWidth, board.clientHeight / world.offsetHeight)); board.scrollTo(0, 0) }
  function reset() { apply(clamp(board.clientWidth / world.offsetWidth, 0.62, 1)); board.scrollTo(0, 0) }
  board.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    const r = board.getBoundingClientRect()
    zoomAt(k * Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top)
  }, { passive: false })
  board.addEventListener('keydown', (e) => {
    if (e.target !== board) return
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.2) }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / 1.2) }
    else if (e.key === '0') { e.preventDefault(); reset() }
  })
  let drag = null
  board.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('button, a')) return
    drag = { x: e.clientX, y: e.clientY, l: board.scrollLeft, t: board.scrollTop }
    board.classList.add('dragging')
    board.setPointerCapture(e.pointerId)
  })
  board.addEventListener('pointermove', (e) => {
    if (!drag) return
    board.scrollLeft = drag.l - (e.clientX - drag.x)
    board.scrollTop = drag.t - (e.clientY - drag.y)
  })
  const endDrag = () => { drag = null; board.classList.remove('dragging') }
  board.addEventListener('pointerup', endDrag)
  board.addEventListener('pointercancel', endDrag)
  // Real full screen where the browser grants it; otherwise the board fills the window.
  function setFull(on) {
    wrap.classList.toggle('is-full', on)
    document.documentElement.classList.toggle('no-scroll', on)
    fullBtn.textContent = on ? 'Exit full screen' : 'Full screen'
    requestAnimationFrame(reset)
  }
  function toggleFull() {
    if (document.fullscreenElement) return void document.exitFullscreen()
    if (wrap.classList.contains('is-full')) return setFull(false)
    if (!wrap.requestFullscreen) return setFull(true)
    const fallback = setTimeout(() => { if (!document.fullscreenElement) setFull(true) }, 400)
    wrap.requestFullscreen().catch(() => { clearTimeout(fallback); setFull(true) })
  }
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) { wrap.classList.remove('is-full'); document.documentElement.classList.remove('no-scroll') }
    fullBtn.textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'
    requestAnimationFrame(reset)
  })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && wrap.classList.contains('is-full') && !dialog.open) setFull(false) })
  // Center a node in the board. A deep-linked node stays pinned there through the late layout changes
  // (web fonts arriving) until the reader moves the board or closes the details.
  let pinned = null
  function reveal(el, smooth = true) {
    const w = world.getBoundingClientRect(), r = el.getBoundingClientRect()
    const x = (r.left - w.left) / k, y = (r.top - w.top) / k
    board.scrollTo({ left: x * k + sizer.offsetLeft - board.clientWidth / 2 + (r.width / 2), top: y * k - board.clientHeight / 2 + r.height / 2, behavior: smooth ? 'smooth' : 'auto' })
  }
  const unpin = () => { pinned = null }
  board.addEventListener('pointerdown', unpin)
  board.addEventListener('wheel', unpin, { passive: true })

  // ── the arrows ──────────────────────────────────────────
  // Drawn in the world's own coordinates from where the nodes really are, after every layout change.
  function boxOf(el) {
    const w = world.getBoundingClientRect(), r = el.getBoundingClientRect()
    return { x: (r.left - w.left) / k, y: (r.top - w.top) / k, w: r.width / k, h: r.height / k }
  }
  function drawEdges() {
    const W = world.offsetWidth, H = world.offsetHeight
    edges.setAttribute('width', W); edges.setAttribute('height', H); edges.setAttribute('viewBox', `0 0 ${W} ${H}`)
    const defs = svg('defs', {})
    edges.replaceChildren(defs)
    const marker = (id, color) => {
      const m = svg('marker', { id, viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' })
      m.append(svg('path', { d: 'M0,0 L10,5 L0,10 z', fill: color }))
      defs.append(m)
    }
    marker('arr', '#6e7681'); marker('arr-back', '#a371f7')
    for (const [from, to] of map.edges || []) {
      const a = nodes.get(`skill/${from}`), b = nodes.get(`skill/${to}`)
      if (!a || !b) continue
      const s = boxOf(a), t = boxOf(b)
      let d
      if (t.x >= s.x + s.w - 2) { // to the right: leave by the right side, arrive on the left
        const sx = s.x + s.w, sy = s.y + Math.min(s.h / 2, 24), tx = t.x - 2, ty = t.y + t.h / 2, mx = (sx + tx) / 2
        d = `M ${sx} ${sy} C ${mx} ${sy}, ${mx} ${ty}, ${tx} ${ty}`
      } else { // below: leave from the bottom, arrive on top
        const sx = s.x + s.w / 2, sy = s.y + s.h, tx = t.x + t.w / 2, ty = t.y - 2, my = (sy + ty) / 2
        d = `M ${sx} ${sy} C ${sx} ${my}, ${tx} ${my}, ${tx} ${ty}`
      }
      edges.append(svg('path', { class: 'edge', d, 'marker-end': 'url(#arr)' }))
    }
    const back = map.chapters.find((c) => c.returnsTo)
    if (back && heads.get(back.id) && heads.get(back.returnsTo)) {
      const s = boxOf(heads.get(back.id)), t = boxOf(heads.get(back.returnsTo))
      const sx = s.x + 18, tx = t.x + 18, y = s.y - 8, top = y - 64
      edges.append(svg('path', { class: 'edge back', d: `M ${sx} ${y} C ${sx} ${top}, ${tx} ${top}, ${tx} ${y}`, 'marker-end': 'url(#arr-back)' }))
      const label = svg('text', { class: 'back-label', x: (sx + tx) / 2, y: top + 8, 'text-anchor': 'middle' })
      label.textContent = map.returnLabel || ''
      edges.append(label)
    }
  }
  const relayout = () => { apply(k); drawEdges(); if (pinned) reveal(pinned, false) }
  new ResizeObserver(relayout).observe(world)
  reset(); drawEdges()
  // Web fonts change every node's size: lay out again once they are in.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { reset(); drawEdges(); if (pinned) reveal(pinned, false) })

  function setPath(id) {
    const path = (map.paths || []).find((p) => p.id === id)
    for (const [pid, b] of segButtons) b.setAttribute('aria-pressed', String(pid === id))
    document.body.classList.toggle('on-path', !!path)
    // the models on the steps are the closed run's own: not shown on a path that does not use it
    document.body.classList.toggle('on-led', path?.inside === 'led')
    pathNote.textContent = path ? path.summary : ''
    for (const [key, el] of nodes) {
      const slash = key.indexOf('/')
      const kind = key.slice(0, slash), name = key.slice(slash + 1)
      const i = path && kind === 'skill' ? path.skills.indexOf(name) : -1
      const led = path && path.inside === 'led' && kind === 'step' ? steps.get(name).led : null
      const inside = !!led || !!(path && path.inside === true && kind === 'step')
      // `also`: on the path without a step of its own (the loop's TDD and review), with a short note.
      const also = led ? led.by : path && kind === 'skill' && path.also && Object.hasOwn(path.also, name) ? path.also[name] : ''
      el.classList.toggle('in-path', i >= 0 || !!also || inside)
      el.querySelector('.step').textContent = i >= 0 ? String(i + 1) : ''
      el.querySelector('.path-tag').textContent = also
    }
  }

  // ── below the board ─────────────────────────────────────
  const section = (id, title, sub, ...body) => document.getElementById(id).append(
    h('header', {}, h('h2', { id: `${id}-title`, text: title }), sub ? h('p', { class: 'sub', text: sub }) : null), ...body)
  const chip = (kind, name, note) => h('button', { class: 'link-chip', type: 'button', onclick: () => open(kind, name) }, name, note ? h('small', { text: note }) : null)

  section('order', 'The pipeline, in order', 'Each stage, what it settles, and the skills that do it.',
    pane('docs/site/map.json', blob('docs/site/map.json'), h('ol', { class: 'order' }, map.chapters.map((c, i) => h('li', { style: `--c:${c.color || NEUTRAL}` },
      h('span', { class: 'num', text: String(i + 1) }),
      h('div', {},
        h('h3', { text: c.name }),
        h('p', {}, c.summary, c.note ? [' ', inline(c.note)] : null),
        h('div', { class: 'links' }, (c.groups || []).flatMap((g) => g.skills).map((s) => chip('skill', s))),
      ),
    )))))

  section('learns', 'How it learns', 'Three stores, none of them chat history. Agents never write memory mid-task: the lesson is extracted after the pull request, when its review threads exist.',
    pane('AGENTS.md', blob('AGENTS.md'), h('div', { class: 'stores' }, facts.stores.map((s) => h('div', { class: 'store' },
      h('h3', { text: s.name }),
      s.kind ? h('p', { class: 'kind', text: s.kind }) : null,
      h('p', {}, inline(tidy(s.what))),
      h('dl', {}, h('dt', { text: 'Where' }), h('dd', {}, inline(s.where)), h('dt', { text: 'Written by' }), h('dd', {}, inline(s.writtenBy))),
    )))))

  section('seatbelts', 'Seatbelts for unattended runs', 'What keeps a night-long run from costing too much, breaking a protected branch, or losing its work.',
    pane('README.md', blob('README.md'), h('div', { class: 'belts' }, facts.seatbelts.map((b) => {
      const rest = restAfterFirst(b.text)
      const el = h('details', { class: 'belt' },
        h('summary', {}, h('h3', { class: rest ? null : 'whole', text: b.title }), h('p', {}, inline(cap(firstSentence(b.text))))),
        rest ? h('p', { class: 'rest' }, inline(rest)) : null,
      )
      searchable.push({ el, hay: [b.title, b.text].join(' ').toLowerCase() })
      return el
    }))))

  const mod = facts.mod
  document.getElementById('more').append(
    mod ? h('div', { class: 'more' },
      h('h2', { text: 'Live in Claude Code' }),
      h('p', {}, inline(`The optional \`${mod.name}\` mod (version ${mod.version}) draws grimoire’s live state in Claude Code’s interface. It decides nothing itself.`)),
      pane(`mods/${mod.name}`, tree(`mods/${mod.name}`),
        h('ul', { class: 'feats' }, mod.features.map((f) => h('li', {}, inline(tidy(f))))),
        h('div', { class: 'install-cmd' }, h('code', { text: `/plugin install ${mod.name}@grimoire` }), copyButton(`/plugin install ${mod.name}@grimoire`)),
      ),
    ) : null,
    h('div', { class: 'more' },
      h('h2', { text: 'Recent releases' }),
      h('p', {}, 'Every change that ships bumps the version. This page is rebuilt from the repository on each push to main.'),
      pane('CHANGELOG.md', blob('CHANGELOG.md'), h('ul', { class: 'releases' }, facts.releases.map((r) => h('li', {},
        h('span', { class: 'v', text: r.version }),
        h('a', { href: `${blob('CHANGELOG.md')}#${changelogAnchor(r.version, r.title)}` }, r.title),
      )))),
    ),
  )

  document.getElementById('foot').append(
    h('p', {},
      sha ? ['Built from ', h('a', { href: `${REPO}/commit/${sha}` }, sha.slice(0, 7)), facts.commit.date ? ` on ${facts.commit.date}` : '', '. '] : '',
      `${facts.skills.length} skills, ${facts.agents.length} agents and ${tools.size} code graph tools, read from the repository; the layout and taglines from `,
      h('a', { href: blob('docs/site/map.json') }, 'docs/site/map.json'), '. MIT licensed.',
    ),
  )

  // ── the details dialog ──────────────────────────────────
  const dialog = document.getElementById('detail')
  const part = (title, ...body) => [h('h3', { text: title }), ...body]
  const pill = (text, color) => h('span', { class: 'pill', style: color ? `--c:${color}` : null, text })

  function skillBody(name) {
    const s = skills.get(name), e = entry(name), color = colorOf(name)
    const before = Object.entries(map.skills || {}).filter(([, x]) => x.next === name).map(([n]) => n)
    return { color, body: [
      h('div', { class: 'pills' }, pill(placeOf(name), color), e.start ? pill('start here', color) : null),
      h('h2', { id: 'detail-title', text: name }),
      h('p', { class: 'tagline', text: cap(e.tagline || '') }),
      h('div', { class: 'cmd' }, h('code', { text: `/grimoire:${name}` }), copyButton(`/grimoire:${name}`)),
      e.when?.length ? part('When to use it', h('ul', { class: 'when' }, e.when.map((w) => h('li', {}, inline(w))))) : null,
      part('What it does', h('p', {}, inline(s.description))),
      e.callsOn?.length ? part('Calls on', h('div', { class: 'links' }, e.callsOn.map((a) => a === TEAM ? chip('team', a) : chip('agent', a, agents.get(a)?.model)))) : null,
      map.loop && [map.loop.skill, map.loop.led].includes(name) ? part('What runs inside', ...map.loop.phases.map((ph) => h('div', { class: 'links phase' }, h('small', { class: 'phase-name', text: ph.name }), ph.steps.filter((st) => name === map.loop.skill || st.led).map((st) => chip('step', st.id, name === map.loop.led ? st.led.by : ''))))) : null,
      e.next || before.length ? part('In the flow', h('div', { class: 'links' }, before.map((c) => chip('skill', c, 'comes before')), e.next ? chip('skill', e.next, 'comes next') : null)) : null,
      h('a', { class: 'source', href: blob(`skills/${s.dir}/SKILL.md`) }, 'Read the skill on GitHub'),
    ] }
  }
  function agentBody(name) {
    const a = agents.get(name)
    const g = (map.roster || []).find((x) => x.agents.includes(name))
    return { color: a.model === 'sonnet' ? '#a371f7' : a.model === 'opus' ? '#d29922' : AGENT, body: [
      h('div', { class: 'pills' }, pill(g ? `Agent, ${g.name.toLowerCase()}` : 'Agent'), a.model ? pill(`model: ${a.model}`) : null, pill(a.writes ? 'writes code' : 'read-only'), a.graph ? pill('uses the code graph') : null, a.lsp ? pill('asks a language server') : null),
      h('h2', { id: 'detail-title', text: name }),
      h('p', { class: 'tagline', text: cap(map.agents?.[name]?.tagline || '') }),
      part('What it does', h('p', {}, inline(a.description))),
      a.tools ? part('Tools', h('p', {}, inline(a.tools.map((t) => `\`${t}\``).join(', ')))) : a.denied.length ? part('Tools', h('p', {}, inline(`The session’s tools, without ${a.denied.map((t) => `\`${t}\``).join(', ')}.`))) : null,
      calledBy.get(name)?.length ? part('Called on by', h('div', { class: 'links' }, calledBy.get(name).map((s) => chip('skill', s)))) : null,
      a.memory ? part('Memory', h('p', {}, 'Reads its own memory file first: ', h('a', { href: blob(a.memory) }, a.memory), '.')) : null,
      h('a', { class: 'source', href: blob(`agents/${a.file}`) }, 'Read the definition on GitHub'),
    ] }
  }
  function teamBody() {
    return { color: '#a371f7', body: [
      h('div', { class: 'pills' }, pill('Agent, one per repository'), pill('writes code')),
      h('h2', { id: 'detail-title', text: team.name }),
      h('p', { class: 'tagline', text: cap(team.tagline || '') }),
      part('What it does', h('p', {}, inline(team.description))),
      calledBy.get(team.name)?.length ? part('Called on by', h('div', { class: 'links' }, calledBy.get(team.name).map((s) => chip('skill', s)))) : null,
      h('a', { class: 'source', href: blob(team.source) }, 'Read the template on GitHub'),
    ] }
  }
  function stepBody(id) {
    const st = steps.get(id), row = briefRow.get(st.brief), model = stepModel(st), color = colorOf(map.loop.skill)
    const agentChip = (a) => (a === TEAM ? chip('team', a) : chip('agent', a, agents.get(a)?.model))
    return { color, body: [
      h('div', { class: 'pills' }, pill(`${map.loop.title}, ${st.phase.name.replace(/^\d+\s*·\s*/, '').toLowerCase()}`, color)),
      h('h2', { id: 'detail-title', text: id }),
      h('p', { class: 'tagline', text: cap(st.tagline) }),
      map.loop.led ? part('Led in conversations', h('p', {}, inline(st.led ? `**${cap(st.led.by)}.** ${st.led.how}` : `No step of its own: only ${map.loop.skill} does it.`))) : null,
      part('In one closed run', h('p', {}, inline(st.inScript ? 'The engine computes it itself; no agent is dispatched.' : tidy(row ? row.dispatch : ''))), model && !st.inScript ? h('p', {}, `Model: ${model}`) : null),
      st.agents?.length ? part(map.loop.led ? 'Agents of the closed run' : 'Run by', h('div', { class: 'links' }, st.agents.map(agentChip))) : null,
      st.skill ? part('Applies', h('div', { class: 'links' }, chip('skill', st.skill))) : null,
      part('Part of', h('div', { class: 'links' }, st.led ? chip('skill', map.loop.led, st.phase.name) : null, chip('skill', map.loop.skill, st.phase.name))),
      st.inScript
        ? h('a', { class: 'source', href: blob('workflows/README.md') }, 'Read the loop’s reference on GitHub')
        : h('a', { class: 'source', href: blob(`workflows/briefs/${st.brief}.md`) }, 'Read the brief on GitHub'),
    ] }
  }
  function toolBody(name) {
    const t = tools.get(name)
    return { color: '#8b949e', body: [
      h('div', { class: 'pills' }, pill('Code graph tool, over MCP')),
      h('h2', { id: 'detail-title', text: name }),
      part('What it answers', ...t.description.split(/\n\n+/).map((p) => h('p', {}, inline(p)))),
      part('Agents that have it', h('div', { class: 'links' }, facts.agents.filter((a) => a.graph).map((a) => chip('agent', a.name)))),
      part('Its guesses, settled', h('p', {}, inline('The graph matches names. A language server reads the types, so the same agents hold the `LSP` tool: it answers which definition a name really means, and who really calls it.'))),
      h('a', { class: 'source', href: blob('tools/graph/README.md') }, 'Read the graph’s reference on GitHub'),
    ] }
  }

  function open(kind, name, { fromHash = false } = {}) {
    const known = kind === 'skill' ? skills.has(name) : kind === 'agent' ? agents.has(name) : kind === 'tool' ? tools.has(name) : kind === 'step' ? steps.has(name) : kind === 'team' && !!team
    if (!known) return
    const { color, body } = kind === 'skill' ? skillBody(name) : kind === 'agent' ? agentBody(name) : kind === 'tool' ? toolBody(name) : kind === 'step' ? stepBody(name) : teamBody()
    dialog.style.setProperty('--c', color)
    dialog.replaceChildren(h('button', { class: 'close', type: 'button', 'aria-label': 'Close', onclick: () => dialog.close() }, '×'), ...body.flat().filter(Boolean))
    for (const el of nodes.values()) el.removeAttribute('aria-current')
    nodes.get(`${kind}/${name}`)?.setAttribute('aria-current', 'true')
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
    if (!fromHash) history.replaceState(null, '', `#${kind}/${encodeURIComponent(name)}`)
  }
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close() })
  dialog.addEventListener('close', () => {
    unpin()
    history.replaceState(null, '', location.pathname + location.search)
    const current = [...nodes.values()].find((el) => el.getAttribute('aria-current') === 'true')
    if (current) current.focus({ preventScroll: true })
  })
  function fromHash() {
    const m = /^#(skill|agent|tool|team|step)\/(.+)$/.exec(location.hash)
    if (!m) return
    const name = decodeURIComponent(m[2])
    const el = nodes.get(`${m[1]}/${name}`)
    if (el) { wrap.scrollIntoView({ block: 'start' }); pinned = el; reveal(el, false) }
    open(m[1], name, { fromHash: true })
  }
  window.addEventListener('hashchange', fromHash)

  // ── search ──────────────────────────────────────────────
  function search(q) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
    document.body.classList.toggle('searching', terms.length > 0)
    let hits = 0
    for (const { el, hay } of searchable) {
      const hit = terms.length > 0 && terms.every((t) => hay.includes(t))
      el.classList.toggle('is-hit', hit)
      el.classList.toggle('is-miss', terms.length > 0 && !hit)
      if (hit) hits++
    }
    searchHint.textContent = terms.length ? `${hits} found` : '/'
    searchHint.className = terms.length ? 'count' : ''
  }
  searchInput.addEventListener('input', () => search(searchInput.value))
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { searchInput.value = ''; search(''); searchInput.blur() }
    if (e.key === 'Enter') { const hit = document.querySelector('.node.is-hit'); if (hit) reveal(hit) }
  })
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')
    if (e.key === '/' && !typing && !dialog.open && !e.metaKey && !e.ctrlKey) { e.preventDefault(); searchInput.focus() }
  })

  fromHash()
})()
