// grimoire · tests for scripts/red-proof.mjs: do a change's tests fail on the code before it?
// Each case is a real git repository and a real run of the command, in a worktree of its own.
//   Run:  node scripts/red-proof.test.mjs
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { isTestFile } from './red-proof.mjs'

let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)

const CLI = new URL('./red-proof.mjs', import.meta.url).pathname
const T = mkdtempSync(join(tmpdir(), 'grim-red-'))
process.on('exit', () => rmSync(T, { recursive: true, force: true }))
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' }
let n = 0
function repo() {
  const dir = join(T, `r${++n}`)
  mkdirSync(dir)
  const git = (...a) => { const r = spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', env: ENV }); if (r.status) throw new Error(r.stderr); return r.stdout.trim() }
  git('init', '-q', '-b', 'main')
  const put = (files) => { for (const [f, s] of Object.entries(files)) { const p = join(dir, f); if (s === null) rmSync(p); else { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s) } } }
  const commit = (files) => { put(files); git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', 'c'); return git('rev-parse', 'HEAD') }
  return { dir, git, commit }
}
const args = (r, from, head, test, more = []) => [CLI, '--repo', r.dir, '--from', from, '--head', head, '--worktree', '.worktrees/review-x-red', '--test', test, ...more]
const proof = (r, from, head, test, more) => spawnSync(process.execPath, args(r, from, head, test, more), { encoding: 'utf8', env: ENV, cwd: r.dir })
const state = (p) => (/^RED-PROOF ([a-z-]+)/m.exec(p.stdout) || [])[1]
const clean = (r) => !existsSync(join(r.dir, '.worktrees/review-x-red')) && r.git('worktree', 'list').split('\n').length === 1 && !r.git('status', '--porcelain')

const SUM = 'export const sum = (a) => a.reduce((x, y) => x + y)\n'
const FIXED = 'export const sum = (a) => a.reduce((x, y) => x + y, 0)\n'
const test = (body) => `import { sum } from '../src/sum.mjs'\nimport assert from 'node:assert/strict'\n${body}\n`
const RUN = 'node tests/sum.test.mjs'

console.log('\n── what counts as a test file')
{
  for (const f of ['tests/a.js', 'src/a.test.ts', 'src/calc_test.go', 'test_old.py', 'cypress/e2e/login.cy.ts', 'src/test/java/FlowTest.java', 'app/tests.py', 'conftest.py', 'tests/fixtures/shot.png', 'src/__tests__/a.tsx', 'vitest.config.ts', 'jest.setup.js', 'playwright.config.ts', 'pkg/testdata/a.golden', 'src/__fixtures__/a.json', 'src/__mocks__/db.ts', 'src/__snapshots__/a.ts.snap', 'internal/testutil/db.go'])
    ok(isTestFile(f), `${f}: a test file, or what runs the tests`)
  for (const f of ['src/app.js', 'src/latest.ts', 'docs/specs/plan.md', 'tests/README.md', 'src/contest.py', 'vite.config.ts', 'package.json', 'src/features/fixtures/seed.ts', 'docs/specs/plan.delta.json', 'docs/specs/plan.design/Main.dc.html'])
    ok(!isTestFile(f), `${f}: not one`)
}

console.log('\n── red: the new test fails without the change')
{
  const r = repo()
  const a = r.commit({ 'src/sum.mjs': SUM, 'tests/sum.test.mjs': test('assert.equal(sum([1, 2]), 3)') })
  const b = r.commit({ 'src/sum.mjs': FIXED, 'tests/sum.test.mjs': test('assert.equal(sum([]), 0)') })
  const p = proof(r, a, b, RUN)
  eq([p.status, state(p)], [0, 'red'], 'the state is red, and the command exits 0')
  ok(/Reduce of empty array/.test(p.stdout), "the old source's failure is printed, so a reader can judge why it failed")
  ok(/tests\/sum\.test\.mjs/.test(p.stdout) && /src\/sum\.mjs/.test(p.stdout), 'it names the changed tests and the source put back')
  ok(clean(r), 'its worktree is gone and the checkout is untouched')
  eq(state(proof(r, `${b}^`, b, RUN)), 'red', 'a range written <sha>^ works')
}

console.log('\n── green: the new test passes on the old source, so it proves nothing about the change')
{
  const r = repo()
  const a = r.commit({ 'src/sum.mjs': SUM, 'tests/sum.test.mjs': test('') })
  const b = r.commit({ 'src/sum.mjs': FIXED, 'tests/sum.test.mjs': test('assert.equal(typeof sum, "function")') })
  const p = proof(r, a, b, RUN)
  eq([p.status, state(p)], [0, 'green'], 'the state is green')
  ok(clean(r), 'its worktree is gone')
}

console.log('\n── green, but nothing ran: every test skipped itself')
{
  const r = repo()
  const a = r.commit({ 'src/sum.mjs': SUM, 'tests/sum.test.mjs': '\n' })
  const b = r.commit({ 'src/sum.mjs': FIXED, 'tests/sum.test.mjs': "import test from 'node:test'\ntest('needs a database', { skip: true }, () => {})\n" })
  const p = proof(r, a, b, RUN)
  eq(state(p), 'green', 'both runs exit 0')
  ok(/^skips: /m.test(p.stdout), 'and the skips line says the tests may not have run')
  const none = repo()
  const c = none.commit({ 'src/sum.mjs': SUM, 'tests/sum.test.mjs': test('') })
  const d = none.commit({ 'src/sum.mjs': FIXED, 'tests/sum.test.mjs': "import test from 'node:test'\ntest('runs', () => {})\n" })
  ok(!/^skips: /m.test(proof(none, c, d, RUN).stdout), 'a runner that counts "skipped 0" prints no such line')
}

console.log('\n── a file the change added, deleted or renamed')
{
  const r = repo()
  const a = r.commit({ 'src/sum.mjs': SUM, 'src/gone.mjs': 'export const gone = 1\n', 'tests/sum.test.mjs': '\n' })
  const b = r.commit({ 'src/gone.mjs': null, 'src/sum.mjs': null, 'src/new dir/sum é.mjs': SUM, 'tests/sum.test.mjs': `import { existsSync } from 'node:fs'\nconst has = (f) => existsSync(new URL(f, import.meta.url))\nconsole.log('STATE', has('../src/gone.mjs'), has('../src/sum.mjs'), has('../src/new dir/sum é.mjs'))\nprocess.exit(has('../src/gone.mjs') ? 1 : 0)\n` })
  const p = proof(r, a, b, RUN)
  eq(state(p), 'red', 'red')
  ok(/STATE true true false/.test(p.stdout), 'deleted and renamed files are back, the added one (a space and an accent in its name) is gone')
}

console.log('\n── nothing to prove')
{
  const r = repo()
  const a = r.commit({ 'src/sum.mjs': SUM, 'tests/sum.test.mjs': test('') })
  const onlyTests = r.commit({ 'tests/sum.test.mjs': test('assert.equal(sum([1]), 1)') })
  const onlySource = r.commit({ 'src/sum.mjs': FIXED })
  const marker = join(T, 'ran')
  eq(state(proof(r, a, onlyTests, `touch ${marker}`)), 'no-source', 'the change holds only tests (characterization): no old source to put back')
  eq(state(proof(r, onlyTests, onlySource, `touch ${marker}`)), 'no-tests', 'the change holds no test file of its own (tests kept inside the source file too)')
  ok(!existsSync(marker), 'the command never ran')
}

console.log('\n── not red on the old source alone: the command must pass at the head first')
{
  const r = repo()
  const a = r.commit({ 'src/sum.mjs': SUM, 'tests/sum.test.mjs': test('') })
  const b = r.commit({ 'src/sum.mjs': FIXED, 'tests/sum.test.mjs': test('assert.equal(sum([]), 1)') })
  const p = proof(r, a, b, RUN)
  eq(state(p), 'head-red', 'a test that fails at the head: no proof either way')
  ok(!/put back/.test(p.stdout), 'and it does not say the old source was put back')
  eq(state(proof(r, a, b, 'no-such-command-at-all')), 'head-red', 'nor does a command that cannot run')
}

console.log('\n── a command that hangs, and what it started')
{
  const r = repo()
  const a = r.commit({ 'src/sum.mjs': SUM, 'tests/sum.test.mjs': '\n' })
  const b = r.commit({ 'src/sum.mjs': FIXED, 'tests/sum.test.mjs': '// x\n' })
  const pidFile = join(T, 'pid')
  const t0 = Date.now()
  const p = proof(r, a, b, `sleep 60 & echo $! > ${pidFile}; wait`, ['--limit', '2'])
  eq([p.status, state(p)], [0, 'timeout'], 'the state is timeout')
  ok(Date.now() - t0 < 20000, 'well before the command would have ended')
  const alive = spawnSync('kill', ['-0', readFileSync(pidFile, 'utf8').trim()]).status === 0
  ok(!alive, 'the process the command started is gone')
  ok(clean(r), 'and so is the worktree')
}

console.log('\n── the worktree: set up, reused, and removed when the proof is stopped')
{
  const r = repo()
  const a = r.commit({ '.gitignore': '.worktrees\n', 'src/sum.mjs': SUM, 'tests/sum.test.mjs': '\n' })
  const b = r.commit({ 'src/sum.mjs': FIXED, 'tests/sum.test.mjs': test('assert.equal(sum([]), 0)') })
  const setup = (cmd) => ['--setup', cmd]
  const wt = join(r.dir, '.worktrees/review-x-red')
  const p = proof(r, a, b, `test -f dep && ${RUN}`, setup(`touch ${wt}/dep`))
  eq(state(p), 'red', 'the setup ran before the command')
  eq(state(proof(r, a, b, RUN, setup('exit 3'))), 'not-run', 'a setup that fails: not run, never a red')
  const stop = async (signal) => {
    const child = spawn(process.execPath, args(r, a, b, 'touch started; sleep 5'), { env: ENV, cwd: r.dir })
    for (let i = 0; i < 100 && !existsSync(join(wt, 'started')); i++) await new Promise((res) => setTimeout(res, 100))
    child.kill(signal)
    await new Promise((res) => child.on('close', res))
  }
  await stop('SIGTERM')
  ok(clean(r), 'a proof stopped half-way (the Bash tool gave up) removes its worktree')
  await stop('SIGKILL')
  ok(existsSync(wt), 'one killed outright cannot')
  eq(state(proof(r, a, b, RUN)), 'red', 'and the next proof takes its worktree over')
  ok(clean(r), 'and removes it')
  r.git('worktree', 'add', '-q', '--detach', wt, a)
  rmSync(wt, { recursive: true })
  eq(state(proof(r, a, b, RUN)), 'red', 'a folder deleted by hand, still registered with git: no obstacle')
}

console.log("\n── the caller's own checkout and environment")
{
  const r = repo()
  const a = r.commit({ 'src/sum.mjs': SUM, 'tests/sum.test.mjs': '\n' })
  const b = r.commit({ 'src/sum.mjs': FIXED, 'tests/sum.test.mjs': test('assert.equal(sum([]), 0)') })
  writeFileSync(join(r.dir, 'staged.txt'), 'work in progress')
  r.git('add', 'staged.txt')
  const git = join(r.dir, '.git')
  for (const env of [{ GIT_INDEX_FILE: join(git, 'index') }, { GIT_DIR: git, GIT_WORK_TREE: r.dir }]) {
    const p = spawnSync(process.execPath, args(r, a, b, `${RUN} && test -z "$GIT_DIR$GIT_INDEX_FILE"`), { encoding: 'utf8', env: { ...ENV, ...env }, cwd: r.dir })
    eq([state(p), r.git('status', '--porcelain')], ['red', 'A  staged.txt'], `run from a git hook (${Object.keys(env).join(', ')} set): the caller's index is untouched`)
  }
  const hooks = join(T, 'hooks')
  mkdirSync(hooks)
  writeFileSync(join(hooks, 'post-checkout'), `#!/bin/sh\ntouch '${join(T, 'hook-ran')}'\nexit 1\n`, { mode: 0o755 })
  r.git('config', 'core.hooksPath', hooks)
  eq([state(proof(r, a, b, RUN)), existsSync(join(T, 'hook-ran'))], ['red', false], "the repository's own git hooks do not run")
}

console.log('\n── a submodule the change added')
{
  const r = repo()
  const a = r.commit({ 'src/sum.mjs': SUM, 'tests/sum.test.mjs': '\n' })
  r.git('update-index', '--add', '--cacheinfo', `160000,${a},vendor/lib`)
  mkdirSync(join(r.dir, 'vendor/lib'), { recursive: true })
  r.commit({ 'src/sum.mjs': FIXED, 'tests/sum.test.mjs': test('assert.equal(sum([]), 0)') })
  r.git('update-index', '--add', '--cacheinfo', `160000,${a},vendor/lib`)
  r.git('commit', '-q', '--allow-empty', '-m', 'sub')
  const p = proof(r, a, r.git('rev-parse', 'HEAD'), RUN)
  eq([p.status, state(p)], [0, 'red'], 'its empty folder is taken out, and the proof goes on')
}

console.log('\n── refused')
{
  const r = repo()
  const a = r.commit({ 'src/sum.mjs': SUM, 'tests/sum.test.mjs': '\n' })
  const b = r.commit({ 'src/sum.mjs': FIXED, 'tests/sum.test.mjs': '// x\n' })
  eq(state(proof(r, 'f'.repeat(40), b, RUN)), 'not-run', 'a range git cannot resolve: not run')
  eq(state(proof(r, '--output=x', b, RUN)), 'not-run', 'a revision git would read as an option: not run')
  const at = (dir) => spawnSync(process.execPath, args(r, a, b, RUN).map((x) => (x === '.worktrees/review-x-red' ? dir : x)), { encoding: 'utf8', env: ENV })
  eq([state(at('src')), existsSync(join(r.dir, 'src/sum.mjs'))], ['not-run', true], "a worktree path that is one of the repository's own folders: nothing is removed")
  r.git('worktree', 'add', '-q', '-b', 'lane', 'lane', a)
  eq([state(at('lane')), existsSync(join(r.dir, 'lane/src/sum.mjs'))], ['not-run', true], "an implementer's lane, on its branch: left alone")
  r.git('worktree', 'add', '-q', '--detach', 'reading', a)
  writeFileSync(join(r.dir, 'reading/notes.txt'), 'mine')
  eq([state(at('reading')), existsSync(join(r.dir, 'reading/notes.txt'))], ['not-run', true], "someone's detached worktree: left alone")
  spawnSync('git', ['clone', '-q', r.dir, join(r.dir, 'other')], { env: ENV })
  spawnSync('git', ['-C', join(r.dir, 'other'), 'checkout', '-q', '--detach'], { env: ENV })
  eq([state(at('other')), existsSync(join(r.dir, 'other/src/sum.mjs'))], ['not-run', true], 'another repository, detached too (a clone, a submodule): left alone')
  for (const limit of ['0', 'x', '99999999999']) eq(proof(r, a, b, RUN, ['--limit', limit]).status, 2, `--limit ${limit}: refused`)
  const bad = spawnSync(process.execPath, [CLI, '--repo', r.dir], { encoding: 'utf8' })
  eq(bad.status, 2, 'a missing argument: exit 2, with the usage')
  eq(at('../../outside').status, 2, 'a worktree outside the repository: refused, nothing is removed there')
}

console.log(`\n${FAIL ? '✗' : '✓'} ${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
