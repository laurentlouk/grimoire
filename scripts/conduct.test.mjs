// grimoire · tests for scripts/conduct.mjs: the DAG of a project built by conversations, its three
// modes, what lands and on what proof, the models it picks, the run folder the loop's readers read,
// and the machine's heavy turns.
//   Run:  node scripts/conduct.test.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { DEFAULT_MODELS, meet, mermaid, modelFor, modelsOf, readReport, waves } from './conduct.mjs'
import { loadRuns, runOutcome } from './render-logs.mjs'
import { taskStates } from './live.mjs'
import { marker } from './prototype.mjs'
import { ok, eq, has, CONFIG, TASKS, shop, head, REPORT, ids, finish } from './conduct-support.mjs'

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
  eq(q.run('add', '--unchecked', '--tasks', join(q.root, 'b.json')).code, 0, 'a second one joins it')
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
  writeFileSync(join(add.root, 'm.json'), JSON.stringify(pair)); add.run('add', '--unchecked', '--tasks', join(add.root, 'm.json'))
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
  eq(p.run('add', '--unchecked', '--tasks', join(p.root, 'late.json')).code, 0, 'the plan still changes in a repository whose final has not started')
  eq(p.run('drop', 'SHOP-9', '--reason', 'no').code, 0, 'both ways')
  writeFileSync(join(p.root, 'late.json'), JSON.stringify([{ id: 'SHOP-10', title: 'Late', repo: 'api', files: ['late.ts'] }]))
  has(p.run('add', '--unchecked', '--tasks', join(p.root, 'late.json')).err, 'is closing', 'and not where it has')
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
  eq(p.run('add', '--unchecked', '--tasks', join(p.root, 'more.json')).code, 0, 'a task is added while the run goes')
  eq(p.next().ask[0].target, 'plan', 'and the changed plan waits for a yes again')
  p.run('approve', 'plan')
  writeFileSync(join(p.root, 'last.json'), JSON.stringify([{ id: 'SHOP-6', title: 'Last', repo: 'web', slice: 3, files: ['z.ts'], blockedBy: ['SHOP-5'] }]))
  p.run('add', '--unchecked', '--tasks', join(p.root, 'last.json'))
  eq([p.next().ask[0].target, p.run('approve', 'plan').code], ['plan', 0], 'at once, though what was added cannot start yet')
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
  p.run('add', '--unchecked', '--tasks', join(p.root, 'new.json'))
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
  eq(p.report('SHOP-1', 41, { review: { verdict: 'PASS', policy: 'strict', by: 'reviewer', open: [] } }, { files: [{ path: 'src/orders/table.ts' }, { path: 'src/ledger/x.ts' }] }).code, 0, 'the forge and the report agree')
  p.run('fail', 'SHOP-1', '--reason', 'x'); writeFileSync(join(p.root, 'n.json'), JSON.stringify([{ id: 'N', title: 'N', repo: 'web', files: ['n.ts'] }])); p.run('add', '--unchecked', '--tasks', join(p.root, 'n.json'))
  eq(p.state().tasks['SHOP-1'].policy, 'strict', 'a policy its files raised stays, whatever else the plan does')
  p.begin('SHOP-1', 'a'); p.report('SHOP-1', 41)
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

finish()
