// grimoire · tests for scripts/conduct.mjs: the DAG of a project built by conversations, its three
// modes, what lands and on what proof, the models it picks, the run folder the loop's readers read,
// and the machine's heavy turns.
//   Run:  node scripts/conduct.test.mjs
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_MODELS, meet, mermaid, modelFor, modelsOf, readReport, waves } from './conduct.mjs'
import { loadRuns, runOutcome } from './render-logs.mjs'
import { taskStates } from './live.mjs'
import { marker } from './prototype.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) PASS++; else FAIL++; console.log(`   ${c ? '✓' : '✗ FAIL:'} ${m}`) }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)
const has = (s, part, m) => ok(String(s).includes(part), `${m}${String(s).includes(part) ? '' : ` (got ${JSON.stringify(s)})`}`)

const CLI = new URL('./conduct.mjs', import.meta.url).pathname
const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-conduct-')))
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }))

const CONFIG = { baseBranch: 'origin/main', repos: [
  { name: 'api', path: 'repositories/api', agent: 'api-engineer', branchModel: 'project', strictPaths: ['src/ledger/**'] },
  { name: 'web', path: 'repositories/web', agent: 'web-engineer' },
] }
const TASKS = [
  { id: 'SHOP-1', title: 'Orders table', repo: 'api', slice: 1, files: ['src/orders/table.ts'] },
  { id: 'SHOP-2', title: 'Export route', repo: 'api', slice: 2, files: ['src/export/route.ts'], blockedBy: ['SHOP-1'] },
  { id: 'SHOP-3', title: 'Export button', repo: 'web', slice: 2, files: ['app/export.tsx'], blockedBy: ['SHOP-2'] },
]
let n = 0
/** A project with its own forge: gh answers what `pr` was last told of a URL. */
function shop(tasks = TASKS, config = CONFIG) {
  const root = join(TMP, `p${n++}`)
  mkdirSync(root)
  writeFileSync(join(root, 'grimoire.config.json'), JSON.stringify(config))
  writeFileSync(join(root, 'tasks.json'), JSON.stringify(tasks))
  const gh = join(root, 'gh')
  writeFileSync(gh, `#!/bin/sh\ncat "${root}/pr-$(basename "$3").json"\n`)
  chmodSync(gh, 0o755)
  const run = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args, '--root', root], { encoding: 'utf8', cwd: root, env: { ...process.env, GRIMOIRE_GH: gh, CLAUDE_PROJECT_DIR: root } }); return { code: r.status, out: r.stdout, err: r.stderr } }
  const init = (...extra) => run('init', '--project', 'SHOP export', '--key', 'shop', '--tasks', join(root, 'tasks.json'), '--run', 'r1', ...extra)
  const next = () => JSON.parse(run('next', '--json').out)
  const state = () => JSON.parse(readFileSync(join(root, '.grimoire/runs/r1/conduct.json'), 'utf8'))
  const pr = (num, over = {}) => writeFileSync(join(root, `pr-${num}.json`), JSON.stringify({ state: 'MERGED', headRefOid: head(num), baseRefName: 'project/shop', mergeCommit: { oid: 'f'.repeat(40) }, ...over }))
  const report = (task, num, over = {}) => { const f = join(root, `report-${task.replace(':', '-')}.json`); writeFileSync(f, JSON.stringify({ ...REPORT(task, num), ...over })); return run('report', task, '--file', f) }
  /** From start to landed, in the conversation `w`. */
  const build = (task, num, w = `w${num}`, over = {}) => { const s = run('start', task, '--worker', w, ...(state().workers[w] ? [] : ['--id', `local_${w}`])); const r = report(task, num); pr(num, over); const l = run('land', task); return [s, r, l] }
  return { root, run, init, next, state, pr, report, build }
}
const head = (num) => String(num).padStart(40, 'a')
const REPORT = (task, num) => ({ task, status: 'DONE', summary: `Built ${task}`, pr: `https://github.com/acme/api/pull/${num}`, head: head(num), branch: `issue/${num}`, files: ['src/x.ts'], checks: [{ command: 'npm test', exit: 0 }], review: { verdict: 'PASS', by: 'reviewer', open: [] } })
const ids = (l) => l.map((x) => x.task)

