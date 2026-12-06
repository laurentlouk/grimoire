// ════════════════════════════════════════════════════════════════════════════
//  Tests — the pick gate (pick-gate.mjs) and the pick record (pick-record.mjs)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node hooks/scripts/pick-gate.test.mjs
//
//  Each hook runs as Claude Code runs it: its wrapper, with a hook payload on stdin. The gate
//  refuses with exit 2 and one `grimoire pick gate:` line; the record writes pick.json, or exits 2
//  with one `grimoire pick:` line when a factory pick question cannot be read.
//
//  PROVISIONAL PAYLOADS: fixtures/pick-workflow-pre.json and fixtures/pick-ask-post.json follow
//  Claude Code's documented hook input (session_id, transcript_path, cwd, hook_event_name,
//  tool_name, tool_input, and tool_response for PostToolUse). D9's probe has not captured a real
//  Workflow or AskUserQuestion payload yet; when it does, replace both fixtures with the captured
//  ones and keep these tests green.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, existsSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const GATE = path.join(HERE, 'pick-gate.sh')
const RECORD = path.join(HERE, 'pick-record.sh')
const FIXTURE_PRE = readFileSync(path.join(HERE, 'fixtures', 'pick-workflow-pre.json'), 'utf8')
const FIXTURE_POST = readFileSync(path.join(HERE, 'fixtures', 'pick-ask-post.json'), 'utf8')

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }

const SANDBOX = realpathSync(mkdtempSync(path.join(tmpdir(), 'grimoire-pick-')))
const PROJ = path.join(SANDBOX, 'project')
const ID = '2026-12-06-export'
const FOLDER = path.join(PROJ, 'docs', 'prototypes', ID)
const PICK = path.join(FOLDER, 'pick.json')
mkdirSync(FOLDER, { recursive: true })
mkdirSync(path.join(PROJ, 'docs', 'specs'), { recursive: true })
const marker = (id, v) => `<!-- grimoire:prototype ${id} ${v} -->`
writeFileSync(path.join(FOLDER, 'a-design.md'), `# Export, A\n\n${marker(ID, 'a')}\n\n## Problem\n`)
writeFileSync(path.join(FOLDER, 'b-design.md'), `# Export, B\n\n${marker(ID, 'b')}\n\n## Problem\n`)
writeFileSync(path.join(FOLDER, 'notes.md'), '# Notes\n')
writeFileSync(path.join(PROJ, 'docs', 'specs', 'search-design.md'), '# Search\n\n## Problem\n')
writeFileSync(path.join(PROJ, 'docs', 'specs', 'export-design.md'), `# Export, copied\n\n${marker(ID, 'b')}\n`)
writeFileSync(path.join(PROJ, 'docs', 'specs', 'stray-design.md'), `# Stray\n\n${marker('2026-12-01-gone', 'a')}\n`)
writeFileSync(path.join(PROJ, 'docs', 'specs', 'broken-design.md'), '# Broken\n\n<!-- grimoire:prototype -->\n')

const ENV = { ...process.env, CLAUDE_PROJECT_DIR: PROJ }
const run = (wrapper, stdin, env = ENV) => {
  const r = spawnSync('/bin/bash', [wrapper], { input: stdin, env, encoding: 'utf8', timeout: 20000 })
  return { code: r.status, err: r.stderr.trim(), out: r.stdout.trim() }
}
const pre = (args, extra = {}) => {
  const p = JSON.parse(FIXTURE_PRE.replaceAll('/project', PROJ))
  if (args !== undefined) p.tool_input.args = args
  return JSON.stringify({ ...p, ...extra })
}
const gate = (args, extra, env) => run(GATE, pre(args, extra), env)
const spec = (rel, more = {}) => ({ specPath: rel, planPath: 'docs/plans/x-plan.md', root: PROJ, ...more })
const writePick = (pick, prototype = ID) => writeFileSync(PICK, JSON.stringify({ schema: 1, prototype, pick, notes: null, at: new Date().toISOString(), via: 'AskUserQuestion' }))
const oneLine = (r, prefix) => r.err.startsWith(prefix) && !r.err.includes('\n')
const readPick = () => { try { return JSON.parse(readFileSync(PICK, 'utf8')) } catch { return null } }

