// grimoire · tests for scripts/factory.mjs, and for the whole way of a factory led by conduct: no final
// pull request, no end and no last video before done.mjs says that all of the picked prototype is built.
//   Run:  node scripts/factory.test.mjs
import { existsSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { eq, finish, has, ids, ok, shop } from './conduct-support.mjs'
import { videoFault } from './factory.mjs'
import { videoVerdict } from './done.mjs'

const ID = '2026-12-29-gifts', AT = `docs/prototypes/${ID}`
const SPEC = `<!-- grimoire:prototype ${ID} a -->
# Gift cards

## Goals
- A shopper buys a gift card.

## Edge cases
- The payment is declined.
`
const put = (file, v) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v)) }
const box = (name, body = '') => { const b = Buffer.alloc(8 + body.length); b.writeUInt32BE(b.length, 0); b.write(name, 4, 'latin1'); b.write(body, 8, 'latin1'); return b }
const MP4 = Buffer.concat([box('ftyp', 'isom'), box('mdat', 'pictures'), box('moov', 'index')])
const script = (name, root, ...args) => { const r = spawnSync(process.execPath, [new URL(`./${name}`, import.meta.url).pathname, ...args], { cwd: root, encoding: 'utf8' }); return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() } }

/** A project with a picked prototype, and the ways to walk it. */
function factory(tasks, { pick = 'a', variants = { a: { built: 2, stoppedBy: null }, b: null } } = {}) {
  const p = shop(tasks)
  put(join(p.root, AT, 'a-design.md'), SPEC)
  put(join(p.root, AT, 'prototype.json'), { schema: 1, variants })
  if (pick) put(join(p.root, AT, 'pick.json'), { prototype: ID, pick })
  put(join(p.root, 'repositories/api/src/cards.ts'), 'export const a = 1\nexport const card = () => a\n')
  const run = join(p.root, '.grimoire/runs/r1')
  const reel = (dir, file = `${dir.endsWith('-in') ? 'video-in' : 'video-out'}.mp4`) => put(join(p.root, '.grimoire/reels', dir, file), MP4)
  const where = () => { const r = script('factory.mjs', p.root, 'next', '--prototype', AT, '--json'); return [r.code, r.code === 2 ? r.err : JSON.parse(r.out).step] }
  /** The done check, as the factory skill runs it: the issues, the judge's answers, then the script. */
  const check = (issues, answers = {}) => {
    const b = p.run('batch', '--run', 'r1')
    if (b.code) return { ...b, said: b.err }
    const items = JSON.parse(script('done.mjs', p.root, 'items', '--run', run, '--root', p.root).out)
    put(join(run, 'done/issues.json'), issues.map(([id, state = 'open']) => ({ id, title: `Issue ${id}`, state, labels: [], blocks: [] })))
    put(join(run, 'done/prs.json'), items.prs.map((x) => ({ ...x, state: 'open', checks: 'passed' })))
    put(join(run, 'done/judged.json'), { of: items.of, spec: items.items.map((i) => ({ id: i.id, verdict: 'done', evidence: ['src/cards.ts:2'], ...answers[i.id] })), leftovers: items.leftovers.map((l) => ({ key: l.key, verdict: 'done', evidence: ['src/cards.ts:1'] })), found: [] })
    return { items, ...script('done.mjs', p.root, 'check', '--run', run, '--root', p.root, '--code', 'repositories/api') }
  }
  return { ...p, dir: run, reel, where, check, start: (...more) => p.init('--mode', 'factory', '--spec', `${AT}/a-design.md`, ...more) }
}
const TASK = (n, more = {}) => ({ id: `SHOP-${n}`, title: `Piece ${n}`, repo: 'api', files: [`src/p${n}.ts`], ...more })

