#!/usr/bin/env node
// grimoire · red proof: do a change's tests fail on the code before it? A test that passes with and
// without the change proves nothing about it, and "I watched it fail" is only the author's word.
//
//   node scripts/red-proof.mjs --repo <checkout> --from <rev> --head <rev> --worktree <path under the repo>
//                              --test '<command, from the repo root>' [--setup '<command>'] [--limit <seconds, 240, at most 3600>]
//
// In a detached worktree of its own, removed at the end (one left by a killed proof is taken over by the next):
//   1. the command runs at the head. It must pass, or what follows would prove nothing;
//   2. every file the change touched goes back to how it was at --from, except the test files;
//   3. the command runs again.
// The first line printed is the state, then what it rests on and the last lines of the deciding run:
//   red        it failed with the old source. The printed output says why: a wrong value is proof; a
//              missing name or a file that no longer loads says only that the code is new
//   green      it passed both times: the tests prove nothing about the change, or ran nothing (a
//              `skips:` line is printed when the output speaks of skipped tests)
//   head-red   it fails at the head too, or cannot run there: no proof either way
//   no-tests   the change touches no test file (tests kept inside a source file cannot be set apart)
//   no-source  the change touches only tests: there is no old source to put back
//   timeout    the time limit, for the setup and both runs together
//   not-run    git or the setup failed
// Exit code 0 for every state (this is evidence, never a gate), 2 on a bad command line.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const LIMIT_S = 240 // under the Bash tool's ten minutes, and the reviewer's own time
const LIMIT_MAX_S = 3600
const MARK = 'grimoire-red-proof' // in the worktree's own git folder: this script made it, so it may remove it
const TAIL_LINES = 40
const TAIL_BYTES = 64 << 10
const LISTED = 12

// A test file, as the engine's TEST_PATH_RE names one (orchestrate-loop.js, the weakened-test sheet), or
// what a test reads: the runner's configuration, fixtures, mocks, snapshots. Put back with the source, one
// of those would fail the test for a reason that has nothing to do with the change.
const TEST_PATH = /(^|\/)(tests?|Tests?|__tests__|specs?|testing|e2e)\/|(^|\/)tests?[.][^/]*$|(^|\/)test_[^/]*$|(^|\/)conftest[.]py$|_test[.][^/]*$|[.](test|spec|cy)[.][^/]*$|_spec[.][^/]*$|(Tests?|Spec|[a-z0-9]IT)[.][^/]*$/
const TEST_DOC = /[.](md|mdx|rst|txt|adoc)$|(^|\/)docs\// // docs/specs/ holds designs, not tests
const TEST_SUPPORT = /(^|\/)(testdata|testutils?|__fixtures__|__mocks__|__snapshots__)\/|[.](snap|golden)$|(^|\/)(vitest|jest|playwright|cypress|karma|ava)[.](config|setup|workspace)[.][^/]*$|(^|\/)[.]mocharc[.][^/]*$|(^|\/)pytest[.]ini$/
export const isTestFile = (file) => (TEST_PATH.test(file) && !TEST_DOC.test(file)) || TEST_SUPPORT.test(file)

const SKIPS = /\bskipped:?\s+[1-9]\d*|\b[1-9]\d*\s+(tests?\s+)?(skipped|pending|ignored)\b|# SKIP\b|\bno tests? (ran|found|to run)\b|\bran 0 tests\b|collected 0 items/i
const REVISION = /^[0-9A-Za-z][0-9A-Za-z._/~^@{}-]*$/

