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
const run = (r, head, more = [], today = '2027-01-15') => spawnSync(process.execPath, [CLI, '--repo', r.dir, '--base', 'main', '--head', head, ...more], { encoding: 'utf8', env: { ...ENV, GRIMOIRE_REVERT_CHECK_TODAY: today } })
const first = (p) => p.stdout.split('\n')[0]
const UNTIL = ['--until', '2027-03-31']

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

console.log('\n── a second commit of its own on the branch')
{
  const r = repo()
  revertBranch(r, 'revert', () => r.commit({ 'c.txt': 'new\n' }, 'and a fix'))
  ok(first(run(r, 'revert', UNTIL)).startsWith('REVERT no inverse:'), 'refused: a second commit adds a file')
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

console.log('\n── a whitespace change of its own, or a line put back elsewhere')
{
  const r = repo()
  revertBranch(r, 'indent', () => {
    writeFileSync(join(r.dir, 'a.txt'), r.lines('a').replace('a5\n', '  a5\n'))
    r.git('commit', '-q', '-a', '--amend', '--no-edit')
  })
  ok(first(run(r, 'indent', UNTIL)).startsWith('REVERT no inverse:'), 'refused: the line is put back indented')
  revertBranch(r, 'moved', () => {
    writeFileSync(join(r.dir, 'a.txt'), r.lines('a').replace('a5\n', '').replace('a8\n', 'a8\na5\n'))
    r.git('commit', '-q', '-a', '--amend', '--no-edit')
  })
  ok(first(run(r, 'moved', UNTIL)).startsWith('REVERT no inverse:'), 'refused: the line is put back three lines lower')
}

console.log('\n── a binary file the merge changed, put back exactly')
{
  const r = repo()
  r.git('checkout', '-q', '-b', 'bin')
  writeFileSync(join(r.dir, 'logo.bin'), Buffer.from([0, 1, 2, 255, 0, 7]))
  r.git('add', '-A')
  r.git('commit', '-q', '-m', 'binary')
  r.git('checkout', '-q', 'main')
  r.git('merge', '-q', '--no-ff', '-m', 'Merge bin', 'bin')
  const merge = r.git('rev-parse', 'HEAD')
  r.git('checkout', '-q', '-b', 'revert-bin', 'main')
  r.git('revert', '--no-edit', '-m', '1', merge)
  r.git('checkout', '-q', 'main')
  eq(first(run(r, 'revert-bin', UNTIL)), `REVERT ok merge=${merge} until=2027-03-31`, 'accepted')
}

console.log('\n── an octopus merge reverted against its first parent')
{
  const r = repo()
  for (const b of ['o1', 'o2']) {
    r.git('checkout', '-q', '-b', b, 'main')
    r.commit({ [`${b}.txt`]: `${b}\n` }, b)
  }
  r.git('checkout', '-q', 'main')
  r.git('merge', '-q', '--no-ff', '-m', 'Merge o1 and o2', 'o1', 'o2')
  const octo = r.git('rev-parse', 'HEAD')
  eq(r.git('rev-list', '--parents', '-n', '1', octo).split(' ').length, 4, 'the merge has three parents')
  r.git('checkout', '-q', '-b', 'revert-octo', 'main')
  r.git('revert', '--no-edit', '-m', '1', octo)
  r.git('checkout', '-q', 'main')
  eq(first(run(r, 'revert-octo', UNTIL)), `REVERT ok merge=${octo} until=2027-03-31`, 'accepted')
}

console.log('\n── an issue merge inside a project branch, now on the base')
{
  const r = repo()
  r.git('checkout', '-q', '-b', 'project/shop-12', 'main')
  r.git('checkout', '-q', '-b', 'shop-12/shop-31')
  r.commit({ 'c.txt': 'issue 31\n' }, 'issue 31')
  r.git('checkout', '-q', 'project/shop-12')
  r.git('merge', '-q', '--no-ff', '-m', 'Merge issue 31', 'shop-12/shop-31')
  const issue = r.git('rev-parse', 'HEAD')
  r.commit({ 'd.txt': 'on main meanwhile\n' }, 'main moves')
  r.git('checkout', '-q', 'main')
  r.commit({ 'e.txt': 'main\n' }, 'main moves')
  r.git('checkout', '-q', 'project/shop-12')
  r.git('merge', '-q', '--no-ff', '-m', 'Merge main into project/shop-12', 'main')
  const back = r.git('rev-parse', 'HEAD')
  r.git('checkout', '-q', 'main')
  r.git('merge', '-q', '--no-ff', '-m', 'Merge project/shop-12', 'project/shop-12')
  r.git('checkout', '-q', '-b', 'revert-issue', 'main')
  r.git('revert', '--no-edit', '-m', '1', issue)
  r.git('checkout', '-q', '-b', 'revert-back', 'main')
  r.git('revert', '--no-edit', '-m', '1', back)
  r.git('checkout', '-q', 'main')
  eq(first(run(r, 'revert-issue', UNTIL)), `REVERT ok merge=${issue} until=2027-03-31`, 'one issue\'s merge: accepted')
  ok(first(run(r, 'revert-back', UNTIL)).startsWith(`REVERT no merge: ${back.slice(0, 12)} merged main`), 'the merge of main into the project branch: refused, it would undo main\'s own commits')
}

console.log('\n── a revert branch the base was merged into since')
{
  const r = repo()
  revertBranch(r)
  r.commit({ 'f.txt': 'later on main\n' }, 'main moves after the revert branch')
  r.git('checkout', '-q', 'revert')
  r.git('merge', '-q', '--no-ff', '-m', 'Merge main into revert', 'main')
  r.git('checkout', '-q', 'main')
  eq(first(run(r, 'revert', UNTIL)), `REVERT ok merge=${r.merge} until=2027-03-31`, 'judged from the merge of the base on')
}

console.log('\n── a merge the base has since changed on the same lines')
{
  const r = repo()
  r.commit({ 'a.txt': r.lines('a').replace('a5\n', 'a5 changed again\n') }, 'main rewrites the merged line')
  r.git('checkout', '-q', '-b', 'resolved', 'main')
  writeFileSync(join(r.dir, 'a.txt'), r.lines('a'))
  writeFileSync(join(r.dir, 'b.txt'), r.lines('b'))
  r.git('commit', '-q', '-a', '-m', `Revert "Merge feature"\n\nThis reverts commit ${r.merge}.`)
  r.git('checkout', '-q', 'main')
  eq(first(run(r, 'resolved', UNTIL)), `REVERT no inverse: ${r.merge.slice(0, 12)} does not revert cleanly onto ${r.git('rev-parse', 'main').slice(0, 12)}: a revert that resolved conflicts is new code`, 'refused: the revert resolved a conflict')
}

console.log('\n── a commit that names the merge and changes nothing')
{
  const r = repo()
  r.git('checkout', '-q', '-b', 'empty', 'main')
  r.git('commit', '-q', '--allow-empty', '-m', `Revert "Merge feature"\n\nThis reverts commit ${r.merge}.`)
  r.git('checkout', '-q', 'main')
  eq(first(run(r, 'empty', UNTIL)), 'REVERT no inverse: the branch changes nothing', 'refused')
}

console.log('\n── a branch that reverts two commits')
{
  const r = repo()
  const plain = r.commit({ 'c.txt': 'c\n' }, 'plain')
  revertBranch(r, 'two', () => r.git('revert', '--no-edit', plain))
  ok(first(run(r, 'two', UNTIL)).startsWith('REVERT no message: the branch reverts 2 commits'), 'refused: one revert PR undoes one merge')
}

console.log('\n── the exemption')
{
  const r = repo()
  revertBranch(r)
  eq(first(run(r, 'revert', UNTIL, '2027-04-01')), 'REVERT no exemption: it expired on 2027-03-31', 'expired the day after')
  ok(first(run(r, 'revert', UNTIL, '2027-03-31')).startsWith('REVERT ok'), 'still valid on its last day')
  ok(first(run(r, 'revert')).startsWith('REVERT no exemption: none configured'), 'none given')
  eq(first(run(r, 'revert', ['--until', '2027-02-30'])), 'REVERT no exemption: until "2027-02-30" is not a date (YYYY-MM-DD)', 'a date that does not exist')

  const cfg = join(r.dir, 'grimoire.config.json')
  writeFileSync(cfg, JSON.stringify({ repos: [{ name: 'api', gate: { run: 'make e2e', revertExempt: { until: '2027-03-31' } } }, { name: 'web', gate: { run: 'npm test' } }] }))
  ok(first(run(r, 'revert', ['--config', cfg, '--name', 'api'])).startsWith('REVERT ok'), 'read from the repository\'s config entry')
  eq(first(run(r, 'revert', ['--config', cfg, '--name', 'web'])), 'REVERT no exemption: repos[web].gate.revertExempt.until is not set', 'a repository with none')
  ok(first(run(r, 'revert', ['--config', cfg, '--name', 'cli'])).startsWith('REVERT no exemption: ') && /no repos\[\] entry named "cli"/.test(first(run(r, 'revert', ['--config', cfg, '--name', 'cli']))), 'an unknown repository')
}

console.log('\n── a bad command line')
{
  const r = repo()
  eq(run(r, 'main;rm', UNTIL).status, 2, 'a revision with a shell character')
  eq(spawnSync(process.execPath, [CLI, '--repo', r.dir, '--base', 'main'], { encoding: 'utf8' }).status, 2, '--head missing')
  eq(run(r, 'main', ['--config', 'x.json']).status, 2, '--config without --name')
  eq(run(r, 'main', ['--until', '2027-03-31', '--config', 'x.json', '--name', 'api']).status, 2, '--until with --config and --name')
  eq(run(r, 'main', UNTIL, '2027-13-01').status, 2, 'a test date that is not one')
  eq(spawnSync(process.execPath, [CLI, '--repo', r.dir, '--base', 'main', '--head', 'main', '--today', '2027-01-01'], { encoding: 'utf8' }).status, 2, 'no --today on the command line')
}

console.log(`\n${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
