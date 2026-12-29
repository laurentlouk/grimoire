// grimoire · tests for workflows/port.js: what lets a change through, and what stops it. The agents
// are stubs with a small branch of their own, so the script's decisions are what is tested.
//   Run:  node workflows/tests/port.test.mjs
import { appendFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) PASS++; else FAIL++; console.log(`   ${c ? '✓' : '✗ FAIL:'} ${m}`) }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)

const src = readFileSync(new URL('../port.js', import.meta.url), 'utf8')
const Fn = Object.getPrototypeOf(async () => {}).constructor
const script = new Fn('agent', 'phase', 'log', 'args', src.replace(/^export const meta/, 'const meta'))

const ARGS = { goal: 'JavaScript to Go', repo: '/r', base: 'b0', slug: 'go', proof: 'make test', frozen: ['tests/golden/**'], batches: [
  { id: 'core', title: 'Core', files: ['core.js'] },
  { id: 'cli', title: 'CLI', files: ['cli.js'], needs: ['core'] },
  { id: 'io', title: 'IO', files: ['io.js'] },
] }
/** Runs the script. `runs(label, n)` may override what the runner gives; `built(id)` what a builder gives. */
async function port(args = {}, { runs = () => null, built = () => null, map = null } = {}) {
  const calls = [], models = []
  let commit = 0, now = 0, most = 0, merging = 0, overlap = false
  const agent = async (prompt, o) => {
    calls.push(o.label); models.push([o.label, o.model, o.effort])
    const n = calls.filter((l) => l === o.label).length
    const kind = o.label.split(':')[0]
    if (kind === 'convert') { now++; most = Math.max(most, now); await new Promise((r) => setTimeout(r, 5)); now--; return built(o.label.slice(8)) ?? { done: true, summary: 'ok', learned: '' } }
    if (kind === 'map') return map
    if (kind === 'repair') return { done: true, summary: 'fixed' }
    if (kind === 'merge') { if (merging++) overlap = true; await new Promise((r) => setTimeout(r, 5)); merging-- }
    const steps = [...prompt.matchAll(/^\d+\. (\w+):$/gm)].map((m) => ({ name: m[1], exit: 0, tail: '' }))
    const undo = /reset --hard (\S+)/.exec(prompt)
    const base = { head: undo ? undo[1] : `c${++commit}`, steps, frozenChanged: [], filesChanged: 3 }
    const over = runs(o.label, n)
    return over === undefined ? null : { ...base, ...(over || {}) }
  }
  const result = await script(agent, () => {}, () => {}, { ...ARGS, ...args })
  return { result, calls, models, most, overlap }
}
const red = (name, tail = 'boom') => ({ steps: [{ name, exit: 1, tail }] })
const status = (r) => Object.fromEntries(r.result.batches.map((b) => [b.id, b.status]))

console.log('a change that goes through')
{
  const r = await port()
  eq([r.result.status, status(r)], ['proved', { core: 'in', cli: 'in', io: 'in' }], 'every batch is in, and the proof passes')
  ok(r.calls.indexOf('convert:cli') > r.calls.indexOf('merge:core'), 'a batch starts once the ones it needs are merged')
  ok(r.calls.indexOf('convert:io') < r.calls.indexOf('merge:core'), 'and the others do not wait')
  eq([r.calls[0], r.calls.at(-1)], ['baseline', 'prove'], 'the baseline comes first, the proof last')
  ok(!r.overlap, 'two merges never overlap')
  ok(r.models.every(([l, m, e]) => (/^(convert|repair|map)/.test(l) ? m === 'opus' : m === 'sonnet') && ['medium', 'high', 'xhigh'].includes(e)), 'code runs on opus, commands on sonnet, nothing at low effort')
  eq((await port({ lanes: 1 })).most, 1, 'lanes are kept')
}

