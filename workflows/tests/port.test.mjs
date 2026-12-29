// grimoire · tests for workflows/port.js: what lets a change through, and what stops it. The commands
// the script writes are run for real, in bash and zsh, on scratch repositories; the builders and the
// repairers are stubs that write and commit files. A few cases are about order only, and run nothing.
//   Run:  node workflows/tests/port.test.mjs
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) PASS++; else FAIL++; console.log(`   ${c ? '✓' : '✗ FAIL:'} ${m}`) }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)
const has = (s, part, m) => ok(String(s).includes(part), `${m}${String(s).includes(part) ? '' : ` (got ${JSON.stringify(s)})`}`)

const src = readFileSync(new URL('../port.js', import.meta.url), 'utf8')
const Fn = Object.getPrototypeOf(async () => {}).constructor
const script = new Fn('agent', 'phase', 'log', 'args', src.replace(/^export const meta/, 'const meta'))
const run = (agent, args) => script(agent, () => {}, () => {}, args)

const TMP = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-port-')))
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }))
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }
const SHELLS = existsSync('/bin/zsh') ? ['/bin/bash', '/bin/zsh'] : ['/bin/bash']
const sh = (cmd, shell = SHELLS[0]) => { const r = spawnSync(shell, ['-c', cmd], { encoding: 'utf8', env, cwd: '/' }); return { exit: r.status, out: (r.stdout + r.stderr).trim() } }
/** The same, without holding up the other launches. */
const shell_ = (cmd, shell) => new Promise((done) => {
  const child = spawn(shell, ['-c', cmd], { env, cwd: '/' })
  let out = ''
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d })
  child.on('close', (exit) => done({ exit, out: out.trim() }))
})
const q = (v) => `'${v.replace(/'/g, "'\\''")}'`
const put = (dir, files) => { for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t) } }
const commit = (dir, m = 'x') => sh(`git -C ${q(dir)} add -A && git -C ${q(dir)} commit -qm '${m}'`)

let n = 0
/** A repository of a, b, c and d, all "old". Its proof fails on a file that says "broken". */
function repo({ files = {}, name = `r${n++}` } = {}) {
  const dir = join(TMP, name)
  put(dir, { 'a.txt': 'old\n', 'b.txt': 'old\n', 'c.txt': 'old\n', 'd.txt': 'old\n', 'tests/golden': 'x\n', 'top.snap': 'x\n', '.gitignore': '.grimoire/\n.venv\n', 'proof.sh': '! grep -q broken ?.txt\n', ...files })
  sh(`git -C ${q(dir)} init -q -b main`); commit(dir, 'base')
  return { dir, base: sh(`git -C ${q(dir)} rev-parse HEAD`).out }
}
/**
 * Launches a port on it. `build(id, dir)` writes a batch's files (then they are committed, unless it
 * returns false), `repair(dir, prompt, label)` fixes the branch, `runs(label, result)` changes what a run returned.
 */
