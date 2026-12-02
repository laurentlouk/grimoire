// grimoire · tests for .githooks/pre-push: CI's fast checks on the pushed commit, no key, no model.
//   Run:  node scripts/pre-push.test.mjs
// A throwaway repo built from this checkout's files (tracked and new, not ignored), so the hook and
// the checks under test are the ones in the working tree; real commits, and a real `git push` to a
// bare remote through `core.hooksPath`. Nothing here touches this repository.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, copyFileSync, rmSync, existsSync, symlinkSync, chmodSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
let PASS = 0, FAIL = 0
const ok = (c, m) => { if (c) { PASS++; console.log(`   ✓ ${m}`) } else { FAIL++; console.log(`   ✗ FAIL: ${m}`) } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)})`}`)
const section = (s) => console.log(`\n── ${s}`)

const T = mkdtempSync(path.join(tmpdir(), 'grim-pp-'))
process.on('exit', () => rmSync(T, { recursive: true, force: true }))
const W = path.join(T, 'work')
// A stand-in Claude for the mods' checks, so these tests run where no Claude is (CI): it writes
// each call down, and fails the type check or the tests when told to. FAKE_OLD plays a Claude
// from before `plugin test`. P-9 runs the real one, when this machine has it.
const FAKE = path.join(T, 'fake-claude'), FAKE_LOG = path.join(T, 'fake-claude.log')
writeFileSync(FAKE, `#!/bin/sh
printf '%s\\n' "$*" >> '${FAKE_LOG}'
if [ "$1 $2 $3" = "plugin test --help" ]; then
  if [ -n "\${FAKE_OLD:-}" ]; then echo 'Usage: claude plugin|plugins [options] [command]'; else echo 'Usage: claude plugin test [dir]'; fi
  exit 0
fi
case "$1 $2" in
  "plugin validate")
    [ -n "\${FAKE_TYPE_ERROR:-}" ] || { echo 'Validation passed'; exit 0; }
    printf 'Validating hooks: %shooks/view.ts\\n\\n⚠ Found 1 warning:\\n\\n' "$4"
    echo "  ❯ line 3, column 7: error TS2322: Type 'string' is not assignable to type 'number'."
    printf '\\nProvides:\\n\\n  ❯ modules: hooks/register.tsx\\n\\n⚠ Found 1 plugin directory warning:\\n\\n  ❯ .claude-plugin/plugin.json icon: No icon\\n\\n'
    echo '✘ Validation failed (--strict treats warnings as errors)'; exit 1 ;;
  "plugin test")
    [ -n "\${FAKE_TEST_FAIL:-}" ] || { printf '(pass) a\\n 1 pass\\n 0 fail\\n'; exit 0; }
    printf '(pass) a\\n(fail) the pane opens once\\nerror: expect(received).toEqual(expected)\\n 1 pass\\n 1 fail\\n'; exit 1 ;;
esac
exit 2
`)
chmodSync(FAKE, 0o755)
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', TMPDIR: T, GRIMOIRE_CLAUDE: FAKE }
const calls = () => (existsSync(FAKE_LOG) ? readFileSync(FAKE_LOG, 'utf8').split('\n').filter(Boolean) : [])
const clearCalls = () => rmSync(FAKE_LOG, { force: true })
const sh = (cmd, extra = {}, cwd = W) => spawnSync('sh', ['-c', cmd], { cwd, encoding: 'utf8', env: { ...ENV, ...extra } })
const git = (a, cwd = W) => { const r = sh(`git ${a}`, {}, cwd); if (r.status !== 0) throw new Error(`git ${a}: ${r.stderr}`); return r.stdout.trim() }
const commit = (m) => { git('add -A'); git(`commit -q -m ${JSON.stringify(m)}`); return git('rev-parse HEAD') }
const Z = '0'.repeat(40)
const hook = (lines, extra = {}) => spawnSync('sh', ['.githooks/pre-push', 'origin', 'url'], { cwd: W, input: lines.join('\n') + '\n', encoding: 'utf8', env: { ...ENV, ...extra } })
const ref = (sha, name = 'feat') => `refs/heads/${name} ${sha} refs/heads/${name} ${Z}`
const edit = (f, fn) => writeFileSync(path.join(W, f), fn(readFileSync(path.join(W, f), 'utf8')))
const leftovers = () => git('worktree list --porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length - 1

// the repo under test: this checkout's files, as they are now
const files = spawnSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: REPO, encoding: 'utf8' }).stdout.split('\0').filter(Boolean)
for (const f of files) {
  const from = path.join(REPO, f)
  if (!existsSync(from) || statSync(from).isDirectory()) continue
  mkdirSync(path.dirname(path.join(W, f)), { recursive: true })
  copyFileSync(from, path.join(W, f))
}
chmodSync(path.join(W, '.githooks', 'pre-push'), 0o755)
git('init -q -b main')
const GOOD = commit('good')

