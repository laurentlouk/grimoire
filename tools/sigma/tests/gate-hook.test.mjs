// grimoire · tests for the PreToolUse hook a hub registers (tools/sigma/hooks/require-sigma-gate.mjs):
// `gh pr create` is blocked when the branch touches an app's UI and the `sigma gate` stamp is
// missing, stale, for other apps, or the tree is dirty; every other command passes untouched.
//   Run:  node tools/sigma/tests/gate-hook.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SIGMA, sigma } from './support.mjs'
import { git } from './gate-support.mjs'

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'require-sigma-gate.mjs')

const write = (root, file, text) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), text)
}

/** An app repo (origin acme/app, main pushed as origin/main) on a branch, and a hub whose sigma block lists it. */
function setup({ entry = {}, change = 'components/button.tsx' } = {}) {
  const base = mkdtempSync(path.join(tmpdir(), 'sigma-hook-'))
  const app = path.join(base, 'app')
  write(app, 'components/button.tsx', 'export const Button = () => null\n')
  write(app, 'README.md', '# app\n')
  git(app, 'init', '-q', '-b', 'main')
  git(app, 'remote', 'add', 'origin', 'git@github.com:acme/app.git')
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'main')
  git(app, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  git(app, 'checkout', '-qb', 'feature')
  if (change !== null) {
    appendFileSync(path.join(app, change), '\n// changed\n')
    git(app, 'commit', '-qam', 'change')
  }
  const hub = path.join(base, 'hub')
  write(hub, 'grimoire.config.json', JSON.stringify({ repos: [{ name: 'app', path: app }], sigma: { apps: [{ name: 'app', repo: 'app', kind: 'web-next', build: 'sigma/app/build.json', capture: 'sigma/app/capture.json', exclude: [], ...entry }], out: 'sigma/captures', publish: { target: 'local' } } }))
  write(hub, 'sigma/app/build.json', JSON.stringify({ components: { dir: 'components' }, routes: { dir: 'app' }, stories: { dir: '.storybook' }, tokens: { tailwindConfig: null } }))
  return { app, hub, base }
}

const runHook = (hub, command, cwd) => spawnSync(process.execPath, [HOOK, '--hub', hub], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd }), encoding: 'utf8' })
const stampOf = (app, apps = ['app']) => {
  sigma.excludeLocally(app, '.sigma-green')
  writeFileSync(path.join(app, '.sigma-green'), sigma.formatStamp({ tree: git(app, 'rev-parse', 'HEAD^{tree}'), apps, preview: '/hub/sigma/captures/index.html', at: '2026-12-04T10:00:00.000Z' }))
}
const GATE = (hub) => `node ${SIGMA} gate --hub ${hub} --lock-wait 1800`

test('a command that is not gh pr create passes untouched, even one that quotes it', () => {
  const { app, hub } = setup()
  for (const command of ['ls', 'git push', 'echo "gh pr create --title x"', "git commit -m 'gh pr create later'"]) {
    const result = runHook(hub, command, app)
    assert.deepEqual([command, result.status, result.stderr], [command, 0, ''])
  }
})

test('gh pr create on a branch that touches the UI, with no stamp: blocked, saying what to run', () => {
  const { app, hub } = setup()
  const result = runHook(hub, 'gh pr create --title "Button" --body "x"', app)
  assert.equal(result.status, 2)
  assert.equal(
    result.stderr,
    `BLOCKED by the Sigma gate: this branch changes the UI of app (components/button.tsx), so its board must be captured and published on the exact committed tree first. Commit everything, then run \`${GATE(hub)}\` and retry. [repo ${realpathSync(app)}: no .sigma-green stamp]\n`,
  )
})

test('a fresh stamp for the committed tree lets it through; a later commit, a dirty tree, or a stamp for other apps blocks it', () => {
  const { app, hub } = setup()
  stampOf(app)
  assert.deepEqual([runHook(hub, 'gh pr create --fill', app).status, runHook(hub, 'gh pr create --fill', app).stderr], [0, ''])
  writeFileSync(path.join(app, 'scratch.txt'), 'x\n')
  assert.match(runHook(hub, 'gh pr create --fill', app).stderr, /\[repo .*: the worktree has uncommitted changes\]\n$/)
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'more')
  const stale = runHook(hub, 'gh pr create --fill', app)
  assert.equal(stale.status, 2)
  assert.match(stale.stderr, /\[repo .*: \.sigma-green is for another tree \(run the gate again after your last commit\)\]\n$/)
  stampOf(app, ['other'])
  assert.match(runHook(hub, 'gh pr create --fill', app).stderr, /\[repo .*: \.sigma-green certifies other, not app\]\n$/)
})

