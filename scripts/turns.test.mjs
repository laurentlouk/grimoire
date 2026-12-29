// grimoire · tests for scripts/turns.mjs and scripts/room.mjs: what may run side by side on one machine,
// who holds what, and whether there is room for more. The rules are tested on books made by hand, then
// `conduct.mjs heavy`, `take` and `give` on real processes.
//   Run:  node scripts/turns.test.mjs
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { CLI, MACHINE, TMP, eq, finish, has, ok } from './conduct-support.mjs'
import { advice, judge, lanesFor, roomText } from './room.mjs'
import { KINDS, PATIENCE, kindOf, needsOf, readBook, remember, usageOf, whyWait } from './turns.mjs'

const NOW = 1_800_000_000_000, MIN = 60_000
const M = { cores: 10, idle: 0.8, load: 3, ramFree: 40, ramTotal: 64, diskFree: 200 }
const job = (held, over = {}) => ({ held, who: `r1:${held}`, what: `api: ${held}`, uses: [], max: null, shares: {}, needs: { cores: 4, ram: 4, disk: 2 }, since: NOW - MIN, at: null, ...over })
const runs = (held, over = {}) => job(held, { at: NOW - 5 * MIN, ...over })
const book = (...jobs) => ({ jobs, leases: [], first: [], seen: {} })
const why = (b, held, m = {}) => whyWait(held, b, { ...M, ...m }, NOW)

console.log('what runs side by side')
{
  eq(why(book(job('a')), 'a'), null, 'alone, it starts')
  eq(why(book(runs('a'), job('b')), 'b'), null, 'a second build that fits runs beside the first')
  has(why(book(runs('a'), runs('b'), job('c')), 'c').why, '8 of 10 cores are taken by r1:a, api: a, for 5 min', 'a third waits, and says for whom')
  eq(why(book(runs('a'), runs('b'), job('c', { needs: { cores: 2, ram: 1, disk: 1 } })), 'c'), null, 'a small one still fits')
  eq(why(book(runs('a'), job('b')), 'b', { ramFree: 7 }).on, 'memory', 'memory counts')
  eq(why(book(runs('a', { at: NOW - 1000 }), job('b')), 'b', { ramFree: 11 }).on, 'memory', "and so does what the one that just started has not taken yet")
  eq(why(book(runs('a'), job('b')), 'b', { ramFree: 11 }), null, 'which is in what is read later on')
  eq(why(book(runs('a'), job('b')), 'b', { idle: 0.02 }).on, 'processor', 'a processor with nothing idle takes no more')
  eq(why(book(runs('a'), job('b')), 'b', { load: 500 }), null, 'a high load with an idle processor stops nothing')
  eq(why(book(job('a')), 'a', { idle: 0, ramFree: 1 }), null, "one always goes: the rest of the machine is not ours to wait for")
  has(why(book(job('a')), 'a', { diskFree: 16 }).why, 'tidy up first', 'but never on a disk that is nearly full')
  eq(why(book(runs('a', { needs: { cores: 1, ram: 1, disk: 1 } }), job('b', { max: 1 })), 'b').on, 'turns', 'a command can ask to be alone')
}

console.log('one at a time')
{
  const e2e = { uses: ['e2e:api'], needs: { cores: 1, ram: 1, disk: 1 } }
  has(why(book(runs('a', e2e), job('b', e2e)), 'b').why, 'e2e:api is held by r1:a', 'two end-to-end runs of one repository wait for each other')
  eq(why(book(runs('a', e2e), job('b', { ...e2e, uses: ['e2e:web'] })), 'b'), null, 'those of two repositories do not')
  eq(why(book(runs('a', e2e), job('b', { ...e2e, shares: { 'e2e:api': 2 } })), 'b'), null, 'nor do they where the project says that two may')
  const held = { ...book(job('b', { uses: ['device:x'] })), leases: [{ name: 'device:x', who: 'r1:a', until: NOW + MIN }] }
  has(why(held, 'b').why, 'device:x is held by r1:a, until', 'a simulator another conversation holds is waited for')
  eq(why({ ...held, leases: [{ ...held.leases[0], who: 'r1:b' }] }, 'b'), null, 'its own is not')
  const wants = { uses: ['device:x'], since: 1 }
  eq(why({ jobs: [job('a', wants), job('b', { uses: ['device:x'] })], leases: [{ name: 'device:x', who: 'r1:b', until: NOW + MIN }], first: ['r1:a'], seen: {} }, 'b'), null, 'even when one put first waits for it: held back too, neither would ever move')
}