section('P-1 · a clean commit passes, quickly and quietly')
{
  const t0 = Date.now()
  const r = hook([ref(GOOD)])
  eq(r.status, 0, 'exit 0')
  eq(r.stderr.trim(), '', 'nothing to say')
  ok(Date.now() - t0 < 20000, `fast (${Date.now() - t0} ms)`)
  eq(leftovers(), 0, 'no temporary worktree left behind')
}

section('P-2 · a skill whose evals were edited without regenerating evals/ is blocked')
git('checkout -q -b stale')
edit('skills/tdd/evals/evals.json', (s) => s.replace(/"query": "/, '"query": "Please, '))
const STALE = commit('tdd cases edited, evals/ not rebuilt')
{
  const r = hook([ref(STALE, 'stale')])
  eq(r.status, 1, 'exit 1')
  ok(r.stderr.includes('refs/heads/stale: scripts/build-evals.mjs --check failed'), 'names the ref and the check')
  ok(r.stderr.includes('`git push --no-verify` skips this check'), 'names the way out')
  eq(leftovers(), 0, 'no temporary worktree left behind')
}

section('P-3 · drift is blocked too: a version bump without the harness manifest')
git('checkout -q main'); git('checkout -q -b drift')
edit('.claude-plugin/plugin.json', (s) => s.replace(/"version": "[^"]+"/, '"version": "9.9.9"'))
const DRIFT = commit('version bumped alone')
{
  const r = hook([ref(DRIFT, 'drift')])
  ok(r.status === 1 && r.stderr.includes('refs/heads/drift: scripts/check-drift.mjs failed') && r.stderr.includes('manifest'), 'the drift check fails, and says why')
}

section('P-4 · what is checked is the pushed commit, not the working tree')
git('checkout -q main')
edit('skills/tdd/evals/evals.json', (s) => s.replace(/"query": "/, '"query": "Uncommitted, '))
{
  eq(hook([ref(GOOD)]).status, 0, 'a broken, uncommitted working tree does not block a clean commit')
  git('checkout -q -- skills/tdd/evals/evals.json')
  eq(hook([ref(STALE, 'stale')]).status, 1, 'and a clean working tree does not save a broken commit')
}

section('P-5 · deletions, repeats, several refs')
{
  eq(hook([`(delete) ${Z} refs/heads/gone ${GOOD}`]).status, 0, 'a branch deletion is not checked')
  const both = hook([ref(STALE, 'stale'), ref(DRIFT, 'drift')])
  ok(both.status === 1 && both.stderr.includes('refs/heads/stale') && !both.stderr.includes('refs/heads/drift'), 'once one ref fails, the next is not checked (the push is blocked anyway)')
  const same = hook([ref(GOOD, 'a'), ref(GOOD, 'b')])
  eq(same.status, 0, 'the same commit under two refs passes, checked once')
}

section('P-6 · never wedges a push on its own problems')
{
  const NOBIN = path.join(T, 'nobin'); mkdirSync(NOBIN)
  symlinkSync(spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim(), path.join(NOBIN, 'git'))
  const noNode = spawnSync('/bin/sh', ['.githooks/pre-push'], { cwd: W, input: ref(STALE, 'stale') + '\n', encoding: 'utf8', env: { ...ENV, PATH: NOBIN } })
  ok(noNode.status === 0 && noNode.stderr.includes('node is not on PATH, checks skipped'), 'without node: warns and lets the push through')
  const missing = hook([ref('1'.repeat(40), 'ghost')])
  ok(missing.status === 0 && missing.stderr.includes('cannot check out refs/heads/ghost'), 'a commit it cannot check out: warns and lets it through')
}

// P-8 and P-9 run before P-7, which gives this repo an origin/main and with it the version check
section('P-8 · each mod gets its type check, then its tests, on the pushed commit')
git('checkout -q main')
{
  clearCalls()
  const r = hook([ref(GOOD)])
  eq(r.status, 0, 'both pass: exit 0')
  eq(r.stderr.trim(), '', 'nothing to say')
  const run = calls().filter((c) => !c.endsWith('--help'))
  // every mod the repository ships (grimoire-live, grimoire-voice, …), each checked in the hook's glob order
  const mods = readdirSync(path.join(W, 'mods')).filter((m) => existsSync(path.join(W, 'mods', m, '.claude-plugin', 'plugin.json'))).sort()
  const isChecked = (m, i) => run[2 * i]?.startsWith('plugin validate --strict ') && run[2 * i].endsWith(`/tree/mods/${m}/`) && run[2 * i + 1]?.startsWith('plugin test ') && run[2 * i + 1].endsWith(`/tree/mods/${m}/`)
  ok(mods.includes('grimoire-live') && run.length === 2 * mods.length && mods.every(isChecked), 'the type check (strict), then the tests, on the pushed commit\'s checkout, for each mod')

  const typeErr = hook([ref(GOOD)], { FAKE_TYPE_ERROR: '1' })
  eq(typeErr.status, 1, 'a type error blocks the push')
  ok(typeErr.stderr.includes('refs/heads/feat: mods/grimoire-live: its type check (claude plugin validate --strict) failed:'), 'names the ref, the mod and the check')
  ok(typeErr.stderr.includes("mods/grimoire-live/hooks/view.ts: line 3, column 7: error TS2322: Type 'string' is not assignable to type 'number'."), 'shows the error with its file, relative to the repo')
  ok(!typeErr.stderr.includes('icon') && !typeErr.stderr.includes('modules:'), 'and not the directory warnings or the notes')
  ok(typeErr.stderr.includes('`git push --no-verify` skips this check'), 'names the way out')

  clearCalls()
  const testFail = hook([ref(GOOD)], { FAKE_TEST_FAIL: '1' })
  eq(testFail.status, 1, 'a failing test blocks the push')
  ok(testFail.stderr.includes('mods/grimoire-live: its tests (claude plugin test) failed:') && testFail.stderr.includes('(fail) the pane opens once') && !testFail.stderr.includes('(pass) a'), 'shows the failing test, not the passing ones')

  clearCalls()
  hook([ref(GOOD)], { FAKE_TYPE_ERROR: '1' })
  ok(!calls().some((c) => /^plugin test \//.test(c)), 'after a failed type check, the tests are not run')
  eq(leftovers(), 0, 'no temporary worktree left behind')
}

section('P-9 · without a Claude that has `plugin test`, the mods go unchecked and the push goes through')
git('checkout -q -b more')
writeFileSync(path.join(W, 'docs', 'pre-push-note.md'), 'a second clean commit\n')
const MORE = commit('a second clean commit')
git('checkout -q main')
{
  const old = hook([ref(GOOD), ref(MORE, 'more')], { FAKE_OLD: '1' })
  eq(old.status, 0, 'a Claude from before `plugin test`: exit 0')
  eq(old.stderr.split('mods/ not checked').length - 1, 1, 'says so once, for two commits')
  ok(old.stderr.includes('no Claude here has `plugin test` (point GRIMOIRE_CLAUDE at one that does)'), 'and how to fix it')
  const missing = hook([ref(GOOD)], { GRIMOIRE_CLAUDE: path.join(T, 'no-such-claude') })
  ok(missing.status === 0 && missing.stderr.includes('mods/ not checked'), 'GRIMOIRE_CLAUDE naming nothing: the same')
  const stale = hook([ref(STALE, 'stale')], { FAKE_OLD: '1' })
  ok(stale.status === 1 && !stale.stderr.includes('mods/ not checked'), 'a commit the other checks block does not look for a Claude at all')
}

section('P-10 · the real check, with this machine\'s Claude (skipped where there is none, as in CI)')
{
  const has = (c) => c && spawnSync(c, ['plugin', 'test', '--help'], { encoding: 'utf8' }).stdout?.split('\n').some((l) => /^Usage:.* plugin test/.test(l))
  const appDir = path.join(process.env.HOME || '/nonexistent', 'Library/Application Support/Claude/claude-code')
  const apps = existsSync(appDir) ? spawnSync('sh', ['-c', 'ls -d "$0"/*/*/claude.app/Contents/MacOS/claude 2>/dev/null | sort -r', appDir], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean) : []
  const real = [spawnSync('sh', ['-c', 'command -v claude'], { encoding: 'utf8' }).stdout.trim(), ...apps].find(has)
  if (!real) console.log('   - skipped: no Claude with `plugin test` on this machine')
  else {
    const { GRIMOIRE_CLAUDE: _, ...noPin } = ENV
    const hookReal = (lines) => spawnSync('sh', ['.githooks/pre-push', 'origin', 'url'], { cwd: W, input: lines.join('\n') + '\n', encoding: 'utf8', env: noPin })
    const clean = hookReal([ref(GOOD)])
    ok(clean.status === 0 && clean.stderr.trim() === '', `the mods of this checkout pass their real type check and tests (${clean.stderr.trim().slice(0, 300)})`)
    git('checkout -q -b typo')
    edit('mods/grimoire-live/hooks/view.ts', (s) => `${s}\nexport const typeCheckProbe: number = 'not a number'\n`)
    const TYPO = commit('a type error in the pane')
    const typo = hookReal([ref(TYPO, 'typo')])
    ok(typo.status === 1 && /mods\/grimoire-live\/hooks\/view\.ts: line \d+, column \d+: error TS2322/.test(typo.stderr), 'a real type error is found and named')
    git('checkout -q main'); git('checkout -q -b redtest')
    edit('mods/grimoire-live/hooks/register.test.tsx', (s) => `${s}\ntest('a probe that fails', () => { expect(1).toBe(2) })\n`)
    const RED = commit('a failing test in the pane')
    const red = hookReal([ref(RED, 'redtest')])
    ok(red.status === 1 && red.stderr.includes('its tests (claude plugin test) failed:') && red.stderr.includes('a probe that fails'), 'a real failing test is found and named')
    git('checkout -q main')
    eq(leftovers(), 0, 'no temporary worktree left behind')
  }
}

section('P-7 · through a real `git push`')
{
  git(`init -q --bare ${path.join(T, 'remote.git')}`, T)
  git(`remote add origin ${path.join(T, 'remote.git')}`)
  const blocked = sh('git -c core.hooksPath=.githooks push -q origin stale')
  ok(blocked.status !== 0 && blocked.stderr.includes('build-evals.mjs --check failed'), 'the broken branch is refused')
  ok(sh('git ls-remote origin refs/heads/stale').stdout.trim() === '', 'and never reaches the remote')
  const fine = sh('git -c core.hooksPath=.githooks push -q origin main')
  ok(fine.status === 0 && sh('git ls-remote origin refs/heads/main').stdout.includes(GOOD), 'the clean branch goes through')
  eq(leftovers(), 0, 'no temporary worktree left behind')
}

console.log(`\n${FAIL ? '✗' : '✓'} ${PASS} passed, ${FAIL} failed`)
process.exit(FAIL ? 1 : 0)
