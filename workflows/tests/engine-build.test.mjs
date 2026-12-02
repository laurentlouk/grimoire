// ════════════════════════════════════════════════════════════════════════════
//  The engine as the Workflow tool runs it — workflows/dist/orchestrate-loop.js
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/engine-build.test.mjs
//
//  The Workflow tool refuses a script over 524,288 bytes; the commented source crossed that at
//  0.23.0 and no launch went through until a live test (2026-11-30) ran a stripped copy. What this
//  locks down:
//    • the committed build is the current source's (its stamp), under the cap, and compiles
//    • the build RUNS: a preview and a whole execute run, on stubbed agents, as the source does
//    • with the parser present (CI installs it), a fresh build equals the committed one, byte for byte
//    • the stripper removes comments and nothing else, in the places a naive one breaks
import { childWorkflow, stageRunner } from './support/child-workflow.mjs'
import { readFileSync } from 'node:fs'
import { SRC, DIST, CAP, DIST_DIR, checkDist, checkBuild, stages, compiles, loadParser, strip, buildText } from '../../scripts/build-engine.mjs'
import { lockArgs, lockShim, happy, T, impl } from './support/script-harness.mjs'
import { loadTargets, checkTarget } from '../../scripts/build-ts.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const dist = readFileSync(DIST, 'utf8')
const src = readFileSync(SRC, 'utf8')

console.log('\n── 1 · the committed build')
{
  const problems = checkDist()
  ok(problems.length === 0, `stamped with the current source, under the cap, compiling${problems.length ? ` — ${problems.join(' · ')}` : ''}`)
  ok(Buffer.byteLength(dist) < CAP && Buffer.byteLength(src) > Buffer.byteLength(dist), `${Buffer.byteLength(dist)} bytes (source ${Buffer.byteLength(src)}, cap ${CAP})`)
  ok(checkDist({ src: src + '\n// one more line', dist }).some((p) => /stale/.test(p)), 'a source edited after the build reads as stale')
  ok(checkDist({ src, dist: dist.replace('export const meta', 'const meta') }).some((p) => /begin with/.test(p)), 'a build that does not begin with `export const meta` is refused')
}

async function drive(body, args, responder, workflow = childWorkflow) {
  const calls = []
  const agent = lockShim(async (prompt, opts = {}) => {
    const label = opts.label || '?'
    calls.push(label)
    if (label === 'harness-context') return { harnessMemory: '', agentMemory: {}, priorLearnings: [], priorLedgers: [] }
    if (label === 'ledger') return { path: 'runs/x.json', branch: 'harness/run-x' }
    if (label === 'crystallize') return { reports: [], skillsCreated: [], skillsPatched: [], memoryEntriesAdded: 0, docsSynced: [], prUrl: '', summary: '' }
    const r = await responder(label, prompt)
    return r === undefined ? happy(label, prompt) : r
  })
  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', body.replace(/^export const meta/m, 'const meta'))
  const result = await fn(agent, (th) => Promise.all(th.map((t) => Promise.resolve().then(t).catch(() => null))), async () => {}, () => {}, () => {},
    { specPath: 'docs/specs/x.md', planPath: 'docs/plans/x.md', project: 'PROJ-1', repos: [{ name: 'api', path: 'repositories/api', agent: 'backend-engineer', tags: ['backend'], gate: null }],
      precheck: false, verifyFindings: false, telemetry: { enabled: false }, ...lockArgs, ...args },
    { total: null, spent: () => 0, remaining: () => Infinity }, workflow)
  return { result, calls }
}
const INDEX = { slices: [{ slice: 1, sliceLabel: 'v', issues: [{ id: 'PROJ-2', title: 'a', repo: 'api', state: 'todo', assignee: '', dependsOn: [] }, { id: 'PROJ-3', title: 'b', repo: 'api', state: 'todo', assignee: '', dependsOn: ['PROJ-2'] }] }], hookProblems: [] }
const respond = (label, p) => {
  if (label === 'parse-index') return INDEX
  if (label.startsWith('hydrate:')) return { tasks: ['PROJ-2', 'PROJ-3'].filter((id) => p.includes(`- ${id} `)).map((id) => T(id, { dependsOn: id === 'PROJ-3' ? ['PROJ-2'] : [] })) }
  if (label.startsWith('impl:')) return impl('aaaaaaa')
}