console.log('\n1. The fixture payloads parse')
{
  const p = JSON.parse(FIXTURE_PRE)
  ok(p.hook_event_name === 'PreToolUse' && p.tool_name === 'Workflow' && typeof p.tool_input.args.specPath === 'string', 'the Workflow payload carries tool_input.args.specPath')
  const q = JSON.parse(FIXTURE_POST)
  const text = q.tool_input.questions[0].question
  ok(q.tool_name === 'AskUserQuestion' && typeof q.tool_response.answers[text] === 'string', 'the AskUserQuestion payload carries the answer under the question text')
}

console.log('\n2. The gate lets every other spec through')
{
  let r = gate(spec('docs/specs/search-design.md'))
  ok(r.code === 0 && r.err === '', 'a spec outside docs/prototypes, with no marker, passes at once')
  r = gate(undefined, { tool_input: { name: 'nightly-report', args: { day: 'monday' } } })
  ok(r.code === 0 && r.err === '', 'a workflow launched with no specPath passes')
  r = gate(spec(path.join(PROJ, 'docs', 'specs', 'search-design.md')))
  ok(r.code === 0, 'an absolute path to an ordinary spec passes')
  r = gate(spec('docs/specs/no-such-design.md'))
  ok(r.code === 0, 'an ordinary spec that does not exist passes: nothing makes it prototype-born')
  r = run(GATE, '{not json at all')
  ok(r.code === 0, 'an unreadable payload that names no prototype passes')
}

console.log('\n3. The gate refuses a prototype-born spec until its variant is picked')
{
  rmSync(PICK, { force: true })
  let r = gate(spec(`docs/prototypes/${ID}/b-design.md`))
  ok(r.code === 2, 'no pick.json: refused')
  ok(oneLine(r, 'grimoire pick gate: '), 'with one grimoire pick gate: line')
  ok(r.err.includes(`docs/prototypes/${ID}/pick.json`) && /\bb\b/.test(r.err), 'that names the missing pick and the variant')
  writePick('a')
  r = gate(spec(`docs/prototypes/${ID}/b-design.md`))
  ok(r.code === 2 && r.err.includes('"a"'), 'the owner picked a: the b spec is refused, and the message says what was picked')
  r = gate(spec(`docs/prototypes/${ID}/a-design.md`))
  ok(r.code === 0 && r.err === '', 'the a spec passes')
  writePick('b')
  ok(gate(spec(`docs/prototypes/${ID}/b-design.md`)).code === 0, 'after a pick of b, the b spec passes')
  ok(gate(spec(`docs/prototypes/${ID}/a-design.md`)).code === 2, 'and the a spec is refused')
  writePick('neither')
  ok(gate(spec(`docs/prototypes/${ID}/a-design.md`)).code === 2 && gate(spec(`docs/prototypes/${ID}/b-design.md`)).code === 2, 'neither: both are refused')
  writeFileSync(PICK, '{"pick": "b"')
  r = gate(spec(`docs/prototypes/${ID}/b-design.md`))
  ok(r.code === 2 && oneLine(r, 'grimoire pick gate: '), 'a pick.json that does not parse: refused')
  writePick('b', '2026-11-30-other')
  ok(gate(spec(`docs/prototypes/${ID}/b-design.md`)).code === 2, 'a pick.json for another prototype: refused')
  writeFileSync(PICK, JSON.stringify({ schema: 1, prototype: ID, pick: 'B' }))
  ok(gate(spec(`docs/prototypes/${ID}/b-design.md`)).code === 2, 'a pick that is not exactly a, b or neither: refused')
}

console.log('\n4. Every way to name the spec reaches the same verdict')
{
  rmSync(PICK, { force: true })
  ok(gate(spec(path.join(FOLDER, 'b-design.md'))).code === 2, 'an absolute specPath')
  ok(gate(JSON.stringify(spec(`docs/prototypes/${ID}/b-design.md`))).code === 2, 'args given as a JSON string')
  const noRoot = { specPath: `docs/prototypes/${ID}/b-design.md` }
  ok(gate(noRoot).code === 2, 'no args.root: the path is resolved against the payload cwd')
  ok(gate(noRoot, { cwd: SANDBOX }).code === 2, 'a cwd elsewhere: resolved against CLAUDE_PROJECT_DIR')
  ok(gate(spec('docs/specs/export-design.md')).code === 2, 'a copy outside docs/prototypes that keeps the marker is still held')
  writePick('b')
  ok(gate(spec('docs/specs/export-design.md')).code === 0, 'and passes once its variant is picked')
  ok(gate(spec(`docs/prototypes/${ID}/b-design.md`), {}, { ...process.env, CLAUDE_PROJECT_DIR: '' }).code === 0, 'the pick is read from disk, whatever session asks')
}

