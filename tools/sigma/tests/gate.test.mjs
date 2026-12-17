// grimoire · tests for `sigma gate` (spec D12): a dirty tree refused, the machine lock, a PR captured
// against main's baseline (only what it reaches) or whole when a person asked for it (`--full`), never
// by itself, its record of before and after, the board
// built with the other open PRs, published, and the stamp written only for the tree the run started on.
//   Run:  node tools/sigma/tests/gate.test.mjs
// The capture and gh are fakes: no device, no browser, no GitHub.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, sigma, stateTreeHash } from './support.mjs'
import { appRepo, changeCode, failingCapture, fakeCapture, fakeGh, git, hubOver, readJson, rounderPill, stateTree, stoppingCapture, webCapture, webHubOver, widerTabs, writeCapture } from './gate-support.mjs'

const MAIN_AT = new Date('2026-12-03T09:30:00.000Z')
const AT = new Date('2026-12-04T10:00:00.000Z')
const PILL = 'components/atoms/pill/pill.tsx'

const otherPr = { number: 12, title: 'Pill padding', url: 'https://github.example/acme/app/pull/12', headRefName: 'pill-padding', isCrossRepository: false, files: [{ path: PILL }] }
const ownPr = { number: 14, title: 'This one', url: 'https://github.example/acme/app/pull/14', headRefName: 'pill-colour', isCrossRepository: false, files: [{ path: PILL }] }

/**
 * The note a PR that reaches the Pill gets: main's board (writeCapture) never captured the Pill's
 * other story, nor the home screen, which renders the Pill. They are no new states (spec D12).
 */
const NEVER_CAPTURED = "mobile: the PR reaches atoms-pill--xp, screens-home--default, which main's board never captured: not captured, and not on this board. To add them, main needs a full capture, and only a person can ask for one: sigma baseline --refresh --full."

const TABS_FILE = 'components/molecules/toggle-tabs/toggle-tabs.tsx'
/** The PR's change by default: the own code of both stories main's board holds, a rounder Pill and wider tabs, so both are captured at once (what only uses a change: steps.test.mjs). */
const pillColour = (root) => {
  rounderPill(root)
  widerTabs(root)
}

/**
 * main captured (each state `mainFailed` names failed, with its reason), built and baselined; then a
 * branch that makes `change` (the Pill and the tabs by default), committed. `mainMoves` is committed on
 * main after the baseline was recorded: before the branch leaves main (`'before'`), or after, then
 * merged into the branch (`'merged'`), as a branch kept up to date is. `'behind'`: the branch left
 * main before main moved and its baseline was recorded, as one opened before another PR merged.
 */
async function prOnBaseline({ onMain = null, change = pillColour, mainFailed = {}, mainAndroid = [], mainMoves = null } = {}) {
  const app = appRepo()
  if (onMain !== null) {
    onMain(app)
    git(app, 'add', '.')
    git(app, 'commit', '-qm', 'more on main')
  }
  const moveMain = () => {
    mainMoves.change(app)
    git(app, 'add', '-A')
    git(app, 'commit', '-qm', 'main moves on')
  }
  const left = git(app, 'rev-parse', 'HEAD')
  if (mainMoves?.when === 'behind') {
    git(app, 'branch', 'pill-colour')
    moveMain()
  }
  const { hub, dir, out } = hubOver(app)
  writeCapture(dir, app, { android: mainAndroid })
  await failingCapture(dir, async () => 0, mainFailed)([])
  await sigma.runHubBuild({ hub })
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => MAIN_AT })
  const mainCommit = git(app, 'rev-parse', 'HEAD')
  if (mainMoves?.when === 'before') moveMain()
  if (mainMoves?.when === 'behind') git(app, 'checkout', '-q', 'pill-colour')
  else git(app, 'checkout', '-qb', 'pill-colour')
  change(app)
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'the change')
  if (mainMoves?.when === 'merged') {
    git(app, 'checkout', '-q', 'main')
    moveMain()
    git(app, 'checkout', '-q', 'pill-colour')
    git(app, 'merge', '-q', '--no-edit', 'main')
  }
  return { app, hub, dir, out, mainCommit, mainTip: git(app, 'rev-parse', 'main'), left }
}

const ONLY_PILL = '^(?:atoms-pill--time)$'
const ONLY_PILL_AND_TABS = '^(?:atoms-pill--time|molecules-toggletabs--first-active)$'
const captureArgs = (hub, app, only = null) => ['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json'), ...(only === null ? ['--full'] : ['--only', only, '--platform', 'ios'])]
/** What a stop ends with: what a full capture takes, that only a person asks for it, and the command (full.ts). */
const askForFull = (hub, size = '8 stories on ios and android, about a minute', app = 'mobile') => `nly a person can ask for a full capture: ${size}. The command:\n  node ${SIGMA} gate --hub ${hub} --app ${app} --full`
/** Which code drew a tree hash of the fixture's: `<id>@main` or `<id>@pr` (gate-support.mjs `stateTree`), else the hash itself. */
const drawnBy = (id, hash) => (hash === null ? null : (['main', 'pr'].map((side) => `${id}@${side}`).find((label) => stateTreeHash(stateTree(id, label.slice(id.length + 1))) === hash) ?? hash))
/** The states on `platform`: a whole capture takes iOS and Android, and main's baseline here holds iOS alone. */
const on = (platform, states) => states.filter((state) => state.platform === platform)
const onIos = (states) => on('ios', states)

/** A recorded state as the tests compare it: id, which code drew its tree before and after, status, changed, and the files that reached it. */
const recorded = (state) => [state.id, drawnBy(state.id, state.trees.before), drawnBy(state.id, state.trees.after), state.status, state.changed, state.via]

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

test('a PR on a baseline: only what it reaches is captured again, its record shows it against main, the other open PRs are badged and warned about, and the stamp is the committed tree', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out, mainCommit } = await prOnBaseline()
  const calls = []
  const ghCalls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls), gh: fakeGh([otherPr, ownPr], ghCalls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(calls, [['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json'), '--only', '^(?:atoms-pill--time|molecules-toggletabs--first-active)$', '--platform', 'ios']])
  assert.deepEqual(ghCalls.map((call) => call.cwd), [git(app, 'rev-parse', '--show-toplevel')])
  // The record of before and after: against main's baseline, changed by tree hash; main's pictures are not this
  // feature's, so before has none, and after is the PR's picture.
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual(
    record.states.map((state) => [state.id, state.before, state.after?.hash ?? null, 'canvas' in state]),
    [
      ['atoms-pill--time', null, 'atoms-pill--time@pr', false],
      ['molecules-toggletabs--first-active', null, 'molecules-toggletabs--first-active@pr', false],
    ],
  )
  assert.deepEqual(
    { at: record.at, since: record.since, baseline: record.baseline, files: record.files, states: record.states.map((state) => [state.id, drawnBy(state.id, state.trees.before), drawnBy(state.id, state.trees.after), state.changed]) },
    {
      at: '2026-12-04T10:00:00.000Z',
      since: mainCommit,
      baseline: { ref: 'main', commit: mainCommit, at: '2026-12-03T09:30:00.000Z' },
      files: [PILL, TABS_FILE],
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
  // The board of all apps has no Changed section to open on (spec D10): the record is the changes canvas's.
  assert.deepEqual(readJson(path.join(out, 'board.json')).apps.map((entry) => [entry.name, 'changed' in entry, 'pr' in entry]), [['mobile', false, false]])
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

// The owner, 2026-12-15: a PR should capture only the screens and components it works on. main had
// merged a new package.json script since its baseline, and the gate read it as the PR's.
test("main moved past its baseline: only what the PR itself changes is captured again, and what main changed is left to the baseline's refresh, said in a note", { skip: NEEDS_DEPS }, async () => {
  // A new script: reach cannot say what it renders, so were it the PR's, the PR would be captured whole.
  const newScript = (root) => writeFileSync(path.join(root, 'package.json'), '{ "name": "app", "private": true, "scripts": { "build-ort": "bash ./build-ort.sh" } }\n')
  for (const when of ['before', 'merged']) {
    const { app, hub, dir, out, mainCommit, mainTip } = await prOnBaseline({ mainMoves: { when, change: newScript } })
    const calls = []
    const others = { ...otherPr, files: [{ path: 'package.json' }] }
    const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls), gh: fakeGh([others]) }) })
    assert.equal(report.status, 'stamped', `${when}: ${report.message}`)
    assert.deepEqual(calls, [captureArgs(hub, app, ONLY_PILL_AND_TABS)], when)
    assert.deepEqual(report.apps, [{ name: 'mobile', mode: 'recapture' }], when)
    // The record is still against main's baseline, and names the PR's own files.
    const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
    assert.deepEqual([record.since, record.files], [mainCommit, [PILL, TABS_FILE]], when)
    assert.deepEqual(
      report.notes,
      [
        NEVER_CAPTURED,
        `mobile: main moved past its baseline, from ${mainCommit.slice(0, 7)} to ${mainTip.slice(0, 7)}: what main changed there is not the PR's, so it keeps main's capture. The baseline is behind: the owner can refresh it on main (sigma baseline --refresh).`,
      ],
      when,
    )
    // package.json is main's: the other PR that changes it shares nothing with this one.
    assert.deepEqual(report.warnings, [], when)
    assert.equal(sigma.parseStamp(readFileSync(path.join(git(app, 'rev-parse', '--show-toplevel'), '.sigma-green'), 'utf8')).tree, git(app, 'rev-parse', 'HEAD^{tree}'), when)
    assert.ok(existsSync(path.join(out, 'index.html')), when)
  }
})