const usage = (why) => {
  console.error(`red-proof: ${why}\nusage: red-proof.mjs --repo <checkout> --from <rev> --head <rev> --worktree <path under the repo> --test '<command>' [--setup '<command>'] [--limit <seconds, ${LIMIT_S} by default, at most ${LIMIT_MAX_S}>]`)
  process.exit(2)
}
function parse(argv) {
  const known = new Set(['repo', 'from', 'head', 'worktree', 'test', 'setup', 'limit'])
  const opts = { limit: String(LIMIT_S), setup: '' }
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i].replace(/^--/, '')
    if (!argv[i].startsWith('--') || !known.has(name)) usage(`unknown argument ${argv[i]}`)
    if (argv[i + 1] === undefined) usage(`${argv[i]} needs a value`)
    opts[name] = argv[i + 1]
  }
  for (const name of ['repo', 'from', 'head', 'worktree', 'test']) if (!String(opts[name] || '').trim()) usage(`--${name} is required`)
  const seconds = Number(opts.limit)
  if (!(seconds > 0 && seconds <= LIMIT_MAX_S)) usage(`--limit is a number of seconds, up to ${LIMIT_MAX_S}`)
  const repo = resolve(opts.repo)
  const worktree = resolve(repo, opts.worktree)
  const under = relative(repo, worktree)
  if (!under || under.startsWith('..') || isAbsolute(under)) usage('--worktree must be a path under the repository')
  return { ...opts, repo, worktree, seconds }
}