console.log('what refuses to start')
for (const [args, opts, why] of [
  [{ proof: '' }, {}, 'missing: proof'],
  [{ frozen: [] }, {}, 'frozen is empty'],
  [{ slug: 'a b; rm' }, {}, 'slug'],
  [{}, { runs: (l) => (l === 'baseline' ? red('proof', '2 failed') : null) }, 'the baseline is not green'],
  [{}, { runs: (l) => (l === 'baseline' ? { steps: [{ name: 'worktree', exit: 0, tail: '' }] } : null) }, 'proof did not run'],
  [{}, { runs: (l) => (l === 'baseline' ? undefined : null) }, 'the runner returned nothing'],
  [{ batches: [] }, {}, 'no batch'],
  [{ batches: [{ id: 'a', files: ['x'] }, { id: 'b', files: ['x'] }] }, {}, 'x is in a and in b'],
  [{ batches: [{ id: 'a', files: ['x'], needs: ['b'] }, { id: 'b', files: ['y'], needs: ['a'] }] }, {}, 'in a circle'],
  [{ batches: [{ id: 'a', files: ['x'], needs: ['z'] }] }, {}, 'which is no batch'],
]) {
  const { result, calls } = await port(args, opts)
  ok(result.status === 'refused' && result.reason.includes(why) && !calls.some((c) => c.startsWith('convert')), `${why} (${result.status}: ${result.reason})`)
}

console.log('red, then repaired')
{
  const r = await port({}, { runs: (l) => (l === 'merge:core' ? red('check') : null) })
  eq([r.result.status, r.result.batches[0].repairs], ['proved', 1], 'a red check is repaired in place')
  ok(r.calls.includes('repair:core, Core#1') && r.calls.includes('run:core, Core#1'), 'and another agent runs it again')
}

console.log('red for good')
{
  const r = await port({ maxRepairs: 2 }, { runs: (l) => (/core/.test(l) && !l.startsWith('undo') ? red('check') : null) })
  eq([r.result.status, status(r)], ['partial', { core: 'failed', cli: 'blocked', io: 'in' }], 'a batch that stays red goes out, what needs it is blocked, the rest is in')
  eq(r.calls.filter((c) => c.startsWith('repair:')).length, 2, 'after the cap')
  ok(r.calls.includes('undo:core') && !r.calls.includes('prove'), 'its merge is undone, and nothing is called proved')
  const b = await port({ maxRepairs: 1 }, { runs: (l) => (l === 'undo:core' ? { head: 'zz' } : /core/.test(l) ? red('check') : null) })
  eq(b.result.status, 'red', 'a branch that cannot go back is said to be red')
}

console.log('what is not a proof')
{
  const f = await port({ maxRepairs: 1 }, { runs: (l) => (/core/.test(l) && !l.startsWith('undo') ? { frozenChanged: ['tests/golden/a.txt'] } : null) })
  eq([f.result.status, f.result.batches[0].status], ['partial', 'failed'], 'a batch that touched what judges it does not get in')
  ok(f.result.batches[0].why.includes('tests/golden/a.txt'), 'and the path is named')
  eq((await port({}, { built: (id) => (id === 'io' ? { done: false, summary: 'could not' } : null) })).result.batches[2], { id: 'io', status: 'failed', why: 'could not' }, 'a builder that gave up is not merged')
  const last = await port({ gone: '! grep -r require src', maxRepairs: 1 }, { runs: (l) => (/^(prove|run:the whole)/.test(l) ? red('gone', 'src/a.js') : null) })
  eq([last.result.status, last.result.reason.startsWith('gone exited 1')], ['red', true], 'old code that is still there fails the proof')
  eq((await port({}, { runs: (l) => (l === 'prove' ? { filesChanged: 0 } : null) })).result.status, 'red', 'a green proof on no change is no port')
}

console.log('the map')
{
  const map = { rules: 'errors as values', batches: ARGS.batches.map((b) => ({ needs: [], ...b })) }
  eq((await port({ batches: undefined }, { map })).result.status, 'proved', 'with no batches given, an agent plans them')
  eq((await port({ batches: undefined }, { map: null })).result.status, 'refused', 'and no plan is no start')
}