console.log('\n5. The gate fails closed')
{
  writePick('b')
  let r = gate(spec(`docs/prototypes/${ID}/notes.md`))
  ok(r.code === 2 && oneLine(r, 'grimoire pick gate: '), 'a file in a prototype folder with no marker and no a-/b- name: refused (variant unknown)')
  r = gate(spec(`docs/prototypes/${ID}/c-design.md`))
  ok(r.code === 2, 'a file there that does not exist: refused')
  r = gate(spec('docs/specs/stray-design.md'))
  ok(r.code === 2 && r.err.includes('2026-12-01-gone'), 'a marker whose prototype folder is gone: refused, naming it')
  r = gate(spec('docs/specs/broken-design.md'))
  ok(r.code === 2, 'a broken marker: refused')
  writeFileSync(path.join(FOLDER, 'mixed-design.md'), `# Mixed\n\n${marker('2026-11-30-other', 'b')}\n`)
  r = gate(spec(`docs/prototypes/${ID}/mixed-design.md`))
  ok(r.code === 2, 'a marker that names another prototype than its folder: refused')
  r = run(GATE, `{"tool_name":"Workflow","tool_input":{"args":{"specPath":"docs/prototypes/${ID}/b-design.md"`)
  ok(r.code === 2 && oneLine(r, 'grimoire pick gate: '), 'a payload cut short that names a prototype: refused')
  r = gate({ planPath: `docs/prototypes/${ID}/plan.md` })
  ok(r.code === 2, 'args that name a prototype but carry no specPath: refused')
}

console.log('\n6. The record writes the pick from the answer')
{
  rmSync(PICK, { force: true })
  const post = (mutate = (p) => p, base = FIXTURE_POST) => {
    const p = JSON.parse(base.replaceAll('/project', PROJ))
    return JSON.stringify(mutate(p))
  }
  const text = JSON.parse(FIXTURE_POST).tool_input.questions[0].question
  const answer = (value, extra = {}) => (p) => { p.tool_response.answers[text] = value; delete p.tool_response.annotations; Object.assign(p.tool_response, extra); return p }

  let r = run(RECORD, post())
  ok(r.code === 0 && r.err === '', 'the fixture answer is recorded silently')
  const got = readPick()
  ok(got?.schema === 1 && got.prototype === ID && got.pick === 'b' && got.via === 'AskUserQuestion', 'pick.json says schema 1, the prototype, b, via AskUserQuestion')
  ok(got?.notes === 'Keep the progress bar from A.', 'the annotation notes are kept')
  ok(!Number.isNaN(Date.parse(got?.at)), 'with the time it was answered')
  ok(gate(spec(`docs/prototypes/${ID}/b-design.md`)).code === 0 && gate(spec(`docs/prototypes/${ID}/a-design.md`)).code === 2, 'the gate then lets B through and holds A')

  r = run(RECORD, post(answer('Neither: the export must not block the page')))
  let pick = readPick()
  ok(r.code === 0 && pick?.pick === 'neither' && pick.notes === 'the export must not block the page', 'a typed "Neither: …" records neither, with the rest as notes')
  r = run(RECORD, post(answer('a')))
  pick = readPick()
  ok(r.code === 0 && pick?.pick === 'a' && pick.notes === null, 'a label in another case is still that label; no notes is null')
  r = run(RECORD, post(answer('B, but keep the progress bar')))
  pick = readPick()
  ok(r.code === 0 && pick?.pick === 'b' && pick.notes === 'but keep the progress bar', 'a typed "B, …" records b with the rest as notes')
  r = run(RECORD, post((p) => { p.tool_response = JSON.stringify(p.tool_response); return p }))
  ok(r.code === 0 && readPick()?.pick === 'b', 'a tool_response given as a JSON string is read')
  const outside = JSON.parse(FIXTURE_POST.replaceAll('/project', SANDBOX).replaceAll('(docs/prototypes/', `(${PROJ}/docs/prototypes/`))
  r = run(RECORD, JSON.stringify({ ...outside, tool_response: { ...outside.tool_response, answers: { [outside.tool_input.questions[0].question]: 'A' } } }), { ...process.env, CLAUDE_PROJECT_DIR: '' })
  ok(r.code === 0 && readPick()?.pick === 'a', 'a question naming the folder by absolute path is recorded there, whatever the cwd')
}