test("a PR that left main before its baseline: only what it changes is captured again, and what main changed since is main's, said in a note", { skip: NEEDS_DEPS }, async () => {
  const newScript = (root) => writeFileSync(path.join(root, 'package.json'), '{ "name": "app", "private": true, "scripts": { "build-ort": "bash ./build-ort.sh" } }\n')
  const { app, hub, dir, mainCommit, left } = await prOnBaseline({ mainMoves: { when: 'behind', change: newScript } })
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(calls, [captureArgs(hub, app, ONLY_PILL_AND_TABS)])
  assert.deepEqual(readJson(path.join(dir, 'recaptures', 'latest.json')).files, [PILL, TABS_FILE])
  assert.deepEqual(report.notes, [
    NEVER_CAPTURED,
    `mobile: the PR left main at ${left.slice(0, 7)}, before its baseline ${mainCommit.slice(0, 7)}: what main changed since is not the PR's, so it keeps main's capture. Merge main into the branch to review the PR over it.`,
  ])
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
  assert.deepEqual([report.status, report.message], ['blocked', `BLOCKED: another sigma gate or baseline refresh holds ${options.lockDir} (pid ${process.ppid}, gating /elsewhere since 2026-12-04T09:00:00.000Z). Wait for it, or pass a longer --lock-wait.`])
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

const TABS_ID = 'molecules-toggletabs--first-active'
const NEVER_SETTLED = 'the screen never settled'

test('a state the PR reaches that ends failed fails the gate, naming it and why: no stamp, and the state is not passed off as reviewed', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: failingCapture(dir, fakeCapture(dir, app, []), { [TABS_ID]: NEVER_SETTLED }) }) })
  assert.deepEqual([report.status, report.message], [
    'failed',
    'mobile: 1 state the gate captured ended failed, so nobody reviews it: no stamp\n  ios/molecules-toggletabs--first-active: timeout: the screen never settled\nFix its capture, or pass --allow-failed <id> for a state known to be flaky.',
  ])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
})

test('every failed state the gate captured is named, one line each, by id', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: failingCapture(dir, fakeCapture(dir, app, []), { [TABS_ID]: NEVER_SETTLED, 'atoms-pill--time': 'the app did not answer' }) }) })
  assert.deepEqual([report.status, report.message.split('\n')], [
    'failed',
    [
      'mobile: 2 states the gate captured ended failed, so nobody reviews them: no stamp',
      '  ios/atoms-pill--time: timeout: the app did not answer',
      '  ios/molecules-toggletabs--first-active: timeout: the screen never settled',
      'Fix their capture, or pass --allow-failed <id> for a state known to be flaky.',
    ],
  ])
})

test('--allow-failed lets a state known to be flaky end failed: the gate stamps, and notes it; an id that did not fail is noted too', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const report = await sigma.runGate({ hub, ...gateOptions({ allowFailed: [TABS_ID, 'atoms-badge--default'], capture: failingCapture(dir, fakeCapture(dir, app, []), { [TABS_ID]: NEVER_SETTLED }) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(report.notes, [
    NEVER_CAPTURED,
    'mobile: ios/molecules-toggletabs--first-active ended failed: timeout: the screen never settled; allowed by --allow-failed: the board shows it failed, and nobody reviews it',
    '--allow-failed atoms-badge--default: no state the gate captured with that id ended failed',
  ])
  // The record of before and after shows it failed, never main's tree as the PR's.
  assert.deepEqual(readJson(path.join(dir, 'recaptures', 'latest.json')).states.map((state) => [state.id, state.status, state.trees.after]), [
    ['atoms-pill--time', 'captured', stateTreeHash(stateTree('atoms-pill--time', 'pr'))],
    [TABS_ID, 'failed', null],
  ])
  assert.equal(existsSync(path.join(app, '.sigma-green')), true)
})

test('a PR captured whole (--full) fails the gate on any state that ends failed', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = hubOver(app)
  git(app, 'checkout', '-qb', 'first')
  rounderPill(app)
  git(app, 'commit', '-qam', 'first')
  // Captured whole, the capture takes both platforms: the state fails on each.
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: failingCapture(dir, fakeCapture(dir, app, []), { 'atoms-pill--time': NEVER_SETTLED }) }) })
  assert.deepEqual([report.status, report.message.split('\n').slice(0, 3)], ['failed', [
    'mobile: 2 states the gate captured ended failed, so nobody reviews them: no stamp',
    '  ios/atoms-pill--time: timeout: the screen never settled',
    '  android/atoms-pill--time: timeout: the screen never settled',
  ]])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
})

test('a state failed on main that the PR does not reach does not fail the gate: the gate did not capture it', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline({ mainFailed: { 'atoms-pill--time': NEVER_SETTLED }, change: widerTabs })
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, []) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => [story.id, story.status]), [
    ['atoms-pill--time', 'failed'],
    [TABS_ID, 'captured'],
  ])
})

test('a state the PR reaches that main\'s baseline holds failed is noted: the PR\'s capture of it has no before to compare with', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline({ mainFailed: { [TABS_ID]: NEVER_SETTLED } })
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, []) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(report.notes, [
    NEVER_CAPTURED,
    "mobile: main's baseline holds ios/molecules-toggletabs--first-active failed (timeout: the screen never settled): the PR's capture of it has no before to compare with",
  ])
})

test('a state the PR reaches that failed on main and fails again is named in the failure alone: no "no before" note on top of it', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline({ mainFailed: { [TABS_ID]: NEVER_SETTLED } })
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: failingCapture(dir, fakeCapture(dir, app, []), { [TABS_ID]: NEVER_SETTLED }) }) })
  assert.deepEqual([report.status, report.message.split('\n')[1]], ['failed', '  ios/molecules-toggletabs--first-active: timeout: the screen never settled'])
  assert.deepEqual(report.notes, [NEVER_CAPTURED])
})