test('a branch that changes no UI path passes; gate.paths in the sigma block says which paths are UI', () => {
  const docs = setup({ change: 'README.md' })
  assert.equal(runHook(docs.hub, 'gh pr create --fill', docs.app).status, 0)
  const narrow = setup({ entry: { gate: { paths: ['src/ui/**'] } } })
  assert.equal(runHook(narrow.hub, 'gh pr create --fill', narrow.app).status, 0)
  const wide = setup({ entry: { gate: { paths: ['README.md'] } }, change: 'README.md' })
  assert.equal(runHook(wide.hub, 'gh pr create --fill', wide.app).status, 2)
})

test('the checkout is where gh runs: the last cd wins over the session cwd; a linked worktree of the app is the app', () => {
  const { app, hub, base } = setup()
  assert.equal(runHook(hub, `cd ${app} && gh pr create --fill`, base).status, 2)
  assert.equal(runHook(hub, `cd ${app} && cd ${base} && gh pr create --fill`, app).status, 0)
  const lane = path.join(base, 'lane')
  git(app, 'worktree', 'add', '-q', lane, '-b', 'lane')
  appendFileSync(path.join(lane, 'components/button.tsx'), '// lane\n')
  git(lane, 'commit', '-qam', 'lane')
  assert.equal(runHook(hub, `cd ${lane} && gh pr create --fill`, base).status, 2)
  stampOf(lane)
  assert.equal(runHook(hub, `cd ${lane} && gh pr create --fill`, base).status, 0)
})

test('--repo naming another repo passes; naming the app from outside its checkout fails closed, saying how to run it', () => {
  const { app, hub, base } = setup()
  assert.equal(runHook(hub, 'gh pr create -R acme/other --fill', app).status, 0)
  const outside = runHook(hub, 'gh pr create --repo acme/app --fill', base)
  assert.equal(outside.status, 2)
  assert.match(outside.stderr, /could not tell which checkout of acme\/app this PR is from: run it as `cd \/abs\/path\/to\/the\/worktree && gh pr create …`/)
})

test('a hub with no sigma block, or a repo it does not list, passes; a branch without origin/main fails closed', () => {
  const { app, hub, base } = setup()
  const bare = path.join(base, 'bare-hub')
  write(bare, 'grimoire.config.json', JSON.stringify({ repos: [] }))
  assert.equal(runHook(bare, 'gh pr create --fill', app).status, 0)
  const other = path.join(base, 'other')
  write(other, 'x.txt', 'x\n')
  git(other, 'init', '-q', '-b', 'main')
  git(other, 'remote', 'add', 'origin', 'git@github.com:acme/other.git')
  assert.equal(runHook(hub, 'gh pr create --fill', other).status, 0)
  git(app, 'update-ref', '-d', 'refs/remotes/origin/main')
  const closed = runHook(hub, 'gh pr create --fill', app)
  assert.equal(closed.status, 2)
  assert.match(closed.stderr, /could not compute the branch's changes against origin\/main/)
})

test('a changed path with characters git would quote, and a UI file renamed out of the UI paths, still count', () => {
  const accented = setup({ change: null })
  write(accented.app, 'components/café.tsx', 'export const Cafe = () => null\n')
  git(accented.app, 'add', '.')
  git(accented.app, 'commit', '-qm', 'cafe')
  const quoted = runHook(accented.hub, 'gh pr create --fill', accented.app)
  assert.equal(quoted.status, 2)
  assert.match(quoted.stderr, /this branch changes the UI of app \(components\/café\.tsx\)/)

  const renamed = setup({ change: null })
  git(renamed.app, 'mv', 'components/button.tsx', 'misc-button.tsx')
  git(renamed.app, 'commit', '-qm', 'move')
  const moved = runHook(renamed.hub, 'gh pr create --fill', renamed.app)
  assert.equal(moved.status, 2)
  assert.match(moved.stderr, /this branch changes the UI of app \(components\/button\.tsx\)/)
})

test('a cd the hook cannot resolve (a variable, a folder that is not there) falls back to the session cwd, never to a pass', () => {
  const { app, hub } = setup()
  for (const command of ['cd "$WORKTREE" && gh pr create --fill', 'cd /nonexistent/sigma-hook-dir && gh pr create --fill', 'cd `git rev-parse --show-toplevel` && gh pr create --fill']) {
    const result = runHook(hub, command, app)
    assert.deepEqual([command, result.status], [command, 2])
    assert.match(result.stderr, /no \.sigma-green stamp/)
  }
})

test('anything unexpected once it is a gh pr create blocks with exit 2, saying the hook could not check', () => {
  const { app, hub } = setup()
  mkdirSync(path.join(app, '.sigma-green'))
  sigma.excludeLocally(app, '.sigma-green')
  const result = runHook(hub, 'gh pr create --fill', app)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /^BLOCKED by the Sigma gate: the hook could not check this PR \(.*EISDIR.*\); fix it rather than bypass it\.\n$/)
})
