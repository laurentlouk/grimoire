// grimoire · tests for scripts/factory.mjs, and for the whole way of a factory led by conduct: no final
// pull request, no end and no last video before done.mjs says that all of the picked prototype is built.
//   Run:  node scripts/factory.test.mjs
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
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
    const b = p.run('batch')
    if (b.code) return { ...b, said: b.err }
    const items = JSON.parse(script('done.mjs', p.root, 'items', '--run', run, '--root', p.root).out)
    put(join(run, 'done/issues.json'), issues.map(([id, state = 'open']) => ({ id, title: `Issue ${id}`, state, labels: [], blocks: [] })))
    put(join(run, 'done/prs.json'), [])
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
  has(p.run('drop', 'api:final', '--reason', 'x').err || p.run('end').err, 'Is it done?', 'nor by dropping its last pull request')
}
{
  const p = factory([TASK(1)])
  p.reel(`${ID}-in`); p.start(); p.build('SHOP-1', 1)
  const open = p.check([['SHOP-1']], { 'edge-1': { verdict: 'open', evidence: [], why: 'a declined card shows nothing' } })
  eq(open.code, 1, 'one line of the spec is not built')
  has(open.out, 'a declined card shows nothing', 'it is named')
  ok(!open.out.includes('ungated') && !/✗.*SHOP-1/.test(open.out), 'a piece in the project branch is built, though its issue is open and its final pull request waits')
  has(p.next().check, '1 point is open', 'next goes on saying it')
  has(p.run('batch').out, '1 point is open', 'the same work is checked again without a new batch')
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