async function port(r, args = {}, { build = () => {}, repair = () => {}, runs = (_, x) => x, map = null, plan = () => {} } = {}) {
  const calls = [], prompts = {}, models = []
  let shell = 0
  const agent = async (prompt, o) => {
    calls.push(o.label); prompts[o.label] = prompt; models.push([o.label, o.model, o.effort])
    const [kind, id] = o.label.split(':')
    if (kind === 'map') { await plan(); return map }
    if (kind === 'convert') {
      const made = sh(/`(git -C .+? worktree add .+?)`/.exec(prompt)[1])
      if (made.exit) return { done: false, summary: made.out }
      const dir = `${r.dir}/.grimoire/port/${args.slug ?? 't'}/lanes/${id}`
      put(dir, { [`${id}.txt`]: 'new\n' })
      const said = await build(id, dir)
      if (said === null) return null
      if (said !== false) commit(dir, id)
      return { done: true, summary: id, learned: `about ${id}`, ...(said && typeof said === 'object' ? said : {}) }
    }
    if (kind === 'repair') { await repair(`${r.dir}/.grimoire/port/${args.slug ?? 't'}/main`, prompt, o.label); return { done: true, summary: '' } }
    const steps = []
    const at = SHELLS[shell++ % SHELLS.length]
    for (const [, name, cmd] of prompt.matchAll(/^\d+\. (\w+):\n```sh\n([\s\S]*?)\n```$/gm)) { const x = await shell_(cmd, at); steps.push({ name, exit: x.exit, tail: x.exit ? x.out : '' }); if (x.exit) break }
    return runs(o.label, { head: sh(/head command[^\n]*\n```sh\n(.*)\n```/.exec(prompt)[1], at).out, steps })
  }
  const ids = args.ids ?? ['a', 'b']
  const result = await run(agent, { goal: 'new words', repo: r.dir, base: r.base, slug: 't', proof: 'sh proof.sh', frozen: ['tests/golden'], maxRepairs: 1, batches: ids.map((id) => ({ id, files: [`${id}.txt`] })), ...args })
  const read = (f) => { try { return readFileSync(join(result.worktree, f), 'utf8').trim() } catch { return null } }
  return { result, calls, prompts, models, read, tip: result.worktree && sh(`git -C ${q(result.worktree)} rev-parse HEAD`).out }
}
const states = (p) => (p.result.batches || []).map((b) => b.status)

console.log('a change that goes through')
{
  const r = repo({ name: "it's a repo" })
  const p = await port(r, { ids: ['a', 'b', 'c'], gone: '! grep -q old a.txt', setup: 'touch .venv', turn: 'env TURN=1', check: 'test -n "$TURN" && test -f .venv && sh proof.sh' })
  eq([p.result.status, states(p), p.result.proof], ['proved', ['in', 'in', 'in'], [{ name: 'proof', exit: 0 }, { name: 'gone', exit: 0 }]], `every batch is in and proved, in a path with a space and a quote (${p.result.reason ?? ''})`)
  eq(['a.txt', 'b.txt', 'c.txt', 'd.txt'].map(p.read), ['new', 'new', 'new', 'old'], 'the branch holds them all')
  eq(p.tip, p.result.head, 'at the head it returns')
  eq([sh(`git -C ${q(r.dir)} rev-parse main`).out, sh(`git -C ${q(r.dir)} status --porcelain`).out], [r.base, ''], 'the checkout it started from is untouched')
  ok(p.models.every(([l, m, e]) => (/^(convert|map)/.test(l) ? m === 'opus' && e === 'high' : m === 'sonnet' && e === 'medium')), 'code runs on opus, commands on sonnet')
  has(p.prompts['convert:a'], 'Never touch these paths, they judge the change: tests/golden', 'a builder is told what judges')
  const again = await port(r)
  eq(again.result.status, 'refused', 'the same slug is not launched twice')
  has(again.result.reason, 'take another slug', 'and it says what to do')
  eq(p.tip, sh(`git -C ${q(p.result.worktree)} rev-parse HEAD`).out, 'nor does it touch the first run')
}
{
  const p = await port(repo(), { batches: undefined, ids: undefined }, { map: { rules: 'errors as values', batches: [{ id: 1, title: 'A', files: ['1.txt'], needs: [] }, { id: 2, title: 'B', files: ['2.txt'], needs: [1] }] } })
  eq(p.result.status, 'proved', 'an agent plans the batches when none are given')
  has(p.prompts['convert:2'], 'errors as values', 'its rules reach the builders')
  has(p.prompts['convert:2'], 'about 1', 'and so does what an earlier batch learned')
  ok(p.calls.indexOf('convert:2') > p.calls.indexOf('merge:1'), 'an id given as a number is still waited for')
}

