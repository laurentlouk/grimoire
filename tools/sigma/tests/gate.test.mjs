// grimoire · tests for `sigma gate` (spec D12): a dirty tree refused, the machine lock, a PR captured
// against main's baseline (only what it reaches) or whole, the board built with its Changed view and
// the other open PRs, published, and the stamp written only for the tree the run started on.
//   Run:  node tools/sigma/tests/gate.test.mjs
// The capture and gh are fakes: no device, no browser, no GitHub.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, sigma } from './support.mjs'
import { appRepo, fakeCapture, fakeGh, git, hubOver, readJson, writeCapture } from './gate-support.mjs'

const MAIN_AT = new Date('2026-12-03T09:30:00.000Z')
const AT = new Date('2026-12-04T10:00:00.000Z')
const PILL = 'components/atoms/pill/pill.tsx'

const otherPr = { number: 12, title: 'Pill padding', url: 'https://github.example/acme/app/pull/12', headRefName: 'pill-padding', isCrossRepository: false, files: [{ path: PILL }] }
const ownPr = { number: 14, title: 'This one', url: 'https://github.example/acme/app/pull/14', headRefName: 'pill-colour', isCrossRepository: false, files: [{ path: PILL }] }

/** main captured, built and baselined; then a branch that changes the Pill, committed. */
async function prOnBaseline({ onMain = null } = {}) {
  const app = appRepo()
  if (onMain !== null) {
    onMain(app)
    git(app, 'add', '.')
    git(app, 'commit', '-qm', 'more on main')
  }
  const { hub, dir, out } = hubOver(app)
  writeCapture(dir, app)
  await sigma.runHubBuild({ hub })
  sigma.runBaseline({ hub, app: null, ref: 'main', now: () => MAIN_AT })
  const mainCommit = git(app, 'rev-parse', 'HEAD')
  git(app, 'checkout', '-qb', 'pill-colour')
  appendFileSync(path.join(app, PILL), '\n// a new colour\n')
  git(app, 'commit', '-qam', 'pill colour')
  return { app, hub, dir, out, mainCommit }
}

const gateOptions = (overrides) => ({
  app: null,
  lockWait: 0,
  lockDir: path.join(mkdtempSync(path.join(tmpdir(), 'sigma-gate-lock-')), 'gate.lock'),
  pid: process.pid,
  gh: fakeGh([]),
  exec: async () => {
    throw new Error('nothing is published for a local target')
  },
  now: () => AT,
  log: () => {},
  ...overrides,
})

test('a PR on a baseline: only what it reaches is captured again, the board shows it against main, the other open PRs are badged and warned about, and the stamp is the committed tree', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out, mainCommit } = await prOnBaseline()
  const calls = []
  const ghCalls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls), gh: fakeGh([otherPr, ownPr], ghCalls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(calls, [['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json'), '--only', '^(?:atoms-pill--time|molecules-toggletabs--first-active)$', '--platform', 'ios']])
  assert.deepEqual(ghCalls.map((call) => call.cwd), [git(app, 'rev-parse', '--show-toplevel')])
  // The Changed view: against main's baseline, before main's images, after the PR's.
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual(
    { at: record.at, since: record.since, baseline: record.baseline, files: record.files, states: record.states.map((state) => [state.id, state.before.hash, state.after.hash, state.changed]) },
    {
      at: '2026-12-04T10:00:00.000Z',
      since: mainCommit,
      baseline: { ref: 'main', commit: mainCommit, at: '2026-12-03T09:30:00.000Z' },
      files: [PILL],
      states: [
        ['atoms-pill--time', 'atoms-pill--time@main', 'atoms-pill--time@pr', true],
        ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', 'molecules-toggletabs--first-active@pr', true],
      ],
    },
  )
  // The other open PR (its own left out), badged on the board.
  const others = readJson(path.join(dir, 'others.json'))
  assert.deepEqual(
    { at: others.at, branch: others.branch, prs: others.prs.map((pr) => [pr.number, pr.states.map((state) => state.id), pr.components]), skipped: others.skipped },
    {
      at: '2026-12-04T10:00:00.000Z',
      branch: 'pill-colour',
      prs: [[12, ['atoms-pill--time', 'molecules-toggletabs--first-active'], ['components/atoms/pill/pill.tsx#Pill', 'components/molecules/toggle-tabs/toggle-tabs.tsx#ToggleTabs', 'components/organisms/feed/feed.tsx#Feed', 'components/organisms/feed/feed.tsx#FeedItem']]],
      skipped: [],
    },
  )
  assert.match(readFileSync(path.join(dir, 'site', 'index.html'), 'utf8'), /<script src="data\/others.js"><\/script>/)
  assert.deepEqual(readJson(path.join(out, 'board.json')).apps.map((entry) => [entry.name, entry.changed, entry.pr]), [['mobile', true, true]])
  // The warning, never blocking.
  assert.deepEqual(report.warnings, [
    'warning (not blocking): mobile shares with other open PRs:\n  #12 Pill padding (https://github.example/acme/app/pull/12): states atoms-pill--time, molecules-toggletabs--first-active; components components/atoms/pill/pill.tsx#Pill, components/molecules/toggle-tabs/toggle-tabs.tsx#ToggleTabs, components/organisms/feed/feed.tsx#Feed, components/organisms/feed/feed.tsx#FeedItem\n',
  ])
  // The stamp: the committed tree, the app, the preview, and when; git does not see it.
  const top = git(app, 'rev-parse', '--show-toplevel')
  const preview = path.join(out, 'index.html')
  assert.equal(readFileSync(path.join(top, '.sigma-green'), 'utf8'), sigma.formatStamp({ tree: git(app, 'rev-parse', 'HEAD^{tree}'), apps: ['mobile'], preview, at: '2026-12-04T10:00:00.000Z' }))
  assert.deepEqual(report.stamps, [{ file: path.join(top, '.sigma-green'), tree: git(app, 'rev-parse', 'HEAD^{tree}') }])
  assert.equal(report.preview, preview)
  assert.equal(git(app, 'status', '--porcelain'), '')
})