test('a PR captured whole (--full) notes "no before" only for the states its files reach: a state failed on main that fails again blocks, and one no file reaches is not noted', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline({
    mainFailed: { 'atoms-pill--time': NEVER_SETTLED, [TABS_ID]: NEVER_SETTLED },
    // package.json reaches no state, and may change what renders: a person asked for the whole app.
    change: (root) => writeFileSync(path.join(root, 'package.json'), '{ "name": "app", "private": true }\n'),
  })
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: failingCapture(dir, fakeCapture(dir, app, []), { 'atoms-pill--time': NEVER_SETTLED }) }) })
  assert.deepEqual([report.status, report.message.split('\n').slice(0, 3)], ['failed', ['mobile: 2 states the gate captured ended failed, so nobody reviews them: no stamp', '  ios/atoms-pill--time: timeout: the screen never settled', '  android/atoms-pill--time: timeout: the screen never settled']])
  assert.deepEqual(report.notes, ['mobile: captured whole, as --full asked'])
})

// ── never every story by itself (owner, 2026-12-17) ──

test('without a baseline the gate captures nothing and gives no stamp: it says how many stories, about how long, and the command a person types', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = hubOver(app)
  git(app, 'checkout', '-qb', 'first')
  rounderPill(app)
  git(app, 'commit', '-qam', 'first')
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.deepEqual(report, {
    status: 'refused',
    message: `mobile: no baseline, so Sigma cannot tell what the PR changes: no capture, no stamp.\nO${askForFull(hub)}\nBetter, once, on main: sigma capture --full, sigma build, then sigma baseline. Each PR is then compared with it.`,
    apps: [],
    preview: null,
    stamps: [],
    warnings: [],
    notes: [],
  })
  assert.deepEqual(calls, [])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
})

/** Two changed files no state is known to reach: nothing says what they draw. */
const unplaced = (root) => {
  pillColour(root)
  writeFileSync(path.join(root, 'babel.config.js'), "module.exports = { presets: ['babel-preset-expo'] }\n")
  writeFileSync(path.join(root, 'metro.config.js'), 'module.exports = {}\n')
}

test('files the gate cannot tie to a story capture nothing and give no stamp: each is named, with what to do, and --accept on them all captures only what the PR reaches', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline({ change: unplaced })
  writeFileSync(path.join(app, '.sigma-green'), 'old\n')
  sigma.excludeLocally(app, '.sigma-green')
  const calls = []
  const gate = (accept) => sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls), accept }) })
  const two = await gate([])
  assert.deepEqual([two.status, two.message, two.apps, two.notes], [
    'refused',
    [
      'mobile: the PR changes 2 files that Sigma cannot tie to a story, and that may change what is drawn: no capture, no stamp.',
      '  babel.config.js, metro.config.js',
      `Read each one. For those that draw nothing, run the gate again:\n  node ${SIGMA} gate --hub ${hub} --app mobile --accept '<file>,<file>'`,
      `If one may change every story: o${askForFull(hub)}`,
    ].join('\n'),
    [],
    [],
  ])
  const one = await gate(['metro.config.js'])
  assert.deepEqual([one.status, one.message], [
    'refused',
    [
      'mobile: the PR changes 1 file that Sigma cannot tie to a story, and that may change what is drawn: no capture, no stamp.',
      '  babel.config.js',
      // With the file accepted before, so the command works as it is.
      `Read it. If it draws nothing, run the gate again:\n  node ${SIGMA} gate --hub ${hub} --app mobile --accept metro.config.js,babel.config.js`,
      `If it may change every story: o${askForFull(hub)}`,
    ].join('\n'),
  ])
  assert.deepEqual(calls, [])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false, 'an old stamp is never left behind')
  const accepted = await gate(['babel.config.js', 'metro.config.js'])
  assert.equal(accepted.status, 'stamped', accepted.message)
  assert.deepEqual(calls, [captureArgs(hub, app, ONLY_PILL_AND_TABS)])
})

/** Sets the hub's preview cap: the most stories Sigma may take of them all without a person's word. */
function capPreview(hub, max) {
  const file = path.join(hub, 'grimoire.config.json')
  const config = readJson(file)
  writeFileSync(file, JSON.stringify({ ...config, sigma: { ...config.sigma, preview: { max } } }))
}

test("a PR that changes the code of every story of the board is a full capture too: nothing is captured and no stamp; a board within the hub's preview cap is captured", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  // The board holds two stories, and the PR changes the code of both.
  capPreview(hub, 1)
  const calls = []
  const gate = (options = {}) => sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls), ...options }) })
  const report = await gate()
  assert.deepEqual([report.status, report.message], ['refused', `mobile: the PR changes the code of every story: no capture, no stamp.\nO${askForFull(hub)}`])
  assert.deepEqual(calls, [])
  const full = await gate({ full: true })
  assert.deepEqual([full.status, calls], ['stamped', [captureArgs(hub, app)]], full.message)
  capPreview(hub, 2)
  calls.length = 0
  const small = await gate()
  assert.deepEqual([small.status, calls], ['stamped', [captureArgs(hub, app, ONLY_PILL_AND_TABS)]], small.message)
})

test("git that cannot compare with the baseline's commit captures nothing and gives no stamp: it says to fetch, or to ask for a full capture", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out } = await prOnBaseline()
  // No main here to say where the branch left it, and a baseline of a commit this clone never had.
  git(app, 'branch', '-D', 'main')
  const file = path.join(out, 'baseline', 'mobile', 'baseline.json')
  writeFileSync(file, JSON.stringify({ ...readJson(file), commit: 'c0ffee0000000000000000000000000000000000' }))
  const calls = []
  const gate = (options = {}) => sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls), ...options }) })
  const report = await gate()
  assert.deepEqual([report.status, report.message], ['refused', `mobile: git cannot compare the PR with the baseline's commit c0ffee0: no capture, no stamp.\nRun git fetch in ${app}, then the gate again.\nO${askForFull(hub)}`])
  assert.deepEqual(calls, [])
  const full = await gate({ full: true })
  assert.equal(full.status, 'stamped', full.message)
  assert.equal(full.notes[0], "mobile: captured whole, as --full asked, with no before and after: git cannot compare with the baseline's commit c0ffee0")
  assert.deepEqual(calls, [captureArgs(hub, app)])
})

test('an app the gate cannot decide stops it before any app is captured, not after the first one took its time', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  // A second app of the hub, with no baseline: the first one alone would be captured again.
  const config = readJson(path.join(hub, 'grimoire.config.json'))
  config.sigma.apps.push({ ...config.sigma.apps[0], name: 'tablet', capture: 'sigma/tablet/capture.json' })
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify(config))
  mkdirSync(path.join(hub, 'sigma', 'tablet'))
  writeFileSync(path.join(hub, 'sigma', 'tablet', 'capture.json'), JSON.stringify({ ...readJson(path.join(hub, 'sigma', 'mobile', 'capture.json')), outDir: 'sigma/captures/tablet' }))
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.deepEqual([report.status, report.message.split('\n')[0], report.apps, calls], ['refused', 'tablet: no baseline, so Sigma cannot tell what the PR changes: no capture, no stamp.', [], []])
})

test('with --full and no baseline the PR is captured whole, with no before and after, and it is stamped', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir, out } = hubOver(app)
  git(app, 'checkout', '-qb', 'first')
  rounderPill(app)
  git(app, 'commit', '-qam', 'first')
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(calls, [captureArgs(hub, app)])
  assert.equal(existsSync(path.join(dir, 'recaptures', 'latest.json')), false)
  assert.deepEqual(report.notes, ['mobile: captured whole, as --full asked, with no before and after: no baseline (record one with sigma baseline on main)'])
  assert.deepEqual(readJson(path.join(out, 'board.json')).apps.map((entry) => ['changed' in entry, 'pr' in entry]), [[false, false]])
  assert.equal(sigma.parseStamp(readFileSync(path.join(app, '.sigma-green'), 'utf8')).tree, git(app, 'rev-parse', 'HEAD^{tree}'))
})