console.log('what refuses to start, and leaves nothing behind')
const refusals = [
  [{ proof: '' }, 'missing: proof'],
  [{ frozen: [] }, 'frozen is empty'],
  [{ slug: 'a b; rm' }, 'slug'],
  [{ base: 'main' }, 'a commit, 40 characters'],
  [{ frozen: ['tests/{a,b}'] }, 'no braces'],
  [{ frozen: [':(exclude)x'] }, 'a path or a glob'],
  [{ frozen: ['../x'] }, 'a path or a glob'],
  [{ frozen: ['tests/golden', 'test/golden'] }, 'no tracked file matches test/golden'],
  [{ frozen: ['.venv'] }, 'no tracked file matches .venv'],
  [{}, 'proof exited 1', { 'a.txt': 'broken\n' }],
  [{ check: 'no-such-check' }, 'check exited'],
  [{ setup: 'false' }, 'setup exited 1'],
  [{ setup: 'touch need' }, 'neither tracks nor ignores'],
  [{ gone: '! grep -rq old no-such-folder' }, 'would prove nothing'],
  [{ batches: [] }, 'no batch'],
  [{ batches: [{ id: 'a', files: ['x'] }, { id: 'b', files: ['x'] }] }, 'x is in a and in b'],
  [{ batches: [{ id: 'a', files: ['x'] }, { id: 'A', files: ['y'] }] }, 'the same id'],
  [{ batches: [{ id: 'a', files: ['x'], needs: ['b'] }, { id: 'b', files: ['y'], needs: ['a'] }] }, 'in a circle'],
  [{ batches: [{ id: 'a', files: ['x'], needs: ['z'] }] }, 'which is no batch'],
]
const launched = await Promise.all(refusals.map(async ([args, , files]) => { const r = repo({ files }); return [r, await port(r, args)] }))
for (const [i, [, why]] of refusals.entries()) {
  const [r, p] = launched[i]
  ok(p.result.status === 'refused' && p.result.reason.includes(why) && !p.calls.some((c) => c.startsWith('convert')), `${why} (${p.result.status}: ${p.result.reason})`)
  ok(!existsSync(join(r.dir, '.grimoire/port/t')) && !sh(`git -C ${r.dir} branch --list 'port/*'`).out, '   and nothing is left')
}
{
  const p = await port(repo(), {}, { runs: (l, x) => (l === 'baseline' ? { ...x, steps: x.steps.filter((s) => s.name !== 'judge') } : x) })
  has(p.result.reason, 'judge did not run', 'a step the runner leaves out is not a pass')
}

{
  const r = repo()
  const first = await port(r, { ids: ['a'] })
  const dead = await port(r, { ids: ['a'] }, { runs: (l, x) => (l.startsWith('baseline') ? null : x) })
  eq([dead.result.status, sh(`git -C ${r.dir} rev-parse port/t`).out], ['refused', first.result.head], 'a relaunch whose runners die removes nothing of the first run')
  const once = await port(repo(), { ids: ['a'] }, { runs: (l, x) => (l === 'baseline' ? null : x) })
  eq(once.result.status, 'proved', 'a runner that dies after it made the worktree does not cost the slug')
  // a second launch while the first is still planning
  const live = repo()
  let other = null
  const held = await port(live, { batches: undefined, ids: undefined }, { get map() { return { rules: '', batches: [{ id: 'a', title: 'A', files: ['a.txt'], needs: [] }] } }, runs: (l, x) => x, plan: async () => { other = await port(live, { ids: ['b'] }) } })
  eq([other.result.status, held.result.status], ['refused', 'proved'], 'a second launch does not take over one that is still planning')
  const swept = await port(repo(), { batches: [] })
  eq(swept.calls.filter((c) => c.startsWith('cleanup')).length, 1, 'the cleanup is asked for once')
  const slip = await port(repo(), { ids: ['a'] }, { runs: (l, x) => (l === 'merge:a' ? { ...x, head: 'abc123' } : x) })
  eq([slip.result.status, slip.result.head.length], ['proved', 40], 'a head that is no commit is asked for again')
  for (const label of ['map', 'baseline']) {
    const q_ = repo()
    const gone = await run(async (prompt, o) => { if (o.label.startsWith(label)) throw new Error('budget'); return { head: q_.base, steps: [...prompt.matchAll(/^\d+\. (\w+):$/gm)].map((m) => ({ name: m[1], exit: 0, tail: '' })) } }, { goal: 'g', repo: q_.dir, base: q_.base, slug: 't', proof: 'true', frozen: ['top.snap'] })
    eq(gone.status, 'refused', `an agent that throws at the ${label} ends the run on a status`)
  }
}