test('a dirty tree is refused before anything runs: no capture, no lock, no stamp', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  writeFileSync(path.join(app, 'scratch.ts'), 'x\n')
  const calls = []
  const options = gateOptions({ capture: fakeCapture(dir, app, calls) })
  const report = await sigma.runGate({ hub, ...options })
  assert.deepEqual([report.status, report.message], ['refused', `${git(app, 'rev-parse', '--show-toplevel')} has uncommitted changes: commit everything first, the stamp certifies the committed tree:\n  ?? scratch.ts`])
  assert.deepEqual(calls, [])
  assert.equal(existsSync(options.lockDir), false)
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
})

test('another gate holding the lock past the wait: BLOCKED, naming it, and nothing captured', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const options = gateOptions({})
  mkdirSync(options.lockDir, { recursive: true })
  writeFileSync(path.join(options.lockDir, 'owner'), JSON.stringify({ pid: process.ppid, hub: '/elsewhere', since: '2026-12-04T09:00:00.000Z' }))
  const calls = []
  const report = await sigma.runGate({ hub, ...options, capture: fakeCapture(dir, app, calls) })
  assert.deepEqual([report.status, report.message], ['blocked', `BLOCKED: another sigma gate holds ${options.lockDir} (pid ${process.ppid}, gating /elsewhere since 2026-12-04T09:00:00.000Z). Wait for it, or pass a longer --lock-wait.`])
  assert.deepEqual(calls, [])
})

test('a tree that changes during the run gets no stamp, and an old stamp is never left behind', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  writeFileSync(path.join(app, '.sigma-green'), 'old\n')
  sigma.excludeLocally(app, '.sigma-green')
  const calls = []
  const capture = fakeCapture(dir, app, calls)
  const report = await sigma.runGate({
    hub,
    ...gateOptions({
      capture: async (args) => {
        const code = await capture(args)
        appendFileSync(path.join(app, PILL), '// edited mid-run\n')
        git(app, 'commit', '-qam', 'mid-run')
        return code
      },
    }),
  })
  assert.equal(report.status, 'failed')
  assert.match(report.message, /^the tree changed during the run: no stamp\. Commit, then run the gate again\./)
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
})

test('a failed capture fails the gate: no stamp', { skip: NEEDS_DEPS }, async () => {
  const { app, hub } = await prOnBaseline()
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: async () => 1 }) })
  assert.deepEqual([report.status, report.message], ['failed', 'mobile: the capture failed (exit 1): no stamp'])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
})

test('without a baseline the PR is captured whole, its board has no Changed view, and it is stamped', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir, out } = hubOver(app)
  git(app, 'checkout', '-qb', 'first')
  appendFileSync(path.join(app, PILL), '\n// first\n')
  git(app, 'commit', '-qam', 'first')
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(calls, [['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json')]])
  assert.equal(existsSync(path.join(dir, 'recaptures', 'latest.json')), false)
  assert.deepEqual(report.notes, ['mobile: no baseline: captured whole, and the board has no Changed view (record one with sigma baseline on main)'])
  assert.deepEqual(readJson(path.join(out, 'board.json')).apps.map((entry) => [entry.changed, entry.pr]), [[false, false]])
  assert.equal(sigma.parseStamp(readFileSync(path.join(app, '.sigma-green'), 'utf8')).tree, git(app, 'rev-parse', 'HEAD^{tree}'))
})

