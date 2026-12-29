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
  { name: 'api', path: 'repositories/api', remote: 'git@github.com:acme/api.git', agent: 'api-engineer', branchModel: 'project', strictPaths: [' src/ledger/** '] },
  { name: 'web', path: 'repositories/web', remote: 'https://github.com/acme/web', agent: 'web-engineer' },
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
  writeFileSync(gh, `#!/bin/sh\nif [ "$1" = api ]; then n=\${5%/files*}; cat "${root}/files-\${n##*/}"; else f="${root}/pr-$(basename "$3").json"; cat "$f"; if [ -f "$f.next" ]; then mv "$f.next" "$f"; fi; fi\n`)
  chmodSync(gh, 0o755)
  const run = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args, '--root', root], { encoding: 'utf8', cwd: root, env: { ...process.env, GRIMOIRE_GH: gh, CLAUDE_PROJECT_DIR: root } }); return { code: r.status, out: r.stdout, err: r.stderr } }
  const init = (...extra) => run('init', '--project', 'SHOP export', '--key', 'shop', '--tasks', join(root, 'tasks.json'), '--run', 'r1', ...extra)
  const next = () => JSON.parse(run('next', '--json').out)
  const state = () => JSON.parse(readFileSync(join(root, '.grimoire/runs/r1/conduct.json'), 'utf8'))
  /** What the forge says of pull request `num`, for `task`: open, at its head, where it should be, until told otherwise. */
  const pr = (num, task, over = {}) => {
    const t = task && state().tasks[task], at = t && state().targets[t.repo]
    const { files = [{ path: t?.files[0] ?? 'src/x.ts' }], ...rest } = over
    writeFileSync(join(root, `pr-${num}.json`), JSON.stringify({ state: 'OPEN', isDraft: false, headRefOid: head(num), headRefName: t?.final ? at.branch : `issue/${num}`, baseRefName: t ? (t.final ? at.base : at.branch) : 'main', mergeCommit: null, changedFiles: files.length, ...rest }))
    writeFileSync(join(root, `files-${num}`), files.map((f) => `${f.path}\t${f.from ?? ''}\n`).join(''))
  }
  const merged = (num, task, over = {}) => pr(num, task, { state: 'MERGED', mergeCommit: { oid: 'f'.repeat(40) }, ...over })
  const send = (task, raw) => { const f = join(root, `report-${task.replace(':', '-')}.json`); writeFileSync(f, JSON.stringify(raw)); return run('report', task, '--file', f) }
  const full = (task, num, over = {}) => { const t = state().tasks[task]; return { ...REPORT(task, num, t), ...over } }
  const report = (task, num, over = {}, forge = {}) => { pr(num, task, forge); return send(task, full(task, num, over)) }
  const begin = (task, w = 'w', ...more) => run('start', task, '--worker', w, ...(state().workers[w] || more.length ? more : ['--id', `local_${w}`]))
  /** From start to landed, in the conversation `w`. */
  const build = (task, num, w = `w${num}`) => { const all = [begin(task, w), report(task, num)]; merged(num, task); all.push(run('land', task)); return all.find((x) => x.code) ?? all[2] }
  return { root, run, init, next, state, pr, merged, send, full, report, begin, build }
}
const head = (num) => String(num).padStart(40, 'a')
const REPORT = (task, num, t = { repo: 'api', policy: 'strict' }) => ({ task, status: 'DONE', summary: `Built ${task}`, pr: `https://github.com/acme/${t.repo}/pull/${num}`, head: head(num), branch: t.final ? `project/shop` : `issue/${num}`, checks: [{ command: 'npm test', exit: 0 }], review: { verdict: 'PASS', policy: t.policy, by: 'reviewer', open: [] } })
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
{
  const p = shop([{ id: 'A', title: 'A', repo: 'web', files: ['a.ts'] }], { ...CONFIG, models: { code: { model: 'sonnet' } } })
  p.init('--mode', 'factory')
  p.begin('A')
  eq(p.report('A', 1).code, 0, 'a project that runs its code on sonnet has its reports taken')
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
  has(r.out, '3 tasks in 4 waves', 'the final pull requests are waves, not tasks')
  eq(p.state().tasks['api:final'].blockedBy, ['SHOP-1', 'SHOP-2'], 'which waits for its tasks')
  eq([p.state().targets.api.branch, p.state().targets.web.branch], ['project/shop', 'conduct/shop-web'], 'where each repository lands')
  eq(p.state().tasks['SHOP-3'].policy, 'strict', 'a task behind another repository is strict')
  const again = p.init()
  eq(again.code, 1, 'a second run of the same project is refused')
  has(again.err, 'already builds', 'with why')
  for (const [tasks, code_, why] of [
    [[{ ...TASKS[0], blockedBy: ['SHOP-2'] }, TASKS[1]], 1, 'SHOP-1 → SHOP-2 → SHOP-1'],
    [[TASKS[1]], 1, 'SHOP-1, which is not a task'],
    [[{ ...TASKS[0], repo: 'ios' }], 1, 'ios is not a repository'],
    [[TASKS[0], TASKS[0]], 2, 'there twice'],
    [[{ ...TASKS[0], id: 'api:final' }], 2, "the script's own"],
    [[{ ...TASKS[0], files: 'src' }], 2, 'files must be a list'],
    [[{ ...TASKS[0], id: 'constructor' }], 2, 'reserved'],
    [[], 2, 'expected a list of tasks'],
  ]) { const q = shop(tasks).init(); eq(q.code, code_, `refused: ${why}`); has(q.err, why, 'with why') }
}