console.log('what judges')
const judged = [['tests/golden', 'tests/golden'], ['./tests/', 'tests/golden'], ['**/*.snap', 'top.snap'], ['tests/**', 'tests/new'], ['tests', 'tests/new']]
const writes = await Promise.all(judged.map(([frozen, file]) => port(repo(), { frozen: [frozen] }, { build: (id, dir) => { if (id === 'b') put(dir, { [file]: 'mine\n' }) } })))
for (const [i, [frozen, file]] of judged.entries()) {
  const p = writes[i]
  eq(states(p), ['in', 'failed'], `${frozen}: a batch that writes ${file} is out`)
  has(p.result.batches[1].why, file, '   and the file is named')
}
{
  const p = await port(repo(), { proof: 'echo y >> tests/golden' })
  has(p.result.reason, 'must be put back', 'a proof that rewrites what judges it is refused at once')
}

console.log('a batch that is not really in')
{
  const none = await port(repo(), {}, { build: (id) => (id === 'b' ? false : undefined) })
  eq(states(none), ['in', 'failed'], 'one that committed nothing')
  has(none.result.batches[1].why, 'none of its files changed', '   and it says so')
  const back = await port(repo(), {}, {
    build: (id, dir) => { if (id === 'b') put(dir, { 'b.txt': 'broken\n' }) },
    repair: (dir) => sh(`git -C ${dir} revert --no-edit -m 1 HEAD`),
  })
  eq(states(back), ['in', 'failed'], 'one whose repair took it back out')
  const gaveUp = await port(repo(), {}, { build: (id) => (id === 'b' ? { done: false, summary: 'could not' } : undefined) })
  eq([gaveUp.result.batches[1], gaveUp.calls.includes('merge:b')], [{ id: 'b', status: 'failed', why: 'could not' }, false], 'one whose builder gave up is not merged')
  const dead = await port(repo(), {}, { build: (id) => (id === 'b' ? null : undefined) })
  eq([dead.result.batches[1].why, dead.calls.includes('merge:b')], ['its agent returned nothing', false], 'nor one whose builder died')
}

console.log('red, then repaired')
{
  const p = await port(repo(), {}, {
    build: (id, dir) => put(dir, { 'shared.txt': `${id}\n`, ...(id === 'a' ? { 'a.txt': 'broken\n' } : {}) }),
    repair: (dir, prompt) => { put(dir, { 'shared.txt': 'both\n', ...(prompt.includes('port/t-a') ? { 'a.txt': 'new\n' } : {}) }); commit(dir, 'repaired') },
  })
  eq([p.result.status, p.result.batches.map((b) => b.repairs)], ['proved', [1, 1]], `a red check, then a conflict, each repaired in place (${p.result.reason ?? ''})`)
  eq([p.read('a.txt'), p.read('shared.txt')], ['new', 'both'], 'with the repairs in the branch')
  eq(p.models.filter(([l]) => l.startsWith('repair')).map(([, m, e]) => `${m} ${e}`), ['opus xhigh', 'opus xhigh'], 'at more effort')
  const aside = await port(repo(), { ids: ['a'] }, { build: (id, dir) => put(dir, { 'a.txt': 'broken\n' }), repair: (dir) => { sh(`git -C ${dir} checkout -qb fix`); put(dir, { 'a.txt': 'new\n' }); commit(dir) } })
  eq([aside.result.status, aside.result.batches[0].why.includes('is not on port/t')], ['partial', true], 'a repair on another branch is not in this one')
  eq(sh(`git -C ${aside.result.worktree} symbolic-ref HEAD`).out, 'refs/heads/port/t', 'and the undo comes back to it')
  const dirty = await port(repo(), { ids: ['a'] }, { build: (id, dir) => put(dir, { 'a.txt': 'broken\n' }), repair: (dir) => put(dir, { 'a.txt': 'new\n' }) })
  has(dirty.result.batches[0].why, ' M a.txt', 'a repair that is not committed is no repair, and what is left is named')
}