console.log('the commands, on a real repository')
{
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'grimoire-port-')))
  process.on('exit', () => rmSync(repo, { recursive: true, force: true }))
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }
  const sh = (cmd, shell = 'bash') => { const r = spawnSync(shell, ['-c', cmd], { encoding: 'utf8', env, cwd: '/' }); return { exit: r.status, out: (r.stdout + r.stderr).trim() } }
  mkdirSync(join(repo, 'tests'))
  for (const [f, t] of [['a.txt', 'old\n'], ['b.txt', 'old\n'], ['c.txt', 'old\n'], ['tests/golden', 'x\n'], ['.gitignore', '.grimoire/\n'], ['proof.sh', '! grep -q broken a.txt b.txt c.txt\n']]) writeFileSync(join(repo, f), t)
  sh(`git -C ${repo} init -q -b main && git -C ${repo} add -A && git -C ${repo} commit -qm base`)
  const base = sh(`git -C ${repo} rev-parse HEAD`).out
  // a runner that runs, and builders that commit: b breaks the proof for good, c touches what judges it
  const agent = async (prompt, o) => {
    const [kind, id] = o.label.split(':')
    if (kind === 'convert') {
      sh(/`(git -C \S+ worktree add [^`]+)`/.exec(prompt)[1])
      const dir = `${repo}/.grimoire/port/t/${id}`
      writeFileSync(join(dir, `${id}.txt`), id === 'b' ? 'broken\n' : 'new\n')
      if (id === 'c') appendFileSync(join(dir, 'tests/golden'), 'y\n')
      return { done: sh(`git -C ${dir} add -A && git -C ${dir} commit -qm ${id}`).exit === 0, summary: id }
    }
    if (kind === 'repair') return { done: false, summary: 'no idea' }
    const steps = []
    for (const [, name, run] of prompt.matchAll(/^\d+\. (\w+):\n```sh\n([\s\S]*?)\n```$/gm)) { const r = sh(run, steps.length % 2 && existsSync('/bin/zsh') ? '/bin/zsh' : 'bash'); steps.push({ name, exit: r.exit, tail: r.out }); if (r.exit) break }
    const [head, frozen, count] = [...prompt.matchAll(/^- \w+: `(.*)`$/gm)].map((m) => sh(m[1]).out)
    return { head, steps, frozenChanged: frozen.split('\n').filter(Boolean), filesChanged: Number(count) }
  }
  const go = (slug, ids) => script(agent, () => {}, () => {}, { goal: 'new words', repo, base, slug, proof: 'sh proof.sh', gone: '! grep -q old a.txt', frozen: ['tests/golden'], maxRepairs: 1, batches: ids.map((id) => ({ id, files: [`${id}.txt`] })) })
  const r = await go('t', ['a', 'b', 'c'])
  eq([r.status, r.batches.map((b) => b.status)], ['partial', ['in', 'failed', 'failed']], `the good batch is in, the broken one and the one that moved its judge are out (${r.reason ?? ''})`)
  eq(['a', 'b', 'c'].map((f) => readFileSync(join(r.worktree, `${f}.txt`), 'utf8').trim()), ['new', 'old', 'old'], 'and the branch holds the good one alone')
  eq([sh(`git -C ${r.worktree} rev-parse HEAD`).out, sh(`git -C ${r.worktree} status --porcelain`).out], [r.head, ''], 'clean, at its last green head')
  eq([sh(`git -C ${repo} rev-parse main`).out, sh(`git -C ${repo} status --porcelain`).out], [base, ''], 'the checkout it started from is untouched')
  sh(`git -C ${repo} worktree remove --force ${repo}/.grimoire/port/t/a; rm -rf ${repo}/.grimoire/port/t; git -C ${repo} worktree prune; git -C ${repo} branch -D port/t port/t-a port/t-b port/t-c`)
  const g = await go('t', ['a'])
  eq([g.status, g.filesChanged, g.proof], ['proved', 1, [{ name: 'proof', exit: 0 }, { name: 'gone', exit: 0 }]], `a clean change is proved (${g.reason ?? ''})`)
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