console.log('whose turn')
{
  const big = { needs: { cores: 8, ram: 4, disk: 2 } }, small = { needs: { cores: 2, ram: 1, disk: 1 }, since: NOW - 1000 }
  eq(why(book(runs('a'), job('big', big), job('s', small)), 's'), null, 'a small one passes a big one that does not fit yet')
  const old = { ...big, since: NOW - PATIENCE - 1 }
  has(why(book(runs('a'), job('big', old), job('s', small)), 's').why, 'after r1:big', 'until the big one has waited long')
  eq(why({ ...book(runs('a'), job('big', big), job('s', small)), first: ['r1:big'] }, 's').on, 'its turn', 'or the conductor put it first')
  eq(why({ ...book(runs('a'), runs('b'), job('c', { since: 1 }), job('d', { needs: { cores: 2, ram: 1, disk: 1 } })), first: ['r1:d'] }, 'd'), null, 'whom the conductor put first goes first')
  const e = { uses: ['e2e:api'], needs: { cores: 1, ram: 1, disk: 1 } }
  eq(why(book(runs('a', e), job('b', { ...e, since: 1 }), job('c', small)), 'c'), null, 'one that waits for a thing holds back only those that want it')
  eq(why(book(job('a', { since: 1 }), job('b', { since: 2 }), job('c', { since: 3 })), 'c').on, 'cores', 'those ahead of it are counted, though none has started')
}

console.log('what a command needs')
{
  eq(['npm run e2e', 'npx playwright test', 'cargo nextest run', 'npm test', 'cargo build --release'].map(kindOf), ['e2e', 'e2e', 'test', 'test', 'build'], 'its words say its kind')
  const seen = {}
  eq(needsOf('api: npm test', 'test', {}, seen, 10), KINDS.test, 'at first, its kind says')
  remember(seen, 'api: npm test', { cores: 6.2, ram: 9, secs: 80 })
  eq(needsOf('api: npm test', 'test', {}, seen, 10), { cores: 7, ram: 11, disk: 1 }, 'then what it used the last time')
  eq(needsOf('d', 'build', {}, { d: { cores: 0.2, ram: 0.1 } }, 10), { cores: 2, ram: 2, disk: 6 }, 'never under half its kind: what a daemon does for it is not seen')
  eq(needsOf('api: npm test', 'test', { cores: 2 }, seen, 10).cores, 2, 'what is asked wins')
  eq(needsOf('x', 'build', { cores: 64 }, seen, 10).cores, 10, 'never more than there is, or it would wait for ever')
  remember(seen, 'api: npm test', { cores: 2, ram: 3, secs: 60 })
  eq([seen['api: npm test'].cores, seen['api: npm test'].ram, seen['api: npm test'].runs], [4.1, 6, 2], 'an old peak fades, and does not vanish at once')
  for (let i = 0; i < 250; i++) remember(seen, `k${i}`, { cores: 1, ram: 1, secs: 1 })
  eq(Object.keys(seen).length, 200, 'only so many are kept')
  const u = usageOf(process.pid)
  ok(u.ram > 0.01 && u.ram < 4, `what a process uses is read (${u.ram.toFixed(2)} GB)`)
}

console.log('room for more')
{
  const at = { ...M, waiting: 0 }
  for (const [over, verdict, text] of [[{}, 'free', ''], [{ load: 900 }, 'free', ''], [{ idle: 0.05 }, 'busy', '95% busy'], [{ ramFree: 6 }, 'busy', '6 GB of memory'], [{ ramFree: 2 }, 'full', '2 GB'], [{ diskFree: 30 }, 'busy', '30 GB of disk'], [{ diskFree: 10 }, 'full', '10 GB'], [{ waiting: 1 }, 'busy', '1 heavy command waits'], [{ waiting: 3, idle: 0.01 }, 'full', '3 heavy commands wait']]) {
    const r = judge({ ...at, ...over })
    ok(r.verdict === verdict && r.why.join().includes(text), `${JSON.stringify(over)}: ${verdict} (${r.verdict}: ${r.why})`)
  }
  const n = (over, of) => lanesFor({ ...at, verdict: 'free', ...over }, { lanes: 4, working: 4, wanted: 9, ...of })
  eq([n({}, {}), n({}, { wanted: 1 }), n({}, { wanted: 0 }), n({ ramFree: 14 }, {}), n({ cores: 4 }, { working: 1 })], [8, 5, 4, 6, 3], 'more conversations while there is work, memory and processor for them')
  eq([n({ verdict: 'busy' }, {}), n({ verdict: 'full' }, { working: 2 }), n({ verdict: 'busy', waiting: 2 }, { working: 3 }), n({ verdict: 'full' }, { working: 0 })], [4, 2, 4, 1], 'no more when it is short of room, and none is ever stopped')
  eq([n({ verdict: 'busy' }, { lanes: 1, working: 1 }), n({ verdict: 'busy', ramFree: 14 }, { lanes: 1, working: 1 }), n({}, { lanes: 1, working: 1 })], [4, 3, 8], 'a moment that was full is not held against the rest of the day')
  const r = { ...at, load: 300, verdict: 'free', why: [], held: [{ text: 'r1:A · api: npm test', minutes: 3, uses: ['e2e:api'] }], waits: [], leases: [], devices: [{ id: 'X1', name: 'iPhone 17', by: [] }, { id: 'X2', name: 'iPad', by: ['r1:B'] }], unread: null }
  has(roomText(r), 'the load of 300 is not work: the processor is 80% idle', 'a load made of sleeping simulators is said to be one')
  has(advice(r).join(), 'nobody said they hold iPhone 17 (X1)', 'and a simulator that nobody holds is named')
  ok(!advice(r).join().includes('iPad'), 'one that is held is not')
}