has(shop().init('--mod', 'factory').err, '--mod: no such flag', 'a flag it does not know is refused')

console.log('where the work lands')
{
  const A = { id: 'A', title: 'A', repo: 'web', files: ['a.ts'] }, B = { id: 'B', title: 'B', repo: 'web', files: ['b.ts'], blockedBy: ['A'] }
  const p = shop([A, B])
  has(p.init('--mode', 'factory').out, 'web: lands in conduct/shop-web', 'two tasks in a repository get a branch of their own, with no config')
  eq(p.state().tasks['web:final'].blockedBy, ['A', 'B'], 'and one final pull request')
  eq(p.build('A', 1, 'w').code, 0, 'the first lands there')
  eq(ids(p.next().start), ['B'], 'and the second waits for no person')
  const q = shop([A])
  has(q.init('--mode', 'factory').out, 'web: lands in main; a person merges', 'a single task goes straight to the base')
  writeFileSync(join(q.root, 'b.json'), JSON.stringify([B]))
  eq(q.run('add', '--tasks', join(q.root, 'b.json')).code, 0, 'a second one joins it')
  eq(q.state().targets.web.branch, 'conduct/shop-web', 'and they get a branch, since nothing had started')
  const r = shop([A])
  r.init('--mode', 'factory'); r.begin('A')
  r.run('add', '--tasks', (writeFileSync(join(r.root, 'b.json'), JSON.stringify([B])), join(r.root, 'b.json')))
  eq(r.state().targets.web.branch, 'main', 'once one has started, the repository keeps where it lands')
  const look = shop([A, { id: 'T', title: 'T', repo: 'web', kind: 'other', blockedBy: ['A'] }])
  has(look.init('--mode', 'factory').out, 'web: lands in conduct/shop-web', 'and so does a single task that a look-up waits for: no person is waited for')
  const none = shop([A], { ...CONFIG, repos: [CONFIG.repos[0], { name: 'web', path: 'x' }] })
  has(none.init().err, 'its remote is not known', 'a repository whose remote is not known is refused')
}

console.log('two repositories, one built on the other')
{
  const both = { ...CONFIG, repos: CONFIG.repos.map((r) => ({ ...r, branchModel: undefined, autoMerge: 'all' })) }
  const pair = [{ id: 'A', title: 'A', repo: 'api', files: ['a.ts'] }, { id: 'W', title: 'W', repo: 'web', files: ['w.ts'], blockedBy: ['A'] }]
  const p = shop(pair, both)
  p.init('--mode', 'factory')
  eq([p.state().targets.api.branch, p.state().targets.web.branch], ['conduct/shop-api', 'conduct/shop-web'], 'each has a branch, though each has one task')
  p.build('A', 1); p.build('W', 2)
  eq(ids(p.next().start), ['api:final', 'web:final'], 'both final pull requests are built at once')
  const fin = (repo, num) => { p.begin(`${repo}:final`, `f${num}`); return p.report(`${repo}:final`, num, { branch: `conduct/shop-${repo}` }) }
  fin('web', 4)
  eq(p.next().land[0].after, ['api:final'], 'the one built on the other goes into its base after it')
  eq([p.next().finished, p.next().stuck], [false, false], 'and is not over before')
  eq(fin('api', 3).code, 0, 'the other is reported')
  p.merged(3, 'api:final', { headRefName: 'conduct/shop-api' }); p.run('land', 'api:final')
  eq(p.next().land.map((x) => [x.task, x.after, x.by]), [['web:final', [], 'conductor']], 'then it may go in')
  eq(p.run('leave', 'web:final', '--reason', 'no required check').code, 0, 'a merge the rules forbid is left for a person')
  eq([p.next().land[0].by, p.next().finished, p.run('end').code], ['owner', true, 0], 'and the run ends without it')
  // through a look-up in a third repository
  const far = { ...both, repos: [...both.repos, { name: 'ios', path: 'x', remote: 'git@github.com:acme/ios.git' }] }
  const via = shop([pair[0], { id: 'Q', title: 'Q', repo: 'ios', kind: 'other', blockedBy: ['A'] }, { ...pair[1], blockedBy: ['Q'] }], far)
  via.init('--mode', 'factory')
  via.build('A', 1); via.begin('Q', 'q'); via.send('Q', { task: 'Q', status: 'DONE', summary: 's', result: 'r' }); via.build('W', 2)
  via.begin('web:final', 'f'); via.report('web:final', 4, { branch: 'conduct/shop-web' })
  eq(via.next().land[0].after, ['api:final'], 'the order holds through work that has no pull request')
  // a repository that already goes straight to its base, then gets work built on another
  const add = shop([{ id: 'S', title: 'S', repo: 'web', files: ['s.ts'] }], both)
  add.init('--mode', 'factory'); add.begin('S', 's')
  writeFileSync(join(add.root, 'm.json'), JSON.stringify(pair)); add.run('add', '--tasks', join(add.root, 'm.json'))
  add.build('A', 1); add.begin('W', 'w'); add.report('W', 2)
  eq(add.next().land.find((x) => x.task === 'W').after, ['api:final'], 'and for a task that lands in the base itself')
  const loop = shop([...pair, { id: 'A2', title: 'A2', repo: 'api', files: ['a2.ts'], blockedBy: ['W'] }], both)
  loop.init('--mode', 'factory')
  loop.build('A', 1); loop.build('W', 2); loop.build('A2', 3)
  loop.begin('api:final', 'f'); loop.report('api:final', 4, { branch: 'conduct/shop-api' })
  eq(loop.next().land[0].by, 'owner', 'two repositories built on each other have no order a script can give')
}

