// ════════════════════════════════════════════════════════════════════════════
//  The design reaches the build, and a person's step blocks nothing — orchestrate-loop.js
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/factory-done.test.mjs
//
//  (docs/specs/2026-12-16-factory-done-design.md, D1, D2, D7, D13, D14)
//  A run was built from a spec with drawn screens, and no agent of it was ever told that they exist. Its
//  issues each held one step only a person can do, so the hydration put them off whole, and what
//  depended on them never ran. So:
//    • the engine looks for the design beside the spec; the hydration gives each task its screens, and
//      the implementer and the spec reviewer get them
//    • a design named and not found refuses the run
//    • an issue labelled grimoire:human-test is never built, and holds nobody up
//    • a step only a person can do is reported, the rest of its issue is built, and what depends on it runs
import { readFileSync } from 'node:fs'
import { run, QUIET, API, INPUTS, RUN_BRANCH, PR_URL, T, BLOCKED, happy, payloadOf } from './support/script-harness.mjs'

const ENGINE = readFileSync(new URL('../orchestrate-loop.js', import.meta.url), 'utf8')

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)

const ARGS = (more = {}) => ({ ...QUIET, repos: [API], builtinEnvChecks: false, pluginRoot: '/plugin', ...more })
const PAID = { file: 'Paid.dc.html', state: 'sigma://shop/ios/paid--default', route: '/paid' }
const FOUND = { index: { designFound: true } }
const implOf = (p) => p.slice(p.indexOf('## Screens'))

