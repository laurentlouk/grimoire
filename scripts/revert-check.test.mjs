// grimoire · tests for scripts/revert-check.mjs: may a pull request into the base skip the full gate?
// Each case is a real git repository: a base with a merged branch, then a revert branch on top.
//   Run:  node scripts/revert-check.test.mjs
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)

const CLI = new URL('./revert-check.mjs', import.meta.url).pathname
const T = mkdtempSync(join(tmpdir(), 'grim-revert-'))
process.on('exit', () => rmSync(T, { recursive: true, force: true }))
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' }
let n = 0
// main: a.txt and b.txt; branch `feature` changes both and merges with a merge commit; main moves on.
function repo() {
  const dir = join(T, `r${++n}`)
  mkdirSync(dir)
  const git = (...a) => { const r = spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', env: ENV }); if (r.status) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout.trim() }
  const put = (files) => { for (const [f, s] of Object.entries(files)) { const p = join(dir, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s) } }
  const commit = (files, m = 'c') => { put(files); git('add', '-A'); git('commit', '-q', '-m', m); return git('rev-parse', 'HEAD') }
  git('init', '-q', '-b', 'main')
  const lines = (k) => Array.from({ length: 12 }, (_, i) => `${k}${i}`).join('\n') + '\n'
  commit({ 'a.txt': lines('a'), 'b.txt': lines('b') }, 'base')
  git('checkout', '-q', '-b', 'feature')
  commit({ 'a.txt': lines('a').replace('a5\n', 'a5 changed\n') }, 'feature a')
  commit({ 'b.txt': lines('b').replace('b9\n', 'b9 changed\n') }, 'feature b')
  git('checkout', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'Merge feature', 'feature')
  const merge = git('rev-parse', 'HEAD')
  return { dir, git, commit, merge, lines }
}
// a revert branch off main: `git revert -m 1 <merge>`, then whatever `more` adds
function revertBranch(r, name = 'revert', more = null) {
  r.git('checkout', '-q', '-b', name, 'main')
  r.git('revert', '--no-edit', '-m', '1', r.merge)
  if (more) more()
  r.git('checkout', '-q', 'main')
}
const run = (r, head, more = []) => spawnSync(process.execPath, [CLI, '--repo', r.dir, '--base', 'main', '--head', head, ...more], { encoding: 'utf8', env: ENV })
const first = (p) => p.stdout.split('\n')[0]
const UNTIL = ['--until', '2027-03-31', '--today', '2027-01-15']

console.log('\n── an exact revert of one merge, inside the exemption')
{
  const r = repo()
  revertBranch(r)
  const p = run(r, 'revert', UNTIL)
  eq(first(p), `REVERT ok merge=${r.merge} until=2027-03-31`, 'the verdict names the merge and the last day')
  eq(p.status, 0, 'exit 0')
  ok(/CI still runs/.test(p.stdout), 'it says CI still runs')
}

console.log('\n── the base moved next to the reverted lines: still the exact inverse')
{
  const r = repo()
  r.commit({ 'a.txt': r.lines('a').replace('a5\n', 'a5 changed\n').replace('a7\n', 'a7 later\n') }, 'a later change two lines from a5')
  revertBranch(r)
  const p = run(r, 'revert', UNTIL)
  eq(first(p), `REVERT ok merge=${r.merge} until=2027-03-31`, 'context lines are not compared')
}

console.log('\n── the revert also changes a line of its own')
{
  const r = repo()
  revertBranch(r, 'revert', () => {
    writeFileSync(join(r.dir, 'a.txt'), r.lines('a').replace('a2\n', 'a2 extra\n'))
    r.git('commit', '-q', '-a', '--amend', '--no-edit')
  })
  const p = run(r, 'revert', UNTIL)
  ok(first(p).startsWith('REVERT no inverse:'), `refused: ${first(p)}`)
  eq(p.status, 1, 'exit 1')
}

console.log('\n── only part of the merge undone')
{
  const r = repo()
  r.git('checkout', '-q', '-b', 'partial', 'main')
  writeFileSync(join(r.dir, 'a.txt'), r.lines('a'))
  r.git('commit', '-q', '-a', '-m', `Revert "Merge feature"\n\nThis reverts commit ${r.merge}.`)
  r.git('checkout', '-q', 'main')
  ok(first(run(r, 'partial', UNTIL)).startsWith('REVERT no inverse:'), 'refused: b.txt keeps the merge')
}

console.log('\n── a second commit on the branch')
{
  const r = repo()
  revertBranch(r, 'revert', () => r.commit({ 'c.txt': 'new\n' }, 'and a fix'))
  eq(first(run(r, 'revert', UNTIL)), 'REVERT no commits: the branch holds 2 commits on top of main; a revert holds one', 'refused: two commits')
}

console.log('\n── a revert of a plain commit, not of a merge')
{
  const r = repo()
  const plain = r.commit({ 'c.txt': 'c\n' }, 'plain')
  r.git('checkout', '-q', '-b', 'revert', 'main')
  r.git('revert', '--no-edit', plain)
  r.git('checkout', '-q', 'main')
  eq(first(run(r, 'revert', UNTIL)), `REVERT no merge: ${plain.slice(0, 12)} is not a merge commit`, 'refused: not a merge')
}

console.log('\n── a commit that names no reverted commit')
{
  const r = repo()
  r.git('checkout', '-q', '-b', 'undo', 'main')
  r.git('revert', '--no-edit', '-m', '1', r.merge)
  r.git('commit', '-q', '--amend', '-m', 'undo the feature')
  r.git('checkout', '-q', 'main')
  ok(first(run(r, 'undo', UNTIL)).startsWith('REVERT no message:'), 'refused: no "This reverts commit"')
}

console.log('\n── a merge the base does not hold')
{
  const r = repo()
  r.git('checkout', '-q', '-b', 'side', 'main~1')
  r.git('checkout', '-q', '-b', 'side-topic')
  r.commit({ 'd.txt': 'd\n' }, 'topic')
  r.git('checkout', '-q', 'side')
  r.git('merge', '-q', '--no-ff', '-m', 'Merge topic', 'side-topic')
  const sideMerge = r.git('rev-parse', 'HEAD')
  r.git('checkout', '-q', '-b', 'revert-side', 'main')
  writeFileSync(join(r.dir, 'x.txt'), 'x\n')
  r.git('add', '-A')
  r.git('commit', '-q', '-m', `Revert "Merge topic"\n\nThis reverts commit ${sideMerge}.`)
  r.git('checkout', '-q', 'main')
  eq(first(run(r, 'revert-side', UNTIL)), `REVERT no merge: ${sideMerge.slice(0, 12)} is not on main`, 'refused: off the base')
}

console.log('\n── the exemption')
{
  const r = repo()
  revertBranch(r)
  eq(first(run(r, 'revert', ['--until', '2027-03-31', '--today', '2027-04-01'])), 'REVERT no exemption: it expired on 2027-03-31', 'expired the day after')
  ok(first(run(r, 'revert', ['--until', '2027-03-31', '--today', '2027-03-31'])).startsWith('REVERT ok'), 'still valid on its last day')
  ok(first(run(r, 'revert', ['--today', '2027-01-15'])).startsWith('REVERT no exemption: none configured'), 'none given')
  eq(first(run(r, 'revert', ['--until', '2027-02-30', '--today', '2027-01-15'])), 'REVERT no exemption: until "2027-02-30" is not a date (YYYY-MM-DD)', 'a date that does not exist')

  const cfg = join(r.dir, 'grimoire.config.json')
  writeFileSync(cfg, JSON.stringify({ repos: [{ name: 'api', gate: { run: 'make e2e', revertExempt: { until: '2027-03-31' } } }, { name: 'web', gate: { run: 'npm test' } }] }))
  ok(first(run(r, 'revert', ['--config', cfg, '--name', 'api', '--today', '2027-01-15'])).startsWith('REVERT ok'), 'read from the repository\'s config entry')
  eq(first(run(r, 'revert', ['--config', cfg, '--name', 'web', '--today', '2027-01-15'])), 'REVERT no exemption: repos[web].gate.revertExempt.until is not set', 'a repository with none')
  ok(first(run(r, 'revert', ['--config', cfg, '--name', 'cli', '--today', '2027-01-15'])).startsWith('REVERT no exemption: ') && /no repos\[\] entry named "cli"/.test(first(run(r, 'revert', ['--config', cfg, '--name', 'cli', '--today', '2027-01-15']))), 'an unknown repository')
}

console.log('\n── a bad command line')
{
  const r = repo()
  eq(run(r, 'main;rm', UNTIL).status, 2, 'a revision with a shell character')
  eq(spawnSync(process.execPath, [CLI, '--repo', r.dir, '--base', 'main'], { encoding: 'utf8' }).status, 2, '--head missing')
  eq(run(r, 'main', ['--config', 'x.json']).status, 2, '--config without --name')
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