console.log('the whole way')
{
  const p = factory([TASK(1), TASK(2, { blockedBy: ['SHOP-1'] })])
  eq(p.where(), [1, 'video-in'], 'the prototypes are built: video in comes first')
  p.reel(`${ID}-in`)
  eq(p.where(), [1, 'build'], 'picked: the build')
  eq(p.start().code, 0, 'it starts')
  eq(p.where(), [1, 'build'], 'and is under way')
  has(p.run('batch').err, 'still under way', 'there is nothing to check yet')
  p.build('SHOP-1', 1); p.build('SHOP-2', 2)
  const n = p.next()
  eq([n.start, n.finished, n.stuck, n.check], [[], false, false, 'nothing has checked that the feature is done'], 'every ticket landed: that is not finished, it is to be checked')
  has(p.run('next').out, 'check  is all of it built?', 'and next says so')
  has(p.run('start', 'api:final', '--worker', 'f', '--id', 'x').err, 'the check that everything is built', 'no final pull request starts')
  has(p.run('end').err, 'Is it done?', 'the run does not end')
  has(p.run('drop', 'api:final', '--reason', 'x').err, 'takes the prototype to its base', 'nor is its last pull request dropped')
}
{
  const p = factory([TASK(1)])
  p.reel(`${ID}-in`); p.start(); p.build('SHOP-1', 1)
  const open = p.check([['SHOP-1']], { 'edge-1': { verdict: 'open', evidence: [], why: 'a declined card shows nothing' } })
  eq(open.code, 1, 'one line of the spec is not built')
  has(open.out, 'a declined card shows nothing', 'it is named')
  ok(!open.out.includes('ungated') && !/✗.*SHOP-1/.test(open.out), 'a piece in the project branch is built, though its issue is open and its final pull request waits')
  has(p.next().check, '1 point is open', 'next goes on saying it')
  const when = statSync(join(p.dir, 'result.json')).mtimeMs
  has(p.run('batch').out, '1 point is open', 'the same work is checked again without a new batch')
  eq(statSync(join(p.dir, 'result.json')).mtimeMs, when, 'nor a file saved again, which would make what was read for it too old')
  eq(JSON.parse(readFileSync(join(p.dir, 'done/ledger.json'), 'utf8')).batches.length, 1, 'which is no other batch')
  put(join(p.root, 'more.json'), [TASK(2)])
  eq(p.run('add', '--tasks', join(p.root, 'more.json'), '--unchecked').code, 0, 'the gap becomes work')
  eq([ids(p.next().start), p.next().check], [['SHOP-2'], null], 'and is built at once, with no question')
  p.build('SHOP-2', 2)
  has(p.next().check, 'the run went on since the last check', 'what landed since is checked too')
  const yes = p.check([['SHOP-1'], ['SHOP-2']])
  eq(yes.code, 0, `everything is built (${yes.out} ${yes.err})`)
  eq([ids(p.next().start), p.next().check], [['api:final'], null], 'only then does the final pull request start')
  has(p.run('batch').err, 'checked already', 'there is nothing more to check')
  eq(videoVerdict(p.dir, p.root).ok, false, 'no last video while it is open')
  p.begin('api:final', 'f'); p.report('api:final', 9)
  eq(p.next().finished, true, "only a person's merge is left")
  has(p.run('end').out, 'make video out now', 'the end says what is left')
  eq(videoVerdict(p.dir, p.root), { ok: true, why: null }, 'the final pull request asks for no second check')
  eq(p.where(), [1, 'video-out'], 'the run ended, and the factory has not')
  p.reel('r1-out')
  eq(p.where(), [0, 'over'], 'with video out, it is over')
  put(join(p.root, AT, 'a-design.md'), SPEC.replace('declined.', 'declined twice.'))
  eq(p.where(), [1, 'check'], 'a spec changed since is not what was built')
}

console.log('work that comes after the yes')
{
  const p = factory([TASK(1), TASK(2, { repo: 'web' })])
  p.start(); p.build('SHOP-1', 1); p.build('SHOP-2', 2)
  eq(p.check([['SHOP-1'], ['SHOP-2']]).code, 0, 'everything is built')
  const add = (t) => { put(join(p.root, 'more.json'), [t]); return p.run('add', '--tasks', join(p.root, 'more.json'), '--unchecked').code }
  eq([add(TASK(3)), ids(p.next().start)], [0, ['SHOP-3']], 'then a piece is added: no final pull request starts, in any repository')
  p.build('SHOP-3', 3)
  ok(p.next().check && !p.next().start.length, 'it is checked with the rest')
  eq(p.check([['SHOP-1'], ['SHOP-2'], ['SHOP-3']]).code, 0, 'and all of it is built')
  eq([add({ id: 'SHOP-4', title: 'Ask the shop', repo: 'api', kind: 'other' }), ids(p.next().start)], [0, ['SHOP-4']], 'a look-up with no pull request holds them too')
  has(p.run('next').out, 'waits  api:final for the work that is left', 'and next says why')
}
{
  const p = factory([{ id: 'SHOP-1', title: 'Look', repo: 'api', kind: 'other' }])
  p.start(); p.begin('SHOP-1'); p.send('SHOP-1', { task: 'SHOP-1', status: 'DONE', summary: 'Looked', result: 'Nothing to do' })
  eq([p.next().finished, !!p.next().check], [false, true], 'a run with no pull request at all is checked before it is finished')
}