test('a test file the PR adds reaches no rendered state: only what the PR reaches is captured again, the test named among its files', { skip: NEEDS_DEPS }, async () => {
  const TEST = 'components/atoms/pill/pill.test.tsx'
  const { app, hub, dir, mainCommit } = await prOnBaseline({
    change: (root) => {
      pillColour(root)
      writeFileSync(path.join(root, TEST), "import { Pill } from './pill'\ntest('pill', () => expect(Pill).toBeDefined())\n")
    },
  })
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual([report.apps, report.notes], [[{ name: 'mobile', mode: 'recapture' }], [NEVER_CAPTURED]])
  assert.deepEqual(calls, [captureArgs(hub, app, ONLY_PILL_AND_TABS)])
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual([record.since, record.files], [mainCommit, [TEST, PILL, TABS_FILE]])
  assert.deepEqual(record.states.map(recorded), [
    ['atoms-pill--time', 'atoms-pill--time@main', 'atoms-pill--time@pr', 'captured', true, [PILL]],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', 'molecules-toggletabs--first-active@pr', 'captured', true, [PILL, TABS_FILE]],
  ])
})

test('a component the PR adds, with its story: the states that reach it are captured again and the new story captured as new, with no before', { skip: NEEDS_DEPS }, async () => {
  const BADGE = 'components/atoms/badge/badge.tsx'
  const BADGE_INDEX = 'components/atoms/badge/index.ts'
  const BADGE_STORIES = '.storybook/stories/atoms/badge.stories.tsx'
  const { app, hub, dir } = await prOnBaseline({
    change: (root) => {
      mkdirSync(path.join(root, 'components', 'atoms', 'badge'), { recursive: true })
      writeFileSync(path.join(root, BADGE), 'export const Badge = ({ label }: { label: string }) => <div>{label}</div>\n')
      writeFileSync(path.join(root, BADGE_INDEX), "export * from './badge'\n")
      writeFileSync(path.join(root, BADGE_STORIES), "import { Badge } from '../../../components/atoms/badge'\n\nconst meta = { title: 'Atoms/Badge', component: Badge } as const\nexport default meta\n\nexport const Default = { args: { label: 'new' } }\n")
      changeCode(root, PILL, 'import { Text } from "../text";', 'import { Text } from "../text";\nimport { Badge } from "../badge";')
      changeCode(root, PILL, '    <Text className=', '    <Badge label="new" />\n    <Text className=')
      widerTabs(root)
    },
  })
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls, 'pr', ['atoms-badge--default', 'atoms-pill--time', 'molecules-toggletabs--first-active']) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual([report.apps, report.notes], [[{ name: 'mobile', mode: 'recapture' }], [NEVER_CAPTURED]])
  assert.deepEqual(calls, [captureArgs(hub, app, '^(?:atoms-badge--default|atoms-pill--time|molecules-toggletabs--first-active)$')])
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual(record.files, [BADGE_STORIES, BADGE, BADGE_INDEX, PILL, TABS_FILE])
  assert.deepEqual(record.states.map(recorded), [
    ['atoms-badge--default', null, 'atoms-badge--default@pr', 'captured', true, [BADGE_STORIES, BADGE, BADGE_INDEX]],
    ['atoms-pill--time', 'atoms-pill--time@main', 'atoms-pill--time@pr', 'captured', true, [BADGE, BADGE_INDEX, PILL]],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', 'molecules-toggletabs--first-active@pr', 'captured', true, [BADGE, BADGE_INDEX, PILL, TABS_FILE]],
  ])
  // The board holds the new story beside the others.
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => [story.id, story.image.hash]), [
    ['atoms-badge--default', 'atoms-badge--default@pr'],
    ['atoms-pill--time', 'atoms-pill--time@pr'],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@pr'],
  ])
})

test('a new story the capture does not take (it found no such story) fails the gate as missing, and leaves the board as main\'s, with nothing new on it', { skip: NEEDS_DEPS }, async () => {
  const BADGE = 'components/atoms/badge/badge.tsx'
  const BADGE_STORIES = '.storybook/stories/atoms/badge.stories.tsx'
  const { app, hub, dir } = await prOnBaseline({
    change: (root) => {
      mkdirSync(path.join(root, 'components', 'atoms', 'badge'), { recursive: true })
      writeFileSync(path.join(root, BADGE), 'export const Badge = ({ label }: { label: string }) => <div>{label}</div>\n')
      writeFileSync(path.join(root, BADGE_STORIES), "import { Badge } from '../../../components/atoms/badge/badge'\n\nconst meta = { title: 'Atoms/Badge', component: Badge } as const\nexport default meta\n\nexport const Default = { args: { label: 'new' } }\n")
    },
  })
  const calls = []
  // The capture knows only main's two stories: asked for the Badge's, it takes nothing. Nobody can review the new screen.
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  // The capture took no state at all: the failure names both causes, the story index among them.
  assert.deepEqual([report.status, report.message.split('\n')], ['failed', [
    'mobile: the capture took no state on ios, which the gate asked for: it was not run there, or none of its selected stories is in the capture\'s story index: no stamp',
    'mobile: 1 state the gate captured ended missing, so nobody reviews it: no stamp',
    '  ios/atoms-badge--default: missing: the capture took no state on ios',
    'Fix its capture, or pass --allow-failed <id> for a state known to be flaky.',
  ]])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
  assert.deepEqual(calls, [captureArgs(hub, app, '^(?:atoms-badge--default)$')])
  assert.deepEqual(readJson(path.join(dir, 'recaptures', 'latest.json')).states, [])
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => [story.id, story.image.hash]), [
    ['atoms-pill--time', 'atoms-pill--time@main'],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main'],
  ])
})

test('a state the PR reaches that the capture does not take fails the gate as missing, is shown missing and left off the board: never main\'s image as the PR\'s', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const calls = []
  // The capture's story index holds no tabs: it takes the Pill alone.
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls, 'pr', ['atoms-pill--time']) }) })
  assert.deepEqual([report.status, report.message], ['failed', 'mobile: 1 state the gate captured ended missing, so nobody reviews it: no stamp\n  ios/molecules-toggletabs--first-active: missing: not in the capture\'s story index or not taken\nFix its capture, or pass --allow-failed <id> for a state known to be flaky.'])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
  assert.deepEqual(calls, [captureArgs(hub, app, ONLY_PILL_AND_TABS)])
  assert.deepEqual(readJson(path.join(dir, 'recaptures', 'latest.json')).states.map(recorded), [
    ['atoms-pill--time', 'atoms-pill--time@main', 'atoms-pill--time@pr', 'captured', true, [PILL]],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', null, 'missing', true, [PILL, TABS_FILE]],
  ])
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => [story.id, story.image.hash]), [['atoms-pill--time', 'atoms-pill--time@pr']])
  assert.deepEqual(readdirSync(path.join(dir, 'results', 'ios')), ['atoms-pill--time.json'])
})

test('a state failed and one missing are named together: the failure says "failed or missing"', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  // The Pill is taken and never settles; the tabs are not in the capture's story index.
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: failingCapture(dir, fakeCapture(dir, app, [], 'pr', ['atoms-pill--time']), { 'atoms-pill--time': NEVER_SETTLED }) }) })
  assert.deepEqual([report.status, report.message.split('\n')], ['failed', [
    'mobile: 2 states the gate captured ended failed or missing, so nobody reviews them: no stamp',
    '  ios/atoms-pill--time: timeout: the screen never settled',
    "  ios/molecules-toggletabs--first-active: missing: not in the capture\'s story index or not taken",
    'Fix their capture, or pass --allow-failed <id> for a state known to be flaky.',
  ]])
})

test('a story the capture\'s story index lacks fails as missing, saying it is not in the index or not taken', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  // The tabs' story is declared in the code, but the capture's story index lacks it.
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, [], 'pr', ['atoms-pill--time']) }) })
  assert.equal(report.status, 'failed')
  assert.match(report.message, /ios\/molecules-toggletabs--first-active: missing: not in the capture's story index or not taken/)
})

