// grimoire map: draws the page from the JSON block scripts/build-site.mjs embeds (docs/site/map.json for
// the layout, the repository's own files for the facts). No dependencies; every string goes in as text.
(() => {
  'use strict'
  const { map, facts } = JSON.parse(document.getElementById('data').textContent)
  const REPO = facts.repository
  const TEAM = map.teamAgent && map.teamAgent.name
  const skills = new Map(facts.skills.map((s) => [s.name, s]))
  const agents = new Map(facts.agents.map((a) => [a.name, a]))
  const tools = new Map((facts.graphTools || []).map((t) => [t.name, t]))
  const entry = (name) => (map.skills && map.skills[name]) || {}

  // ── small helpers ───────────────────────────────────────
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue
      if (k === 'class') el.className = v
      else if (k === 'text') el.textContent = v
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
  // A technical pane: always dark, set in Roboto, its strip naming the file its content is read from.
  const pane = (source, href, right, ...body) => h('div', { class: 'pane' },
    h('div', { class: 'strip' }, h('a', { class: 'src', href, title: `Read ${source} on GitHub` }, source), right ? h('div', { class: 'strip-right' }, right) : null),
    h('div', { class: 'pane-body' }, ...body),
  )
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
  const copyButton = (text, label) => h('button', { class: 'copy', type: 'button', 'aria-label': `Copy ${label || text}`, onclick: (e) => copy(e.currentTarget, text) }, 'Copy')

  // Where each skill sits, and which skills call on each agent.
  const placeOf = new Map()
  map.chapters.forEach((c, i) => (c.groups || []).forEach((g) => g.skills.forEach((s) => placeOf.set(s, `Chapter ${i + 1}, ${c.name}`))))
  ;(map.anytime || []).forEach((g) => g.skills.forEach((s) => placeOf.set(s, `Any time, ${g.name.toLowerCase()}`)))
  const calledBy = new Map()
  for (const [name, e] of Object.entries(map.skills || {})) for (const a of e.callsOn || []) {
    if (!calledBy.has(a)) calledBy.set(a, [])
    calledBy.get(a).push(name)
  }
  const searchable = [] // { el, hay }
  const selectable = new Map() // "kind/id" → element, for aria-current

  // ── the bar and the hero ────────────────────────────────
  const counts = `${facts.skills.length} skills, ${facts.agents.length} agents and ${tools.size} code graph tools`
  const searchInput = h('input', { type: 'search', placeholder: 'Search skills, agents, tools', 'aria-label': 'Search the map', autocomplete: 'off', spellcheck: 'false' })
  const searchHint = h('kbd', { 'aria-hidden': 'true' }, '/')
  const themeBtn = h('button', { class: 'tool', type: 'button', onclick: () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') })
  document.getElementById('bar').append(
    h('a', { class: 'mark', href: '#hero' }, 'grimoire', h('span', { text: facts.version ? `v${facts.version}` : '' })),
    h('div', { class: 'search', role: 'search' }, searchInput, searchHint),
    themeBtn,
    h('a', { class: 'tool gh', href: REPO }, 'GitHub'),
  )
  function setTheme(t) {
    document.documentElement.dataset.theme = t
    try { localStorage.setItem('grimoire-theme', t) } catch {}
    themeBtn.textContent = t === 'dark' ? 'Light theme' : 'Dark theme'
  }
  setTheme(document.documentElement.dataset.theme || 'dark')

  document.getElementById('hero').append(
    h('div', {},
      h('h1', { class: 'wordmark' }, 'grimoire', h('span', { class: 'star', 'aria-hidden': 'true' }, '✦')),
      h('p', { class: 'lede', text: map.lede }),
      h('p', { class: 'facts' }, facts.version ? ['Version ', h('b', { text: facts.version }), `, with ${counts}.`] : `${counts}.`),
    ),
    h('div', { class: 'install pane' },
      h('div', { class: 'strip' }, h('span', { class: 'src', text: 'Install it in Claude Code' })),
      h('ol', { class: 'pane-body' }, (map.install || []).map((i) => h('li', {}, h('span', { class: 'what', text: `# ${i.label}` }), h('code', { text: i.command }), copyButton(i.command, i.label.toLowerCase())))),
    ),
  )

  // ── the pipeline ────────────────────────────────────────
  function skillCard(name) {
    const e = entry(name)
    const el = h('button', { class: 'card', type: 'button', 'data-skill': name, onclick: () => open('skill', name) },
      h('span', { class: 'step', 'aria-hidden': 'true' }),
      h('span', { class: 'name', text: name }),
      h('span', { class: 'tag', text: e.tagline || '' }),
      e.start ? h('span', { class: 'start', title: 'Start here', 'aria-label': 'Start here' }, '✦') : null,
    )
    searchable.push({ el, hay: [name, e.tagline, skills.get(name)?.description, ...(e.when || [])].join(' ').toLowerCase() })
    selectable.set(`skill/${name}`, el)
    return el
  }

  const pathNote = h('p', { class: 'path-note', 'aria-live': 'polite' })
  const segButtons = []
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Highlight a path through the pipeline' },
    [{ id: 'all', name: 'Everything' }, ...(map.paths || [])].map((p) => {
      const b = h('button', { type: 'button', 'aria-pressed': p.id === 'all' ? 'true' : 'false', onclick: () => setPath(p.id) }, p.name)
      segButtons.push([p.id, b])
      return b
    }),
  )
  const arc = svg('svg', { class: 'arc', 'aria-hidden': 'true' })
  const chaptersEl = h('div', { class: 'chapters' })
  const mapEl = h('div', { class: 'map' }, arc, chaptersEl)
  const numerals = new Map()
  map.chapters.forEach((c, i) => {
    const numeral = h('span', { class: 'numeral', text: String(i + 1).padStart(2, '0') })
    numerals.set(c.id, numeral)
    const ch = h('div', { class: 'chapter', 'data-chapter': c.id },
      numeral,
      c.loopsWith ? h('span', { class: 'loops', title: `${c.name} and ${map.chapters.find((x) => x.id === c.loopsWith)?.name} go back and forth until the review passes` }, '⇄') : null,
      h('h3', { text: c.name }),
      h('p', { class: 'summary', text: c.summary }),
      (c.groups || []).map((g) => h('div', { class: 'group' },
        (c.groups.length > 1 || g.name) ? h('p', { class: 'group-name', text: g.name }) : null,
        h('div', { class: 'cards' }, g.skills.map(skillCard)),
      )),
      c.note ? h('p', { class: 'note' }, inline(c.note)) : null,
      c.returnsTo ? h('p', { class: 'note return-note', text: map.returnArc }) : null,
    )
    chaptersEl.append(ch)
  })
  document.getElementById('pipeline').append(
    h('header', {},
      h('div', {},
        h('h2', { id: 'pipeline-title', text: 'The pipeline' }),
        h('p', { class: 'sub', text: 'Seven chapters from an idea to a release. Each skill recommends the next; select one to see when to use it and who it calls on.' }),
      ),
    ),
    pane('docs/site/map.json', blob('docs/site/map.json'), seg, pathNote, h('div', { class: 'map-scroll' }, mapEl)),
  )

  // The return arc, from the chapter that learns back to the one it returns to: drawn from the real
  // positions of the two numerals, so it follows the grid at any width.
  const from = map.chapters.find((c) => c.returnsTo)
  function drawArc() {
    arc.replaceChildren()
    if (!from || getComputedStyle(arc).display === 'none') return
    const a = numerals.get(from.id), b = numerals.get(from.returnsTo)
    if (!a || !b) return
    const box = mapEl.getBoundingClientRect(), ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect()
    const y = ra.top - box.top - 6
    const x1 = ra.left - box.left + 5, x2 = rb.left - box.left + 5
    const top = 6
    arc.setAttribute('viewBox', `0 0 ${box.width} 92`)
    arc.setAttribute('height', '92')
    arc.append(
      svg('path', { d: `M ${x1} ${y} C ${x1} ${top}, ${x2} ${top}, ${x2} ${y - 6}` }),
      svg('path', { class: 'head', d: `M ${x2 - 5} ${y - 12} L ${x2} ${y - 3} L ${x2 + 5} ${y - 12} Z` }),
    )
    const label = svg('text', { x: (x1 + x2) / 2, y: (y + 3 * top) / 4 - 7, 'text-anchor': 'middle' })
    label.textContent = map.returnLabel || 'each run’s lessons flow back'
    arc.append(label)
  }
  const ro = new ResizeObserver(() => drawArc())
  ro.observe(mapEl)
  requestAnimationFrame(() => { drawArc(); arc.classList.add('draw') })

  function setPath(id) {
    const path = (map.paths || []).find((p) => p.id === id)
    for (const [pid, b] of segButtons) b.setAttribute('aria-pressed', String(pid === id))
    document.body.classList.toggle('on-path', !!path)
    pathNote.textContent = path ? path.summary : ''
    document.querySelectorAll('.card[data-skill]').forEach((c) => {
      const i = path ? path.skills.indexOf(c.dataset.skill) : -1
      c.classList.toggle('in-path', i >= 0)
      c.querySelector('.step').textContent = i >= 0 ? String(i + 1) : ''
    })
  }

  // ── any time ────────────────────────────────────────────
  document.getElementById('anytime').append(
    h('header', {}, h('div', {},
      h('h2', { id: 'anytime-title', text: 'Any time' }),
      h('p', { class: 'sub', text: 'Skills outside the pipeline: maps of the code, the record of what the loop decided, and the team’s briefing.' }),
    )),
    pane('skills/', tree('skills'), null, h('div', { class: 'anytime' }, (map.anytime || []).map((g) => h('div', { class: 'group' },
      h('p', { class: 'group-name', text: g.name }),
      h('div', { class: 'cards' }, g.skills.map(skillCard)),
    )))),
  )

  // ── the roster ──────────────────────────────────────────
  function agentRow(name) {
    const a = agents.get(name)
    const el = h('button', { class: 'agent', type: 'button', onclick: () => open('agent', name) },
      h('span', { class: 'name', text: name }),
      h('span', { class: 'tag', text: map.agents?.[name]?.tagline || '' }),
      h('span', { class: 'chips' },
        a.model ? h('span', { class: `chip ${a.model}`, text: a.model }) : null,
        h('span', { class: `chip ${a.writes ? 'writes' : ''}`, text: a.writes ? 'writes code' : 'read-only' }),
      ),
    )
    searchable.push({ el, hay: [name, map.agents?.[name]?.tagline, a.description, a.model].join(' ').toLowerCase() })
    selectable.set(`agent/${name}`, el)
    return el
  }
  const team = map.teamAgent
  const teamCard = team && h('button', { class: 'team-card', type: 'button', onclick: () => open('team', team.name) },
    h('span', { class: 'name', text: team.name }), h('span', { class: 'tag', text: team.tagline }), h('span', { class: 'chip writes', text: 'writes code' }))
  if (teamCard) { searchable.push({ el: teamCard, hay: [team.name, team.tagline, team.description, 'team agent'].join(' ').toLowerCase() }); selectable.set(`team/${team.name}`, teamCard) }
  document.getElementById('roster').append(
    h('header', {}, h('div', {},
      h('h2', { id: 'roster-title', text: 'The roster' }),
      h('p', { class: 'sub', text: 'Team agents advance the plan with commits. Scouts answer one question and are gone. Nothing reviews its own work.' }),
    )),
    pane('agents/', tree('agents'), null, h('div', { class: 'roster' },
      teamCard ? h('div', { class: 'team' }, teamCard) : null,
      (map.roster || []).map((g) => h('div', { class: g.wide ? 'group wide' : 'group' },
        h('p', { class: 'group-name', text: g.name }),
        h('p', { class: 'group-sub', text: g.summary }),
        h('div', { class: 'rows' }, g.agents.map(agentRow)),
      )),
    )),
  )

  // ── how it learns ───────────────────────────────────────
  document.getElementById('learns').append(
    h('header', {}, h('div', {},
      h('h2', { id: 'learns-title', text: 'How it learns' }),
      h('p', { class: 'sub', text: 'Three stores, none of them chat history. Agents never write memory mid-task: the lesson is extracted after the pull request, when its review threads exist.' }),
    )),
    pane('AGENTS.md', blob('AGENTS.md'), null, h('div', { class: 'stores' }, facts.stores.map((s) => h('div', { class: 'store' },
      h('h3', { text: s.name }),
      s.kind ? h('p', { class: 'kind', text: s.kind }) : null,
      h('p', {}, inline(tidy(s.what))),
      h('dl', {}, h('dt', { text: 'Where' }), h('dd', {}, inline(s.where)), h('dt', { text: 'Written by' }), h('dd', {}, inline(s.writtenBy))),
    )))),
  )

  // ── the code graph ──────────────────────────────────────
  document.getElementById('graph').append(
    h('header', {}, h('div', {},
      h('h2', { id: 'graph-title', text: 'The code graph' }),
      h('p', { class: 'sub', text: `Every repository parsed into a local graph of definitions and their relations, served to the scouts as ${tools.size} tools. A map for research: every answer is a path:line lead, and the code there is read before anything is stated.` }),
    )),
    pane('tools/graph/lib/commands.mjs', blob('tools/graph/lib/commands.mjs'), null, h('div', { class: 'tools' }, [...tools.values()].map((t) => {
      const el = h('button', { class: 'toolrow', type: 'button', onclick: () => open('tool', t.name) }, h('code', { text: t.name }), h('span', {}, inline(firstSentence(t.description))))
      searchable.push({ el, hay: [t.name, t.description].join(' ').toLowerCase() })
      selectable.set(`tool/${t.name}`, el)
      return el
    }))),
  )

  // ── seatbelts ───────────────────────────────────────────
  document.getElementById('seatbelts').append(
    h('header', {}, h('div', {},
      h('h2', { id: 'seatbelts-title', text: 'Seatbelts for unattended runs' }),
      h('p', { class: 'sub', text: 'What keeps a night-long run from costing too much, breaking a protected branch, or losing its work.' }),
    )),
    pane('README.md', blob('README.md'), null, h('div', { class: 'belts' }, facts.seatbelts.map((b) => {
      const rest = restAfterFirst(b.text)
      const el = h('details', { class: 'belt' },
        h('summary', {}, h('h3', { text: b.title }), h('p', {}, inline(cap(firstSentence(b.text))))),
        rest ? h('p', { class: 'rest' }, inline(rest)) : null,
      )
      if (!rest) el.querySelector('h3').classList.add('whole')
      searchable.push({ el, hay: [b.title, b.text].join(' ').toLowerCase() })
      return el
    }))),
  )

  // ── the live mod, and recent releases ───────────────────
  const mod = facts.mod
  document.getElementById('more').append(
    mod ? h('div', { class: 'more' },
      h('h2', { text: 'Live in Claude Code' }),
      h('p', {}, inline(`The optional \`${mod.name}\` mod (version ${mod.version}) draws grimoire’s live state in Claude Code’s interface. It decides nothing itself.`)),
      pane(`mods/${mod.name}`, tree(`mods/${mod.name}`), null,
        h('ul', { class: 'feats' }, mod.features.map((f) => h('li', {}, inline(tidy(f))))),
        h('div', { class: 'install-cmd' }, h('code', { text: `/plugin install ${mod.name}@grimoire` }), copyButton(`/plugin install ${mod.name}@grimoire`)),
      ),
    ) : null,
    h('div', { class: 'more' },
      h('h2', { text: 'Recent releases' }),
      h('p', {}, 'Every change that ships bumps the version. This page is rebuilt from the repository on each push to main.'),
      pane('CHANGELOG.md', blob('CHANGELOG.md'), null, h('ul', { class: 'releases' }, facts.releases.map((r) => h('li', {},
        h('span', { class: 'v', text: r.version }),
        h('a', { href: `${blob('CHANGELOG.md')}#${changelogAnchor(r.version, r.title)}` }, r.title),
      )))),
    ),
  )

  const sha = facts.commit && facts.commit.sha
  document.getElementById('foot').append(
    h('p', {},
      sha ? ['Built from ', h('a', { href: `${REPO}/commit/${sha}` }, sha.slice(0, 7)), facts.commit.date ? ` on ${facts.commit.date}` : '', '. '] : '',
      'Names, descriptions, models and counts come from the repository itself; the layout and taglines from ',
      h('a', { href: blob('docs/site/map.json') }, 'docs/site/map.json'), '. MIT licensed.',
    ),
  )

  // ── the drawer ──────────────────────────────────────────
  const drawer = document.getElementById('drawer')
  let opener = null
  const linkChip = (kind, name, note) => h('button', { class: 'link-chip', type: 'button', onclick: () => open(kind, name) }, name, note ? h('small', { text: note }) : null)
  const section = (title, ...body) => [h('h3', { text: title }), ...body]

  function skillBody(name) {
    const s = skills.get(name), e = entry(name)
    const callers = Object.entries(map.skills || {}).filter(([, x]) => x.next === name).map(([n]) => n)
    return [
      h('p', { class: 'kicker', text: placeOf.get(name) || 'Skill' }),
      h('h2', { id: 'drawer-title', text: name }),
      h('p', { class: 'tagline', text: e.tagline }),
      h('div', { class: 'cmd' }, h('code', { text: `/grimoire:${name}` }), copyButton(`/grimoire:${name}`)),
      e.when?.length ? section('When to use it', h('ul', {}, e.when.map((w) => h('li', {}, inline(w))))) : null,
      section('What it does', h('p', {}, inline(s.description))),
      e.callsOn?.length ? section('Calls on', h('div', { class: 'links' }, e.callsOn.map((a) => a === TEAM ? linkChip('team', a) : linkChip('agent', a, agents.get(a)?.model)))) : null,
      e.next || callers.length ? section('In the flow', h('div', { class: 'links' },
        callers.map((c) => linkChip('skill', c, 'comes before')),
        e.next ? linkChip('skill', e.next, 'comes next') : null,
      )) : null,
      h('a', { class: 'source', href: blob(`skills/${s.dir}/SKILL.md`) }, 'Read the skill on GitHub'),
    ]
  }
  function agentBody(name) {
    const a = agents.get(name)
    const group = (map.roster || []).find((g) => g.agents.includes(name))
    return [
      h('p', { class: 'kicker', text: group ? `Agent, ${group.name.toLowerCase()}` : 'Agent' }),
      h('h2', { id: 'drawer-title', text: name }),
      h('p', { class: 'tagline', text: map.agents?.[name]?.tagline }),
      h('div', { class: 'chips' },
        a.model ? h('span', { class: `chip ${a.model}`, text: `model: ${a.model}` }) : null,
        h('span', { class: `chip ${a.writes ? 'writes' : ''}`, text: a.writes ? 'writes code' : 'read-only' }),
        a.graph ? h('span', { class: 'chip', text: 'uses the code graph' }) : null,
      ),
      section('What it does', h('p', {}, inline(a.description))),
      a.tools ? section('Tools', h('p', {}, inline(a.tools.map((t) => `\`${t}\``).join(', ')))) : a.denied.length ? section('Tools', h('p', {}, inline(`The session’s tools, without ${a.denied.map((t) => `\`${t}\``).join(', ')}.`))) : null,
      calledBy.get(name)?.length ? section('Called on by', h('div', { class: 'links' }, calledBy.get(name).map((s) => linkChip('skill', s)))) : null,
      a.memory ? section('Memory', h('p', {}, 'Reads its own memory file first: ', h('a', { href: blob(a.memory) }, a.memory), '.')) : null,
      h('a', { class: 'source', href: blob(`agents/${a.file}`) }, 'Read the definition on GitHub'),
    ]
  }
  function teamBody() {
    return [
      h('p', { class: 'kicker', text: 'Agent, one per repository' }),
      h('h2', { id: 'drawer-title', class: 'mono', text: team.name }),
      h('p', { class: 'tagline', text: team.tagline }),
      h('div', { class: 'chips' }, h('span', { class: 'chip writes', text: 'writes code' })),
      section('What it does', h('p', {}, inline(team.description))),
      calledBy.get(team.name)?.length ? section('Called on by', h('div', { class: 'links' }, calledBy.get(team.name).map((s) => linkChip('skill', s)))) : null,
      h('a', { class: 'source', href: blob(team.source) }, 'Read the template on GitHub'),
    ]
  }
  function toolBody(name) {
    const t = tools.get(name)
    const users = facts.agents.filter((a) => a.graph).map((a) => a.name)
    return [
      h('p', { class: 'kicker', text: 'Code graph tool' }),
      h('h2', { id: 'drawer-title', class: 'mono', text: name }),
      section('What it answers', ...t.description.split(/\n\n+/).map((p) => h('p', {}, inline(p)))),
      users.length ? section('Agents that have it', h('div', { class: 'links' }, users.map((a) => linkChip('agent', a)))) : null,
      h('a', { class: 'source', href: blob('tools/graph/README.md') }, 'Read the graph’s reference on GitHub'),
    ]
  }

  function open(kind, name, { fromHash = false } = {}) {
    const known = kind === 'skill' ? skills.has(name) : kind === 'agent' ? agents.has(name) : kind === 'tool' ? tools.has(name) : kind === 'team' && team
    if (!known) return
    if (drawer.hidden) opener = document.activeElement
    const body = kind === 'skill' ? skillBody(name) : kind === 'agent' ? agentBody(name) : kind === 'tool' ? toolBody(name) : teamBody()
    drawer.replaceChildren(h('button', { class: 'close', type: 'button', 'aria-label': 'Close', onclick: close }, '×'), ...body.flat().filter(Boolean))
    drawer.hidden = false
    drawer.scrollTop = 0
    for (const el of selectable.values()) el.removeAttribute('aria-current')
    const el = selectable.get(`${kind}/${name}`)
    if (el) el.setAttribute('aria-current', 'true')
    if (!fromHash) history.replaceState(null, '', `#${kind}/${encodeURIComponent(name)}`)
    document.getElementById('drawer-title').setAttribute('tabindex', '-1')
    document.getElementById('drawer-title').focus({ preventScroll: true })
  }
  function close() {
    drawer.hidden = true
    for (const el of selectable.values()) el.removeAttribute('aria-current')
    history.replaceState(null, '', location.pathname + location.search)
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true })
    opener = null
  }
  function fromHash() {
    const m = /^#(skill|agent|tool|team)\/(.+)$/.exec(location.hash)
    if (!m) return
    const name = decodeURIComponent(m[2])
    open(m[1], name, { fromHash: true })
    selectable.get(`${m[1]}/${name}`)?.scrollIntoView({ block: 'center' })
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
    if (e.key === 'Enter') document.querySelector('.is-hit')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  })
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')
    if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); searchInput.focus() }
    else if (e.key === 'Escape' && !drawer.hidden && !typing) close()
  })

  fromHash()
})()
