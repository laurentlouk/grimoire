#!/usr/bin/env node
// grimoire · the public map: one self-contained page of what grimoire does, published on GitHub
// Pages (.github/workflows/pages.yml) and built from the repository on every push to main, so it
// follows the code without anyone retyping it.
//
//   node scripts/build-site.mjs [--out _site]   write <out>/index.html and the banner for link previews
//   node scripts/build-site.mjs --check         only validate: exit 1, listing every problem
//   (or: npm run site / npm run site:check)
//
// Two kinds of content:
//   facts    read from the repository at build time: the plugin's version, each skill's and agent's
//            frontmatter, the code graph's MCP tools (tools/graph/lib/commands.mjs), the stores table
//            in AGENTS.md, the seatbelts and the live mod's features in README.md, the loop's briefs
//            (workflows/briefs/: each file, and its dispatch and model from the README's table), the
//            latest CHANGELOG entries, and the commit.
//   layout   docs/site/map.json, curated by hand: the stage each skill sits in and its color, its
//            one-line tagline, when to use it, the agents it calls on, what comes next, the arrows
//            drawn between skills, how each group lays out (stack, hub, grid), the paths through
//            the pipeline (numbered steps, plus `also`: skills on the path without a step of their own,
//            such as the TDD and review the loop does inside its run, each with a short note),
//            the roster's groups, and `loop`: what happens inside a build, phase by phase, one step per
//            brief (a step names its brief, the agents that run it, a skill it applies, and in `led`
//            who does it, and how, when conduct leads the build in conversations).
//            Validated against the facts (drift check group 12): every skill and agent is placed
//            exactly once, every brief has a step inside the loop, and every name the map uses
//            exists, so a skill, an agent or a brief cannot land without its place on the map.
// The page is docs/site/page.html with site.css and site.js inlined, the data as one JSON block.
// Changes under docs/ ship nothing to a project, so editing the map needs no version bump.
// Plain Node, no dependencies.
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export const MAP = 'docs/site/map.json'
export const SITE_DIR = 'docs/site'
export const TEAM_AGENT = '<repo>-engineer'
export const LAYOUTS = ['stack', 'hub', 'grid'] // how a group lays its nodes out on the board
const RELEASES = 8 // CHANGELOG entries shown

const readIn = (root) => (...p) => { try { return readFileSync(path.join(root, ...p), 'utf8') } catch { return null } }
const lsIn = (root) => (...p) => { try { return readdirSync(path.join(root, ...p)).sort() } catch { return [] } }

/** The frontmatter's `key: value` lines (single-line values, quotes stripped), or null. */
export function frontmatter(text) {
  const m = text && /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!m) return null
  const out = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line)
    if (kv) out[kv[1]] = kv[2].trim().replace(/^(['"])(.*)\1$/, '$2')
  }
  return out
}

const list = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : null)