test('a platform the gate asked for that the capture did not take fails the gate: each reached state on it is missing, and the failure names the platform', { skip: NEEDS_DEPS }, async () => {
  // main's capture holds the tabs on iOS and Android; asked for both, the PR's capture takes iOS alone, and exits 0.
  const { app, hub, dir } = await prOnBaseline({ mainAndroid: [TABS_ID] })
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls, 'pr', undefined, ['ios']) }) })
  assert.deepEqual(calls.map((args) => args.includes('--platform')), [false])
  assert.deepEqual([report.status, report.message.split('\n')], ['failed', [
    'mobile: the capture took no state on android, which the gate asked for: it was not run there, or none of its selected stories is in the capture\'s story index: no stamp',
    'mobile: 1 state the gate captured ended missing, so nobody reviews it: no stamp',
    '  android/molecules-toggletabs--first-active: missing: the capture took no state on android',
    'Fix its capture, or pass --allow-failed <id> for a state known to be flaky.',
  ]])
})

test('a whole capture that takes no state on a platform the gate asked for fails the gate, though no state is selected (no baseline): --allow-failed does not let it through', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = hubOver(app)
  git(app, 'checkout', '-qb', 'first')
  rounderPill(app)
  git(app, 'commit', '-qam', 'first')
  // Captured whole, the capture is asked for iOS and Android; it takes iOS alone, and exits 0.
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, allowFailed: [TABS_ID], capture: fakeCapture(dir, app, [], 'pr', undefined, ['ios']) }) })
  assert.deepEqual([report.status, report.message.split('\n')], ['failed', [
    'mobile: the capture took no state on android, which the gate asked for: it was not run there, or the capture\'s story index has no story for it: no stamp',
    'Run the capture on every platform the gate asks for.',
  ]])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
})

test('a state declared as a route\'s (or a page) the capture does not take is missing as not taken, whatever its id: no story index is involved', () => {
  const after = { version: 1, commit: 'c', treeHash: 't', dirty: false, platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts: {} } }, stories: [] }
  // A story titled Route/Card has an id that starts as a route state's: its declared kind decides.
  const selected = [{ id: 'route-card--default', platforms: ['ios'], via: [] }, { id: 'settings-profile', platforms: ['ios'], via: [] }]
  const kind = (id) => (id === 'settings-profile' ? 'route' : 'story')
  const { missing } = sigma.checkSelected({ after, selected, asked: ['ios'], took: ['ios'], kind })
  assert.deepEqual(missing.map((state) => [state.key, state.why]), [
    ['ios/route-card--default', "not in the capture's story index or not taken"],
    ['ios/settings-profile', 'not taken'],
  ])
})

test('each asked platform the capture took no state on is not taken, though no selected state is on it', () => {
  const after = { version: 1, commit: 'c', treeHash: 't', dirty: false, platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts: {} } }, stories: [{ id: TABS_ID, platform: 'ios', status: 'captured' }] }
  const selected = [{ id: TABS_ID, platforms: ['ios'], via: [] }]
  assert.deepEqual(sigma.checkSelected({ after, selected, asked: ['ios', 'android'], took: ['ios'], kind: () => 'story' }), { missing: [], notTaken: ['android'] })
})

test('a web app\'s gate asks the capture for web: a capture that took a page on it is stamped', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = webHubOver()
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: webCapture(dir, app) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.equal(existsSync(path.join(app, '.sigma-green')), true)
})

test('a web app\'s gate fails when the capture took no state on web, though it exits 0', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = webHubOver()
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: webCapture(dir, app, []) }) })
  assert.deepEqual([report.status, report.message.split('\n')], ['failed', [
    "site: the capture took no state on web, which the gate asked for: it was not run there, or the capture's story index has no story for it: no stamp",
    'Run the capture on every platform the gate asks for.',
  ]])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
})

test('a capture config the gate cannot read fails the gate, naming it: the gate still gives a verdict', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub } = hubOver(app)
  const config = path.join(hub, 'sigma', 'mobile', 'capture.json')
  writeFileSync(config, '{ not json')
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(path.join(hub, 'sigma', 'captures', 'mobile'), app, calls) }) })
  assert.equal(report.status, 'failed')
  assert.match(report.message, new RegExp(`^mobile: cannot read the capture config at ${config.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: .+: no stamp$`))
  assert.deepEqual(calls, [])
})

test('the capture config the gate cannot read is named in the error, not taken for a native one', () => {
  assert.throws(() => sigma.capturesWeb('/nonexistent/sigma/capture.json'), { message: /^cannot read the capture config at \/nonexistent\/sigma\/capture\.json: / })
})

test('--allow-failed lets a reached state the capture does not find through: the gate stamps, and notes it', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const report = await sigma.runGate({ hub, ...gateOptions({ allowFailed: [TABS_ID], capture: fakeCapture(dir, app, [], 'pr', ['atoms-pill--time']) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(report.notes, [NEVER_CAPTURED, 'mobile: ios/molecules-toggletabs--first-active ended missing: not in the capture\'s story index or not taken; allowed by --allow-failed: the board shows it missing, and nobody reviews it'])
})

test('a state the capture would not find that the PR does not reach passes the gate: it is not asked for, and keeps main\'s capture', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline({ change: widerTabs })
  // The capture's story index holds no Pill; the PR reaches the tabs alone.
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, [], 'pr', [TABS_ID]) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => [story.id, story.image.hash]), [
    ['atoms-pill--time', 'atoms-pill--time@main'],
    [TABS_ID, `${TABS_ID}@pr`],
  ])
})

const PILL_AT_PR = ['atoms-pill--time', 'atoms-pill--time@main', 'atoms-pill--time@pr', 'captured', true, [PILL]]
const TABS_AT_PR = ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', 'molecules-toggletabs--first-active@pr', 'captured', true, [PILL, TABS_FILE]]
const BOTH_AT_PR = [
  ['atoms-pill--time', 'atoms-pill--time@pr'],
  ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@pr'],
]

test('a capture that stops is resumed once in the same run, keeping what it took: the gate stamps once it ends', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: stoppingCapture(dir, app, calls, { stops: [1] }) }) })
  assert.equal(report.status, 'stamped', report.message)
  const args = captureArgs(hub, app, ONLY_PILL_AND_TABS)
  assert.deepEqual(calls, [args, 'took atoms-pill--time', [...args, '--resume'], 'took molecules-toggletabs--first-active'])
  assert.deepEqual(readJson(path.join(dir, 'recaptures', 'latest.json')).states.map(recorded), [PILL_AT_PR, TABS_AT_PR])
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => [story.id, story.image.hash]), BOTH_AT_PR)
})

test('a gate whose capture stops twice fails; the next run of the same code resumes it against the baseline: what it took is kept, not captured again', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out } = await prOnBaseline()
  const args = captureArgs(hub, app, ONLY_PILL_AND_TABS)
  const first = []
  const failed = await sigma.runGate({ hub, ...gateOptions({ capture: stoppingCapture(dir, app, first, { stops: [1, 0] }) }) })
  assert.deepEqual([failed.status, failed.message], ['failed', 'mobile: the capture failed (exit 1): no stamp'])
  assert.deepEqual(first, [args, 'took atoms-pill--time', [...args, '--resume']])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
  // What the stopped capture took is in its feature's capture folder, never the baseline.
  assert.deepEqual(readJson(path.join(dir, 'pictures.json')), { version: 2, feature: 'pill-colour' })
  assert.deepEqual(readdirSync(path.join(dir, 'images')), ['atoms-pill--time@pr.png'])
  assert.equal(existsSync(path.join(out, 'baseline', 'mobile', 'images')), false)
  const second = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: stoppingCapture(dir, app, second) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(second, [[...args, '--resume'], 'took molecules-toggletabs--first-active'])
  assert.deepEqual(readJson(path.join(dir, 'recaptures', 'latest.json')).states.map(recorded), [PILL_AT_PR, TABS_AT_PR])
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => [story.id, story.image.hash]), BOTH_AT_PR)
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), ['atoms-pill--time@pr.png', 'molecules-toggletabs--first-active@pr.png'])
})

