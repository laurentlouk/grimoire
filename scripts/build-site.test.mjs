// grimoire · tests for scripts/build-site.mjs: the public map, built from the repository, and its
// layout file checked against what exists.
//   Run:  node scripts/build-site.test.mjs
import { mkdtempSync, readFileSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { frontmatter, section, bullets, stores, releases, briefRows, validate, renderPage, siteUrl, siteProblems, build, TEAM_AGENT } from './build-site.mjs'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
let PASS = 0, FAIL = 0
const eq = (a, b, m) => { const s = JSON.stringify(a) === JSON.stringify(b); if (s) PASS++; else FAIL++; console.log(`   ${s ? '✓' : '✗ FAIL:'} ${m}${s ? '' : ` (got ${JSON.stringify(a)})`}`) }
const ok = (v, m) => eq(!!v, true, m)

// ── the readers ──────────────────────────────────────────
eq(frontmatter('---\nname: roast\ndescription: "Stress-test a plan."\nmodel: haiku\n---\nbody'), { name: 'roast', description: 'Stress-test a plan.', model: 'haiku' }, 'frontmatter reads key: value lines and strips quotes')
eq(frontmatter('no frontmatter'), null, 'no frontmatter: null')

const md = '# T\n\n## 🛡️ Seatbelts for unattended runs\n\n- **Cost fuse**: caps the cost.\n- **Claims**: with `claim.identity` set.\n  continued line\n\n## Next\n- **Not this**: no.\n'
eq(bullets(section(md, 'Seatbelts', 2)), [{ title: 'Cost fuse', text: 'caps the cost.' }, { title: 'Claims', text: 'with `claim.identity` set.' }], 'a section ends at the next heading of its level; its bullets keep title and text')
eq(section(md, 'Missing', 2), null, 'a missing section: null')
eq(bullets(section('### Live in X\n- a pane;\n- a toast.\n## After\n- no', 'Live in', 3)), [{ text: 'a pane;' }, { text: 'a toast.' }], 'plain bullets keep their text; a higher heading ends a level-3 section')

const agentsMd = 'x\n| Store | What | Where | Written by |\n| --- | --- | --- | --- |\n| **Memory** (facts) | small facts | `memory/` | `crystallize` only |\n| **Docs** | team truth | `docs/` | humans |\n\nafter'
eq(stores(agentsMd), [
  { name: 'Memory', kind: 'facts', what: 'small facts', where: '`memory/`', writtenBy: '`crystallize` only' },
  { name: 'Docs', kind: '', what: 'team truth', where: '`docs/`', writtenBy: 'humans' },
], 'the stores table: one entry per row, the bold name and its kind split')
eq(stores('no table'), [], 'no stores table: none')
eq(briefRows('| Brief | Dispatch | Model |\n|---|---|---|\n| `index.md` | verify design artifacts + slice index | sonnet |\n| `stuck-judge.md` | rules on the stuck watch | haiku (`economy.judgeModel`) |\n\n`x.md` prose'), [
  { name: 'index', dispatch: 'verify design artifacts + slice index', model: 'sonnet' },
  { name: 'stuck-judge', dispatch: 'rules on the stuck watch', model: 'haiku (`economy.judgeModel`)' },
], "the briefs table: one row per brief, with its dispatch and model")
eq(releases('# Changelog\n\n## 0.2.0 — second\n\ntext\n\n## 0.1.0 — first\n', 1), [{ version: '0.2.0', title: 'second' }], 'releases: the latest entries first, capped')

// ── validate ─────────────────────────────────────────────
const facts = {
  skills: [{ name: 'roast' }, { name: 'to-plan' }, { name: 'graph' }],
  agents: [{ name: 'codebase-scout' }, { name: 'reviewer' }],
  stores: [{ name: 'Memory' }], seatbelts: [{ title: 'Cost fuse', text: 'x' }], mod: { features: ['a pane'] }, releases: [{ version: '0.1.0', title: 'x' }],
}
const good = () => ({
  schema: 1,
  chapters: [{ id: 'design', name: 'Design', color: '#a371f7', groups: [{ name: 'g', layout: 'hub', skills: ['roast', 'to-plan'] }], returnsTo: 'design' }],
  anytime: [{ name: 'See', skills: ['graph'] }],
  edges: [['roast', 'to-plan']],
  paths: [{ id: 'walk', name: 'Walk', skills: ['roast', 'to-plan'], also: { graph: 'beside it' } }],
  skills: { roast: { tagline: 'stress-test', callsOn: ['codebase-scout', TEAM_AGENT], next: 'to-plan' }, 'to-plan': { tagline: 'plan' }, graph: { tagline: 'browse' } },
  roster: [{ name: 'Scouts', agents: ['codebase-scout'] }, { name: 'Review', agents: ['reviewer'] }],
  agents: { 'codebase-scout': { tagline: 'where' }, reviewer: { tagline: 'verdict' } },
})
eq(validate(good(), facts), [], 'a map that places every skill and agent once, naming only what exists, passes')

let m = good(); m.anytime[0].skills = []
eq(validate(m, facts), ['docs/site/map.json: skill `graph` is not on the map; add it to a chapter\'s or an anytime group\'s skills, with an entry under "skills"'], 'a skill left off the map fails, saying where to add it')
m = good(); m.anytime[0].skills = ['graph', 'roast']
eq(validate(m, facts), ['docs/site/map.json: skill `roast` is placed twice (chapter "Design" and anytime "See"); place it once'], 'a skill placed twice fails')
m = good(); m.chapters[0].groups[0].skills.push('ghost'); m.skills.ghost = { tagline: 'x' }
eq(validate(m, facts), [
  'docs/site/map.json: chapter "Design" names skill `ghost`, which has no skills/ghost/SKILL.md',
  'docs/site/map.json: "skills" has an entry for `ghost`, which has no skills/ghost/SKILL.md; remove it',
], 'a removed skill still on the map fails, both where it is placed and its entry')
m = good(); delete m.skills.graph.tagline
eq(validate(m, facts), ['docs/site/map.json: skills.graph needs a tagline (a few words)'], 'a skill without a tagline fails')
m = good(); m.skills.roast.callsOn.push('perf-scout'); m.skills.roast.next = 'to-issues'
eq(validate(m, facts), [
  'docs/site/map.json: skills.roast.callsOn names `perf-scout`, which has no agents/perf-scout.md',
  'docs/site/map.json: skills.roast.next is `to-issues`, which is not a skill',
], 'callsOn and next must name what exists (the team agent placeholder is allowed)')
m = good(); m.roster[1].agents = []
eq(validate(m, facts), ['docs/site/map.json: agent `reviewer` is not on the map; add it to a "roster" group, with a tagline under "agents"'], 'an agent left off the roster fails')
m = good(); m.chapters[0].returnsTo = 'learn'; m.paths[0].skills.push('nope')
eq(validate(m, facts), [
  'docs/site/map.json: chapter "Design" returnsTo `learn`, no such chapter',
  'docs/site/map.json: path "Walk" names `nope`, which is not a skill',
], 'returnsTo names a chapter and paths name skills')
m = good(); m.paths[0].also = { graph: 'beside it', roast: 'again', nope: ' ' }
eq(validate(m, facts), [
  'docs/site/map.json: path "Walk" names `roast` both as a step and in also; keep one',
  'docs/site/map.json: path "Walk" also names `nope`, which is not a skill',
  'docs/site/map.json: path "Walk" also.nope needs a short note',
], "a path's also names skills that are not already steps, each with a note")
m = good(); m.paths[0].also = ['graph']
eq(validate(m, facts), ['docs/site/map.json: path "Walk" also must map each skill to a short note'], "a path's also is a map, not a list")
m = good(); m.chapters[0].color = 'violet'; m.chapters[0].groups[0].layout = 'circle'; m.roster[0].layout = 'grid'
eq(validate(m, facts), [
  'docs/site/map.json: chapter "Design" color must be #rrggbb',
  'docs/site/map.json: group "g" has layout `circle`; use stack, hub, grid',
], 'a chapter color is a hex color and a group layout is one the page draws')
m = good(); m.edges = [['roast', 'ghost'], ['roast'], ['graph', 'roast']]
eq(validate(m, facts), [
  'docs/site/map.json: edges[0] names `ghost`, which is not a skill on the map',
  'docs/site/map.json: edges[1] must be [from, to]',
], 'an arrow joins two skills on the map, any two')
// loop: what orchestrate runs inside, one step per brief
const loopFacts = { ...facts, briefs: ['implement', 'ship'] }
const withLoop = () => ({ ...good(), loop: { skill: 'roast', phases: [
  { name: 'Build', steps: [{ id: 'implement', tagline: 'build it', brief: 'implement', agents: [TEAM_AGENT, 'reviewer'], skill: 'to-plan' }, { id: 'preview', tagline: 'nothing runs', inScript: true }] },
  { name: 'Land', steps: [{ id: 'ship', tagline: 'push it', brief: 'ship' }, { id: 'seal', tagline: 'marker', brief: 'ship' }] },
] } })
eq(validate(withLoop(), loopFacts), [], 'a loop that gives every brief a step, naming only what exists, passes (a brief may serve two steps)')
eq(validate(good(), loopFacts), ['docs/site/map.json: no "loop"; place what orchestrate runs inside, one step per brief in workflows/briefs/'], 'briefs and no loop fails')
eq(validate(good(), facts), [], 'no briefs, no loop needed')
m = withLoop(); m.loop.phases[1].steps = [{ id: 'seal', tagline: 'marker', brief: 'shipp' }]
eq(validate(m, loopFacts), [
  'docs/site/map.json: loop step `seal` ("Land") names brief `shipp`, which has no workflows/briefs/shipp.md (or mark the step inScript)',
  'docs/site/map.json: workflows/briefs/ship.md has no step inside the loop; add one under loop.phases',
], 'a brief without a step fails, and a step names a brief that exists')
m = withLoop(); m.loop.skill = 'nope'; m.loop.phases[0].steps.push({ id: 'implement', brief: 'implement', agents: ['ghost'], skill: 'nah' })
eq(validate(m, loopFacts), [
  'docs/site/map.json: loop.skill is `nope`, which is not a skill',
  'docs/site/map.json: loop step id `implement` is used twice',
  'docs/site/map.json: loop step `implement` ("Build") needs a tagline (a few words)',
  'docs/site/map.json: loop step `implement` ("Build") names agent `ghost`, which has no agents/ghost.md',
  'docs/site/map.json: loop step `implement` ("Build") names skill `nah`, which is not a skill',
], 'a step has a unique id and a tagline, and names agents and skills that exist')
m = withLoop(); m.loop.phases[0].steps[1].brief = 'ship'; m.paths[0].inside = 'yes'
eq(validate(m, loopFacts), [
  'docs/site/map.json: path "Walk" inside must be true, false or "led"',
  'docs/site/map.json: loop step `preview` ("Build") is inScript and names a brief; keep one',
], 'an in-script step names no brief, and a path lights the loop with true, false or "led"')
const ledLoop = () => { const x = withLoop(); x.loop.led = 'graph'; x.loop.phases[0].steps[0].led = { by: 'its conversation', how: 'Builds it there.' }; x.paths[0].inside = 'led'; return x }
eq(validate(ledLoop(), loopFacts), [], 'a path may light the steps done in conversations, each with who does it')
m = ledLoop(); m.loop.led = 'nope'; m.loop.phases[0].steps[0].led = { by: ' ' }
eq(validate(m, loopFacts), [
  'docs/site/map.json: loop.led is `nope`, which is not a skill',
  'docs/site/map.json: loop step `implement` ("Build") led needs who does it (by) and how, and the loop a "led" skill',
], 'a led step says who does it and how, for a skill that exists')
m = withLoop(); m.paths[0].inside = 'led'
eq(validate(m, loopFacts), ['docs/site/map.json: path "Walk" lights the led steps, and no loop step has a "led"'], 'a path never lights steps that are not there')

eq(validate(good(), { ...facts, seatbelts: [], stores: [] }).length, 2, 'the README and AGENTS.md sections the page reads must still be there')

// ── the page ─────────────────────────────────────────────
const template = '<title>{{TITLE}}</title><meta content="{{SITE_URL}}"><style>{{CSS}}</style><script type="application/json" id="data">{{DATA}}</script><script>{{JS}}</script>'
const evil = { title: 'map <b>', lede: 'x', schema: 1 }
const html = renderPage({ map: evil, facts: { version: '1.0.0', repository: 'https://github.com/Owner/repo', skills: [{ name: 's', description: '</script><script>alert(1)</script> $& $1' }] }, tools: [], template, css: 'a{}', js: 'go($&)' })
ok(!html.includes('</script><script>alert'), 'a description cannot close the data block')
ok(html.includes('<title>map &lt;b&gt; 1.0.0</title>'), 'the title is escaped and carries the version')
ok(html.includes('<script>go($&)</script>'), 'replacement patterns in the inlined script are kept as written')
ok(html.includes('content="https://owner.github.io/repo/"'), 'the site URL comes from the repository')
const data = JSON.parse(/id="data">(.*?)<\/script>/.exec(html)[1])
eq(data.facts.skills[0].description, '</script><script>alert(1)</script> $& $1', 'the data block parses back to the same text')
eq(siteUrl({ siteUrl: 'https://example.org/map' }, {}), 'https://example.org/map/', 'map.siteUrl wins, with a trailing slash')

// ── the repository's own map ─────────────────────────────
eq(siteProblems(ROOT), [], 'docs/site/map.json matches this repository')
const out = mkdtempSync(path.join(tmpdir(), 'grimoire-site-'))
try {
  const r = await build(ROOT, out)
  eq(r.problems, [], 'the site builds')
  const page = readFileSync(path.join(out, 'index.html'), 'utf8')
  const built = JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(page)[1])
  const skillDirs = readdirSync(path.join(ROOT, 'skills')).filter((d) => existsSync(path.join(ROOT, 'skills', d, 'SKILL.md')))
  eq(built.facts.skills.map((s) => s.name).sort(), skillDirs.sort(), 'every skill in the repository is in the page')
  ok(built.facts.graphTools.length > 0 && built.facts.graphTools.every((t) => t.name.startsWith('graph_') && t.description), 'the code graph tools come from its registry')
  eq(built.facts.version, JSON.parse(readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8')).version, 'the page carries the plugin version')
  ok(!/\{\{[A-Z_]+\}\}/.test(page), 'no placeholder is left in the page')
  const briefFiles = readdirSync(path.join(ROOT, 'workflows', 'briefs')).filter((f) => f.endsWith('.md') && f !== 'README.md').map((f) => f.slice(0, -3)).sort()
  eq(built.facts.briefs.slice().sort(), briefFiles, 'every brief of the loop is in the page')
  eq(briefFiles.filter((b) => !built.facts.briefRows.some((r) => r.name === b)), [], "each brief's dispatch and model come from the briefs README table")
  ok(existsSync(path.join(out, '.nojekyll')), 'Pages serves it as is (.nojekyll)')
} finally { rmSync(out, { recursive: true, force: true }) }

console.log(`\n${PASS} passed, ${FAIL} failed`)
if (FAIL) process.exit(1)