console.log("the owner's pick")
{
  const p = shop(), id = '2026-12-29-export', dir = join(p.root, 'docs/prototypes', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'a-design.md'), `${marker(id, 'a')}\n# A\n`)
  writeFileSync(join(p.root, 'plan.md'), `# Plan\n\nSpec: docs/prototypes/${id}/a-design.md\n`)
  const spec = ['--spec', `docs/prototypes/${id}/a-design.md`]
  has(p.init(...spec).err, 'no pick yet', "a prototype's spec with no pick is refused")
  has(p.init('--plan', 'plan.md').err, 'no pick yet', 'and so is a plan that builds it, when the spec is not given')
  writeFileSync(join(p.root, 'plain.md'), '# A design\n')
  writeFileSync(join(p.root, 'rel.md'), `[the pick](../prototypes/${id}/a-design.md)\n`)
  has(p.init('--spec', 'plain.md', '--plan', 'rel.md').err, 'no pick yet', 'or when another spec is, and the plan links to it its own way')
  writeFileSync(join(dir, 'pick.json'), JSON.stringify({ prototype: id, pick: 'b' }))
  has(p.init(...spec).err, 'the owner picked "b"', 'and so is the other variant')
  writeFileSync(join(dir, 'pick.json'), JSON.stringify({ prototype: id, pick: 'a' }))
  writeFileSync(join(p.root, 'plan.md'), `Not docs/prototypes/${id}/b-design.md, which was not picked.\n`)
  const other = join(p.root, 'docs/prototypes/2026-12-28-export')
  mkdirSync(other); writeFileSync(join(other, 'a-design.md'), `${marker('2026-12-28-export', 'a')}\n`)
  writeFileSync(join(p.root, 'both.md'), 'After docs/prototypes/2026-12-28-export/a-design.md\n')
  has(p.init(...spec, '--plan', 'both.md').err, 'no pick yet', 'another prototype nobody answered is still refused')
  writeFileSync(join(other, 'pick.json'), JSON.stringify({ prototype: '2026-12-28-export', pick: 'neither' }))
  const tasks = (...list) => writeFileSync(join(p.root, 'tasks.json'), JSON.stringify([{ ...TASKS[0], ...list[0] }]))
  for (const [title, why] of [
    ['Build docs/prototypes/2026-12-28-export/a-design.md', 'the owner picked "neither"'],
    [`Build docs/prototypes/${id}/b-design.md`, 'the owner picked "a"'],
    [`${marker(id, 'b')} build it`, 'the owner picked "a"'],
    [`${marker('2026-12-28-export', 'a')} build it`, 'carry the marker of prototype 2026-12-28-export'],
    [`<!-- grimoire:prototype ${id} b`, 'without a valid marker'],
    [`<!-- grimoire:prototype ${id} --> build it`, 'without a valid marker'],
  ]) { tasks({ title }); has(p.init(...spec).err, why, `a task may only name what was picked: ${title}`) }
  writeFileSync(join(p.root, 'tasks.json'), JSON.stringify(TASKS))
  writeFileSync(join(other, 'pick.json'), JSON.stringify({ prototype: 'another', pick: 'neither' }))
  eq(p.init(...spec, '--plan', 'both.md').code, 1, "another prototype's answer is no answer")
  writeFileSync(join(other, 'pick.json'), JSON.stringify({ prototype: '2026-12-28-export', pick: 'neither' }))
  writeFileSync(join(p.root, 'plan.md'), `${readFileSync(join(p.root, 'plan.md'), 'utf8')}The first round, docs/prototypes/2026-12-28-export/a-design.md, was turned down, and /grimoire:prototype ran again.\n`)
  eq(p.init(...spec, '--plan', 'plan.md').code, 0, 'the picked one is built, whatever the plan says of the other')
  has(p.run('brief', 'SHOP-1').out, join(p.root, `docs/prototypes/${id}/a-design.md`), 'its brief gives the design by a path that holds in any worktree')
}