{
  const p = factory([TASK(1)])
  p.reel(`${ID}-in`); p.start(); p.build('SHOP-1', 1); p.check([['SHOP-1']]); p.begin('api:final', 'f')
  put(join(p.root, AT, 'a-design.md'), `${SPEC}- A card expires.\n`)
  const late = { 'edge-2': { verdict: 'open', evidence: [], why: 'no expiry' } }
  eq([p.next().check, p.next().finished, p.next().running.length], [null, false, 1], 'a line added once the final pull request has started: that one goes on')
  has(p.run('batch').err, 'still under way', 'and is no gap')
  put(join(p.root, 'more.json'), [TASK(2)])
  has(p.run('add', '--tasks', join(p.root, 'more.json'), '--unchecked').err, 'End this run, then start another', 'it takes no more work')
  p.report('api:final', 9)
  const e = p.run('end')
  eq(e.code, 0, 'so the run ends')
  has(e.out, 'Not all of the prototype is built', 'and says that the prototype is not whole')
  eq(p.where(), [1, 'check'], 'nor is the factory over')
  const c = p.check([['SHOP-1']], late)
  eq([c.code, c.out.includes('no expiry'), c.out.includes('api:final')], [1, true, false], 'the line is found, and the final pull request is no gap')
  eq(videoVerdict(p.dir, p.root).ok, false, 'no video')
  put(join(p.root, 'tasks.json'), [TASK(2)])
  eq(p.run('init', '--project', 'SHOP export', '--key', 'shop', '--tasks', join(p.root, 'tasks.json'), '--run', 'r2', '--unchecked', '--mode', 'factory', '--spec', `${AT}/a-design.md`).code, 0, 'another run builds it, in the same branch')
  eq(p.where(), [1, 'build'], 'and the factory follows that one')
}

{
  // two repositories: one final pull request is out, the other came back, and the spec changes
  const two = () => { const p = factory([TASK(1), TASK(2, { repo: 'web' })]); p.reel(`${ID}-in`); p.start(); p.build('SHOP-1', 1); p.build('SHOP-2', 2); p.check([['SHOP-1'], ['SHOP-2']]); return p }
  const changed = (p) => put(join(p.root, AT, 'a-design.md'), `${SPEC}- A card expires.\n`)
  const p = two()
  p.begin('api:final', 'f'); p.report('api:final', 9); p.begin('web:final', 'g'); p.run('fail', 'web:final', '--reason', 'red')
  changed(p)
  eq([ids(p.next().start), p.next().check], [['web:final'], null], 'the other one follows: its branch gets to its base too')
  p.begin('web:final', 'g'); eq(p.report('web:final', 10, { branch: 'conduct/shop-web' }, { headRefName: 'conduct/shop-web' }).code, 0, 'it is reported')
  eq(p.run('end').code, 0, 'the run ends')
  put(join(p.root, 'tasks.json'), [TASK(3)])
  eq(p.run('init', '--project', 'SHOP export', '--key', 'shop', '--tasks', join(p.root, 'tasks.json'), '--run', 'r2', '--unchecked', '--mode', 'factory', '--spec', `${AT}/a-design.md`).code, 0, 'and another one builds the rest')

  const more = two()
  more.begin('api:final', 'f'); changed(more)
  put(join(more.root, 'more.json'), [TASK(4, { repo: 'web' })])
  eq([more.run('add', '--tasks', join(more.root, 'more.json'), '--unchecked').code, ids(more.next().start)], [0, ['SHOP-4']], 'a gap in the repository that is still open is built in this run, before its final pull request')

  const back = factory([TASK(1)])
  back.start(); back.build('SHOP-1', 1); back.check([['SHOP-1']]); back.begin('api:final', 'f'); back.run('fail', 'api:final', '--reason', 'red'); changed(back)
  eq([ids(back.next().start), !!back.next().check], [[], true], 'with none out, a changed spec is checked first')

  const held = two()
  changed(held); held.run('hold', 'web:final', '--reason', 'held by sam')
  eq(ids(held.next().start), [], 'one that was only put aside has started nothing')
}