// ══════════════ D-1 · the drawn screens reach whoever builds and judges them ══════════════
{
  const { prompt, calls, result } = await run('D-1 · a design beside the spec', [T('PROJ-1', { screens: [PAID, { file: 'Main.dc.html' }] }), T('PROJ-2')], happy, { args: ARGS(), ...FOUND })
  ok(prompt('parse-index').includes('docs/specs/x.design') && prompt('parse-index').includes('designFound'), 'the index is asked whether docs/specs/x.design exists')
  const hydrate = calls.filter((c) => c.label.startsWith('hydrate:')).map((c) => c.prompt)
  ok(hydrate.length === 2 && hydrate.every((p) => p.includes('docs/specs/x.design/design.json') && p.includes('`screens`')), 'each hydration gives each task its screens')
  ok(/only if that file exists[^\n]*`screens`/.test(hydrate[0]), 'the early one, sent before the index says so, only if it is there')
  const impl = implOf(prompt('impl:PROJ-1'))
  ok(impl.includes('`Paid.dc.html` · state `sigma://shop/ios/paid--default` · route `/paid`') && impl.includes('- `Main.dc.html`'), 'the implementer gets each one, with its state and its route')
  ok(impl.includes('node /plugin/scripts/design.mjs render docs/specs/x.design'), 'and how to draw them')
  const hawk = calls.find((c) => c.label.startsWith('spec-hawk:PROJ-1')).prompt
  ok(hawk.includes('## Screens') && hawk.includes('`Paid.dc.html`') && hawk.includes('design-deviation'), 'the spec reviewer judges the build against them')
  ok(calls.filter((c) => c.label.endsWith(':PROJ-1') && c.prompt.includes('## Screens')).length === 2, 'nobody else is sent them')
  ok(!prompt('impl:PROJ-2').includes('## Screens'), 'a task with no screen is told nothing')
  eq(result.inputs.designPath, 'docs/specs/x.design', 'the result names the design, for the check at the end')
}
{
  const bad = [{ file: '../../etc/passwd' }, { file: '../Up.dc.html' }, { file: 'a`b.dc.html' }, { file: 'Ok.dc.html', state: 'x\ny' }, { file: 'cart/Paid.dc.html' }, 'Main.dc.html', { file: 'Ok.dc.html' }]
  const { prompt, logs } = await run('D-1b · what a hydration returns is data', [T('PROJ-1', { screens: bad })], happy, { args: ARGS(), ...FOUND })
  eq(implOf(prompt('impl:PROJ-1')).split('\n').filter((l) => /^- `/.test(l)), ['- `Ok.dc.html` · state `x y`', '- `cart/Paid.dc.html`'], 'a way out of the folder, a markup name and a repeat are dropped; a board in a folder is not')
  ok(logs.some((l) => /PROJ-1: .*not artboards of the design.*Up\.dc\.html/.test(l)), 'and what was dropped is said')
}

// ══════════════ D-2 · no design, or one that is not where it was said to be ══════════════
{
  const { prompt, calls, result } = await run('D-2a · none beside the spec', [T('PROJ-1', { screens: [PAID] })], happy, { args: ARGS(), index: { designFound: false } })
  ok(calls.every((c) => !c.prompt.includes('## Screens')) && !calls.find((c) => c.label.startsWith('hydrate:w')).prompt.includes('design.json'), 'the run goes on, and nobody is sent a screen')
  eq(result.inputs.designPath, null, 'the result says there was none')
  ok(prompt('impl:PROJ-1') !== '', 'the task is built')
  ok(/deltaFound[^\n]*false[^\n]*`measured` block/.test(prompt('parse-index')), 'a prototype’s measured delta is no plan: the index is told so')
  const { logs } = await run('D-2a2 · the index does not say', [T('PROJ-1', { screens: [PAID] })], happy, { args: ARGS() })
  ok(logs.some((l) => /did not say whether docs\/specs\/x\.design\/design\.json exists/.test(l)), 'it is said, never lost in silence')
}
{
  const { calls, result } = await run('D-2b · named, and not there', [T('PROJ-1')], happy, { args: ARGS({ designPath: 'docs/prototypes/x/a.design' }), index: { designFound: false } })
  eq(result.error, 'invalid_pipeline_inputs', 'the run refuses to start')
  ok(/docs\/prototypes\/x\/a\.design/.test((result.problems || []).join()) && !calls.some((c) => c.label.startsWith('impl:')), 'naming the folder, before anything is built')
}
{
  const { prompt } = await run('D-2c · the prototype’s spec, the variant’s design', [T('PROJ-1')], happy, { args: ARGS({ specPath: 'docs/prototypes/x/a-design.md' }), ...FOUND })
  ok(prompt('parse-index').includes('docs/prototypes/x/a.design'), 'a-design.md has a.design beside it')
}

// ══════════════ D-3 · a replan keeps the screens ══════════════
{
  let n = 0
  const respond = (label, p, o, calls) => {
    if (label === 'impl:PROJ-1' && n++ === 0) return { status: 'BLOCKED', summary: 'x', concerns: 'the API is missing' }
    if (label.startsWith('replan')) return { decision: 'REVISE', reason: 'split it', cause: 'code', learnings: [], tasks: [T('PROJ-1', { taskText: 'again' }), T('1.2', { ticket: 'NO_TICKET', taskText: 'the API' })] }
    return happy(label, p, o, calls)
  }
  const { calls } = await run('D-3 · the replanner never sees the design', [T('PROJ-1', { screens: [PAID] })], respond, { args: ARGS(), ...FOUND })
  const again = calls.filter((c) => c.label.startsWith('impl:PROJ-1'))
  ok(again.length === 2 && again[1].prompt.includes('`Paid.dc.html`'), 'the task it sends back still builds its screen')
}

// ══════════════ H-1 · an issue a person tests is not the loop's ══════════════
{
  const human = { id: 'PROJ-9', title: 'Test it on a phone', repo: 'api', state: 'todo', assignee: '', dependsOn: ['PROJ-1'], humanTest: true }
  const issue = (id, dependsOn = []) => ({ id, title: id, repo: 'api', state: 'todo', assignee: '', dependsOn })
  const index = { slices: [{ slice: 1, sliceLabel: 'v', issues: [issue('PROJ-1'), human, issue('PROJ-2', ['PROJ-9'])] }], designFound: false }
  const { prompt, result, labels } = await run('H-1 · the label grimoire:human-test', [T('PROJ-1'), T('PROJ-2')], happy, { args: ARGS(), index })
  ok(prompt('parse-index').includes('grimoire:human-test') && prompt('parse-index').includes('humanTest'), 'the index is asked for it')
  ok(!labels.includes('impl:PROJ-9'), 'it is not built')
  eq(result.done.map((d) => d.id).sort(), ['PROJ-1', 'PROJ-2'], 'and what was linked after it is')
  eq(result.blocked, [], 'nothing waits for a person')
  eq(result.humanIssues, [{ id: 'PROJ-9', title: 'Test it on a phone', repo: 'api' }], 'the result lists it apart')
  const view = await run('H-1b · the preview', [T('PROJ-1')], happy, { args: ARGS({ execute: false }), index })
  eq(view.result.inputs, { specPath: INPUTS.specPath, planPath: INPUTS.planPath, project: INPUTS.project, designPath: null }, 'and it says what it was asked to build')
  eq([view.result.stillToBuild.map((i) => i.id), view.result.humanIssues.map((i) => i.id)], [['PROJ-1', 'PROJ-2'], ['PROJ-9']], 'neither does the estimate count it')
}

// ══════════════ H-2 · a step only a person can do, inside an issue of the loop ══════════════
{
  const checks = ['Buy once with a real card', 'Buy once with a real card', ' ']
  const { result } = await run('H-2a · the rest of the issue is built', [T('PROJ-1', { humanChecks: checks }), T('PROJ-2', { dependsOn: ['PROJ-1'] })], happy, { args: ARGS() })
  eq(result.done.map((d) => d.id).sort(), ['PROJ-1', 'PROJ-2'], 'both land')
  eq(result.humanChecks, [{ task: 'PROJ-1', repo: 'api', check: 'Buy once with a real card' }], 'and the check is reported, once')
}
{
  const { result, logs, labels } = await run('H-2b · an issue that is nothing else', [T('PROJ-1', { deferred: true, deferredReason: 'a person accepts the terms', humanChecks: ['Accept the store’s terms'] }), T('PROJ-2', { dependsOn: ['PROJ-1'] })], happy, { args: ARGS() })
  ok(!labels.includes('impl:PROJ-1'), 'it is not built')
  eq([result.done.map((d) => d.id), result.blocked], [['PROJ-2'], []], 'what depends on it is')
  eq([result.deferred, result.humanChecks.map((h) => h.check)], [[{ id: 'PROJ-1', repo: 'api', reason: 'a person accepts the terms', person: true }], ['Accept the store’s terms']], 'both are said, and that nothing else is left in it')
  ok(logs.some((l) => /PROJ-1: .*only a person.*PROJ-2|PROJ-1: .*only a person/.test(l)), 'with why')
}
{
  const { result } = await run('H-2c · any other deferral still holds its dependents', [T('PROJ-1', { deferred: true, deferredReason: 'the other API must exist first' }), T('PROJ-2', { dependsOn: ['PROJ-1'] })], happy, { args: ARGS() })
  eq([result.done, result.blocked.map((b) => b.id)], [[], ['PROJ-2']], 'as before')
}

{
  let n = 0
  const respond = (label, p, o, calls) => {
    if (label === 'impl:PROJ-1' && n++ === 0) return { status: 'BLOCKED', summary: 'x', concerns: 'only the account owner can do this' }
    if (label.startsWith('replan')) return { decision: 'REVISE', reason: 'a person must', cause: 'code', learnings: [], tasks: [T('PROJ-1', { deferred: true, deferredReason: 'the account owner signs', humanChecks: ['Sign the form'] })] }
    return happy(label, p, o, calls)
  }
  const { result } = await run('H-2d · a replan that finds only a person’s step', [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })], respond, { args: ARGS() })
  eq([result.done.map((d) => d.id), result.halt, result.humanChecks.map((h) => h.check), result.deferred[0].person], [['PROJ-2'], null, ['Sign the form'], true], 'what waited for it runs, and the run ends')
}
{
  // a person's step was noted in it first, and then its own work was put off: it is no person's issue
  let n = 0
  const respond = (label, p, o, calls) => {
    if (label === 'impl:PROJ-1' && n++ === 0) return { status: 'BLOCKED', summary: 'x', concerns: 'the bank has no API yet' }
    if (label.startsWith('replan')) return { decision: 'REVISE', reason: 'needs the API', cause: 'code', learnings: [], tasks: [T('PROJ-1', { deferred: true, deferredReason: 'the bank has no API yet' })] }
    return happy(label, p, o, calls)
  }
  const { result } = await run('H-2e · a person’s step, and work that cannot be done', [T('PROJ-1', { humanChecks: ['Pay once'] }), T('PROJ-2', { dependsOn: ['PROJ-1'] })], respond, { args: ARGS() })
  eq([result.deferred, result.humanChecks.map((h) => h.check), result.blocked.map((b) => b.id)], [[{ id: 'PROJ-1', repo: 'api', reason: 'the bank has no API yet' }], ['Pay once'], ['PROJ-2']], 'it is put off for its own work, and what depends on it waits')
}

// ══════════════ N-1 · a batch with nothing left to run still has a result to check ══════════════
{
  const { result } = await run('N-1 · everything is done', [], happy, { args: ARGS(), index: { slices: [{ slice: 1, issues: [{ id: 'PROJ-1', repo: 'api', state: 'done' }] }], designFound: true } })
  eq([result.inputs && result.inputs.specPath, result.inputs && result.inputs.designPath, result.done], [INPUTS.specPath, 'docs/specs/x.design', []], 'it names the spec and the design')
}

// ══════════════ N-2 · a ready pull request holds what its slot closed on, and nothing later ══════════════
// Batch 1 left api's PR ready, with PROJ-1 in it. Batch 2 landed PROJ-2 on the same run branch and halted
// before its slot. Batch 3 found both on the branch and a ready PR: "nothing to run", and PROJ-2 in no PR.
{
  const { cksum } = new Function(`${ENGINE.slice(ENGINE.indexOf('const B64_CHARS'), ENGINE.indexOf('// A heredoc that lands as a decoded file'))}\nreturn { cksum }`)()
  const pr = (landedTasks, more = {}) => {
    const marker = Buffer.from(JSON.stringify({ version: 2, runId: 'r', project: 'PROJ-700', repo: 'api', runBranch: RUN_BRANCH, base: 'origin/main', attempt: 1, lastSeq: 9, replansUsed: 0, fixRounds: {}, outputTokensSpent: 0, landedTasks, ...more }), 'utf8').toString('base64')
    return { repo: 'api', url: PR_URL, state: 'OPEN', isDraft: false, marker, len: marker.length, sum: cksum(marker) }
  }
  const A = ['PROJ-1', 'aaaaaaa'], B = ['PROJ-2', 'bbbbbbb']
  const landed = ([id, headSha]) => ({ id, repo: 'api', runBranch: RUN_BRANCH, headSha, commits: [headSha], files: ['src/a.ts'], ticket: id, summary: id })
  const at = (...of) => ({ designFound: false, runBranches: [{ repo: 'api', local: 'bbbbbbb', remote: 'aaaaaaa', sync: 'ahead' }], reconcile: of.map(([id, sha]) => ({ id, repo: 'api', sha, onBranch: true, inBase: 'no' })) })
  const batch3 = (name, marker, more = {}) => run(name, [T('PROJ-1'), T('PROJ-2')], happy, { args: ARGS({ resumeState: { version: 2, attempt: 2, lastSeq: 30, replansUsed: 0, landedTasks: [landed(A), landed(B)], ...more } }), index: { ...at(A, B), prState: [marker] } })

  const owed = await batch3('N-2a · work landed after the slot that marked the PR ready', pr([A]))
  ok(!/Nothing to run/.test(owed.result.note || '') && owed.labels.includes('gate:api'), 'the repository is gated again')
  ok(!owed.labels.some((l) => l.startsWith('impl:')) && owed.result.prs.length === 1, 'nothing is built again, and its PR comes back ready')
  ok(owed.logs.some((l) => /api: its PR .* is out of draft without PROJ-2/.test(l)), 'the log says which work the PR does not hold')
  const view = await run('N-2b · the preview says it', [T('PROJ-1'), T('PROJ-2')], happy, { args: ARGS({ execute: false, resumeState: { version: 2, attempt: 2, lastSeq: 30, landedTasks: [landed(A), landed(B)] } }), index: { ...at(A, B), prState: [pr([A])] } })
  ok(!/Nothing to run/.test(view.result.note || '') && view.result.preview === true, 'a slot is still owed')

  const held = await batch3('N-2c · the PR holds both', pr([A, B]))
  ok(/Nothing to run/.test(held.result.note), 'nothing is owed')
  eq(held.result.shippedBefore, [{ repo: 'api', pr: PR_URL, ids: ['PROJ-1', 'PROJ-2'] }], 'and the result says what its ready PR holds')
  const again = await batch3('N-2d · PROJ-2 landed again since, at another commit', pr([A, ['PROJ-2', 'ccccccc']]))
  ok(again.labels.includes('gate:api'), 'the PR holds the old one: gated again')
  const full = await batch3('N-2e · a marker too small for every task counts those it left out', pr([A], { omitted: 1 }))
  ok(/Nothing to run/.test(full.result.note), 'nothing is owed for a task its marker had no room for')

  // a run that goes on in another repository still says what this one holds
  const more = await run('N-2f · one repository shipped before, one issue left', [T('PROJ-1'), T('PROJ-5', { repo: 'web', agent: 'web-engineer' })], happy, { args: ARGS({ repos: [API, { name: 'web', path: 'repositories/web', agent: 'web-engineer', tags: [], gate: null }], resumeState: { version: 2, attempt: 2, lastSeq: 30, landedTasks: [landed(A)] } }), index: { ...at(A), prState: [pr([A])] } })
  eq([more.result.shippedBefore, more.result.prs.map((p) => p.repo)], [[{ repo: 'api', pr: PR_URL, ids: ['PROJ-1'] }], ['web']], 'beside the ones this run marked ready')

  // what a person must check, found before the run stopped, is still said after it goes on
  const H = { task: 'PROJ-1', repo: 'api', check: 'Pay with a real card' }
  const kept = await run('N-3a · the checks a resume brings back', [T('PROJ-1'), T('PROJ-2', { humanChecks: ['Read the receipt'] })], happy, { args: ARGS({ resumeState: { version: 2, attempt: 2, lastSeq: 30, landedTasks: [landed(A)], humanChecks: [H, H, { task: 'PROJ-99', repo: 'api', check: 'not of this project' }, 'x'] } }), index: at(A) })
  eq(kept.result.humanChecks, [H, { task: 'PROJ-2', repo: 'api', check: 'Read the receipt' }], 'each once, with those of this batch')
  const ended = await batch3('N-3b · nothing left to run', pr([A, B]), { humanChecks: [H] })
  eq(ended.result.humanChecks, [H], 'said all the same')
  const states = []
  const writer = (label, p, o, calls) => {
    if (!label.startsWith('journal#')) return happy(label, p, o, calls)
    const [lines, state, done] = ['chunk', 'runjson', 'landed'].map((n) => payloadOf(p, n))
    if (state) states.push(JSON.parse(state))
    const size = (t) => Buffer.byteLength(t, 'utf8')
    return { runDir: '/r', lines: lines.trim().split('\n').length, bytes: size(lines), ...(state ? { runJson: 'ok', runJsonBytes: size(state) } : { runJson: 'kept', runJsonBytes: 0 }), landed: done ? done.trim().split('\n').length : 0 }
  }
  await run('N-3c · the checkpoint', [T('PROJ-1', { humanChecks: [H.check] })], writer, { args: ARGS({ runId: 'run-h', telemetry: { flushEvery: 1 } }) })
  ok(states.length > 1 && !('humanChecks' in states[0].checkpoint), 'says nothing while there is none')
  eq(states[states.length - 1].checkpoint.humanChecks, [H], 'and keeps them for the next launch')
}

// ══════════════ R-1 · a task a replan wrote is in no tracker: the result and landed.jsonl say which ══════════════
{
  const lines = []
  const reply = (label, p, o, calls) => {
    if (label.startsWith('impl:PROJ-2')) return BLOCKED
    if (label.startsWith('replan')) return { decision: 'REVISE', reason: 'repair', learnings: [], tasks: [T('FIX-1', { ticket: 'NO_TICKET', taskText: 'repair it' })] }
    if (!label.startsWith('journal#')) return happy(label, p, o, calls)
    const [events, state, done] = ['chunk', 'runjson', 'landed'].map((n) => payloadOf(p, n))
    if (done) lines.push(...done.trim().split('\n').map((l) => JSON.parse(l)))
    const size = (t) => Buffer.byteLength(t, 'utf8')
    return { runDir: '/r', lines: events.trim().split('\n').length, bytes: size(events), ...(state ? { runJson: 'ok', runJsonBytes: size(state) } : { runJson: 'kept', runJsonBytes: 0 }), landed: done ? done.trim().split('\n').length : 0 }
  }
  const { result } = await run('R-1 · a replan adds a repair', [T('PROJ-1'), T('PROJ-2')], reply, { args: ARGS({ runId: 'run-i', telemetry: { flushEvery: 1 } }) })
  eq(result.invented, ['FIX-1'], 'the result names it')
  const marks = Object.fromEntries(lines.map((l) => [l.id, l.replan === true]))
  eq([marks['PROJ-1'], marks['FIX-1']], [false, true], 'and so does its line of landed.jsonl')
}

console.log(`\n${FAIL ? '✗' : '✓'} ${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
