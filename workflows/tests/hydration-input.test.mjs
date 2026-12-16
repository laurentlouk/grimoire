// ════════════════════════════════════════════════════════════════════════════
//  What hydration reports about its inputs: a note goes on, a problem halts with a kind
//  (orchestrate-loop.js)
// ════════════════════════════════════════════════════════════════════════════
//
//  Run:  node workflows/tests/hydration-input.test.mjs
//
//  #299: a hydrator found a delta change the plan named and the delta did not hold, said in the same
//  text that the task could proceed, and had one field to say it in: `inputProblems`, which stops the
//  run. Two tasks landed and twelve never ran, under a halt of no kind.
//
//  What this locks down:
//    • the schema has two channels, and each says which one stops the run; the brief names both
//    • an `inputNotes` entry halts nothing: logged, journaled (`hydrate-note`), in the result, once
//      each, whichever hydration reported it (a cycle's, a prefetch, the early one)
//    • an `inputProblems` entry still halts, now with `kind: 'input'` in the result, the halt event,
//      and the PR's status comment, which says what to settle before resuming
import { rmSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { childWorkflow } from './support/child-workflow.mjs'
import { T, body, happy, heredocs, INPUTS, QUIET, lockArgs, lockShim, indexOf } from './support/script-harness.mjs'

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const NOTE = 'PROJ-1 names delta change `d-files`; the delta holds only D1 and D2 — built from the issue and the plan'
const PROBLEM = 'PROJ-2 asks for a soft delete; the spec asks for a hard one'

// The shared run() answers hydrations itself; here the scenario does.
async function runHydrated(scenario, tasks, hydrate, { args = {}, respond = () => undefined } = {}) {
  const calls = []
  const agent = lockShim(async (prompt, opts = {}) => {
    const label = opts.label || '?'
    calls.push({ label, prompt, opts })
    if (label === 'parse-index') return indexOf(tasks)
    if (label.startsWith('hydrate:')) return hydrate(label, tasks.filter((t) => prompt.includes(`- ${t.id} `)).map((t) => ({ ...t })))
    if (label === 'harness-context') return { harnessMemory: '', agentMemory: {}, priorLearnings: [], priorLedgers: [] }
    if (label === 'ledger') return { path: 'runs/x.json', branch: 'harness/run-x' }
    if (label === 'crystallize') return { reports: [], skillsCreated: [], skillsPatched: [], memoryEntriesAdded: 0, docsSynced: [], prUrl: '', summary: '' }
    const r = await respond(label, prompt)
    return r === undefined ? happy(label, prompt) : r
  })
  const parallel = (thunks) => Promise.all(thunks.map((t) => Promise.resolve().then(t).catch(() => null)))
  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', 'workflow', body)
  const logs = []
  const result = await fn(agent, parallel, async () => {}, (m) => logs.push(m), () => {}, { ...INPUTS, execute: true, ...QUIET, hydrateEarly: false, ...lockArgs, ...args },
    { total: null, spent: () => 0, remaining: () => Infinity }, childWorkflow)
  console.log(`\n── ${scenario}`)
  return { result, calls, logs, labels: calls.map((c) => c.label), prompt: (l) => (calls.find((c) => c.label === l) || {}).prompt || '', schema: (l) => ((calls.find((c) => c.label === l) || {}).opts || {}).schema }
}

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` — got ${JSON.stringify(a)}`}`)
const TMP = mkdtempSync(join(tmpdir(), 'grimoire-hydration-input-'))
// the journal's flushes run for real, so its events are read back from disk
const journaled = (id) => ({ runId: id, telemetry: { dir: TMP, flushEvery: 4 } })
const execJournal = (label, prompt) => {
  if (!label.startsWith('journal#')) return undefined
  const out = spawnSync('/bin/sh', ['-c', (/```bash\n([\s\S]*?)\n```/.exec(prompt) || [])[1] || ''], { encoding: 'utf8' }).stdout
  const num = (re) => Number((re.exec(out) || [])[1] || 0)
  return { runDir: (/^RUNDIR (.+)$/m.exec(out) || [])[1] || '', lines: num(/^LINES (\d+)$/m), bytes: num(/^BYTES (\d+)$/m), runJson: (/^RUNJSON (ok|kept|bad)\b/m.exec(out) || [])[1], runJsonBytes: num(/^RUNJSON_BYTES (\d+)$/m), landed: num(/^LANDED ok (\d+)$/m) }
}
const events = (id) => readdirSync(join(TMP, id, 'events')).sort().flatMap((f) => readFileSync(join(TMP, id, 'events', f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)))

try {
  {
    const r = await runHydrated('HI-1 · a note halts nothing: the task is built, the note is reported', [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })],
      (label, tasks) => ({ tasks, inputNotes: [NOTE] }), { args: { hydrateAhead: 0, ...journaled('run-note') }, respond: execJournal })
    ok(!r.result.halt, 'no halt')
    eq(r.result.done.map((d) => d.id), ['PROJ-1', 'PROJ-2'], 'both tasks landed')
    eq(r.result.hydrationNotes, [NOTE], "the result's hydrationNotes: the note, once, though two hydrations reported it")
    ok(r.logs.filter((l) => l.includes(NOTE) && /hydration note/.test(l)).length === 1, 'logged once')
    eq(events('run-note').filter((e) => e.type === 'hydrate-note').map((e) => [e.label, e.note]), [['hydrate:w1', NOTE]], 'journaled once, with the hydration that reported it')
    const props = r.schema('hydrate:w1').properties
    ok(props.inputNotes && /does not stop the run/i.test(props.inputNotes.description) && /stops the run/i.test(props.inputProblems.description) && /inputNotes/.test(props.inputProblems.description), 'the schema: each channel says whether it stops the run')
  }
  {
    const r = await runHydrated('HI-2 · a problem halts with kind input, and the PR comment says what to settle', [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })],
      (label, tasks) => (tasks.some((t) => t.id === 'PROJ-2') ? { tasks: [], inputProblems: [PROBLEM] } : { tasks }), { args: { hydrateAhead: 0, ...journaled('run-problem') }, respond: execJournal })
    eq(r.result.halt, { reason: `hydration found input problems: ${PROBLEM}`, kind: 'input' }, 'the halt: its reason, kind input')
    eq([r.result.done.map((d) => d.id), r.result.blocked.map((b) => b.id)], [['PROJ-1'], ['PROJ-2']], 'what landed stands; the rest is blocked')
    eq(events('run-problem').filter((e) => e.type === 'halt').map((e) => e.kind), ['input'], 'the halt event carries the kind')
    const comment = heredocs(r.prompt('ship:api#halt')).find((d) => d.includes('The grimoire run halted')) || ''
    ok(/\*\*Fix first:\*\*\n- settle .*tracker.*(spec|plan)/i.test(comment) && comment.includes('(`input`)'), 'the status comment: what to settle first, and the kind')
  }
  {
    const r = await runHydrated('HI-3 · a problem and a note together: the problem decides', [T('PROJ-1')], (label, tasks) => ({ tasks, inputNotes: [NOTE], inputProblems: [PROBLEM] }))
    ok(r.result.halt && r.result.halt.kind === 'input' && !r.labels.some((l) => l.startsWith('impl:')), 'halted, nothing dispatched')
    eq(r.result.hydrationNotes, [NOTE], 'the note is still reported')
  }
  for (const [why, args, label] of [['a prefetch', { hydrateAhead: 2, hydrateRideAlong: false }, 'hydrate:p1'], ['the early hydration', { hydrateEarly: true }, 'hydrate:early']]) {
    const tasks = [T('PROJ-1'), T('PROJ-2', { dependsOn: ['PROJ-1'] })]
    const r = await runHydrated(`HI-4 · a note from ${why} is reported too`, tasks, (l, asked) => ({ tasks: l === 'hydrate:early' ? tasks.map((t) => ({ ...t })) : asked, ...(l === label ? { inputNotes: [NOTE] } : {}) }), { args })
    ok(r.labels.includes(label) && !r.result.halt && r.result.done.length === 2, `${label} ran, both landed`)
    eq(r.result.hydrationNotes, [NOTE], 'its note is in the result')
  }
  {
    const r = await runHydrated('HI-5 · nothing to note, or a malformed one: an empty list', [T('PROJ-1')], (label, tasks) => ({ tasks, inputNotes: ['', '  ', null, 7] }))
    eq(r.result.hydrationNotes, [], 'blank and non-text entries are dropped')
  }
  {
    const brief = readFileSync(new URL('../briefs/hydrate.md', import.meta.url), 'utf8')
    ok(brief.includes('`inputNotes`') && brief.includes('`inputProblems`') && /delta[\s\S]{0,400}`inputNotes`/.test(brief), 'the brief names both channels, and sends a change the delta does not hold to the notes')
  }
} finally {
  rmSync(TMP, { recursive: true, force: true })
}
console.log(`\n${PASS} passed · ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