console.log('models and effort')
const code = { kind: 'code', docsOnly: false, tries: 0, policy: 'fast' }
eq(modelFor(code), { model: 'opus', effort: 'high' }, 'code runs on opus, a small change too')
eq(modelFor({ ...code, docsOnly: true }), { model: 'opus', effort: 'high' }, 'a task that never said it is not code is code')
eq(modelFor({ ...code, kind: 'other' }), { model: 'opus', effort: 'high' }, 'a task that says "other" and declares code files is code')
eq(modelFor({ ...code, kind: 'other', docsOnly: true }), { model: 'sonnet', effort: 'medium' }, 'plain work with no code runs on sonnet')
eq(modelFor({ ...code, kind: 'other', docsOnly: true, complex: true }), { model: 'opus', effort: 'high' }, 'complex work runs on opus')
eq(modelFor({ ...code, policy: 'strict' }), { model: 'opus', effort: 'xhigh' }, 'a strict path runs at xhigh')
eq(modelFor({ ...code, tries: 1 }), { model: 'opus', effort: 'xhigh' }, 'and so does a second try')
eq(modelsOf({ code: { effort: 'xhigh' } }).code, { model: 'opus', effort: 'xhigh' }, 'the config changes one value')
for (const [bad, why] of [[{ code: { model: 'haiku' } }, 'not one of opus, sonnet, fable'], [{ other: { effort: 'low' } }, 'not one of medium, high, xhigh'], [{ code: { model: 'claude-opus-9' } }, 'never a version'], [{ small: {} }, 'models.small']]) {
  let m = ''
  try { modelsOf(bad) } catch (e) { m = e.message }
  has(m, why, `refused: ${JSON.stringify(bad)}`)
}
ok(Object.values(DEFAULT_MODELS).every((m) => /^[a-z]+$/.test(m.model)), 'no default names a version')

console.log('files that meet')
const f = (repo, ...files) => ({ repo, files })
ok(meet(f('a', 'src/x.ts'), f('a', 'src/x.ts')), 'the same file')
ok(!meet(f('a', 'src/x.ts'), f('b', 'src/x.ts')), 'not across repositories')
ok(!meet(f('a', 'src/x.ts'), f('a', 'src/x.tsx')), 'a longer name is another file')
ok(meet(f('a', 'src/orders/'), f('a', 'src/orders/table.ts')), 'a folder and a file in it')
ok(meet(f('a', 'src/**/*.ts'), f('a', 'src/orders/table.ts')), 'a glob, by its folder')
ok(meet(f('a', '`src/x.ts` — the parser'), f('a', './src/X.ts')), 'a note, a dot and the case do not hide it')
ok(meet(f('a'), f('a', 'src/x.ts')), 'no declared files meets everything')

console.log('init')
{
  const p = shop(), r = p.init('--mode', 'factory')
  eq(r.code, 0, `init (${r.err})`)
  has(r.out, '4 tasks in 3 waves', 'the project-branch repository gets its final pull request')
  eq(p.state().tasks['final:api'].blockedBy, ['SHOP-1', 'SHOP-2'], 'which waits for its tasks')
  eq([p.state().targets.api.branch, p.state().targets.web.branch], ['project/shop', 'main'], 'where each repository lands')
  eq(p.state().tasks['SHOP-3'].policy, 'strict', 'a task behind another repository is strict')
  const again = p.init()
  eq(again.code, 1, 'a second run of the same project is refused')
  has(again.err, 'already builds', 'with why')
  for (const [tasks, code_, why] of [
    [[{ ...TASKS[0], blockedBy: ['SHOP-2'] }, TASKS[1]], 1, 'SHOP-1 → SHOP-2 → SHOP-1'],
    [[TASKS[1]], 1, 'SHOP-1, which is not a task'],
    [[{ ...TASKS[0], repo: 'ios' }], 1, 'ios is not a repository'],
    [[TASKS[0], TASKS[0]], 2, 'there twice'],
    [[{ ...TASKS[0], id: 'final:api' }], 2, "the script's own"],
    [[{ ...TASKS[0], files: 'src' }], 2, 'files must be a list'],
    [[], 2, 'expected a list of tasks'],
  ]) { const q = shop(tasks).init(); eq(q.code, code_, `refused: ${why}`); has(q.err, why, 'with why') }
}