console.log('red for good')
{
  // c starts while a is merged, red, and under repair: b holds the one lane until then
  let told = null, cStarted, aRed
  const c = new Promise((r) => { cStarted = r }), red = new Promise((r) => { aRed = r })
  const p = await port(repo(), { ids: ['a', 'b', 'c', 'd'], lanes: 1, batches: ['a', 'b', 'c', 'd'].map((id) => ({ id, files: [`${id}.txt`], needs: id === 'd' ? ['a'] : [] })) }, {
    build: async (id, dir) => { if (id === 'b') await red; if (id === 'a') put(dir, { 'a.txt': 'broken\n', 'extra.txt': 'x' }); if (id === 'c') { told = readFileSync(join(dir, 'a.txt'), 'utf8'); cStarted() } },
    repair: async (dir) => { put(dir, { 'left.txt': 'x' }); aRed(); await c },
  })
  eq([p.result.status, states(p)], ['partial', ['failed', 'in', 'in', 'blocked']], 'the batch goes out, what needs it is blocked, the others are in')
  eq(told, 'old\n', 'a lane never starts from a branch under repair')
  eq([p.read('a.txt'), p.read('extra.txt'), p.read('left.txt'), p.tip === p.result.head], ['old', null, null, true], 'the branch is back at a green head, with nothing of it left')
  eq(sh(`git -C ${p.result.worktree} log --oneline --all --grep '^a$' && git -C ${p.result.worktree} merge-base --is-ancestor port/t-a HEAD`).exit, 1, 'and the failed batch is not in its history')
  ok(!p.calls.includes('prove'), 'nothing is called proved')
}
for (const [what, opts] of [
  ['a conflict nobody solves', { build: (id, dir) => put(dir, { 'shared.txt': `${id}\n` }) }],
  ['a repairer that throws', { build: (id, dir) => { if (id === 'b') put(dir, { 'b.txt': 'broken\n' }) }, repair: () => { throw new Error('budget') } }],
]) {
  const p = await port(repo(), {}, opts)
  eq([p.result.status, states(p), p.tip === p.result.head, sh(`git -C ${p.result.worktree} status --porcelain`).out], ['partial', ['in', 'failed'], true, ''], `${what}: undone, at the last green head`)
}
{
  const broken = { build: (id, dir) => { if (id === 'a') put(dir, { 'a.txt': 'broken\n' }) } }
  const p = await port(repo(), { lanes: 1 }, { ...broken, runs: (l, x) => (l.startsWith('undo') ? null : x) })
  eq([p.result.status, states(p)], ['red', ['failed', 'blocked']], 'when it cannot be undone, the run is red and merges nothing more')
  const lies = await port(repo(), { lanes: 1 }, { ...broken, runs: (l, x) => (l === 'undo:a' ? { head: x.head, steps: [{ name: 'back', exit: 1, tail: '' }] } : x) })
  eq(lies.result.status, 'red', 'nor when the undo failed')
}

console.log('a runner that dies')
{
  const p = await port(repo(), {}, { runs: (l, x) => (l === 'merge:a' ? null : x) })
  eq([p.result.status, p.calls.some((c) => c.startsWith('repair'))], ['proved', false], 'is run again, and no code is blamed for it')
}