console.log('a piece that failed for good')
{
  const p = factory([TASK(1), TASK(2), TASK(3, { blockedBy: ['SHOP-2'] })])
  p.start(); p.build('SHOP-1', 1)
  for (const w of ['x', 'y', 'z']) { p.begin('SHOP-2', w); p.run('fail', 'SHOP-2', '--reason', 'red') }
  p.run('replan', 'SHOP-2', '--owner', '--reason', 'no way round it')
  const issues = [['SHOP-1'], ['SHOP-2'], ['SHOP-3']], r = p.check(issues)
  eq(r.code, 3, "it is the owner's, and so is what waits for it: the check asks, and never goes round for ever")
  has(r.out, 'no way round it', 'with the reason')
  eq(p.check(issues, { 'edge-1': { verdict: 'open', evidence: [], why: 'nothing shown' } }).code, 1, 'what else is open is built meanwhile')
  eq(p.run('retry', 'SHOP-2', '--note', 'use the new table').code, 0, 'another way')
  p.run('hold', 'SHOP-2', '--reason', 'held by sam')
  eq([p.run('drop', 'SHOP-3', '--reason', 'left out').code, p.run('drop', 'SHOP-2', '--reason', 'left out').code], [0, 0], 'or left out')
  eq(p.check([['SHOP-1'], ['SHOP-2', 'canceled'], ['SHOP-3', 'canceled']]).code, 0, 'then it is done')
  eq(ids(p.next().start), ['api:final'], 'and it goes on')
}
{
  const p = factory([TASK(1), TASK(2)])
  p.start(); p.build('SHOP-1', 1); p.run('hold', 'SHOP-2', '--reason', 'held by sam')
  eq(p.run('approve', 'unfinished').code, 0, 'taken as it is, with a piece that is not there')
  eq([p.state().tasks['SHOP-2'].state, ids(p.next().start)], ['dropped', ['api:final']], 'that piece is left out, and the rest goes to its final pull request')
}

console.log('other runs')
{
  const p = factory([TASK(1)])
  p.reel(`${ID}-in`); p.start(); p.build('SHOP-1', 1)
  const file = join(p.dir, 'conduct.json'), old = p.state()
  delete old.whole; put(file, old)
  ok(p.next().check && !p.next().start.length, 'a run started before this version is checked like any other')
  p.check([['SHOP-1']]); p.begin('api:final', 'f'); p.report('api:final', 9); p.run('end')
  put(join(p.root, AT, 'a-design.md'), SPEC.replace('declined.', 'declined twice.'))
  eq([p.where(), p.check([['SHOP-1']]).code], [[1, 'check'], 0], 'a run that ended is checked again when its spec changed')
  eq(p.where(), [1, 'video-out'], 'and goes on')
  put(join(p.root, 'tasks.json'), [TASK(5)])
  const again = (key) => p.run('init', '--project', 'SHOP export', '--key', key, '--tasks', join(p.root, 'tasks.json'), '--run', 'r2', '--unchecked', '--mode', 'factory', '--spec', `${AT}/a-design.md`)
  has(again('other').err, 'with --key shop', 'a second run on the prototype goes on in the same branch')
  eq(again('shop').code, 0, 'and starts there')
  const s = JSON.parse(readFileSync(join(p.root, '.grimoire/runs/r2/conduct.json'), 'utf8'))
  eq(s.before, [{ id: 'SHOP-1', repo: 'api' }], 'knowing what the first one built, which is no gap')
  eq(p.where(), [1, 'build'], 'and it is the one to follow')
}
{
  const loop = (status) => { const p = factory([TASK(1)]); p.reel(`${ID}-in`); put(join(p.root, '.grimoire/runs/l1/run.json'), { runId: 'l1', status, startedAt: '2026-12-29T00:00:00Z' }); put(join(p.root, '.grimoire/runs/l1/preview.json'), { inputs: { specPath: `/elsewhere/${AT}/a-design.md` } }); return p }
  has(script('factory.mjs', loop('running').root, 'next', '--prototype', AT).out, 'orchestrate goes on with it', 'a run of the closed loop is seen, through whatever path its spec was given')
  eq(loop('drained').where(), [1, 'check'], 'and checked once it has ended')
}