console.log('\n7. The record leaves every other question alone')
{
  writePick('b')
  const before = readFileSync(PICK, 'utf8')
  const other = JSON.parse(FIXTURE_POST.replaceAll('/project', PROJ))
  other.tool_input.questions[0].header = 'Scope'
  other.tool_response.questions[0].header = 'Scope'
  let r = run(RECORD, JSON.stringify(other))
  ok(r.code === 0 && r.err === '' && readFileSync(PICK, 'utf8') === before, 'another header: no write, no word')
  const unnamed = JSON.parse(FIXTURE_POST.replaceAll('/project', PROJ).replaceAll(' (docs/prototypes/2026-12-06-export)', ''))
  r = run(RECORD, JSON.stringify(unnamed))
  ok(r.code === 0 && readFileSync(PICK, 'utf8') === before, 'a question that names no prototype folder: no write')
  r = run(RECORD, JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: '/x' }, tool_response: {} }))
  ok(r.code === 0 && r.err === '', 'another tool: silent')
}

console.log('\n8. A factory pick that cannot be read records nothing, and says so')
{
  writePick('b')
  const before = readFileSync(PICK, 'utf8')
  const text = JSON.parse(FIXTURE_POST).tool_input.questions[0].question
  const post = (mutate) => { const p = JSON.parse(FIXTURE_POST.replaceAll('/project', PROJ)); mutate(p); return JSON.stringify(p) }
  let r = run(RECORD, post((p) => { p.tool_response.answers[text] = 'maybe later' }))
  ok(r.code === 2 && oneLine(r, 'grimoire pick: no pick recorded') && readFileSync(PICK, 'utf8') === before, 'a typed answer that is not A, B or Neither: exit 2, pick.json untouched')
  r = run(RECORD, post((p) => { p.tool_response.answers = {} }))
  ok(r.code === 2 && readFileSync(PICK, 'utf8') === before, 'no answer for the question: exit 2')
  r = run(RECORD, post((p) => { for (const q of [p.tool_input.questions[0], p.tool_response.questions[0]]) q.options = q.options.filter((o) => o.label !== 'B'); p.tool_response.answers[text] = 'B' }))
  ok(r.code === 2 && readFileSync(PICK, 'utf8') === before, 'B answered when only A and Neither were offered: exit 2')
  r = run(RECORD, post((p) => { p.tool_input.questions[0].multiSelect = true; p.tool_response.questions[0].multiSelect = true; p.tool_response.answers[text] = 'A, B' }))
  ok(r.code === 2 && readFileSync(PICK, 'utf8') === before, 'a multi-select pick question: exit 2')
  r = run(RECORD, JSON.stringify(JSON.parse(FIXTURE_POST.replaceAll('/project', PROJ).replaceAll('2026-12-06-export', '2026-12-06-missing'))))
  ok(r.code === 2 && r.err.includes('2026-12-06-missing'), 'a prototype folder that does not exist: exit 2, naming it')
  r = run(RECORD, post((p) => { delete p.tool_response }))
  ok(r.code === 2 && readFileSync(PICK, 'utf8') === before, 'no tool_response at all: exit 2')
}

console.log('\n9. The wrappers without node')
{
  const bin = path.join(SANDBOX, 'bin')
  mkdirSync(bin)
  for (const tool of ['cat', 'dirname']) {
    const found = ['/bin', '/usr/bin'].map((d) => path.join(d, tool)).find((p) => existsSync(p))
    symlinkSync(found, path.join(bin, tool))
  }
  const noNode = { ...process.env, PATH: bin, CLAUDE_PROJECT_DIR: PROJ }
  let r = run(GATE, pre(spec(`docs/prototypes/${ID}/b-design.md`)), noNode)
  ok(r.code === 2 && oneLine(r, 'grimoire pick gate: '), 'a launch with a specPath is refused: the gate cannot read it')
  r = run(GATE, pre(undefined, { tool_input: { name: 'nightly-report', args: {} } }), noNode)
  ok(r.code === 0, 'a launch with no specPath passes')
  r = run(RECORD, FIXTURE_POST.replaceAll('/project', PROJ), noNode)
  ok(r.code === 2 && r.err.startsWith('grimoire pick: no pick recorded'), 'a factory pick answer: exit 2, so the session learns nothing was recorded')
  r = run(RECORD, JSON.stringify({ tool_name: 'AskUserQuestion', tool_input: { questions: [{ header: 'Scope', question: 'Which?' }] } }), noNode)
  ok(r.code === 0, 'any other answer: silent')
}