console.log('\n── 2 · the build runs as the source does')
{
  const built = [] // the built engine runs the built stages, from workflows/dist/
  const a = await drive(dist, {}, respond, stageRunner({ dir: DIST_DIR, calls: built }))
  ok(a.result.preview === true && a.calls.length === 1 && a.calls[0] === 'parse-index', 'preview: the index only')
  const b = await drive(src, { execute: true }, respond)
  const c = await drive(dist, { execute: true }, respond, stageRunner({ dir: DIST_DIR, calls: built }))
  ok(built.length === 2 && built.every((x) => x.scriptPath === 'workflows/dist/reconcile.js'), `the build ran its reconcile stage from workflows/dist/ (${built.map((x) => x.scriptPath).join(', ')})`)
  ok(c.result.done.map((d) => d.id).join(',') === 'PROJ-2,PROJ-3', 'execute: both tasks landed on the build')
  ok(JSON.stringify(c.calls) === JSON.stringify(b.calls), `the same dispatches, in the same order, as the source (${c.calls.length})`)
}

const parser = await loadParser()
console.log(`\n── 3 · a fresh build equals the committed one${parser ? '' : ' — SKIPPED: no parser (npm ci --prefix tools/graph)'}`)
if (parser) {
  const fresh = await buildText(src)
  ok(fresh.text === dist, `byte for byte (${fresh.comments} comments removed, ${fresh.tokens} tokens identical)`)
  for (const st of stages()) {
    const b = await buildText(readFileSync(st.src, 'utf8'))
    ok(b.text === readFileSync(st.dist, 'utf8'), `the stage ${st.name}: byte for byte (${b.comments} comments removed, ${b.tokens} tokens identical)`)
  }
}

console.log('\n── 3b · the stages: each built, checked, and none without its source')
{
  // the reconcile stage is TypeScript since 0.59.0 (src/workflows/stages/reconcile/), built by scripts/build-ts.mjs,
  // which checks it (scripts/build-ts.test.mjs: stale, edited, over the cap); this build leaves it alone
  const ts = loadTargets().targets.find((t) => t.out === 'workflows/dist/reconcile.js')
  ok(!!ts && ts.runtime === 'workflow' && checkTarget(ts).length === 0, `the reconcile stage is the current build of its TypeScript sources${ts ? ` (src/${ts.entry})` : ''}`)
  ok(checkBuild().length === 0 && !stages().some((st) => st.name === 'reconcile.js'), `the engine's build checks the engine and its JavaScript stages (${stages().length}), and counts the TypeScript one as sourced`)
  for (const st of stages()) {
    const stDist = readFileSync(st.dist, 'utf8')
    ok(checkDist({ src: readFileSync(st.src, 'utf8') + '\n// edited', dist: stDist, name: `workflows/dist/${st.name}` }).some((p) => p.includes(`${st.name} is stale`)), `the stage ${st.name} edited after the build reads as stale, by its name`)
  }
}

console.log(`\n── 4 · the stripper removes comments, and nothing else${parser ? '' : ' — SKIPPED: no parser'}`)
if (parser) {
  const cases = [
    ['a line comment alone takes its line', 'const a = 1\n  // gone\nconst b = 2\n', 'const a = 1\nconst b = 2\n'],
    ['a trailing comment leaves the code, without its blanks', 'const a = 1 // gone\n', 'const a = 1\n'],
    ['a block comment between tokens never joins them', 'const a = b/**/+/**/c\n', 'const a = b + c\n'],
    ['// inside a string stays', "const u = 'http://x/*y*/'\n", "const u = 'http://x/*y*/'\n"],
    ['// inside a template, and in its ${…}, stays', 'const t = `a // b ${"/* c */"} d`\n', 'const t = `a // b ${"/* c */"} d`\n'],
    ['a regex holding // and /* stays', 'const r = /\\/\\/|\\/\\*/g\n', 'const r = /\\/\\/|\\/\\*/g\n'],
    ['a division is not a regex', 'const q = a / b / c // half\n', 'const q = a / b / c\n'],
    ['multi-byte text before a comment keeps its place', "const s = 'é — ·' /* x */\nconst t = 1\n", "const s = 'é — ·'\nconst t = 1\n"],
  ]
  for (const [name, input, want] of cases) {
    let got
    try { got = strip(parser, input).text } catch (e) { got = `THROWS ${e.message}` }
    ok(got === want, `${name}${got === want ? '' : ` — got ${JSON.stringify(got)}`}`)
  }
}

ok(compiles('const meta = {}; return 1') === null && compiles('return (') !== null, 'compiles() tells a body that compiles from one that does not')

console.log(`\n${'═'.repeat(60)}\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