async function prove({ repo, from, head, worktree, test, setup, seconds }) {
  // Run from a git hook or a rebase, GIT_INDEX_FILE and its like name the CALLER's repository: every git
  // here, and in the commands, would read and write that one. Git itself lists them.
  const env = { ...process.env, CI: process.env.CI || '1' }
  for (const name of spawnSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).stdout?.split('\n') || []) delete env[name]
  // no hook of the repository: it could write anywhere, and is outside the time limit
  const git = (cwd, args, input) => spawnSync('git', ['-C', cwd, '--literal-pathspecs', '-c', 'core.quotePath=false', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8', input, env, maxBuffer: 64 << 20 })
  const said = (r) => String(r.stderr || r.error || r.stdout || '').trim().split('\n')[0] || `git exited ${r.status}`
  const deadline = Date.now() + seconds * 1000

  if (![from, head].every((rev) => REVISION.test(rev))) return { state: 'not-run', why: 'the range is not a pair of revisions' }
  const diff = git(repo, ['diff', '--no-renames', '--name-status', '-z', from, head, '--'])
  if (diff.status !== 0) return { state: 'not-run', why: `git could not read ${from}..${head}: ${said(diff)}` }
  const fields = diff.stdout.split('\0')
  const changed = []
  for (let i = 0; i + 1 < fields.length; i += 2) changed.push({ status: fields[i], file: fields[i + 1] })
  const tests = changed.filter((c) => isTestFile(c.file) && c.status !== 'D').map((c) => c.file)
  const source = changed.filter((c) => !isTestFile(c.file))
  if (!tests.length) return { state: 'no-tests', why: 'the change adds or changes no test file' }
  if (!source.length) return { state: 'no-source', why: 'the change touches only tests', tests }

  let running = null
  const run = (command, cwd) =>
    new Promise((done) => {
      const started = Date.now()
      // a process group of its own, so what the command starts ends with it
      const child = spawn('bash', ['-c', command], { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env })
      running = child
      let output = ''
      let late = false
      const add = (chunk) => { output = (output + chunk).slice(-TAIL_BYTES) }
      child.stdout.setEncoding('utf8').on('data', add)
      child.stderr.setEncoding('utf8').on('data', add)
      const timer = setTimeout(() => { late = true; endGroup(child) }, Math.max(0, deadline - Date.now()))
      const finish = (code) => { clearTimeout(timer); endGroup(child); running = null; done({ code, late, output, seconds: ((Date.now() - started) / 1000).toFixed(1) }) }
      child.on('error', () => finish(null))
      child.on('exit', () => setTimeout(() => { child.stdout.destroy(); child.stderr.destroy() }, 500)) // a child left behind may hold the pipes open
      child.on('close', finish)
    })
  const removeWorktree = () => {
    if (git(repo, ['worktree', 'remove', '--force', worktree]).status === 0) return
    rmSync(worktree, { recursive: true, force: true })
    git(repo, ['worktree', 'prune'])
  }
  if (existsSync(worktree)) {
    // Only what a killed proof left under this name is taken over, and its mark says so. Anything else (a
    // folder of the repository, a lane, a clone, a worktree someone reads in) may hold work.
    const [top, gitDir] = git(worktree, ['rev-parse', '--show-toplevel', '--absolute-git-dir']).stdout.split('\n')
    if (!gitDir || realpathSync(top) !== realpathSync(worktree) || !existsSync(join(gitDir, MARK))) return { state: 'not-run', why: 'the worktree path holds something else: nothing was touched' }
    removeWorktree()
  }
  let made = false
  const stopped = () => { if (running) endGroup(running); if (made) removeWorktree(); process.exit(143) }
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, stopped)
  const basis = { tests, source: source.map((c) => c.file) }
  try {
    // --force: a folder deleted by hand may still be registered under this path
    const added = git(repo, ['worktree', 'add', '--force', '--detach', '--quiet', worktree, head])
    if (added.status !== 0) return { ...basis, state: 'not-run', why: `no worktree: ${said(added)}` }
    made = true
    const gitDir = git(worktree, ['rev-parse', '--absolute-git-dir'])
    if (gitDir.status !== 0) return { ...basis, state: 'not-run', why: `no worktree: ${said(gitDir)}` }
    writeFileSync(join(gitDir.stdout.trim(), MARK), '')
    if (setup.trim()) {
      const ready = await run(setup, process.cwd())
      if (ready.late) return { ...basis, state: 'timeout', why: `the setup passed the ${seconds} s limit`, output: ready.output }
      if (ready.code !== 0) return { ...basis, state: 'not-run', why: `the setup exited ${ready.code}`, output: ready.output }
    }
    const atHead = await run(test, worktree)
    if (atHead.late) return { ...basis, state: 'timeout', why: `the run at the head passed the ${seconds} s limit`, output: atHead.output }
    if (atHead.code !== 0) return { ...basis, state: 'head-red', why: `the command exits ${atHead.code} at the head`, output: atHead.output }

    for (const { status, file } of source) if (status === 'A') rmSync(join(worktree, file), { recursive: true, force: true }) // recursive: a submodule is a folder
    const back = source.filter((c) => c.status !== 'A').map((c) => c.file)
    if (back.length) {
      const restored = git(worktree, ['checkout', from, '--pathspec-from-file=-', '--pathspec-file-nul'], back.join('\0'))
      if (restored.status !== 0) return { ...basis, state: 'not-run', why: `the old source could not be put back: ${said(restored)}` }
    }
    const atOld = await run(test, worktree)
    if (atOld.late) return { ...basis, state: 'timeout', why: `the run with the old source passed the ${seconds} s limit`, output: atOld.output }
    const times = `exit 0 at the head in ${atHead.seconds} s, exit ${atOld.code} with the old source in ${atOld.seconds} s`
    return { ...basis, state: atOld.code === 0 ? 'green' : 'red', why: times, output: atOld.output, skips: atOld.code === 0 && SKIPS.test(atOld.output) } // a red proves something ran
  } catch (error) {
    return { ...basis, state: 'not-run', why: String(error.message || error).split('\n')[0] }
  } finally {
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.off(signal, stopped)
    if (made) removeWorktree()
  }
}
function endGroup(child) {
  try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
}

const plain = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
const listed = (files) => files.slice(0, LISTED).map(plain).join(', ') + (files.length > LISTED ? ` and ${files.length - LISTED} more` : '')
function report(p) {
  console.log(`RED-PROOF ${p.state}: ${plain(p.why)}`)
  if (p.tests) console.log(`changed tests: ${listed(p.tests)}`)
  if (p.source && (p.state === 'red' || p.state === 'green')) console.log(`source put back: ${listed(p.source)}`)
  if (p.skips) console.log('skips: the output speaks of skipped tests, or of none run: check that the changed tests ran')
  if (p.output) console.log(`--- the last lines of that run\n${p.output.split('\n').map((l) => plain(l).slice(0, 300)).filter((l) => l.trim()).slice(-TAIL_LINES).join('\n')}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) report(await prove(parse(process.argv.slice(2))))