/** Every file under `dir` whose name ends in one of `extensions`, relative to it. */
const filesEndingIn = (dir, extensions) => readdirSync(dir, { recursive: true }).map(String).filter((file) => extensions.some((extension) => file.endsWith(extension))).sort()

test('after a gate run and a baseline refresh, the baseline holds no picture and no clip: trees and tree hashes only', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out } = await prOnBaseline()
  // The PR's capture takes pictures and a clip.
  const withClip = (capture) => async (args) => {
    const exit = await capture(args)
    mkdirSync(path.join(dir, 'clips'), { recursive: true })
    writeFileSync(path.join(dir, 'clips', 'atoms-pill--time@pr.mp4'), 'a clip')
    return exit
  }
  const gate = await sigma.runGate({ hub, ...gateOptions({ capture: withClip(fakeCapture(dir, app, [])) }) })
  assert.equal(gate.status, 'stamped', gate.message)
  const base = path.join(out, 'baseline', 'mobile')
  assert.deepEqual(filesEndingIn(base, ['.png', '.mp4']), [])
  assert.deepEqual(filesEndingIn(dir, ['.mp4']), ['clips/atoms-pill--time@pr.mp4'])
  // The PR merges; the refresh brings the baseline up to main.
  git(app, 'checkout', '-q', 'main')
  git(app, 'merge', '-q', '--no-ff', '-m', 'merge the change', 'pill-colour')
  const refresh = await sigma.runBaselineRefresh({ hub, app: null, ref: 'main', lockWait: 0, lockDir: path.join(mkdtempSync(path.join(tmpdir(), 'sigma-refresh-lock-')), 'gate.lock'), pid: process.pid, capture: withClip(fakeCapture(dir, app, [], 'main2')), now: () => AT, log: () => {} })
  assert.equal(refresh.status, 'done', refresh.message)
  assert.deepEqual(filesEndingIn(base, ['.png', '.mp4']), [])
  assert.deepEqual(readdirSync(base).sort(), ['baseline.json', 'catalog.json', 'manifest.json', 'results', 'tree-hashes.json', 'trees'])
  // The tree hashes are main's after the merge.
  assert.deepEqual(readJson(path.join(base, 'tree-hashes.json')), {
    'ios/atoms-pill--time': stateTreeHash(stateTree('atoms-pill--time', 'main2')),
    'ios/molecules-toggletabs--first-active': stateTreeHash(stateTree('molecules-toggletabs--first-active', 'main2')),
  })
})

test('a stopped capture is started over, not resumed, once the capture config changed: the journal does not say which config took a state', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const args = captureArgs(hub, app, ONLY_PILL_AND_TABS)
  await sigma.runGate({ hub, ...gateOptions({ capture: stoppingCapture(dir, app, [], { stops: [1, 0] }) }) })
  const configFile = path.join(hub, 'sigma', 'mobile', 'capture.json')
  writeFileSync(configFile, JSON.stringify({ ...readJson(configFile), devices: { ios: 'iPhone 19 Pro', android: 'example_api36' } }))
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: stoppingCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(calls, [args, 'took atoms-pill--time', 'took molecules-toggletabs--first-active'])
})

test('with --full and no baseline, a gate whose capture stopped is resumed by the next run of the same code, captured whole', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = hubOver(app)
  git(app, 'checkout', '-qb', 'first')
  rounderPill(app)
  git(app, 'commit', '-qam', 'first')
  const args = captureArgs(hub, app)
  const first = []
  const failed = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: stoppingCapture(dir, app, first, { stops: [1, 0] }) }) })
  assert.deepEqual([failed.status, first], ['failed', [args, 'took atoms-pill--time', [...args, '--resume']]])
  const second = []
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: stoppingCapture(dir, app, second) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(second, [[...args, '--resume'], 'took molecules-toggletabs--first-active'])
  for (const platform of ['ios', 'android']) assert.deepEqual(on(platform, readJson(path.join(dir, 'manifest.json')).stories).map((story) => [story.id, story.image.hash]), BOTH_AT_PR)
})

/**
 * main's baseline holding a state neither its catalog nor any code ties to a file (a probe the
 * capture took, its story since gone from the index): a copy of the Pill's capture under another id.
 */
function addUnmapped(out) {
  const base = path.join(out, 'baseline', 'mobile')
  const manifest = readJson(path.join(base, 'manifest.json'))
  const pill = manifest.stories.find((entry) => entry.id === 'atoms-pill--time')
  const probe = { ...pill, id: 'tools-probe--boxes', title: 'Tools/Probe', name: 'Boxes', level: 'tools', tree: 'trees/ios/tools-probe--boxes.json' }
  writeFileSync(path.join(base, 'manifest.json'), JSON.stringify({ ...manifest, stories: [...manifest.stories, probe] }))
  writeFileSync(path.join(base, 'results', 'ios', 'tools-probe--boxes.json'), JSON.stringify({ ...readJson(path.join(base, 'results', 'ios', 'atoms-pill--time.json')), ...probe }))
  writeFileSync(path.join(base, probe.tree), JSON.stringify({ ...readJson(path.join(base, pill.tree)), storyId: probe.id }))
}

test('a PR that reaches a state main\'s catalog knows and its board never captured says so: it is not captured, as it is no new state', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(calls, [captureArgs(hub, app, ONLY_PILL_AND_TABS)])
  assert.deepEqual(report.notes, [NEVER_CAPTURED])
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => story.id), ['atoms-pill--time', 'molecules-toggletabs--first-active'])
})

test('a state main\'s board holds that no file is tied to is named in a note: no change reaches it, so it keeps main\'s capture', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out } = await prOnBaseline({ change: widerTabs })
  addUnmapped(out)
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, []) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(report.notes, [
    "mobile: main's board holds tools-probe--boxes, which neither its catalog nor the code at HEAD ties to a file: no change reaches it, so it keeps main's capture.",
    // The home screen renders the feed, made of the tabs.
    "mobile: the PR reaches screens-home--default, which main's board never captured: not captured, and not on this board. To add it, main needs a full capture, and only a person can ask for one: sigma baseline --refresh --full.",
  ])
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => [story.id, story.image.hash]), [
    ['atoms-pill--time', 'atoms-pill--time@main'],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@pr'],
    ['tools-probe--boxes', 'atoms-pill--time@main'],
  ])
})

/** A PR whose change reaches the tabs alone, gated once against the baseline: the Pill is carried into the PR's code version, never captured from it. */
async function gatedOnce() {
  const pr = await prOnBaseline({ change: widerTabs })
  const report = await sigma.runGate({ hub: pr.hub, ...gateOptions({ capture: stoppingCapture(pr.dir, pr.app, []) }) })
  assert.equal(report.status, 'stamped', report.message)
  rmSync(path.join(pr.app, '.sigma-green'))
  // The baseline gone: the same code is captured whole next, as a person asks.
  rmSync(path.join(pr.out, 'baseline'), { recursive: true })
  return pr
}

test('a capture that ended is not resumed: the next run of the same code takes every state again, not the ones a board carried into its code version', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await gatedOnce()
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: stoppingCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(calls, [captureArgs(hub, app), 'took atoms-pill--time', 'took molecules-toggletabs--first-active'])
  for (const platform of ['ios', 'android']) assert.deepEqual(on(platform, readJson(path.join(dir, 'manifest.json')).stories).map((story) => [story.id, story.image.hash]), BOTH_AT_PR)
})

test('a whole capture that starts over and stops is resumed with only what it took: a state carried into its code version earlier is taken again', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await gatedOnce()
  const calls = []
  // It stops before taking anything, then is resumed in the run.
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: stoppingCapture(dir, app, calls, { stops: [0] }) }) })
  assert.equal(report.status, 'stamped', report.message)
  const args = captureArgs(hub, app)
  assert.deepEqual(calls, [args, [...args, '--resume'], 'took atoms-pill--time', 'took molecules-toggletabs--first-active'])
  for (const platform of ['ios', 'android']) assert.deepEqual(on(platform, readJson(path.join(dir, 'manifest.json')).stories).map((story) => [story.id, story.image.hash]), BOTH_AT_PR)
})