console.log('on real processes')
{
  const env = (dir, over = {}) => ({ ...process.env, GRIMOIRE_HEAVY_DIR: join(TMP, dir), GRIMOIRE_DEVICES: '[]', GRIMOIRE_MACHINE: JSON.stringify({ ...JSON.parse(MACHINE), ...over }) })
  const log = (n) => join(TMP, `${n}.log`)
  const noted = (n, code = 0, ms = 400) => [process.execPath, '-e', `const f=require('fs');f.appendFileSync(${JSON.stringify(log(n))},'+');setTimeout(()=>{f.appendFileSync(${JSON.stringify(log(n))},'-');process.exit(${code})},${ms})`]
  const heavy = (dir, flags, command) => new Promise((r) => { let err = ''; const c = spawn(process.execPath, [CLI, 'heavy', ...flags, '--', ...command], { env: env(dir), stdio: ['ignore', 'ignore', 'pipe'] }); c.stderr.on('data', (d) => { err += d }); c.on('close', (code) => r({ code, err })) })
  const both = await Promise.all([heavy('one', ['--uses', 'e2e:api', '--for', 'r1:A'], noted('one')), heavy('one', ['--uses', 'e2e:api', '--for', 'r1:B'], noted('one', 3))])
  eq(both.map((x) => x.code).sort(), [0, 3], "each command's own exit code comes back")
  eq(readFileSync(log('one'), 'utf8'), '+-+-', 'two that use the same thing never overlap')
  ok(both.some((x) => /waiting\. e2e:api is held by r1:[AB]/.test(x.err)), 'the one that waits says for whom')
  await Promise.all([heavy('two', [], noted('two', 0, 2500)), heavy('two', [], noted('two', 0, 2500))])
  eq(readFileSync(log('two'), 'utf8'), '++--', 'two that fit run side by side')
  const left = JSON.parse(readFileSync(join(TMP, 'one', 'turns.json'), 'utf8'))
  eq([left.jobs, existsSync(join(TMP, 'one', 'turns.lock'))], [[], false], 'nothing is left of them')

  const run = (dir, ...a) => spawnSync(process.execPath, [CLI, ...a], { env: env(dir), encoding: 'utf8', timeout: 30000 })
  const inside = run('seen', 'heavy', '--for', 'r1:A', '--', process.execPath, new URL('./room.mjs', import.meta.url).pathname)
  ok(/runs {3}r1:A · [^\n]*room\.mjs/.test(inside.stdout), 'room.mjs says who runs what')
  eq(run('seen', 'heavy', 'npm', 'test').status, 2, 'a command with no -- is a bad call')
  eq([run('seen', 'heavy', '--kind', 'big', '--', 'true').status, run('seen', 'heavy', '--uses', 'a b', '--', 'true').status, run('seen', 'heavy', '--ram', '0', '--', 'true').status], [2, 2, 2], 'and so is a kind, a thing or a size that is none')
  ok(Number(run('seen', 'heavy', '--', process.execPath, '-p', 'os.getPriority()').stdout) >= 10, 'it runs at a low priority')
  eq(run('seen', 'heavy', '--', '/nowhere/at/all').status !== 0, true, 'a command that is not there fails')
  eq(JSON.parse(readFileSync(join(TMP, 'seen', 'turns.json'), 'utf8')).jobs, [], 'and gives its turn back')

  const trap = join(TMP, 'trap'), mine = join(TMP, 'mine.txt')
  mkdirSync(trap, { mode: 0o700 }); writeFileSync(mine, 'mine'); symlinkSync(mine, join(trap, 'turns.json'))
  eq([run('trap', 'heavy', '--', 'true').status, readFileSync(mine, 'utf8')], [0, 'mine'], 'a link planted in the turns is never written through')
  symlinkSync(trap, join(TMP, 'link')); mkdirSync(join(TMP, 'open')); chmodSync(join(TMP, 'open'), 0o777)
  for (const d of ['link', 'open']) { const r = run(d, 'heavy', '--', 'true'); ok(r.status === 1 && r.stderr.includes("not a folder of this user's own"), `turns kept in a folder that is not this user's own are refused: ${d}`) }
  const shut = spawnSync(process.execPath, [new URL('./room.mjs', import.meta.url).pathname], { env: env('open'), encoding: 'utf8' })
  ok(shut.status === 0 && shut.stdout.includes('cannot be read'), 'room.mjs says it, and stops nothing')

  const cross = (over) => { const dir = join(TMP, 'cross'); mkdirSync(dir, { recursive: true, mode: 0o700 }); writeFileSync(join(dir, 'turns.json'), JSON.stringify({ jobs: [{ ...job('b', { uses: ['e2e:api'], ...over }), held: `${process.pid} ?` }], leases: [{ name: 'device:x', who: 'r1:b', until: 1 }] })); return readBook(dir).leases.length }
  eq([cross({ on: 'cores' }), cross({ at: NOW }), cross({ on: 'e2e:api' }), cross({ on: 'disk' })], [1, 1, 0, 0], 'a hold lasts while its holder works, and runs out while it waits for what another one holds')
  const zones = ['UTC', 'Asia/Tokyo'].map((TZ) => new Promise((r) => spawn(process.execPath, [CLI, 'heavy', '--uses', 'e2e:api', '--', ...noted('zones', 0, 1500)], { env: { ...env('zones'), TZ }, stdio: 'ignore' }).on('close', r)))
  await Promise.all(zones)
  eq(readFileSync(log('zones'), 'utf8'), '+-+-', 'nor do two that live in different time zones')
  const lost = heavy('lost', ['--uses', 'x'], noted('lost', 0, 2500)), after = heavy('lost', ['--uses', 'x'], noted('lost'))
  await new Promise((r) => setTimeout(r, 1500)); writeFileSync(join(TMP, 'lost', 'turns.json'), '{"jobs":')
  eq([(await lost).code, (await after).code], [0, 0], 'a book cut in the middle stops nobody')
  eq(run('nest', 'heavy', '--uses', 'x', '--', process.execPath, CLI, 'heavy', '--uses', 'x', '--', 'true').status, 0, 'one inside another runs in its turn')
  has(run('nest', 'heavy', '--uses', 'x', '--', process.execPath, CLI, 'heavy', '--uses', 'y', '--', 'true').stderr, 'does not use y', 'and is told when it wants more')
  eq(run('nest', 'heavy', 'my', 'folder', '--', 'true').status, 2, 'a path cut at its space is not passed over in silence')
  eq(run('nest', 'heavy', '--for', 'r1:$(x)', '--', 'true').status, 2, 'nor is a name that is none')

  eq(run('hold', 'take', 'device:x', '--for', 'r1:A').status, 0, 'a conversation takes a simulator')
  const no = run('hold', 'take', 'device:x', '--for', 'r1:B')
  ok(no.status === 1 && no.stderr.includes('device:x is held by r1:A'), 'another one is told who has it')
  eq(run('hold', 'take', 'device:x', '--for', 'r1:A', '--minutes', '60').status, 0, 'its holder may keep it longer')
  const wait = spawn(process.execPath, [CLI, 'take', 'device:x', '--for', 'r1:B', '--wait'], { env: env('hold'), stdio: 'ignore' }), got = new Promise((r) => wait.on('close', r))
  await new Promise((r) => setTimeout(r, 1000))
  has(run('hold', 'take', 'device:x', '--for', 'r1:A').stdout, 'and no longer: r1:B waits for it', 'not when another one waits for it')
  has(run('hold', 'give', '--for', 'r1:A').stdout, 'given back: device:x', 'it is given back')
  eq(await got, 0, 'and goes to the one that waited')
  has(run('hold', 'give', '--for', 'r1:A').stdout, 'nothing was held', 'only its holder gives it back')
  eq([run('hold', 'take', '--for', 'r1:A').status, run('hold', 'take', 'device:x').status], [2, 2], 'a name and a holder are needed')
}
finish()