console.log('\n10. Registered, with no switch, and watched by the manifest')
{
  const hooks = JSON.parse(readFileSync(path.join(HERE, '..', 'hooks.json'), 'utf8')).hooks
  const cmd = (s) => `bash "\${CLAUDE_PLUGIN_ROOT}/hooks/scripts/${s}"`
  ok(hooks.PreToolUse.some((e) => e.matcher === 'Workflow' && e.hooks.some((h) => h.command === cmd('pick-gate.sh'))), 'hooks.json runs the gate on PreToolUse for Workflow')
  ok(hooks.PostToolUse.some((e) => e.matcher === 'AskUserQuestion' && e.hooks.some((h) => h.command === cmd('pick-record.sh'))), 'and the record on PostToolUse for AskUserQuestion')
  const { SURFACE } = await import('../../scripts/harness-manifest.mjs')
  ok(['pick-gate.sh', 'pick-gate.mjs', 'pick-record.sh', 'pick-record.mjs', 'pick-roots.mjs'].every((f) => SURFACE.includes(`hooks/scripts/${f}`)), 'all five files join the harness manifest SURFACE')
  const said = ['pick-gate.mjs', 'pick-record.mjs', 'pick-roots.mjs'].map((f) => readFileSync(path.join(HERE, f), 'utf8')).join('\n')
  ok(!/loadConfig|readConfig|GRIMOIRE_[A-Z_]*/.test(said), 'neither hook, nor the roots they share, reads a config key or a GRIMOIRE_ variable')
}

console.log('\n11. The gate reads a pick only inside the project, where the guard protects it')
{
  const pickIn = (dir, id, pick) => { mkdirSync(dir, { recursive: true }); writeFileSync(path.join(dir, 'b-design.md'), `# ${id}\n\n${marker(id, 'b')}\n`); writeFileSync(path.join(dir, 'pick.json'), JSON.stringify({ schema: 1, prototype: id, pick })) }
  const OUT = path.join(SANDBOX, 'out')
  pickIn(path.join(OUT, 'docs', 'prototypes', 'y'), 'y', 'b')
  let r = gate(spec(path.join(OUT, 'docs', 'prototypes', 'y', 'b-design.md')))
  ok(r.code === 2 && oneLine(r, 'grimoire pick gate: ') && r.err.includes('outside the project'), 'a spec in a prototype folder outside the project: refused, though a pick b sits beside it')
  r = gate({ specPath: 'docs/prototypes/y/b-design.md', root: OUT })
  ok(r.code === 2, 'an args.root outside the project is ignored: the spec is not read from there')
  pickIn(path.join(SANDBOX, 'docs', 'prototypes', 'p'), 'p', 'b') // above the project: a walk up from the spec would reach it
  writeFileSync(path.join(PROJ, 'docs', 'specs', 'p-design.md'), `# P, copied\n\n${marker('p', 'b')}\n`)
  r = gate(spec('docs/specs/p-design.md'))
  ok(r.code === 2 && r.err.includes('outside the project'), 'a marker whose only folder sits above the project: refused, naming why')
  const g = (...a) => spawnSync('git', ['-C', PROJ, '-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).status
  const WT = path.join(SANDBOX, 'wt')
  ok(g('init', '-q') === 0 && g('commit', '-q', '--allow-empty', '-m', 'base') === 0 && g('worktree', 'add', '-q', '--detach', WT) === 0, 'the project is a git repository with a linked worktree outside it')
  pickIn(path.join(WT, 'docs', 'prototypes', 'w'), 'w', 'b')
  r = gate(spec(path.join(WT, 'docs', 'prototypes', 'w', 'b-design.md')))
  ok(r.code === 0 && r.err === '', 'a prototype folder in a linked worktree of the project counts: its pick b lets b through')
}

console.log('\n12. The record writes a pick only inside the project')
{
  const EV = path.join(SANDBOX, 'ev')
  mkdirSync(path.join(EV, 'docs', 'prototypes', 'z'), { recursive: true })
  const p = JSON.parse(FIXTURE_POST.replaceAll('/project', PROJ).replaceAll(`(docs/prototypes/${ID})`, `(${EV}/docs/prototypes/z)`))
  const r = run(RECORD, JSON.stringify(p))
  ok(r.code === 2 && oneLine(r, 'grimoire pick: no pick recorded') && r.err.includes('outside the project'), 'a question naming a folder outside the project by absolute path: exit 2, saying why')
  ok(!existsSync(path.join(EV, 'docs', 'prototypes', 'z', 'pick.json')), 'and nothing is written there')
}

rmSync(SANDBOX, { recursive: true, force: true })
console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