console.log('what may not be lost')
{
  const p = factory([TASK(1)])
  p.start()
  p.begin('SHOP-1')
  has(p.report('SHOP-1', 1, { humanChecks: 'look' }).err, 'humanChecks (a list of texts)', "a person's checks are a list")
  eq(p.report('SHOP-1', 1, { status: 'DONE_WITH_CONCERNS', concerns: ['No icon for it'], followUps: ['The receipt is not sent'], humanChecks: ['Pay with a real card: a receipt arrives'] }).code, 0, 'a piece reports what it leaves')
  p.merged(1, 'SHOP-1'); p.run('land', 'SHOP-1')
  const r = p.check([['SHOP-1']])
  eq(r.items.leftovers.map((l) => l.text), ['No icon for it', 'The receipt is not sent'], 'its concerns and follow-ups are judged')
  eq(r.code, 1, "a person's step needs its issue")
  has(r.out, 'Pay with a real card', 'and is named')
  has(p.check([['SHOP-9']]).err, 'leaves out SHOP-1', 'a list of issues cut short is refused')
}
{
  const p = factory([TASK(1), TASK(2, { repo: 'web' }), TASK(3)])
  p.start(); p.build('SHOP-1', 1)
  eq(p.state().targets.web.branched, true, 'a repository with a single piece has a branch too: nothing reaches main before all of it is built')
  p.run('hold', 'SHOP-3', '--reason', 'held by someone')
  p.build('SHOP-2', 2)
  const r = p.check([['SHOP-1'], ['SHOP-2'], ['SHOP-3']])
  has(r.out, 'someone else has started it', "a piece someone else holds is the owner's, and nothing calls it built")
  ok(r.code !== 0, 'so it is not done')
}

console.log('the owner may take it as it is')
{
  const p = factory([TASK(1)])
  p.reel(`${ID}-in`); p.start()
  has(p.run('approve', 'unfinished').err, 'nothing waits for that', 'not before the work has landed')
  p.build('SHOP-1', 1)
  eq(p.run('approve', 'unfinished').code, 0, 'on their word, it goes on')
  eq(ids(p.next().start), ['api:final'], 'to its final pull request')
  p.begin('api:final', 'f'); p.report('api:final', 9); p.run('end')
  eq(videoVerdict(p.dir, p.root).ok, false, 'the video is still told that it is not finished')
  eq(p.where(), [1, 'video-out'], 'and it is made all the same')
  p.reel('r1-out'); eq(p.where(), [0, 'over'], 'then it is over')
}
{
  const p = factory([TASK(1)])
  p.start(); p.build('SHOP-1', 1); p.run('approve', 'unfinished')
  put(join(p.root, 'more.json'), [TASK(2)])
  p.run('add', '--tasks', join(p.root, 'more.json'), '--unchecked'); p.build('SHOP-2', 2)
  ok(p.next().check, 'a yes to what there was is none to what came after')
}

console.log('where it stands')
{
  eq(factory([TASK(1)], { pick: null }).where(), [1, 'video-in'], 'no pick is asked before video in')
  const asks = factory([TASK(1)], { pick: null }); asks.reel(`${ID}-in`)
  eq(asks.where(), [3, 'pick'], 'then the owner picks')
  const neither = factory([TASK(1)], { pick: 'neither' }); neither.reel(`${ID}-in`)
  eq(neither.where(), [1, 'round'], 'neither: another round')
  eq(factory([TASK(1)], { variants: { a: { built: 0, stoppedBy: 'time' }, b: { built: 1, stoppedBy: 'failed' } } }).where(), [3, 'failed'], 'two prototypes that built nothing are told to the owner')
  const halted = factory([TASK(1)]); halted.reel(`${ID}-in`); halted.start(); halted.run('end', '--halted', '--reason', 'the key is locked')
  has(script('factory.mjs', halted.root, 'next', '--prototype', AT).out, 'the key is locked', 'a run that was stopped says why, and how to go on')
  eq(script('factory.mjs', halted.root, 'next').code, 2, 'a bad call is no answer')
  eq(script('factory.mjs', halted.root, 'next', '--prototype', 'docs/none').code, 2, 'nor is a folder that is not there')
}
{
  const p = shop([TASK(1)])
  p.init('--mode', 'factory'); p.build('SHOP-1', 1)
  eq([ids(p.next().start), p.next().check], [['api:final'], null], 'a run with no picked prototype goes on as before')
  has(p.run('batch').err, 'no picked prototype', 'and has no such check')
}

console.log('a video that is one')
{
  const f = join(shop([TASK(1)]).root, 'v.mp4')
  eq(videoFault(f), 'it is not made yet', 'none')
  for (const [name, bytes] of Object.entries({ empty: Buffer.alloc(0), text: Buffer.from('not a video at all'), 'cut in its pictures': MP4.subarray(0, 24), 'cut in its index': MP4.subarray(0, MP4.length - 2) })) { writeFileSync(f, bytes); eq(videoFault(f), 'its file is cut, or is no video', name) }
  writeFileSync(f, MP4); eq(videoFault(f), null, 'a whole one')
  utimesSync(f, 1000, 1000); eq(videoFault(f, 2000 * 1000), 'it was made before the last thing it tells', 'an older one')
  ok(existsSync(f), 'nothing is changed')
}
finish()