test('changesSince names each change against a commit with git\'s status, a rename with the name it had; textAt reads a file as it was at a commit', () => {
  const app = appRepo()
  const main = git(app, 'rev-parse', 'HEAD')
  const before = readFileSync(path.join(app, PILL), 'utf8')
  git(app, 'mv', PILL, 'components/atoms/pill/pill-view.tsx')
  writeFileSync(path.join(app, 'components/atoms/pill/index.ts'), 'export * from "./pill-view";\n')
  writeFileSync(path.join(app, 'README.md'), '# app\n')
  rmSync(path.join(app, '.storybook/stories/molecules/toggle-tabs-story.stories.tsx'))
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'the change')
  assert.deepEqual(sigma.changesSince(app, main), [
    { status: 'D', file: '.storybook/stories/molecules/toggle-tabs-story.stories.tsx' },
    { status: 'A', file: 'README.md' },
    { status: 'M', file: 'components/atoms/pill/index.ts' },
    { status: 'R', file: 'components/atoms/pill/pill-view.tsx', from: PILL },
  ])
  assert.deepEqual([sigma.textAt(app, main, PILL), sigma.textAt(app, main, 'README.md')], [before, null])
  assert.equal(sigma.changesSince(app, '0000000000000000000000000000000000000000'), null)
})

test('changesSince and textAt read a path git would quote (a non-ASCII letter, a quote, a tab, a space) as the path itself', () => {
  const app = appRepo()
  const ACCENT = 'components/atoms/café.tsx'
  const QUOTE = 'components/atoms/we"ird.tsx'
  const TAB = 'components/atoms/tab\tname.tsx'
  const SPACE = 'components/atoms/sp ace.tsx'
  for (const file of [ACCENT, QUOTE, TAB]) writeFileSync(path.join(app, file), `export const before = ${JSON.stringify(file)}\n`)
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'odd names')
  const main = git(app, 'rev-parse', 'HEAD')
  writeFileSync(path.join(app, ACCENT), 'export const after = 1\n')
  git(app, 'mv', QUOTE, SPACE)
  rmSync(path.join(app, TAB))
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'the change')
  assert.deepEqual(sigma.changesSince(app, main), [
    { status: 'M', file: ACCENT },
    { status: 'R', file: SPACE, from: QUOTE },
    { status: 'D', file: TAB },
  ])
  assert.deepEqual([ACCENT, QUOTE, TAB].map((file) => sigma.textAt(app, main, file)), [ACCENT, QUOTE, TAB].map((file) => `export const before = ${JSON.stringify(file)}\n`))
})

test('a story the PR deletes: its state is dropped from the board and recorded gone against the baseline, and nothing is captured', { skip: NEEDS_DEPS }, async () => {
  const TABS_STORIES = '.storybook/stories/molecules/toggle-tabs-story.stories.tsx'
  const { app, hub, dir, out } = await prOnBaseline({ change: (root) => rmSync(path.join(root, TABS_STORIES)) })
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual([report.apps, report.notes, calls], [[{ name: 'mobile', mode: 'recapture' }], [], []])
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual(record.files, [TABS_STORIES])
  assert.deepEqual(record.states.map(recorded), [['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', null, 'gone', true, [TABS_STORIES]]])
  // The board keeps main's Pill and no longer holds the tabs.
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((story) => [story.id, story.image.hash]), [['atoms-pill--time', 'atoms-pill--time@main']])
  assert.deepEqual(readdirSync(path.join(dir, 'results', 'ios')), ['atoms-pill--time.json'])
  // The board of all apps has no Changed section to open on (spec D10): the record is the changes canvas's.
  assert.deepEqual(readJson(path.join(out, 'board.json')).apps.map((entry) => [entry.name, 'changed' in entry, 'pr' in entry]), [['mobile', false, false]])
  assert.equal(sigma.parseStamp(readFileSync(path.join(app, '.sigma-green'), 'utf8')).tree, git(app, 'rev-parse', 'HEAD^{tree}'))
})

test('a file the PR renames is reached under both names: only what reaches it is captured again', { skip: NEEDS_DEPS }, async () => {
  const PILL_VIEW = 'components/atoms/pill/pill-view.tsx'
  const PILL_INDEX = 'components/atoms/pill/index.ts'
  const { app, hub, dir } = await prOnBaseline({
    change: (root) => {
      git(root, 'mv', PILL, PILL_VIEW)
      writeFileSync(path.join(root, PILL_INDEX), 'export * from "./pill-view";\n')
      widerTabs(root)
    },
  })
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual([report.apps, report.notes], [[{ name: 'mobile', mode: 'recapture' }], [NEVER_CAPTURED]])
  assert.deepEqual(calls, [captureArgs(hub, app, ONLY_PILL_AND_TABS)])
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual(record.files, [PILL_INDEX, PILL_VIEW, PILL, TABS_FILE])
  assert.deepEqual(record.states.map(recorded), [
    ['atoms-pill--time', 'atoms-pill--time@main', 'atoms-pill--time@pr', 'captured', true, [PILL_INDEX, PILL_VIEW, PILL]],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', 'molecules-toggletabs--first-active@pr', 'captured', true, [PILL_INDEX, PILL_VIEW, PILL, TABS_FILE]],
  ])
})

test('a file no state reaches that --accept names (read, and found to draw nothing) captures only what the PR reaches, said in a note; an --accept no change needed is noted too', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline({
    change: (root) => {
      pillColour(root)
      writeFileSync(path.join(root, 'babel.config.js'), "module.exports = { presets: ['babel-preset-expo'] }\n")
    },
  })
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls), accept: ['babel.config.js', 'metro.config.js'] }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(report.apps, [{ name: 'mobile', mode: 'recapture' }])
  assert.deepEqual(calls, [captureArgs(hub, app, ONLY_PILL_AND_TABS)])
  assert.deepEqual(report.notes, [
    NEVER_CAPTURED,
    'mobile: the PR changes babel.config.js, which no captured state is known to reach and which --accept says draws nothing: not captured for it',
    '--accept metro.config.js: no app needed it, the PR changing no such file that no captured state reaches',
  ])
  assert.deepEqual(readJson(path.join(dir, 'recaptures', 'latest.json')).files, ['babel.config.js', PILL, TABS_FILE])
})

test('with --full, a PR that adds a file no state reaches (a Babel config) is captured whole, its record against every state of the baseline', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, mainCommit } = await prOnBaseline({
    change: (root) => {
      pillColour(root)
      writeFileSync(path.join(root, 'babel.config.js'), "module.exports = { presets: ['babel-preset-expo'] }\n")
    },
  })
  const calls = []
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(report.apps, [{ name: 'mobile', mode: 'whole' }])
  assert.deepEqual(report.notes, ['mobile: captured whole, as --full asked'])
  assert.deepEqual(calls, [captureArgs(hub, app)])
  // Its record still compares every state with main's baseline.
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual([record.baseline.commit, record.files], [mainCommit, ['babel.config.js', PILL, TABS_FILE]])
  assert.deepEqual(onIos(record.states).map(recorded), [
    ['atoms-pill--time', 'atoms-pill--time@main', 'atoms-pill--time@pr', 'captured', true, [PILL]],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', 'molecules-toggletabs--first-active@pr', 'captured', true, [PILL, TABS_FILE]],
  ])
  // On Android, which main's baseline never captured, each state has no before.
  assert.deepEqual(on('android', record.states).map(recorded), [
    ['atoms-pill--time', null, 'atoms-pill--time@pr', 'captured', true, [PILL]],
    ['molecules-toggletabs--first-active', null, 'molecules-toggletabs--first-active@pr', 'captured', true, [PILL, TABS_FILE]],
  ])
  // main's pictures are deleted: only the PR's, its branch checked out, are in place.
  assert.equal(existsSync(path.join(dir, 'features')), false)
  assert.deepEqual(readdirSync(path.join(dir, 'images')).sort(), ['atoms-pill--time@pr.png', 'molecules-toggletabs--first-active@pr.png'])
  assert.deepEqual(readJson(path.join(dir, 'pictures.json')), { version: 2, feature: 'pill-colour' })
})