test('a PR that adds or removes files is captured whole, and its Changed view still compares every state with the baseline', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, mainCommit } = await prOnBaseline()
  writeFileSync(path.join(app, 'components', 'atoms', 'pill', 'badge.tsx'), 'export const Badge = () => null\n')
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'badge')
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(calls.map((args) => args.includes('--only')), [false])
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual(record.baseline, { ref: 'main', commit: mainCommit, at: '2026-12-03T09:30:00.000Z' })
  assert.deepEqual(record.files, ['components/atoms/pill/badge.tsx', PILL])
  assert.deepEqual(
    record.states.map((state) => [state.id, state.before?.hash ?? null, state.after?.hash ?? null, state.status, state.changed]),
    [
      ['atoms-pill--time', 'atoms-pill--time@main', 'atoms-pill--time@pr', 'captured', true],
      ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', 'molecules-toggletabs--first-active@pr', 'captured', true],
    ],
  )
  // Before is main's image, there for the board to show.
  assert.ok(existsSync(path.join(dir, 'images', 'atoms-pill--time@main.png')))
})

test('a PR that modifies a file no captured state is known to reach (package.json) is captured whole, saying why; docs and repo meta never force it', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, mainCommit } = await prOnBaseline({
    onMain: (root) => {
      writeFileSync(path.join(root, 'package.json'), '{ "name": "app" }\n')
      writeFileSync(path.join(root, 'README.md'), '# app\n')
    },
  })
  // Docs and repository meta beside the Pill: still captured again only where the PR reaches.
  appendFileSync(path.join(app, 'README.md'), 'More.\n')
  appendFileSync(path.join(app, '.gitignore'), '.cache\n')
  git(app, 'commit', '-qam', 'docs')
  const calls = []
  const quiet = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.equal(quiet.status, 'stamped', quiet.message)
  assert.deepEqual(quiet.apps, [{ name: 'mobile', mode: 'recapture' }])
  assert.deepEqual(quiet.notes, [])
  assert.deepEqual(calls.map((args) => args.includes('--only')), [true])

  // A dependency bump reaches no state through an import, and may change every screen.
  writeFileSync(path.join(app, 'package.json'), '{ "name": "app", "dependencies": { "ui-kit": "2.0.0" } }\n')
  git(app, 'commit', '-qam', 'bump')
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(report.apps, [{ name: 'mobile', mode: 'whole' }])
  assert.deepEqual(report.notes, ['mobile: the PR changes package.json, which no captured state is known to reach and which may still change what renders: captured whole'])
  assert.deepEqual(calls.slice(1), [['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json')]])
  // Its Changed view still compares every state with main's baseline.
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual(record.baseline, { ref: 'main', commit: mainCommit, at: '2026-12-03T09:30:00.000Z' })
  assert.deepEqual(record.files, ['.gitignore', 'README.md', PILL, 'package.json'])
  assert.deepEqual(record.states.map((state) => [state.id, state.before?.hash ?? null, state.after?.hash ?? null, state.changed]), [
    ['atoms-pill--time', 'atoms-pill--time@main', 'atoms-pill--time@pr', true],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', 'molecules-toggletabs--first-active@pr', true],
  ])
})

test('gh missing: the badges are skipped with a note, and the gate still stamps', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, []), gh: async () => ({ code: null, stdout: '', stderr: '', missing: true }) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(readJson(path.join(dir, 'others.json')).skipped, ['gh is not installed: other open PRs were not listed'])
  assert.deepEqual(report.notes, ['mobile: gh is not installed: other open PRs were not listed'])
  assert.deepEqual(report.warnings, [])
})

test('`sigma gate` prints what it did and the stamp; a bad call prints its usage', { skip: NEEDS_DEPS }, async () => {
  const { app, hub } = await prOnBaseline()
  // The CLI captures through `sigma capture`: an app with no capture config cannot be gated, said plainly.
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ ...readJson(path.join(hub, 'grimoire.config.json')), sigma: { ...readJson(path.join(hub, 'grimoire.config.json')).sigma, apps: [{ ...readJson(path.join(hub, 'grimoire.config.json')).sigma.apps[0], capture: null }] } }))
  const lockDir = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-gate-lock-')), 'gate.lock')
  const result = spawnSync(process.execPath, [SIGMA, 'gate', '--hub', hub], { encoding: 'utf8', env: { ...process.env, SIGMA_GATE_LOCK_DIR: lockDir, SIGMA_GH: '/nonexistent/gh' } })
  assert.deepEqual([result.status, result.stderr], [1, 'sigma gate: mobile has no capture config in the sigma block: nothing to gate\n'])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
  const usage = 'usage: sigma gate --hub <dir> [--app <name>] [--lock-wait <seconds>]\n'
  const bad = spawnSync(process.execPath, [SIGMA, 'gate', '--hub'], { encoding: 'utf8' })
  assert.deepEqual([bad.status, bad.stderr], [2, usage])
})