/** A Markdown section's body: from the heading whose text includes `title` to the next heading of the same or a higher level. */
export function section(md, title, level) {
  const lines = (md || '').split('\n')
  const hashes = '#'.repeat(level)
  const start = lines.findIndex((l) => l.startsWith(hashes + ' ') && l.includes(title))
  if (start < 0) return null
  const end = lines.findIndex((l, i) => i > start && /^#+ /.test(l) && l.indexOf(' ') <= level)
  return lines.slice(start + 1, end < 0 ? lines.length : end).join('\n')
}

/** The top-level `- ` bullets of a Markdown body, each as { title, text } (`- **Title**: text`) or { text }. */
export function bullets(body) {
  const out = []
  for (const line of (body || '').split('\n')) {
    if (!line.startsWith('- ')) continue
    const m = /^- \*\*(.+?)\*\*:?\s*(.*)$/.exec(line)
    out.push(m ? { title: m[1].replace(/:$/, ''), text: m[2] } : { text: line.slice(2) })
  }
  return out
}

/** AGENTS.md's stores table: one { name, kind, what, where, writtenBy } per row. */
export function stores(agentsMd) {
  const lines = (agentsMd || '').split('\n')
  const head = lines.findIndex((l) => /^\|\s*Store\s*\|/.test(l))
  if (head < 0) return []
  const out = []
  for (const l of lines.slice(head + 2)) {
    if (!l.startsWith('|')) break
    const cells = l.slice(1, -1).split(' | ').map((c) => c.trim())
    const m = /^\*\*(.+?)\*\*\s*(?:\((.+)\))?$/.exec(cells[0] || '')
    out.push({ name: m ? m[1] : cells[0], kind: m?.[2] || '', what: cells[1] || '', where: cells[2] || '', writtenBy: cells[3] || '' })
  }
  return out
}

/** workflows/briefs/README.md's table: one { name, dispatch, model } per brief row (`| \`x.md\` | … | … |`). */
export function briefRows(md) {
  const out = []
  for (const l of (md || '').split('\n')) {
    const m = /^\|\s*`([\w-]+)\.md`\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$/.exec(l)
    if (m) out.push({ name: m[1], dispatch: m[2], model: m[3] })
  }
  return out
}

/** The CHANGELOG's latest entries: { version, title }. */
export function releases(changelog, n = RELEASES) {
  const out = []
  for (const l of (changelog || '').split('\n')) {
    const m = /^## (\d+\.\d+\.\d+)\s+—\s+(.*)$/.exec(l)
    if (m) out.push({ version: m[1], title: m[2] })
    if (out.length >= n) break
  }
  return out
}

/** Everything the page states that is read from the repository, not curated. Sync: no graph tools (see graphTools). */
export function collectFacts(root) {
  const read = readIn(root), ls = lsIn(root)
  let plugin = {}
  try { plugin = JSON.parse(read('.claude-plugin', 'plugin.json')) } catch {}
  const skills = ls('skills').filter((d) => existsSync(path.join(root, 'skills', d, 'SKILL.md'))).map((dir) => {
    const fm = frontmatter(read('skills', dir, 'SKILL.md')) || {}
    return { name: fm.name || dir, dir, description: fm.description || '' }
  })
  const agents = ls('agents').filter((f) => f.endsWith('.md')).map((file) => {
    const fm = frontmatter(read('agents', file)) || {}
    const name = fm.name || file.replace(/\.md$/, '')
    const tools = list(fm.tools)
    const denied = list(fm.disallowedTools) || []
    const canWrite = (tools ? tools.some((t) => t === 'Write' || t === 'Edit') : true) && !denied.some((t) => t === 'Write' || t === 'Edit')
    return {
      name, file, description: fm.description || '', model: fm.model || null,
      tools, denied, writes: canWrite,
      graph: !!tools?.some((t) => t.startsWith('mcp__plugin_grimoire_graph__')),
      lsp: !!tools?.includes('LSP'),
      memory: existsSync(path.join(root, 'memory', 'agents', `${name}.md`)) ? `memory/agents/${name}.md` : null,
    }
  })
  const readme = read('README.md')
  let mod = null
  try {
    const p = JSON.parse(read('mods', 'grimoire-live', '.claude-plugin', 'plugin.json'))
    mod = { name: p.name, version: p.version, description: p.description, features: bullets(section(readme, 'Live in Claude Code', 3)).map((b) => b.text) }
  } catch {}
  const git = (...a) => { const r = spawnSync('git', ['-C', root, ...a], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null }
  const sha = process.env.GITHUB_SHA || git('rev-parse', 'HEAD')
  return {
    version: plugin.version || null,
    repository: (plugin.repository || plugin.homepage || '').replace(/\/$/, '').replace(/\.git$/, ''),
    skills, agents,
    stores: stores(read('AGENTS.md')),
    briefs: ls('workflows', 'briefs').filter((f) => f.endsWith('.md') && f !== 'README.md').map((f) => f.slice(0, -3)),
    briefRows: briefRows(read('workflows', 'briefs', 'README.md')),
    seatbelts: bullets(section(readme, 'Seatbelts', 2)),
    mod,
    releases: releases(read('CHANGELOG.md')),
    commit: sha ? { sha, date: git('log', '-1', '--format=%cs', sha) } : null,
  }
}

/** The code graph's MCP tools, { name, description }, read from the registry the server serves. */
export async function graphTools(root) {
  const { TOOLS } = await import(pathToFileURL(path.join(root, 'tools', 'graph', 'lib', 'commands.mjs')).href)
  return TOOLS.map((t) => ({ name: t.name, description: t.description }))
}

/** The map's problems against the facts, as lines: [] when the map is right. */
export function validate(map, facts) {
  const bad = []
  if (!map || typeof map !== 'object') return [`${MAP}: not a JSON object`]
  if (map.schema !== 1) bad.push(`${MAP}: schema must be 1`)
  const skillNames = new Set(facts.skills.map((s) => s.name))
  const agentNames = new Set(facts.agents.map((a) => a.name))
  const placed = new Map() // skill → where
  const place = (name, where) => {
    if (!skillNames.has(name)) bad.push(`${MAP}: ${where} names skill \`${name}\`, which has no skills/${name}/SKILL.md`)
    if (placed.has(name)) bad.push(`${MAP}: skill \`${name}\` is placed twice (${placed.get(name)} and ${where}); place it once`)
    else placed.set(name, where)
  }
  const chapterIds = new Set()
  for (const [i, c] of (map.chapters || []).entries()) {
    if (!c.id || !c.name) bad.push(`${MAP}: chapters[${i}] needs an id and a name`)
    if (chapterIds.has(c.id)) bad.push(`${MAP}: chapter id \`${c.id}\` is used twice`)
    chapterIds.add(c.id)
    for (const g of c.groups || []) for (const s of g.skills || []) place(s, `chapter "${c.name}"`)
  }
  for (const c of map.chapters || []) {
    if (c.returnsTo && !chapterIds.has(c.returnsTo)) bad.push(`${MAP}: chapter "${c.name}" returnsTo \`${c.returnsTo}\`, no such chapter`)
    if (c.loopsWith && !chapterIds.has(c.loopsWith)) bad.push(`${MAP}: chapter "${c.name}" loopsWith \`${c.loopsWith}\`, no such chapter`)
  }
  for (const g of map.anytime || []) for (const s of g.skills || []) place(s, `anytime "${g.name}"`)
  for (const s of skillNames) if (!placed.has(s)) bad.push(`${MAP}: skill \`${s}\` is not on the map; add it to a chapter's or an anytime group's skills, with an entry under "skills"`)
  const entries = map.skills || {}
  for (const s of skillNames) {
    const e = entries[s]
    if (!e) { bad.push(`${MAP}: "skills" has no entry for \`${s}\`; give it at least a tagline`); continue }
    if (!e.tagline) bad.push(`${MAP}: skills.${s} needs a tagline (a few words)`)
    if (e.when && !Array.isArray(e.when)) bad.push(`${MAP}: skills.${s}.when must be a list of sentences`)
    for (const a of e.callsOn || []) if (a !== TEAM_AGENT && !agentNames.has(a)) bad.push(`${MAP}: skills.${s}.callsOn names \`${a}\`, which has no agents/${a}.md`)
    if (e.next && !skillNames.has(e.next)) bad.push(`${MAP}: skills.${s}.next is \`${e.next}\`, which is not a skill`)
  }
  for (const s of Object.keys(entries)) if (!skillNames.has(s)) bad.push(`${MAP}: "skills" has an entry for \`${s}\`, which has no skills/${s}/SKILL.md; remove it`)
  for (const p of map.paths || []) {
    for (const s of p.skills || []) if (!skillNames.has(s)) bad.push(`${MAP}: path "${p.name}" names \`${s}\`, which is not a skill`)
    // `inside`: what the path lights in map.loop. true: every step; "led": the steps conversations do, each with who does it.
    if (p.inside !== undefined && typeof p.inside !== 'boolean' && p.inside !== 'led') bad.push(`${MAP}: path "${p.name}" inside must be true, false or "led"`)
    if (p.inside === 'led' && !(map.loop?.phases || []).some((ph) => (ph.steps || []).some((st) => st.led))) bad.push(`${MAP}: path "${p.name}" lights the led steps, and no loop step has a "led"`)
    // `also`: skills on the path without a numbered step (work the loop does inside one), each with a note.
    if (p.also === undefined) continue
    if (!p.also || typeof p.also !== 'object' || Array.isArray(p.also)) { bad.push(`${MAP}: path "${p.name}" also must map each skill to a short note`); continue }
    for (const [s, note] of Object.entries(p.also)) {
      if (!skillNames.has(s)) bad.push(`${MAP}: path "${p.name}" also names \`${s}\`, which is not a skill`)
      else if ((p.skills || []).includes(s)) bad.push(`${MAP}: path "${p.name}" names \`${s}\` both as a step and in also; keep one`)
      if (typeof note !== 'string' || !note.trim()) bad.push(`${MAP}: path "${p.name}" also.${s} needs a short note`)
    }
  }
  for (const c of map.chapters || []) if (c.color !== undefined && !/^#[0-9a-f]{6}$/i.test(c.color)) bad.push(`${MAP}: chapter "${c.name}" color must be #rrggbb`)
  const groups = [...(map.chapters || []).flatMap((c) => c.groups || []), ...(map.anytime || []), ...(map.roster || [])]
  for (const g of groups) if (g.layout !== undefined && !LAYOUTS.includes(g.layout)) bad.push(`${MAP}: group "${g.name}" has layout \`${g.layout}\`; use ${LAYOUTS.join(', ')}`)
  for (const [i, e] of (map.edges || []).entries()) {
    if (!Array.isArray(e) || e.length !== 2) { bad.push(`${MAP}: edges[${i}] must be [from, to]`); continue }
    for (const n of e) if (!placed.has(n)) bad.push(`${MAP}: edges[${i}] names \`${n}\`, which is not a skill on the map`)
  }
  const rostered = new Map()
  for (const g of map.roster || []) for (const a of g.agents || []) {
    if (!agentNames.has(a)) bad.push(`${MAP}: roster group "${g.name}" names \`${a}\`, which has no agents/${a}.md`)
    if (rostered.has(a)) bad.push(`${MAP}: agent \`${a}\` is in two roster groups ("${rostered.get(a)}" and "${g.name}")`)
    else rostered.set(a, g.name)
  }
  for (const a of agentNames) {
    if (!rostered.has(a)) bad.push(`${MAP}: agent \`${a}\` is not on the map; add it to a "roster" group, with a tagline under "agents"`)
    if (!map.agents?.[a]?.tagline) bad.push(`${MAP}: agents.${a} needs a tagline (a few words)`)
  }
  for (const a of Object.keys(map.agents || {})) if (!agentNames.has(a)) bad.push(`${MAP}: "agents" has an entry for \`${a}\`, which has no agents/${a}.md; remove it`)
  // loop: what orchestrate runs inside, phase by phase. Every brief the loop dispatches has a step.
  const briefs = new Set(facts.briefs || [])
  if (map.loop === undefined) {
    if (briefs.size) bad.push(`${MAP}: no "loop"; place what orchestrate runs inside, one step per brief in workflows/briefs/`)
  } else if (!map.loop || typeof map.loop !== 'object' || !Array.isArray(map.loop.phases) || !map.loop.phases.length) {
    bad.push(`${MAP}: loop needs phases, a list of { name, steps }`)
  } else {
    if (!skillNames.has(map.loop.skill)) bad.push(`${MAP}: loop.skill is \`${map.loop.skill}\`, which is not a skill`)
    if (map.loop.led !== undefined && !skillNames.has(map.loop.led)) bad.push(`${MAP}: loop.led is \`${map.loop.led}\`, which is not a skill`)
    const ids = new Set(), used = new Set()
    for (const [i, ph] of map.loop.phases.entries()) {
      if (!ph.name || !Array.isArray(ph.steps) || !ph.steps.length) { bad.push(`${MAP}: loop.phases[${i}] needs a name and steps`); continue }
      for (const [j, st] of ph.steps.entries()) {
        const at = `loop step \`${st.id || `phases[${i}].steps[${j}]`}\` ("${ph.name}")`
        if (!st.id) bad.push(`${MAP}: ${at} needs an id`)
        else if (ids.has(st.id)) bad.push(`${MAP}: loop step id \`${st.id}\` is used twice`)
        ids.add(st.id)
        if (!st.tagline) bad.push(`${MAP}: ${at} needs a tagline (a few words)`)
        if (st.inScript) { if (st.brief !== undefined) bad.push(`${MAP}: ${at} is inScript and names a brief; keep one`) }
        else if (!briefs.has(st.brief)) bad.push(`${MAP}: ${at} names brief \`${st.brief}\`, which has no workflows/briefs/${st.brief}.md (or mark the step inScript)`)
        else used.add(st.brief)
        if (st.led !== undefined && !(map.loop.led && st.led?.by?.trim?.() && st.led?.how?.trim?.())) bad.push(`${MAP}: ${at} led needs who does it (by) and how, and the loop a "led" skill`)
        if (st.agents !== undefined && !Array.isArray(st.agents)) bad.push(`${MAP}: ${at} agents must be a list`)
        for (const a of Array.isArray(st.agents) ? st.agents : []) if (a !== TEAM_AGENT && !agentNames.has(a)) bad.push(`${MAP}: ${at} names agent \`${a}\`, which has no agents/${a}.md`)
        if (st.skill !== undefined && !skillNames.has(st.skill)) bad.push(`${MAP}: ${at} names skill \`${st.skill}\`, which is not a skill`)
      }
    }
    for (const b of briefs) if (!used.has(b)) bad.push(`${MAP}: workflows/briefs/${b}.md has no step inside the loop; add one under loop.phases`)
  }
  if (!facts.stores.length) bad.push('AGENTS.md: no "| Store |" table for the page\'s "How it learns" section')
  if (!facts.seatbelts.length) bad.push('README.md: no "## … Seatbelts" section with "- **Name**: text" bullets for the page')
  if (!facts.mod?.features?.length) bad.push('README.md / mods/grimoire-live: no "### Live in Claude Code" bullets or no mod plugin.json for the page')
  if (!facts.releases.length) bad.push('CHANGELOG.md: no "## x.y.z — title" entry for the page')
  return bad
}

/** Read and validate the map against the repository: the drift check's entry point. */
export function siteProblems(root) {
  const text = readIn(root)(MAP)
  if (text === null) return [`${MAP} is missing`]
  let map
  try { map = JSON.parse(text) } catch (e) { return [`${MAP}: not valid JSON (${e.message})`] }
  return validate(map, collectFacts(root))
}

// JSON inside <script type="application/json">: escaping `<` keeps it from closing the element or opening a comment.
const scriptJson = (v) => JSON.stringify(v).replace(/</g, '\\u003c')

/** The page, one self-contained HTML string. */
export function renderPage({ map, facts, tools, template, css, js }) {
  const data = { map, facts: { ...facts, graphTools: tools } }
  const title = `${map.title}${facts.version ? ` ${facts.version}` : ''}`
  const fill = { TITLE: title, DESCRIPTION: map.lede, SITE_URL: siteUrl(map, facts), CSS: css, JS: js, DATA: scriptJson(data) }
  const text = new Set(['TITLE', 'DESCRIPTION', 'SITE_URL'])
  return template.replace(/\{\{(TITLE|DESCRIPTION|SITE_URL|CSS|JS|DATA)\}\}/g, (_, k) => (text.has(k) ? escapeHtml(fill[k]) : fill[k]))
}

/** Where GitHub Pages serves the site: map.siteUrl, else https://<owner>.github.io/<repo>/ from the repository URL. */
export function siteUrl(map, facts) {
  if (map.siteUrl) return map.siteUrl.replace(/\/?$/, '/')
  const m = /github\.com\/([^/]+)\/([^/]+)$/.exec(facts.repository || '')
  return m ? `https://${m[1].toLowerCase()}.github.io/${m[2]}/` : ''
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** Build the site into `out`: index.html, and the banner for link previews. Returns the problems; writes nothing when there are any. */
export async function build(root, out) {
  const read = readIn(root)
  const problems = siteProblems(root)
  if (problems.length) return { problems }
  const map = JSON.parse(read(MAP))
  const facts = collectFacts(root)
  const tools = await graphTools(root)
  const [template, css, js] = ['page.html', 'site.css', 'site.js'].map((f) => read(SITE_DIR, f))
  if ([template, css, js].some((x) => x === null)) return { problems: [`${SITE_DIR}: page.html, site.css and site.js are all needed`] }
  const html = renderPage({ map, facts, tools, template, css, js })
  mkdirSync(out, { recursive: true })
  writeFileSync(path.join(out, 'index.html'), html)
  const banner = path.join(root, 'docs', 'assets', 'grimoire-banner.png')
  if (existsSync(banner)) copyFileSync(banner, path.join(out, 'banner.png'))
  writeFileSync(path.join(out, '.nojekyll'), '')
  return { problems: [], file: path.join(out, 'index.html'), bytes: Buffer.byteLength(html) }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
  const argv = process.argv.slice(2)
  const at = argv.indexOf('--out')
  if (argv.includes('--check')) {
    const problems = siteProblems(ROOT)
    for (const p of problems) console.log(`- ${p}`)
    console.log(problems.length ? `${problems.length} problem(s)` : 'the map matches the repository')
    process.exit(problems.length ? 1 : 0)
  }
  const out = path.resolve(at >= 0 ? argv[at + 1] : path.join(ROOT, '_site'))
  const r = await build(ROOT, out)
  if (r.problems.length) { for (const p of r.problems) console.error(`- ${p}`); process.exit(1) }
  console.log(`wrote ${path.relative(process.cwd(), r.file) || r.file} (${Math.round(r.bytes / 1024)} KB)`)
}