test('a PR that modifies a file no captured state is known to reach (package.json) stops the gate, and is captured whole only with --full; docs and repo meta never stop it', { skip: NEEDS_DEPS }, async () => {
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
  assert.deepEqual(quiet.notes, [NEVER_CAPTURED])
  assert.deepEqual(calls.map((args) => args.includes('--only')), [true])

  // A dependency bump reaches no state through an import, and may change every screen.
  writeFileSync(path.join(app, 'package.json'), '{ "name": "app", "dependencies": { "ui-kit": "2.0.0" } }\n')
  git(app, 'commit', '-qam', 'bump')
  const stopped = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, calls) }) })
  assert.deepEqual([stopped.status, stopped.message.split('\n').slice(0, 2), calls.length], ['refused', ['mobile: the PR changes 1 file that Sigma cannot tie to a story, and that may change what is drawn: no capture, no stamp.', '  package.json'], 1])
  const report = await sigma.runGate({ hub, ...gateOptions({ full: true, capture: fakeCapture(dir, app, calls) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(report.apps, [{ name: 'mobile', mode: 'whole' }])
  assert.deepEqual(report.notes, ['mobile: captured whole, as --full asked'])
  assert.deepEqual(calls.slice(1), [captureArgs(hub, app)])
  // Its record still compares every state with main's baseline.
  const record = readJson(path.join(dir, 'recaptures', 'latest.json'))
  assert.deepEqual(record.baseline, { ref: 'main', commit: mainCommit, at: '2026-12-03T09:30:00.000Z' })
  assert.deepEqual(record.files, ['.gitignore', 'README.md', PILL, TABS_FILE, 'package.json'])
  assert.deepEqual(onIos(record.states).map((state) => [state.id, drawnBy(state.id, state.trees.before), drawnBy(state.id, state.trees.after), state.changed]), [
    ['atoms-pill--time', 'atoms-pill--time@main', 'atoms-pill--time@pr', true],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main', 'molecules-toggletabs--first-active@pr', true],
  ])
  assert.deepEqual(on('android', record.states).map((state) => [state.id, drawnBy(state.id, state.trees.before), drawnBy(state.id, state.trees.after), state.changed]), [
    ['atoms-pill--time', null, 'atoms-pill--time@pr', true],
    ['molecules-toggletabs--first-active', null, 'molecules-toggletabs--first-active@pr', true],
  ])
})

test('gh missing: the badges are skipped with a note, and the gate still stamps', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await prOnBaseline()
  const report = await sigma.runGate({ hub, ...gateOptions({ capture: fakeCapture(dir, app, []), gh: async () => ({ code: null, stdout: '', stderr: '', missing: true }) }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(readJson(path.join(dir, 'others.json')).skipped, ['gh is not installed: other open PRs were not listed'])
  assert.deepEqual(report.notes, [NEVER_CAPTURED, 'mobile: gh is not installed: other open PRs were not listed'])
  assert.deepEqual(report.warnings, [])
})

test('`sigma gate` with no baseline starts no capture: it exits 1, and says how many stories and the command', { skip: NEEDS_DEPS }, () => {
  const app = appRepo()
  const { hub, dir } = hubOver(app)
  const lockDir = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-gate-lock-')), 'gate.lock')
  const result = spawnSync(process.execPath, [SIGMA, 'gate', '--hub', hub], { encoding: 'utf8', env: { ...process.env, SIGMA_GATE_LOCK_DIR: lockDir, SIGMA_GH: '/nonexistent/gh' } })
  assert.deepEqual(
    [result.status, result.stdout, result.stderr],
    [1, '', `sigma gate: mobile: no baseline, so Sigma cannot tell what the PR changes: no capture, no stamp.\nO${askForFull(hub)}\nBetter, once, on main: sigma capture --full, sigma build, then sigma baseline. Each PR is then compared with it.\n`],
  )
  assert.deepEqual([existsSync(dir), existsSync(lockDir)], [false, false], 'nothing captured, and the lock let go')
})

test('`sigma gate` prints what it did and the stamp; a bad call prints its usage', { skip: NEEDS_DEPS }, async () => {
  const { app, hub } = await prOnBaseline()
  // The CLI captures through `sigma capture`: an app with no capture config cannot be gated, said plainly.
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ ...readJson(path.join(hub, 'grimoire.config.json')), sigma: { ...readJson(path.join(hub, 'grimoire.config.json')).sigma, apps: [{ ...readJson(path.join(hub, 'grimoire.config.json')).sigma.apps[0], capture: null }] } }))
  const lockDir = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-gate-lock-')), 'gate.lock')
  const result = spawnSync(process.execPath, [SIGMA, 'gate', '--hub', hub], { encoding: 'utf8', env: { ...process.env, SIGMA_GATE_LOCK_DIR: lockDir, SIGMA_GH: '/nonexistent/gh' } })
  assert.deepEqual([result.status, result.stderr], [1, 'sigma gate: mobile has no capture config in the sigma block: nothing to gate\n'])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)
  // --allow-failed is taken, as many times as given, before anything runs.
  const allowed = spawnSync(process.execPath, [SIGMA, 'gate', '--hub', hub, '--allow-failed', 'atoms-pill--time', '--allow-failed', 'atoms-pill--xp'], { encoding: 'utf8', env: { ...process.env, SIGMA_GATE_LOCK_DIR: lockDir, SIGMA_GH: '/nonexistent/gh' } })
  assert.deepEqual([allowed.status, allowed.stderr], [1, 'sigma gate: mobile has no capture config in the sigma block: nothing to gate\n'])
  // So is --accept, its files comma-separated, as many times as given.
  const accepted = spawnSync(process.execPath, [SIGMA, 'gate', '--hub', hub, '--accept', 'babel.config.js,app.json', '--accept', 'ios/Podfile'], { encoding: 'utf8', env: { ...process.env, SIGMA_GATE_LOCK_DIR: lockDir, SIGMA_GH: '/nonexistent/gh' } })
  assert.deepEqual([accepted.status, accepted.stderr], [1, 'sigma gate: mobile has no capture config in the sigma block: nothing to gate\n'])
  // So is --full, wherever it stands.
  const full = spawnSync(process.execPath, [SIGMA, 'gate', '--full', '--hub', hub], { encoding: 'utf8', env: { ...process.env, SIGMA_GATE_LOCK_DIR: lockDir, SIGMA_GH: '/nonexistent/gh' } })
  assert.deepEqual([full.status, full.stderr], [1, 'sigma gate: mobile has no capture config in the sigma block: nothing to gate\n'])
  const usage = 'usage: sigma gate --hub <dir> [--app <name>] [--lock-wait <seconds>] [--allow-failed <id>]... [--accept <file>[,<file>…]] [--check <state>[,<state>…]|none --why <text> | --full]\n'
  for (const args of [['--hub'], ['--hub', hub, '--allow-failed'], ['--hub', hub, '--accept', 'babel.config.js,'], ['--hub', hub, '--check', 'a'], ['--hub', hub, '--why', 'a reason'], ['--hub', hub, '--check', 'a,', '--why', 'a reason'], ['--hub', hub, '--check', 'a', '--why', ' '], ['--hub', hub, '--check', 'a', '--why', 'a reason', '--full']]) {
    const bad = spawnSync(process.execPath, [SIGMA, 'gate', ...args], { encoding: 'utf8' })
    assert.deepEqual([bad.status, bad.stderr], [2, usage])
  }
})