console.log('where the work lands')
{
  const two = [{ id: 'A', title: 'A', repo: 'web', files: ['a.ts'] }, { id: 'B', title: 'B', repo: 'web', files: ['b.ts'], blockedBy: ['A'] }]
  const p = shop(two)
  has(p.init('--mode', 'factory').out, 'web: lands in conduct/shop-web', 'two tasks in a repository get a branch of their own, with no config')
  eq(p.state().tasks['final:web'].blockedBy, ['A', 'B'], 'and one final pull request')
  eq(p.build('A', 1, 'w', { baseRefName: 'conduct/shop-web' })[2].code, 0, 'the first lands there')
  eq(ids(p.next().start), ['B'], 'and the second waits for no person')
  const q = shop([two[0]])
  has(q.init('--mode', 'factory').out, 'web: lands in main; a person merges', 'a single task goes straight to the base')
  writeFileSync(join(q.root, 'b.json'), JSON.stringify([two[1]]))
  q.run('add', '--tasks', join(q.root, 'b.json'))
  eq(q.state().targets.web.branch, 'conduct/shop-web', 'until a second one joins it, before it started')
  const r = shop([two[0], { id: 'C', title: 'C', repo: 'api', files: ['c.ts'], blockedBy: ['A'] }])
  has(r.init('--mode', 'factory').out, 'a person merges into main, and a task waits for that merge', 'init says when a task waits for a person')
}

console.log("the owner's pick")
{
  const p = shop(), dir = join(p.root, 'docs/prototypes/2026-12-29-export')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'a-design.md'), `${marker('2026-12-29-export', 'a')}\n# A\n`)
  const spec = ['--spec', 'docs/prototypes/2026-12-29-export/a-design.md']
  const no = p.init(...spec)
  eq(no.code, 1, "a prototype's spec with no pick is refused")
  has(no.err, 'no pick yet', 'with why')
  writeFileSync(join(dir, 'pick.json'), JSON.stringify({ prototype: '2026-12-29-export', pick: 'b' }))
  has(p.init(...spec).err, 'the owner picked "b"', 'and so is the other variant')
  writeFileSync(join(dir, 'pick.json'), JSON.stringify({ prototype: '2026-12-29-export', pick: 'a' }))
  eq(p.init(...spec).code, 0, 'the picked one is built')
}