console.log('the proof')
{
  const file = 'if test -d .git || true; then test ! -f need.txt || test -f gen.txt; fi\n'
  const p = await port(repo({ files: { 'proof.sh': file, '.gitignore': '.grimoire/\ngen.txt\n' } }), { ids: ['a'], check: 'touch gen.txt; sh proof.sh' }, { build: (id, dir) => put(dir, { 'need.txt': 'x' }) })
  eq(p.result.status, 'red', 'a file nobody committed proves nothing: it runs in a fresh worktree')
  const moved = await port(repo(), { ids: ['a'], check: 'sh proof.sh', proof: 'if grep -q new a.txt; then echo y >> tests/golden; fi' })
  eq([moved.result.status, moved.result.reason.includes('must be put back')], ['red', true], 'a proof that rewrites what judges it, once the code has changed, is none')
  const old = await port(repo(), { ids: ['a'], gone: '! grep -q old ?.txt' })
  eq([old.result.status, old.result.reason.startsWith('gone exited 1')], ['red', true], 'old code that is still there fails it')
  const fixed = await port(repo(), { ids: ['a'], gone: '! grep -q old ?.txt' }, { repair: (dir) => { put(dir, { 'b.txt': 'new\n', 'c.txt': 'new\n', 'd.txt': 'new\n' }); commit(dir) } })
  eq([fixed.result.status, fixed.tip === fixed.result.head], ['proved', true], 'and is repaired too')
}

{
  const glob = await port(repo(), { batches: [{ id: 'a', files: ['a.*'] }] })
  eq(glob.result.status, 'proved', 'a batch may name its files by a glob')
  const half = await port(repo(), { batches: [{ id: 'a', files: ['a.txt', 'b.txt', 'c.txt'] }] })
  eq([half.result.status, half.result.untouched], ['partial', ['b.txt', 'c.txt']], 'files that were to change and did not are named, and the run is not called proved')
  const tired = await port(repo(), { ids: ['a'], gone: '! grep -q old ?.txt' }, { repair: () => { throw new Error('budget') } })
  eq([tired.result.status, tired.result.branch], ['red', 'port/t'], 'a repairer that throws at the end leaves a status, and the branch')
}

console.log('order')
{
  // no command runs here: only when each agent starts and ends
  const plan = { goal: 'g', repo: '/r', base: 'b'.repeat(40), slug: 's', proof: 'p', frozen: ['t'], batches: [{ id: 'core', files: ['1'] }, { id: 'cli', files: ['2'], needs: ['core'] }, ...Array.from({ length: 6 }, (_, i) => ({ id: `x${i}`, files: [`x${i}`] }))] }
  const watch = async (args) => {
    const calls = []
    let now = 0, most = 0, merging = 0, overlap = false, c = 0
    const result = await run(async (prompt, o) => {
      calls.push(o.label)
      const kind = o.label.split(':')[0]
      if (kind === 'convert') { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; return { done: true, summary: '' } }
      if (kind === 'merge') { if (merging++) overlap = true; await new Promise((r) => setTimeout(r, 5)); merging-- }
      return { head: String(++c).padStart(40, 'c'), steps: [...prompt.matchAll(/^\d+\. (\w+):$/gm)].map((m) => ({ name: m[1], exit: 0, tail: '' })) }
    }, { ...plan, ...args })
    return { result, calls, most, overlap }
  }
  const r = await watch({})
  eq([r.result.status, r.most, r.overlap], ['proved', 4, false], 'four lanes, and one merge at a time')
  ok(r.calls.indexOf('convert:cli') > r.calls.indexOf('merge:core') && r.calls.indexOf('convert:x0') < r.calls.indexOf('merge:core'), 'a batch waits for what it needs, and for nothing else')
  eq((await watch({ lanes: 1 })).most, 1, 'the number of lanes is kept')
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