console.log('factory: nothing is asked')
{
  const p = shop()
  p.init('--mode', 'factory')
  eq([ids(p.next().start), p.next().ask], [['SHOP-1'], []], 'the first task starts with no question')
  has(p.begin('SHOP-2').err, 'waits for SHOP-1', 'a task whose blocker has not landed does not start')
  p.begin('SHOP-1', 'orders')
  has(p.begin('SHOP-2', 'orders').err, 'waits for SHOP-1', 'nor in a busy conversation')
  eq(p.report('SHOP-1', 11).code, 0, 'its report is kept')
  eq(p.next().land[0].by, 'conductor', 'the conductor merges into the project branch')
  has(p.run('land', 'SHOP-1').err, 'is open, not merged', 'a report does not land a task')
  p.merged(11, 'SHOP-1', { headRefOid: head(99) })
  has(p.run('land', 'SHOP-1').err, 'is what was reviewed', 'nor does a merge at another head')
  p.merged(11, 'SHOP-1', { baseRefName: 'main' })
  has(p.run('land', 'SHOP-1').err, 'went into main, not project/shop', 'nor a merge somewhere else')
  eq(ids(p.next().start), [], 'nothing behind it started meanwhile')
  p.merged(11, 'SHOP-1')
  eq(p.run('land', 'SHOP-1').code, 0, 'merged where it should be, at the reviewed head: it landed')
  const s = p.next().start[0]
  eq([s.task, s.reuse, s.session], ['SHOP-2', 'orders', 'local_orders'], 'the next task goes to the conversation that knows the repository')
  p.build('SHOP-2', 12, 'orders')
  eq(p.next().start.map((x) => [x.task, x.reuse]), [['SHOP-3', null], ['api:final', 'orders']], 'which is not used in another repository')
  has(p.begin('SHOP-3', 'orders').err, 'works in api, not web', 'and the script holds it')
  p.build('SHOP-3', 13, 'web')
  eq(p.run('end').code, 1, 'the run is not over while the final pull requests are not built')
  eq(p.next().start.map((x) => [x.task, x.effort]), [['api:final', 'xhigh'], ['web:final', 'xhigh']], 'a final pull request is strict')
  p.begin('api:final', 'orders'); p.report('api:final', 14)
  has(p.run('drop', 'SHOP-3', '--reason', 'x').err, 'SHOP-3 is landed', 'a landed task stays')
  writeFileSync(join(p.root, 'late.json'), JSON.stringify([{ id: 'SHOP-9', title: 'Late', repo: 'web', files: ['late.ts'] }]))
  eq(p.run('add', '--tasks', join(p.root, 'late.json')).code, 0, 'the plan still changes in a repository whose final has not started')
  eq(p.run('drop', 'SHOP-9', '--reason', 'no').code, 0, 'both ways')
  writeFileSync(join(p.root, 'late.json'), JSON.stringify([{ id: 'SHOP-10', title: 'Late', repo: 'api', files: ['late.ts'] }]))
  has(p.run('add', '--tasks', join(p.root, 'late.json')).err, 'is closing', 'and not where it has')
  p.begin('web:final', 'web')
  eq(p.report('web:final', 15, { branch: 'conduct/shop-web' }, { changedFiles: 3400 }).code, 0, 'a final pull request too long to list is taken: it is strict already')
  eq([p.next().finished, p.next().land.map((x) => x.by)], [true, ['owner', 'owner']], 'only merges by a person are left: finished')
  eq(p.run('end').code, 0, 'and the run ends')

  const dir = join(p.root, '.grimoire/runs/r1')
  const [run] = loadRuns(join(p.root, '.grimoire/runs'))
  const o = runOutcome(run)
  eq([run.status, o.tasks.landed, o.tasks.failed, o.prs, o.journal.missingEvents], ['drained', 3, 0, 2, 0], "the loop's own readers read the run")
  eq([...taskStates(run).values()].map((t) => [t.id, t.state]), [['SHOP-1', 'done'], ['SHOP-2', 'done'], ['SHOP-3', 'done']], 'and the live view, with no final among the tasks')
  eq(readFileSync(join(dir, 'landed.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((l) => [l.id, l.runBranch, l.files]), [['SHOP-1', 'project/shop', ['src/orders/table.ts']], ['SHOP-2', 'project/shop', ['src/export/route.ts']], ['SHOP-3', 'conduct/shop-web', ['app/export.tsx']]], 'each landing is recorded once, with the branch that holds it and what the forge says changed')
  const facts = spawnSync(process.execPath, [new URL('../tools/reel/reel.mjs', import.meta.url).pathname, 'facts', 'out', '--run', dir, '--root', p.root], { encoding: 'utf8' })
  eq(facts.status, 0, `video out reads the folder (${facts.stderr})`)
  const items = JSON.parse(readFileSync(join(p.root, '.grimoire/reels/r1-out/facts.json'), 'utf8')).items
  eq(items.filter((i) => i.kind === 'merge-pr').map((i) => i.detail), ['https://github.com/acme/api/pull/14', 'https://github.com/acme/web/pull/15'], 'it asks the owner for the two merges')
  eq(items.filter((i) => ['ungated', 'keep-or-remove', 'needs-attention', 'extra-file'].includes(i.kind)), [], 'and claims nothing false: no work ungated, none added')
  has(p.run('next').err, 'name it with --run: r1', 'an ended run is not the open one')
  p.merged(14, 'api:final')
  eq(p.run('land', 'api:final', '--run', 'r1').code, 0, "a person's merge is recorded after the end")
  eq(JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')).prs.map((x) => x.repo), ['web'], 'and no longer waits in what video out reads')
  eq(p.run('reopen', '--run', 'r1').code, 0, 'the owner reopens it')
  eq(p.state().attempt, 2, 'as a new session of the same run')
}

console.log('checkpoint: the plan, then each slice')
{
  const p = shop([...TASKS, { id: 'SHOP-5', title: 'Later', repo: 'web', slice: 3, files: ['later.ts'] }])
  p.init()
  eq([p.next().start, p.next().ask[0]], [[], { kind: 'approve', target: 'plan', tasks: ['SHOP-1', 'SHOP-5'] }], 'the plan waits for a yes')
  has(p.begin('SHOP-1').err, "waits for the owner's yes: plan", 'and the script holds it')
  has(p.run('approve', 'slice:2').err, 'nothing waits for slice:2', 'a yes nobody asked for is refused')
  p.run('approve', 'plan')
  eq(p.build('SHOP-1', 21).code, 0, 'the first slice is built and merged on that yes')
  eq(p.next().ask.map((a) => a.target), ['slice:2', 'slice:3'], 'each next slice waits for its own')
  p.run('approve', 'slice:2')
  p.build('SHOP-2', 22)
  eq(p.next().ask.map((a) => [a.target, a.tasks]), [['slice:3', ['SHOP-5']]], 'a final pull request never asks for a slice')
  ok(ids(p.next().start).includes('api:final'), 'and starts on the yes to the plan')
  writeFileSync(join(p.root, 'more.json'), JSON.stringify([{ id: 'SHOP-4', title: 'Docs', repo: 'web', slice: 2, kind: 'other', files: ['docs/export.md'] }]))
  eq(p.run('add', '--tasks', join(p.root, 'more.json')).code, 0, 'a task is added while the run goes')
  eq(p.next().ask[0].target, 'plan', 'and the changed plan waits for a yes again')
  p.run('approve', 'plan')
  eq(p.next().start.find((x) => x.task === 'SHOP-4').model, 'sonnet', 'the new task runs on its own model')
  p.begin('SHOP-4', 'docs')
  has(p.report('SHOP-4', 23, {}, { files: [{ path: 'app/export.tsx' }] }).err, 'given out again as code', 'work said to touch no code, and that did, is not taken from sonnet')
  p.run('fail', 'SHOP-4', '--reason', 'gone', '--lost')
  eq(p.state().tasks['SHOP-4'].kind, 'other', 'a lost conversation says nothing of the work')
  p.begin('SHOP-4', 'docs2'); p.run('fail', 'SHOP-4', '--reason', 'it needs code')
  eq(p.next().start.find((x) => x.task === 'SHOP-4').model, 'opus', 'and goes to opus')
  p.begin('SHOP-4', 'code')
  eq(p.report('SHOP-4', 24, {}, { files: [{ path: 'app/export.tsx' }] }).code, 0, 'which may change code')
}

console.log('step: each start, each merge')
{
  const p = shop()
  p.init('--mode', 'step')
  eq(p.next().ask[0].target, 'start:SHOP-1', 'a task waits for a yes before it starts')
  p.run('approve', 'start:SHOP-1')
  writeFileSync(join(p.root, 'new.json'), JSON.stringify([{ ...TASKS[0], title: 'Another table' }]))
  p.run('add', '--tasks', join(p.root, 'new.json'))
  eq(p.next().ask[0].target, 'start:SHOP-1', 'and for another once it has changed')
  p.run('approve', 'start:SHOP-1')
  p.begin('SHOP-1')
  p.report('SHOP-1', 31)
  eq([p.next().land, p.next().ask[0].target], [[], 'land:SHOP-1'], 'and another before its merge')
  p.merged(31, 'SHOP-1')
  eq(p.run('land', 'SHOP-1').code, 1, 'the script holds it')
  p.run('approve', 'land:SHOP-1')
  p.report('SHOP-1', 32)
  eq(p.next().ask[0].target, 'land:SHOP-1', 'a yes to one head is no yes to the next')
  p.run('approve', 'land:SHOP-1'); p.run('fail', 'SHOP-1', '--reason', 'red')
  p.run('approve', 'start:SHOP-1'); p.begin('SHOP-1'); p.report('SHOP-1', 33)
  eq(p.next().ask[0].target, 'land:SHOP-1', 'nor to the next try')
  p.run('approve', 'land:SHOP-1'); p.merged(33, 'SHOP-1')
  eq(p.run('land', 'SHOP-1').code, 0, 'then it lands')
  eq(p.run('mode', 'factory').code, 0, 'the owner lets go')
  eq(ids(p.next().start), ['SHOP-2'], 'and nothing is asked any more')
}

console.log("a report, against the forge")
{
  const p = shop([TASKS[0], { ...TASKS[0], id: 'SHOP-8', files: ['src/other.ts'] }])
  p.init('--mode', 'factory')
  p.begin('SHOP-1', 'a'); p.begin('SHOP-8', 'b')
  for (const [over, forge, why] of [
    [{ pr: 'https://github.com/evil/api/pull/41' }, {}, 'is not a pull request of github.com/acme/api'],
    [{}, { state: 'MERGED' }, 'merged, not open'],
    [{}, { isDraft: true }, 'a draft'],
    [{}, { headRefOid: head(9) }, 'report on what it holds now'],
    [{}, { headRefName: 'other' }, 'is from other'],
    [{}, { baseRefName: 'main' }, 'goes into main, not project/shop'],
    [{ pr: 'https://github.evil.com/acme/api/pull/41' }, {}, 'is not a pull request of github.com/acme/api'],
    [{}, { files: [] }, 'changes no file'],
    [{}, { changedFiles: 4000 }, 'only 1 can be read'],
    [{ review: { verdict: 'PASS', policy: 'balanced', by: 'reviewer', open: [] } }, { files: [...Array.from({ length: 120 }, (_, i) => ({ path: `src/f${i}.ts` })), { path: 'src/ledger/post.ts' }] }, 'asks for strict (src/ledger/post.ts'],
    [{ review: { verdict: 'PASS', policy: 'balanced', by: 'reviewer', open: [] } }, { files: [{ path: 'src/moved.ts', from: 'src/ledger/post.ts' }] }, 'asks for strict (src/ledger/post.ts'],
    [{ review: { verdict: 'PASS', policy: 'fast', by: 'reviewer', open: [] } }, { files: [{ path: 'src/orders/table.ts' }, { path: 'src/ledger/post.ts' }] }, 'asks for strict (src/ledger/post.ts'],
  ]) has(p.report('SHOP-1', 41, over, forge).err, why, `refused: ${why}`)
  for (const odd of ['src/ledger/my post.ts', 'src/a b/x.ts', 'api/my service.proto', 'our app/auth/login.ts']) {
    const said = p.report('SHOP-1', 41, { review: { verdict: 'PASS', policy: 'balanced', by: 'reviewer', open: [] } }, { files: [{ path: odd }] })
    eq(said.code, odd === 'src/a b/x.ts' ? 0 : 1, `a path is read whole: ${odd}`)
  }
  p.pr(41, 'SHOP-1'); writeFileSync(join(p.root, 'pr-41.json.next'), readFileSync(join(p.root, 'pr-41.json'), 'utf8').replace(head(41), head(42)))
  has(p.send('SHOP-1', p.full('SHOP-1', 41)).err, 'changed while it was read', 'a commit pushed while its files are read is seen')
  eq(p.report('SHOP-1', 41).code, 0, 'the forge and the report agree')
  p.merged(41, 'SHOP-1', { headRefOid: head(77) })
  has(p.run('land', 'SHOP-1').err, 'report it at that head', 'a commit added before the merge is not landed unseen')
  p.merged(77, 'SHOP-1')
  has(p.send('SHOP-1', p.full('SHOP-1', 77)).err, 'merged, not open', 'another pull request, merged before anyone reported it, is not taken')
  p.merged(41, 'SHOP-1', { headRefOid: head(77) })
  eq(p.send('SHOP-1', p.full('SHOP-1', 41, { head: head(77) })).code, 0, 'the reported one is, once its new head is reviewed')
  eq(p.run('land', 'SHOP-1').code, 0, 'and lands')
  p.pr(41, 'SHOP-8')
  has(p.send('SHOP-8', p.full('SHOP-8', 41)).err, "is SHOP-1's", 'one pull request does not land two tasks')
}

console.log('failures and questions')
{
  const p = shop()
  p.init('--mode', 'factory')
  const go = (w) => p.begin('SHOP-1', w)
  go('w')
  p.send('SHOP-1', { task: 'SHOP-1', status: 'NEEDS_OWNER', summary: 'Two ways', question: 'Keep drafts?' })
  eq(p.next().ask, [{ kind: 'question', task: 'SHOP-1', question: 'Keep drafts?' }], 'a question reaches the owner in factory mode too')
  p.run('answer', 'SHOP-1')
  eq(p.next().running[0].worker, 'w', 'the same conversation goes on')
  const fake = `sk-${'a1b2c3d4'.repeat(4)}`
  p.send('SHOP-1', { task: 'SHOP-1', status: 'BLOCKED', summary: `The call with ${fake} failed`, branch: 'issue/7' })
  const events = join(p.root, '.grimoire/runs/r1/events')
  ok(!readdirSync(events).concat('../conduct.json').some((x) => readFileSync(join(events, x), 'utf8').includes(fake)), 'a credential in a report is never kept')
  const s = p.next().start[0]
  eq([s.reuse, s.effort], ['w', 'xhigh'], 'a second try goes back to its conversation, at more effort')
  const b = p.run('brief', 'SHOP-1').out
  has(b, 'The call with «redacted» failed', 'its brief says why the first one failed')
  has(b, 'Its work is on `issue/7`', 'and where its work is')
  go('w'); p.run('fail', 'SHOP-1', '--reason', 'gone', '--lost')
  eq([p.state().tasks['SHOP-1'].tries, p.next().start[0].reuse], [1, null], 'a lost conversation is no failed try, and is not used again')
  go('v'); p.run('fail', 'SHOP-1', '--reason', 'red')
  go('v'); p.run('fail', 'SHOP-1', '--reason', 'red again')
  eq(p.next().ask, [{ kind: 'stopped', task: 'SHOP-1', reason: 'red again' }], "after three it is the owner's")
  eq(p.next().stuck, false, 'which is not stuck: it is asked')
  p.run('retry', 'SHOP-1', '--note', 'use the new table')
  eq([ids(p.next().start), p.next().start[0].effort], [['SHOP-1'], 'xhigh'], 'the owner gives it another go, at more effort')
  for (const w of ['x', 'y', 'z']) { go(w); p.run('fail', 'SHOP-1', '--reason', 'gone', '--lost') }
  eq(p.next().ask[0].kind, 'stopped', 'three lost conversations stop it too')
  has(p.run('end', '--halted').err, '--halted needs --reason', 'a run is not halted without a reason')
  has(p.run('drop', 'SHOP-1', '--reason', 'no').err, 'SHOP-2 waits for SHOP-1', 'a task others wait for is not dropped alone')
  for (const id of ['SHOP-3', 'SHOP-2', 'SHOP-1']) eq(p.run('drop', id, '--reason', 'not needed').code, 0, `${id} dropped`)
  eq([p.state().tasks['api:final'], p.next().finished], [undefined, true], 'with nothing left in it, the project branch has no final pull request')
  eq(p.run('end').code, 0, 'and the run ends')
}

console.log('sent back after its report')
{
  const two = [{ id: 'A', title: 'A', repo: 'web', files: ['a.ts'] }, { id: 'B', title: 'B', repo: 'web', files: ['b.ts'] }]
  const p = shop(two)
  p.init('--mode', 'factory')
  p.begin('A', 'wa')
  has(p.begin('B', 'wa').err, 'wa is on A', 'a conversation has one task at a time')
  p.begin('B', 'wb'); p.report('A', 41); p.report('B', 42)
  eq(p.report('B', 43).code, 0, 'a new head is reported again')
  eq(p.state().workers.wb.done, ['B'], 'and counts once')
  p.run('fail', 'B', '--reason', 'it conflicts')
  eq(p.next().start.map((x) => [x.task, x.reuse]), [['B', 'wb']], 'what the conductor finds sends it back to the conversation that built it')
  has(p.run('brief', 'B').out, 'Its work is on `issue/43`, pull request https://github.com/acme/web/pull/43', 'to go on with its pull request')
  p.begin('B', 'wb'); p.merged(43, 'B')
  eq(p.send('B', p.full('B', 43)).code, 0, 'one merged while it was reworked is taken in')
  p.run('fail', 'B', '--reason', 'gone', '--lost')
  eq(p.next().start.map((x) => x.reuse), ['wa'], 'unless that one is gone')
  p.merged(41, 'A'); p.run('land', 'A'); p.build('B', 43, 'wa')
  p.begin('web:final', 'f'); p.report('web:final', 44, { branch: 'conduct/shop-web' }); p.run('fail', 'web:final', '--reason', 'the gate is red')
  has(p.run('brief', 'web:final').out, 'Its pull request is https://github.com/acme/web/pull/44', 'a final pull request sent back is gone on with')
  writeFileSync(join(p.root, 'c.json'), JSON.stringify([{ id: 'C', title: 'C', repo: 'api', files: ['c.ts'] }]))
  p.run('add', '--tasks', join(p.root, 'c.json'))
  has(p.run('brief', 'web:final').out, 'the gate is red', 'a final pull request keeps what its first try said')
  eq(p.run('drop', 'web:final', '--reason', 'not now').code, 0, 'and the owner can do without it')
}

console.log('work with no pull request')
{
  const p = shop([{ id: 'T', title: 'Which queue do we use?', repo: 'web', kind: 'other' }, { id: 'A', title: 'A', repo: 'web', files: ['a.ts'], blockedBy: ['T'] }])
  has(p.init('--mode', 'factory').out, 'web: lands in main', 'a look-up gives its repository no branch')
  eq([p.next().start[0].model, p.next().start[0].effort], ['sonnet', 'medium'], 'it runs on sonnet')
  ok(!/pull request, that means|"pr"/.test(p.run('brief', 'T').out.split('```json')[1]), 'its brief asks for no pull request')
  p.begin('T')
  has(p.send('T', { task: 'T', status: 'DONE', summary: 's' }).err, 'result', 'it owes a result')
  eq(p.send('T', { task: 'T', status: 'DONE', summary: 's', result: 'Redpanda' }).code, 0, 'and is done with it')
  eq(ids(p.next().start), ['A'], 'what waited for it goes on')
  has(p.run('brief', 'A').out, 'Which queue do we use?: Redpanda', 'with what it found')
}

console.log('lanes')
{
  const many = (k, repo = 'web') => Array.from({ length: k }, (_, i) => ({ id: `T${i}`, title: `T ${i}`, repo, files: [`f${i}.ts`] }))
  const p = shop([...many(5), { id: 'A', title: 'A', repo: 'api', files: ['a.ts'] }, { id: 'B', title: 'B', repo: 'api', files: ['a.ts'] }, { id: 'C', title: 'C', repo: 'api' }])
  p.init('--mode', 'factory')
  const nx = p.next()
  eq(ids(nx.start), ['T0', 'T1', 'T2', 'A'], 'three in one repository, four in all')
  eq(nx.waiting.find((w) => w.task === 'B'), { task: 'B', for: ['A'], why: 'the same files' }, 'never two on one file')
  p.begin('A', 'w'); p.report('A', 9)
  eq(p.next().waiting.find((w) => w.task === 'B').for, ['A'], 'nor while the first waits for its merge')
  eq(nx.waiting.find((w) => w.task === 'C').why, 'the same files', 'a task with no declared files waits for its repository to be free')
}

console.log('conversations')
{
  const p = shop(Array.from({ length: 7 }, (_, i) => ({ id: `T${i}`, title: `T ${i}`, repo: 'web', files: ['same.ts'] })), { ...CONFIG, repos: [{ ...CONFIG.repos[1], autoMerge: 'all' }] })
  p.init('--mode', 'factory')
  for (let i = 0; i < 5; i++) p.build(`T${i}`, 50 + i, 'w')
  eq(p.state().workers.w.done.length, 5, 'one conversation takes five tasks')
  eq([p.next().start[0].task, p.next().start[0].reuse], ['T5', null], 'then a new one starts')
  has(p.begin('T5', 'w').err, 'has done its share', 'and the script holds it')
  has(p.run('start', 'T5', '--worker', 'x').err, '--id', 'a new conversation needs its id')
  eq(p.run('start', 'T5', '--worker', 'bg', '--via', 'agent').code, 0, 'an agent does not')
  eq(p.state().tasks.T6.state, 'waiting', 'the last one waits')
}

console.log('reports that lack something')
const T1 = { id: 'T1', repo: 'api', kind: 'code', files: ['x.ts'] }
for (const [over, why] of [[{ head: 'abc' }, 'head'], [{ pr: 'PR 3' }, 'pr (https'], [{ pr: 'https://github.com/a/b/pull/3$(touch x)' }, 'pr (https'], [{ pr: undefined }, 'pr'], [{ branch: 'a;b' }, 'branch (a branch name'], [{ branch: '--force' }, 'branch (a branch name'], [{ checks: [{ command: 'npm test', exit: 1 }] }, 'every one green'], [{ checks: [] }, 'checks'], [{ review: { verdict: 'PASS', policy: 'strict', by: 'reviewer', open: ['a nit'] } }, 'review'], [{ review: { verdict: 'PASS', by: 'reviewer', open: [] } }, 'review'], [{ review: undefined }, 'review'], [{ status: 'DONE_WITH_CONCERNS' }, 'concerns'], [{ status: 'FINE' }, 'status must be'], [{ task: 'T9' }, 'not T1']]) {
  let m = ''
  try { readReport({ ...REPORT('T1', 1), ...over }, T1) } catch (e) { m = e.message }
  has(m, why, `sent back: ${JSON.stringify(over)}`)
}

console.log('what is shown')
{
  const p = shop([{ ...TASKS[0], title: 'Orders "table" <b> | pipe' }])
  p.init('--mode', 'factory')
  const b = p.run('brief', 'SHOP-1').out
  ok(!/\{\{|undefined|null/.test(b), 'the brief has every fact')
  has(b, 'You never push `main`', 'it keeps its conversation off the base')
  has(b, 'Do not ask, and do not run it', 'and settles Sigma, which nobody is there to answer for')
  for (const part of ['origin/project/shop', `${p.root}/repositories/api`, 'api-engineer', '`src/orders/table.ts`', '"task": "SHOP-1"']) has(b, part, `it says ${part}`)
  const f = p.run('brief', 'api:final').out
  for (const part of ["project's final pull request", 'Work on `project/shop` itself', 'You never push `main`', '"branch": "project/shop"']) has(f, part, `the final pull request has its own: ${part}`)
  ok(!/cut from|Build the issue|in the tracker/.test(f), 'and is not sent to the base, nor to an issue that does not exist')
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
  const lock = join(p.root, '.grimoire/runs/r1/.conduct.lock')
  writeFileSync(lock, '99999999 Mon Jan  1 00:00:00 2024')
  eq(p.run('fail', 'T0', '--reason', 'x').code, 0, "a dead command's lock is taken over")
  writeFileSync(lock, '1 Mon Jan  1 00:00:00 2024')
  eq(p.run('fail', 'T1', '--reason', 'x').code, 0, 'and so is one whose number another process has now')
  writeFileSync(lock, `${process.pid} ${spawnSync('ps', ['-o', 'lstart=', '-p', String(process.pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }).stdout.trim()}`)
  setTimeout(() => rmSync(lock), 700)
  const at = Date.now()
  const code = await new Promise((r) => spawn(process.execPath, [CLI, 'fail', 'T2', '--reason', 'x', '--root', p.root], { stdio: 'ignore' }).on('close', r))
  ok(code === 0 && Date.now() - at >= 600, 'a live one is waited for')
}

console.log('where ps cannot run')
{
  const bin = join(TMP, 'bin')
  mkdirSync(bin); writeFileSync(join(bin, 'ps'), '#!/bin/sh\nexit 1\n'); chmodSync(join(bin, 'ps'), 0o755)
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, GRIMOIRE_HEAVY_DIR: join(TMP, 'heavy-ps') }
  const log = join(TMP, 'ps.log')
  const one = () => new Promise((r) => spawn(process.execPath, [CLI, 'heavy', '--slots', '1', '--', process.execPath, '-e', `const f=require('fs');f.appendFileSync(${JSON.stringify(log)},'+');setTimeout(()=>f.appendFileSync(${JSON.stringify(log)},'-'),300)`], { env, stdio: 'ignore' }).on('close', r))
  await Promise.all([one(), one(), one()])
  eq(readFileSync(log, 'utf8'), '+-+-+-', 'a holder whose start is not known is alive while its process is')
  writeFileSync(join(TMP, 'heavy-ps', 'slot-0.lock'), '99999999 ?')
  eq(spawnSync(process.execPath, [CLI, 'heavy', '--slots', '1', '--', 'true'], { env, timeout: 20000 }).status, 0, 'and gone when it is')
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
  const nice = Number(spawnSync(process.execPath, [CLI, 'heavy', '--', process.execPath, '-p', 'os.getPriority()'], { env, encoding: 'utf8' }).stdout)
  ok(nice >= 10, `it runs at a low priority (${nice})`)
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