console.log('factory: nothing is asked')
{
  const p = shop()
  p.init('--mode', 'factory')
  eq([ids(p.next().start), p.next().ask], [['SHOP-1'], []], 'the first task starts with no question')
  const early = p.run('start', 'SHOP-2', '--worker', 'w', '--id', 'x')
  eq(early.code, 1, 'a task whose blocker has not landed does not start')
  has(early.err, 'waits for SHOP-1', 'with why')
  p.run('start', 'SHOP-1', '--worker', 'orders', '--id', 'local_1')
  eq(p.report('SHOP-1', 11).code, 0, 'its report is kept')
  eq(p.next().land[0].by, 'conductor', 'the conductor merges into the project branch')
  p.pr(11, { state: 'OPEN' })
  has(p.run('land', 'SHOP-1').err, 'is open, not merged', 'a report does not land a task')
  p.pr(11, { headRefOid: head(99) })
  has(p.run('land', 'SHOP-1').err, 'is what was reviewed', 'nor does a merge at another head')
  p.pr(11, { baseRefName: 'main' })
  has(p.run('land', 'SHOP-1').err, 'went into main, not project/shop', 'nor a merge somewhere else')
  eq(ids(p.next().start), [], 'nothing behind it started meanwhile')
  p.pr(11)
  eq(p.run('land', 'SHOP-1').code, 0, 'merged where it should be, at the reviewed head: it landed')
  const s = p.next().start[0]
  eq([s.task, s.reuse, s.session], ['SHOP-2', 'orders', 'local_1'], 'the next task goes to the conversation that knows the repository')
  p.build('SHOP-2', 12, 'orders')
  p.run('start', 'SHOP-3', '--worker', 'web', '--id', 'local_2')
  p.report('SHOP-3', 13)
  eq(p.next().land.find((x) => x.task === 'SHOP-3').by, 'owner', 'a person merges into the base')
  eq(p.run('end').code, 1, 'the run is not over while the final pull request is not built')
  p.run('start', 'final:api', '--worker', 'final', '--id', 'local_3')
  p.report('final:api', 14)
  eq(p.next().finished, true, 'only merges by a person are left: finished')
  eq(p.run('end').code, 0, 'and the run ends')

  const [run] = loadRuns(join(p.root, '.grimoire/runs'))
  const o = runOutcome(run)
  eq([run.status, o.tasks.landed, o.tasks.failed, o.journal.missingEvents], ['drained', 4, 0, 0], "the loop's own readers read the run")
  eq([...taskStates(run).values()].map((t) => t.state), ['done', 'done', 'done', 'done'], 'and the live view')
  eq(readFileSync(join(p.root, '.grimoire/runs/r1/landed.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).id), ['SHOP-1', 'SHOP-2', 'SHOP-3', 'final:api'], 'each landing is recorded once')
  has(p.run('next').err, 'no conducted run is open', 'an ended run is not the open one')
  eq(p.run('reopen', '--run', 'r1').code, 0, 'the owner reopens it')
  eq(p.state().attempt, 2, 'as a new session of the same run')
}

console.log('checkpoint: the plan, then each slice')
{
  const p = shop()
  p.init()
  eq([p.next().start, p.next().ask], [[], [{ kind: 'approve', target: 'plan', tasks: ['SHOP-1'] }]], 'the plan waits for a yes')
  has(p.run('start', 'SHOP-1', '--worker', 'w', '--id', 'x').err, "waits for the owner's yes: plan", 'and the script holds it')
  has(p.run('approve', 'slice:2').err, 'nothing waits for slice:2', 'a yes nobody asked for is refused')
  p.run('approve', 'plan')
  const [, , l] = p.build('SHOP-1', 21)
  eq(l.code, 0, 'the first slice is built and merged on that yes')
  eq(p.next().ask, [{ kind: 'approve', target: 'slice:2', tasks: ['SHOP-2'] }], 'the next slice waits for its own')
  p.run('approve', 'slice:2')
  eq(ids(p.next().start), ['SHOP-2'], 'then starts')
  writeFileSync(join(p.root, 'more.json'), JSON.stringify([{ id: 'SHOP-4', title: 'Docs', repo: 'web', slice: 2, kind: 'other', files: ['docs/export.md'] }]))
  eq(p.run('add', '--tasks', join(p.root, 'more.json')).code, 0, 'a task is added while the run goes')
  eq(p.next().ask[0].target, 'plan', 'and the changed plan waits for a yes again')
  p.run('approve', 'plan')
  eq(p.next().start.find((x) => x.task === 'SHOP-4').model, 'sonnet', 'the new task runs on its own model')
}

console.log('step: each start, each merge')
{
  const p = shop()
  p.init('--mode', 'step')
  eq(p.next().ask[0].target, 'start:SHOP-1', 'a task waits for a yes before it starts')
  p.run('approve', 'start:SHOP-1')
  p.run('start', 'SHOP-1', '--worker', 'w', '--id', 'x')
  p.report('SHOP-1', 31)
  eq([p.next().land, p.next().ask[0].target], [[], 'land:SHOP-1'], 'and another before its merge')
  p.pr(31)
  eq(p.run('land', 'SHOP-1').code, 1, 'the script holds it')
  p.run('approve', 'land:SHOP-1')
  eq(p.run('land', 'SHOP-1').code, 0, 'then it lands')
  eq(p.run('mode', 'factory').code, 0, 'the owner lets go')
  eq(ids(p.next().start), ['SHOP-2'], 'and nothing is asked any more')
}

console.log('failures and questions')
{
  const p = shop()
  p.init('--mode', 'factory')
  const go = (w) => p.run('start', 'SHOP-1', '--worker', w, '--id', `local_${w}`)
  go('w')
  const raw = join(p.root, 'q.json')
  writeFileSync(raw, JSON.stringify({ task: 'SHOP-1', status: 'NEEDS_OWNER', summary: 'Two ways', question: 'Keep drafts?' }))
  p.run('report', 'SHOP-1', '--file', raw)
  eq(p.next().ask, [{ kind: 'question', task: 'SHOP-1', question: 'Keep drafts?' }], 'a question reaches the owner in factory mode too')
  p.run('answer', 'SHOP-1')
  eq(p.next().running[0].worker, 'w', 'the same conversation goes on')
  const fake = `sk-${'a1b2c3d4'.repeat(4)}`
  writeFileSync(raw, JSON.stringify({ task: 'SHOP-1', status: 'BLOCKED', summary: `The call with ${fake} failed` }))
  p.run('report', 'SHOP-1', '--file', raw)
  ok(!readdirSync(join(p.root, '.grimoire/runs/r1/events')).concat('../conduct.json').some((x) => readFileSync(join(p.root, '.grimoire/runs/r1/events', x), 'utf8').includes(fake)), 'a credential in a report is never kept')
  const s = p.next().start[0]
  eq([s.reuse, s.effort], ['w', 'xhigh'], 'a second try goes back to its conversation, at more effort')
  has(p.run('brief', 'SHOP-1').out, 'The call with «redacted» failed', 'and its brief says why the first one failed')
  go('w'); p.run('fail', 'SHOP-1', '--reason', 'gone', '--lost')
  eq([p.state().tasks['SHOP-1'].tries, p.next().start[0].reuse], [1, null], 'a lost conversation is no failed try, and is not used again')
  go('v'); p.run('fail', 'SHOP-1', '--reason', 'red')
  go('v'); p.run('fail', 'SHOP-1', '--reason', 'red again')
  eq(p.next().ask, [{ kind: 'stopped', task: 'SHOP-1', reason: 'red again' }], 'after three it is the owner\'s')
  eq(p.next().stuck, false, 'which is not stuck: it is asked')
  p.run('retry', 'SHOP-1', '--note', 'use the new table')
  eq(ids(p.next().start), ['SHOP-1'], 'the owner gives it another go')
  has(p.run('drop', 'SHOP-1', '--reason', 'no').err, 'SHOP-2 waits for SHOP-1', 'a task others wait for is not dropped alone')
  for (const id of ['SHOP-3', 'SHOP-2', 'SHOP-1']) eq(p.run('drop', id, '--reason', 'not needed').code, 0, `${id} dropped`)
  eq([p.state().tasks['final:api'], p.next().finished], [undefined, true], 'with nothing left in it, the project branch has no final pull request')
  eq(p.run('end').code, 0, 'and the run ends')
}

console.log('a merged task cannot be sent back, a reported one can')
{
  const p = shop()
  p.init('--mode', 'factory')
  p.run('start', 'SHOP-1', '--worker', 'w', '--id', 'x')
  p.report('SHOP-1', 41)
  eq(p.report('SHOP-1', 42).code, 0, 'a new head is reported again')
  eq(p.state().workers.w.done, ['SHOP-1'], 'and counts once')
  eq(p.run('fail', 'SHOP-1', '--reason', 'it conflicts').code, 0, 'what the conductor finds sends it back')
  eq(p.state().tasks['SHOP-1'].state, 'waiting', 'to wait for its turn')
}

console.log('lanes')
{
  const many = (k, repo = 'web') => Array.from({ length: k }, (_, i) => ({ id: `T${i}`, title: `T ${i}`, repo, files: [`f${i}.ts`] }))
  const p = shop([...many(5), { id: 'A', title: 'A', repo: 'api', files: ['a.ts'] }, { id: 'B', title: 'B', repo: 'api', files: ['a.ts'] }, { id: 'C', title: 'C', repo: 'api' }])
  p.init('--mode', 'factory')
  const nx = p.next()
  eq(ids(nx.start), ['T0', 'T1', 'T2', 'A'], 'three in one repository, four in all')
  eq(nx.waiting.find((w) => w.task === 'B'), { task: 'B', for: ['A'], why: 'the same files' }, 'never two on one file')
  eq(nx.waiting.find((w) => w.task === 'C').why, 'the same files', 'a task with no declared files waits for its repository to be free')
}

console.log('conversations')
{
  const p = shop(Array.from({ length: 7 }, (_, i) => ({ id: `T${i}`, title: `T ${i}`, repo: 'web', files: ['same.ts'] })), { ...CONFIG, repos: [{ name: 'web', autoMerge: 'all' }] })
  p.init('--mode', 'factory')
  for (let i = 0; i < 5; i++) p.build(`T${i}`, 50 + i, 'w', { baseRefName: 'conduct/shop-web' })
  eq(p.state().workers.w.done.length, 5, 'one conversation takes five tasks')
  eq([p.next().start[0].task, p.next().start[0].reuse], ['T5', null], 'then a new one starts')
  has(p.run('start', 'T5', '--worker', 'w', '--id', 'local_w').err, 'has done its share', 'and the script holds it')
  has(p.run('start', 'T5', '--worker', 'x').err, '--id', 'a new conversation needs its id')
  eq(p.run('start', 'T5', '--worker', 'bg', '--via', 'agent').code, 0, 'an agent does not')
  eq(p.state().tasks.T6.state, 'waiting', 'the last one waits')
}

console.log('reports that lack something')
for (const [over, why] of [[{ head: 'abc' }, 'head'], [{ pr: 'PR 3' }, 'pr'], [{ checks: [{ command: 'npm test', exit: 1 }] }, 'every one green'], [{ checks: [] }, 'checks'], [{ review: { verdict: 'PASS', by: 'reviewer', open: ['a nit'] } }, 'review'], [{ review: undefined }, 'review'], [{ files: [] }, 'files'], [{ status: 'DONE_WITH_CONCERNS' }, 'concerns'], [{ status: 'FINE' }, 'status must be'], [{ task: 'T9' }, 'not T1']]) {
  let m = ''
  try { readReport({ ...REPORT('T1', 1), ...over }, 'T1') } catch (e) { m = e.message }
  has(m, why, `sent back: ${JSON.stringify(over)}`)
}

console.log('what is shown')
{
  const p = shop([{ ...TASKS[0], title: 'Orders "table" <b> | pipe' }])
  p.init('--mode', 'factory')
  const b = p.run('brief', 'SHOP-1').out
  ok(!/\{\{|undefined|null/.test(b), 'the brief has every fact')
  for (const part of ['origin/project/shop', `${p.root}/repositories/api`, 'api-engineer', '`src/orders/table.ts`', '"task": "SHOP-1"']) has(b, part, `it says ${part}`)
  has(p.run('brief', 'final:api').out, "project's final pull request", 'the final pull request has its own')
  has(p.run('status').out, 'Orders "table" <b> \\| pipe', 'a title does not break the table')
  const m = p.run('status', '--mermaid').out
  ok(!/<b>|"table"/.test(m) && m.includes('t0 --> t1'), 'nor the drawing')
  eq(mermaid({ tasks: {} }).split('\n')[0], 'flowchart LR', 'a drawing of nothing is a drawing')
}
eq(waves({ a: { blockedBy: [] }, b: { blockedBy: ['a'] }, c: { blockedBy: [] } }), [['a', 'c'], ['b']], 'waves')

console.log('one writer at a time')
{
  const p = shop(Array.from({ length: 3 }, (_, i) => ({ id: `T${i}`, title: `T ${i}`, repo: 'web', files: [`f${i}.ts`] })))
  p.init('--mode', 'factory')
  await Promise.all([0, 1, 2].map((i) => new Promise((r) => spawn(process.execPath, [CLI, 'start', `T${i}`, '--worker', `w${i}`, '--via', 'agent', '--root', p.root], { stdio: 'ignore' }).on('close', r))))
  eq(['T0', 'T1', 'T2'].map((t) => p.state().tasks[t].state), ['running', 'running', 'running'], 'three commands at once lose nothing')
  ok(!existsSync(join(p.root, '.grimoire/runs/r1/.conduct.lock')), 'and leave no lock')
  writeFileSync(join(p.root, '.grimoire/runs/r1/.conduct.lock'), '99999999')
  eq(p.run('fail', 'T0', '--reason', 'x').code, 0, "a dead command's lock is taken over")
}

console.log('heavy turns')
{
  const env = { ...process.env, GRIMOIRE_HEAVY_DIR: join(TMP, 'heavy') }
  const log = join(TMP, 'heavy.log')
  const one = (i) => new Promise((r) => spawn(process.execPath, [CLI, 'heavy', '--slots', '1', '--', process.execPath, '-e', `const f=require('fs');f.appendFileSync(${JSON.stringify(log)},'+');setTimeout(()=>{f.appendFileSync(${JSON.stringify(log)},'-');process.exit(${i})},150)`], { env, stdio: 'ignore' }).on('close', r))
  eq((await Promise.all([one(0), one(3)])).sort(), [0, 3], "the command's own exit code comes back")
  eq(readFileSync(log, 'utf8'), '+-+-', 'with one turn, they never overlap')
  eq(readdirSync(join(TMP, 'heavy')), [], 'and every turn is given back')
  eq(spawnSync(process.execPath, [CLI, 'heavy', 'npm', 'test'], { env }).status, 2, 'a command with no -- is a bad call')
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
