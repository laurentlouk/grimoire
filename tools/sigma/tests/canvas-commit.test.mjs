// grimoire · tests for the app's canvas committed to the hub (spec D6): `sigma canvas --pr`, which
// says how many states a PR's gate capture changes on the canvas and, after the owner's yes, writes
// them and makes one local hub commit; and `sigma baseline --refresh`, the safety net after a merge,
// which redraws the canvas from main by tree hash and commits what changed, once.
//   Run:  node tools/sigma/tests/canvas-commit.test.mjs
// The app and the hub are real git repos in temporary folders; the capture is a fake (no device), and
// the hub's capture config names no asset CDN, so nothing is fetched.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, sigma } from './support.mjs'
import { changeCode, failingCapture, fakeGh, git, hubOver, readJson, rounderPill } from './gate-support.mjs'
import { AT, DRAWN_HOME, TREES, bytesUnder, briefIn, drawAll, init, initApp, initCapture, redraw } from './canvas-support.mjs'

const HOME = 'app/home.tsx'
const ARTBOARD = 'screens/project/screens-home--default.dc.html'
const REFRESH_AT = new Date('2026-12-12T08:00:00.000Z')

/** No test reaches the network: the hub names no asset CDN, so no image is fetched. */
const noFetch = async (url) => {
  throw new Error(`no fetch expected: ${url}`)
}

/** The trees of the home screen with its pill reading `home 13`: what the change below draws. */
const WARMER = structuredClone(TREES)
WARMER['screens-home--default'].children[2].children[0].text = 'home 13'

/** The home screen's change, committed on the branch the app repo is on. */
function warmHome(app, message = 'warmer home') {
  changeCode(app, HOME, '<Pill label="home', '<Pill label="home, warm')
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', message)
}

/** A capture of the app's HEAD, as `sigma capture --only` writes it: the matching states drawn from `trees`, the manifest stamped with HEAD. */
const captureAtHead = (dir, app, trees, calls = []) => async (args) => {
  const exit = await redraw(dir, calls, trees)(args)
  const file = path.join(dir, 'manifest.json')
  writeFileSync(file, `${JSON.stringify({ ...readJson(file), commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false })}\n`)
  return exit
}

/** A hub repo: what the owner's hub tracks committed, its captures ignored. */
function hubRepo(hub) {
  writeFileSync(path.join(hub, '.gitignore'), '/sigma/captures/\n')
  git(hub, 'init', '-q', '-b', 'main')
  git(hub, 'config', 'user.name', 't')
  git(hub, 'config', 'user.email', 't@example.com')
  git(hub, 'config', 'commit.gpgsign', 'false')
  git(hub, 'add', '.')
  git(hub, 'commit', '-qm', 'hub')
}

/** main initialised (its canvas written, the home screen and the pill's story drawn by the model pass), its board built and its baseline recorded; the hub in git unless `inGit` is false. */
async function canvasHub({ inGit = true } = {}) {
  const app = initApp()
  const { hub, dir, out } = hubOver(app)
  await init(hub, initCapture(dir, app, []), { fetch: noFetch })
  drawAll(hub)
  sigma.runInitCleanup({ hub, app: null })
  await sigma.runHubBuild({ hub })
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => new Date(AT), fetch: noFetch })
  if (inGit) hubRepo(hub)
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  return { app, hub, dir, out, design, main: bytesUnder(design) }
}

const refreshOptions = (overrides) => ({
  app: null,
  ref: 'main',
  lockWait: 0,
  lockDir: path.join(mkdtempSync(path.join(tmpdir(), 'sigma-canvas-lock-')), 'gate.lock'),
  pid: process.pid,
  capture: async () => {
    throw new Error('no capture expected')
  },
  now: () => REFRESH_AT,
  log: () => {},
  fetch: noFetch,
  ...overrides,
})

/** The gate run on the PR's branch, with a capture that draws `trees`; `allowFailed` as `--allow-failed` gives it. */
async function gated({ app, hub, dir }, trees = WARMER, allowFailed = []) {
  const report = await sigma.runGate({ hub, ...refreshOptions({ allowFailed, capture: captureAtHead(dir, app, trees), gh: fakeGh([]), exec: async () => ({ code: 0, stdout: '', stderr: '' }), now: () => new Date('2026-12-11T09:00:00.000Z') }) })
  assert.equal(report.status, 'stamped', report.message)
}

/** `sigma canvas` run as the owner runs it. */
const canvasCli = (hub, ...args) => {
  const result = spawnSync(process.execPath, [SIGMA, 'canvas', '--hub', hub, ...args], { encoding: 'utf8' })
  return [result.status, result.stdout, result.stderr]
}

/** The hub's last commit: its subject and the files it changed. */
const lastCommit = (hub) => {
  const [subject, ...files] = git(hub, 'show', '--name-only', '--format=%s', 'HEAD').split('\n').filter((line) => line !== '')
  return { subject, files }
}
const commitCount = (hub) => Number(git(hub, 'rev-list', '--count', 'HEAD'))
/** The files under the design folder whose bytes differ from `was`. */
const differing = (design, was) => {
  const is = bytesUnder(design)
  return [...new Set([...is.keys(), ...was.keys()])].filter((file) => !is.get(file)?.equals(was.get(file) ?? Buffer.alloc(0))).sort()
}

/** What a change of the home screen's text writes: its artboard, to draw again, sigma.json's tree hash for it, and its kept tree. */
const HOME_TREE = 'trees/screens-home--default.json'
const HOME_FILES = [ARTBOARD, 'sigma.json', HOME_TREE]
/** The text that change is of: the drawing (DRAWN_HOME) holds no element of it, so a model draws it again. */
const HOME_TEXT = 'sigma://mobile/ios/screens-home--default#Home:RCTView/Pill:RCTView/Text:RCTText'
const inHub = (files) => files.map((file) => `sigma/design/mobile/${file}`)
const TO_DRAW = 'data-sigma-draw="to draw"'

test('a refresh after a merge rewrites exactly the artboards whose tree changed, from main, to draw again with a brief, and makes one hub commit naming the app commit', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out, design, main } = await canvasHub()
  const from = git(app, 'rev-parse', 'HEAD')
  warmHome(app, 'merged: warmer home')
  const to = git(app, 'rev-parse', 'HEAD')
  const before = commitCount(hub)
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: captureAtHead(dir, app, WARMER) }) })
  assert.equal(report.status, 'done', report.message)
  assert.deepEqual(report.apps, [{ name: 'mobile', refreshed: path.join(out, 'baseline', 'mobile'), from, to, mode: 'recapture', captured: ['screens-home--default'], gone: [] }])
  assert.deepEqual(report.canvas, [{ name: 'mobile', changed: ['screens-home--default'], written: HOME_FILES, removed: [], toDraw: ['screens-home--default'] }])
  assert.deepEqual(differing(design, main), HOME_FILES)
  // What the model drew is of the old tree: the artboard is to draw again, its brief of main's new tree.
  assert.equal(readFileSync(path.join(design, ARTBOARD), 'utf8').includes(TO_DRAW), true)
  // The brief is in the capture folder the refresh drew from: main's baseline.
  assert.equal(briefIn(path.join(out, 'baseline', 'mobile'), 'screens-home--default').tree.some((line) => line.text === 'home 13'), true)
  const message = `sigma: canvas of mobile at ${to.slice(0, 7)} (main)`
  assert.deepEqual(report.commit, { committed: git(hub, 'rev-parse', 'HEAD'), message, files: inHub(HOME_FILES) })
  assert.equal(commitCount(hub), before + 1)
  assert.deepEqual(lastCommit(hub), { subject: message, files: inHub(HOME_FILES) })
  assert.equal(git(hub, 'status', '--porcelain'), '')
})

test('a refresh whose capture leaves a screen failed never keeps its stale artboard: the canvas drops it and notes the failure in its place, and the refresh says so', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design } = await canvasHub()
  warmHome(app, 'merged: warmer home')
  const capture = failingCapture(dir, captureAtHead(dir, app, WARMER), { 'screens-home--default': 'the screen never settled' })
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture }) })
  assert.equal(report.status, 'done', report.message)
  assert.deepEqual(report.notes, [
    'mobile: ios/screens-home--default ended failed (timeout: the screen never settled): the baseline records it failed, with no tree. A PR that reaches it has no before to compare with, and the canvas draws a note saying why, not an artboard.',
  ])
  // The home screen alone showed the texture, so the system drops it too: what matters here is the artboard.
  const [drawn] = report.canvas
  assert.deepEqual([drawn.changed, drawn.removed.includes(ARTBOARD), ['screens/project/canvas.json', 'sigma.json'].every((file) => drawn.written.includes(file))], [['screens-home--default'], true, true])
  // main's old artboard is gone; the page says why in its place.
  assert.equal(existsSync(path.join(design, ARTBOARD)), false)
  const canvas = readJson(path.join(design, 'screens', 'project', 'canvas.json'))
  assert.deepEqual(Object.keys(canvas.boards), [])
  assert.deepEqual(Object.values(canvas.notes).map((note) => note.text), ['Not captured, so not drawn:\n- /home · Default: failed on ios (timeout: the screen never settled)'])
  const record = readJson(path.join(design, 'sigma.json'))
  assert.deepEqual([record.states.some((state) => state.id === 'screens-home--default'), record.uncaptured.find((state) => state.id === 'screens-home--default')], [false, { id: 'screens-home--default', why: 'failed on ios (timeout: the screen never settled)' }])
})

test('a refresh that changes no tree writes nothing and makes no commit: main already current, or a merge that reaches no screen', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design, main } = await canvasHub()
  const head = git(hub, 'rev-parse', 'HEAD')
  const current = await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) })
  assert.deepEqual([current.status, current.canvas, current.commit], ['done', [{ name: 'mobile', changed: [], written: [], removed: [], toDraw: [] }], null])
  writeFileSync(path.join(app, 'README.md'), '# app\n')
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'docs')
  const docs = await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) })
  assert.deepEqual([docs.status, docs.apps[0].mode, docs.canvas, docs.commit], ['done', 'recapture', [{ name: 'mobile', changed: [], written: [], removed: [], toDraw: [] }], null])
  assert.deepEqual(differing(design, main), [])
  assert.equal(git(hub, 'rev-parse', 'HEAD'), head)
})

test('sigma canvas --pr says how many states the gate capture changes, writes nothing; with --write --commit it writes them and makes one hub commit naming the PR', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design, main } = await canvasHub()
  git(app, 'checkout', '-qb', 'home-warmer')
  warmHome(app)
  const head = git(app, 'rev-parse', 'HEAD').slice(0, 7)
  // No gate yet: it says so, and land does not ask.
  assert.deepEqual(canvasCli(hub, '--pr', 'home-warmer'), [1, `mobile: no gate capture of home-warmer at ${head}: run sigma gate on it first\n`, ''])
  await gated({ app, hub, dir: path.join(hub, 'sigma', 'captures', 'mobile') })
  const said = `mobile: home-warmer at ${head}, as the gate captured it: the canvas changes on 1 screen: screens-home--default\n`
  assert.deepEqual(canvasCli(hub, '--pr', 'home-warmer'), [0, said, ''])
  assert.deepEqual(differing(design, main), [])
  const before = commitCount(hub)
  const message = `sigma: canvas of mobile at ${head} (home-warmer)`
  const [status, stdout, stderr] = canvasCli(hub, '--pr', 'home-warmer', '--write', '--commit')
  const sha = git(hub, 'rev-parse', 'HEAD')
  assert.deepEqual([status, stdout, stderr], [0, `${said}mobile: wrote 3 files and removed 0 in sigma/design/mobile/; to draw by the model pass: screens-home--default (${HOME_TEXT} changed, and the drawing has no element of it)\ncommitted ${sha.slice(0, 7)} in ${hub}: ${message}\n`, ''])
  assert.equal(commitCount(hub), before + 1)
  assert.deepEqual(lastCommit(hub), { subject: message, files: inHub(HOME_FILES) })
  assert.deepEqual(differing(design, main), HOME_FILES)
  // Run again: the canvas already draws the PR, so nothing changes and nothing is committed.
  assert.deepEqual(canvasCli(hub, '--pr', 'home-warmer', '--write', '--commit'), [0, `mobile: home-warmer at ${head}, as the gate captured it: the canvas does not change\n`, ''])
  assert.equal(commitCount(hub), before + 1)
  // A commit after the gate: the gate capture is no longer of the PR's head.
  warmHome(app, 'one more')
  assert.deepEqual(canvasCli(hub, '--pr', 'home-warmer'), [1, `mobile: no gate capture of home-warmer at ${git(app, 'rev-parse', 'HEAD').slice(0, 7)}: run sigma gate on it first\n`, ''])
})

test('two runs never write one app’s design files at once: the PR’s canvas and main’s refresh are refused while another live run holds the folder, writing and committing nothing; a dry run takes no lock', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design, main } = await canvasHub()
  git(app, 'checkout', '-qb', 'home-warmer')
  warmHome(app)
  const head = git(app, 'rev-parse', 'HEAD')
  await gated({ app, hub, dir: path.join(hub, 'sigma', 'captures', 'mobile') })
  // Another live run holds the app's design folder: its lock is in the hub's git folder.
  const lock = sigma.folderLockOf(design)
  assert.equal(lock.startsWith(path.join(realpathSync(hub), '.git', 'grimoire', 'locks') + path.sep), true, lock)
  mkdirSync(lock, { recursive: true })
  writeFileSync(path.join(lock, 'owner'), `${process.pid} ${sigma.processStartOf(process.pid)} d1\n`)
  const refused = `its canvas could not be drawn again: another Sigma run is writing ${design} (pid ${process.pid}): run it again once that one is done. Its lock is ${lock}: if pid ${process.pid} is not that run (ps -p ${process.pid} says what it is), remove that folder, then try again`
  const before = commitCount(hub)
  const pr = (write) => sigma.runCanvasPr({ hub, app: null, ref: 'home-warmer', write, commit: write, fetch: noFetch, folderWait: 0 })
  // Saying what it would write reads the folder only: no lock taken, the count as before.
  assert.deepEqual(await pr(false), {
    status: 'done',
    message: '',
    ref: 'home-warmer',
    apps: [{ name: 'mobile', head, changed: [{ id: 'screens-home--default', kind: 'screen' }], written: HOME_FILES, removed: [], toDraw: ['screens-home--default'], wrote: false }],
    commit: null,
  })
  assert.deepEqual(await pr(true), { status: 'done', message: '', ref: 'home-warmer', apps: [{ name: 'mobile', skipped: refused }], commit: null })
  // The refresh after the merge: the canvas is left as it is, and nothing is committed.
  git(app, 'checkout', '-q', 'main')
  git(app, 'merge', '-q', '--ff-only', 'home-warmer')
  const dir = path.join(hub, 'sigma', 'captures', 'mobile')
  const refresh = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: captureAtHead(dir, app, WARMER), folderWait: 0 }) })
  assert.equal(refresh.status, 'done', refresh.message)
  assert.deepEqual(refresh.canvas, [{ name: 'mobile', skipped: refused }])
  assert.equal(refresh.commit, null)
  assert.deepEqual(differing(design, main), [])
  assert.equal(commitCount(hub), before)
  // The holder is done: the refresh writes the merged screen and commits it, and leaves no lock behind.
  rmSync(lock, { recursive: true })
  const again = await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) })
  assert.deepEqual(again.canvas, [{ name: 'mobile', changed: ['screens-home--default'], written: HOME_FILES, removed: [], toDraw: ['screens-home--default'] }])
  assert.deepEqual(differing(design, main), HOME_FILES)
  assert.equal(commitCount(hub), before + 1)
  assert.equal(existsSync(lock), false)
})

test('sigma canvas --pr --write over two apps: the one another run holds is left, saying why; the other is written and committed alone', { skip: NEEDS_DEPS }, async () => {
  // Two apps of one repo, `mobile` and `tablet`, each with its own capture folder and design folder.
  const app = initApp()
  const { hub, out } = hubOver(app)
  const config = readJson(path.join(hub, 'grimoire.config.json'))
  const [mobile] = config.sigma.apps
  config.sigma.apps.push({ ...mobile, name: 'tablet', build: 'sigma/tablet/build.json', capture: 'sigma/tablet/capture.json' })
  writeFileSync(path.join(hub, 'grimoire.config.json'), `${JSON.stringify(config, null, 2)}\n`)
  mkdirSync(path.join(hub, 'sigma', 'tablet'), { recursive: true })
  writeFileSync(path.join(hub, 'sigma', 'tablet', 'build.json'), readFileSync(path.join(hub, 'sigma', 'mobile', 'build.json')))
  writeFileSync(path.join(hub, 'sigma', 'tablet', 'capture.json'), `${JSON.stringify({ ...readJson(path.join(hub, 'sigma', 'mobile', 'capture.json')), outDir: 'sigma/captures/tablet' }, null, 2)}\n`)
  const dirOf = (name) => path.join(out, name)
  // Each capture names its app by its capture config, `sigma/<app>/capture.json`.
  const byApp = (make) => async (args) => make(dirOf(path.basename(path.dirname(args[args.indexOf('--config') + 1]))))(args)
  const made = await init(hub, byApp((dir) => initCapture(dir, app, [])), { fetch: noFetch })
  assert.equal(made.report.status, 'done', made.text)
  sigma.runInitCleanup({ hub, app: null })
  await sigma.runHubBuild({ hub })
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => new Date(AT), fetch: noFetch })
  hubRepo(hub)
  const designOf = (name) => path.join(hub, 'sigma', 'design', name)
  const was = { mobile: bytesUnder(designOf('mobile')), tablet: bytesUnder(designOf('tablet')) }
  git(app, 'checkout', '-qb', 'home-warmer')
  warmHome(app)
  const head = git(app, 'rev-parse', 'HEAD')
  const gate = await sigma.runGate({ hub, ...refreshOptions({ allowFailed: [], capture: byApp((dir) => captureAtHead(dir, app, WARMER)), gh: fakeGh([]), exec: async () => ({ code: 0, stdout: '', stderr: '' }), now: () => new Date('2026-12-11T09:00:00.000Z') }) })
  assert.equal(gate.status, 'stamped', gate.message)
  // Another live run holds mobile's design folder.
  const lock = sigma.folderLockOf(designOf('mobile'))
  mkdirSync(lock, { recursive: true })
  writeFileSync(path.join(lock, 'owner'), `${process.pid} ${sigma.processStartOf(process.pid)} f1\n`)
  const before = commitCount(hub)
  const report = await sigma.runCanvasPr({ hub, app: null, ref: 'home-warmer', write: true, commit: true, fetch: noFetch, folderWait: 0 })
  const message = `sigma: canvas of tablet at ${head.slice(0, 7)} (home-warmer)`
  // No model drew tablet's frames: its home artboard is still to draw, so only its tree and sigma.json's hash of it change.
  const files = ['sigma/design/tablet/sigma.json', `sigma/design/tablet/${HOME_TREE}`]
  assert.deepEqual(report, {
    status: 'done',
    message: '',
    ref: 'home-warmer',
    apps: [
      {
        name: 'mobile',
        skipped: `its canvas could not be drawn again: another Sigma run is writing ${designOf('mobile')} (pid ${process.pid}): run it again once that one is done. Its lock is ${lock}: if pid ${process.pid} is not that run (ps -p ${process.pid} says what it is), remove that folder, then try again`,
      },
      { name: 'tablet', head, changed: [{ id: 'screens-home--default', kind: 'screen' }], written: ['sigma.json', HOME_TREE], removed: [], toDraw: ['atoms-pill--time', 'screens-home--default'], wrote: true },
    ],
    commit: { committed: git(hub, 'rev-parse', 'HEAD'), message, files },
  })
  assert.equal(commitCount(hub), before + 1)
  assert.deepEqual(lastCommit(hub), { subject: message, files })
  assert.deepEqual(differing(designOf('mobile'), was.mobile), [])
  assert.deepEqual(differing(designOf('tablet'), was.tablet), ['sigma.json', HOME_TREE])
  // tablet's lock was released after the commit; mobile's holder still holds its own.
  assert.equal(existsSync(sigma.folderLockOf(designOf('tablet'))), false)
  assert.equal(readFileSync(path.join(lock, 'owner'), 'utf8'), `${process.pid} ${sigma.processStartOf(process.pid)} f1\n`)
})

test('a PR committed with yes, then closed unmerged: the refresh writes its artboards back to main’s bytes, what the model drew included, commits that, and deletes the closed branch’s pictures', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, main } = await canvasHub()
  git(app, 'checkout', '-qb', 'home-warmer')
  warmHome(app)
  await gated({ app, hub, dir })
  assert.equal(canvasCli(hub, '--pr', 'home-warmer', '--write', '--commit')[0], 0)
  assert.deepEqual(differing(design, main), HOME_FILES)
  assert.deepEqual(readJson(path.join(dir, 'pictures.json')), { version: 2, feature: 'home-warmer' })
  // Closed unmerged: back on main, its branch deleted.
  git(app, 'checkout', '-q', 'main')
  git(app, 'branch', '-q', '-D', 'home-warmer')
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) })
  assert.equal(report.status, 'done', report.message)
  assert.deepEqual(report.apps, [{ name: 'mobile', current: path.join(hub, 'sigma', 'captures', 'baseline', 'mobile'), commit: git(app, 'rev-parse', 'HEAD') }])
  // main's tree is the one the model drew: the bytes come back from the hub's history, not to draw.
  assert.deepEqual(report.canvas, [{ name: 'mobile', changed: ['screens-home--default'], written: HOME_FILES, removed: [], toDraw: [] }])
  assert.deepEqual(differing(design, main), [])
  assert.equal(readFileSync(path.join(design, ARTBOARD), 'utf8').includes(DRAWN_HOME), true)
  const message = `sigma: canvas of mobile at ${git(app, 'rev-parse', 'HEAD').slice(0, 7)} (main)`
  assert.deepEqual(lastCommit(hub), { subject: message, files: inHub(HOME_FILES) })
  assert.deepEqual(report.pictures, [{ name: 'mobile', deleted: ['home-warmer'] }])
  for (const left of ['images', 'clips', 'pictures.json', 'features']) assert.equal(existsSync(path.join(dir, left)), false, left)
})

test('the refresh leaves the pictures of an app whose repo left main while it waited for the gate lock', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await canvasHub()
  git(app, 'branch', '-q', 'home-warmer')
  // main's own pictures, as a capture on main leaves them.
  mkdirSync(path.join(dir, 'images'), { recursive: true })
  writeFileSync(path.join(dir, 'images', 'main-shot.png'), 'main')
  writeFileSync(path.join(dir, 'pictures.json'), `${JSON.stringify({ version: 2, feature: 'main' })}\n`)
  // Another gate holds the lock; while this refresh waits, the app repo moves to a branch, then the lock is freed.
  const lockDir = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-canvas-lock-')), 'gate.lock')
  mkdirSync(lockDir)
  writeFileSync(path.join(lockDir, 'owner'), `${JSON.stringify({ pid: 999999, hub, since: REFRESH_AT.toISOString() })}\n`)
  const sleep = async () => {
    git(app, 'checkout', '-q', 'home-warmer')
    rmSync(lockDir, { recursive: true, force: true })
  }
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ lockDir, lockWait: 60, isAlive: () => true, sleep }) })
  assert.equal(report.status, 'done', report.message)
  assert.deepEqual([report.pictures, report.notes], [[], []])
  assert.deepEqual(readFileSync(path.join(dir, 'images', 'main-shot.png'), 'utf8'), 'main')
  assert.deepEqual(readJson(path.join(dir, 'pictures.json')), { version: 2, feature: 'main' })
})

test('a hub with other staged changes: sigma canvas refuses and writes nothing; the refresh rewrites the canvas but commits nothing, saying why', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, main } = await canvasHub()
  writeFileSync(path.join(hub, 'notes.md'), 'owner notes\n')
  git(hub, 'add', 'notes.md')
  git(app, 'checkout', '-qb', 'home-warmer')
  warmHome(app)
  await gated({ app, hub, dir })
  const head = git(hub, 'rev-parse', 'HEAD')
  const refusal = `the hub has other staged changes (notes.md): commit or unstage them, then run again`
  assert.deepEqual(canvasCli(hub, '--pr', 'home-warmer', '--write', '--commit'), [1, '', `sigma canvas: ${refusal}; nothing written\n`])
  assert.deepEqual(differing(design, main), [])
  // Merged, its branch kept: the refresh draws main's new home, and leaves the commit to the owner.
  git(app, 'checkout', '-q', 'main')
  git(app, 'merge', '-q', '--no-ff', '-m', 'merge home-warmer', 'home-warmer')
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: captureAtHead(dir, app, WARMER) }) })
  assert.equal(report.status, 'done', report.message)
  assert.deepEqual(report.commit, { refused: `${refusal}: the canvas is written, not committed` })
  // The refresh runs on main: the merged branch's pictures go, though the branch is still here, and nobody asks GitHub.
  assert.deepEqual(report.pictures, [{ name: 'mobile', deleted: ['home-warmer'] }])
  assert.deepEqual(differing(design, main), HOME_FILES)
  assert.equal(git(hub, 'rev-parse', 'HEAD'), head)
  assert.equal(git(hub, 'diff', '--cached', '--name-only'), 'notes.md')
})

test('a hub not in git: the canvas is written and not committed, saying so; with no history, a tree that comes back is to draw again', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, main } = await canvasHub({ inGit: false })
  git(app, 'checkout', '-qb', 'home-warmer')
  warmHome(app)
  await gated({ app, hub, dir })
  const head = git(app, 'rev-parse', 'HEAD').slice(0, 7)
  assert.deepEqual(canvasCli(hub, '--pr', 'home-warmer', '--write', '--commit'), [
    0,
    `mobile: home-warmer at ${head}, as the gate captured it: the canvas changes on 1 screen: screens-home--default\nmobile: wrote 3 files and removed 0 in sigma/design/mobile/; to draw by the model pass: screens-home--default (${HOME_TEXT} changed, and the drawing has no element of it)\nnot committed: ${hub} is not in a git repository: the canvas is written, not committed\n`,
    '',
  ])
  assert.deepEqual(differing(design, main), HOME_FILES)
  git(app, 'checkout', '-q', 'main')
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) })
  // No hub history holds what the model drew of main's tree: the artboard stays to draw, sigma.json and the kept tree are main's.
  assert.deepEqual([report.status, report.canvas[0].written, report.canvas[0].toDraw, report.commit], ['done', ['sigma.json', HOME_TREE], ['screens-home--default'], { uncommitted: `${hub} is not in a git repository: the canvas is written, not committed` }])
  assert.deepEqual(differing(design, main), [ARTBOARD])
})

test('sigma canvas: a bad call prints the usage; an app with no canvas, or a repo not on the PR’s head, is skipped with why', { skip: NEEDS_DEPS }, async () => {
  const USAGE = 'usage: sigma canvas --hub <dir> --pr <branch or commit> [--app <name>] [--write [--commit]]\n'
  const { app, hub } = await canvasHub()
  assert.deepEqual(canvasCli(hub), [2, '', USAGE])
  assert.deepEqual(canvasCli(hub, '--pr', 'main', '--commit'), [2, '', USAGE])
  git(app, 'checkout', '-qb', 'home-warmer')
  warmHome(app)
  git(app, 'checkout', '-q', 'main')
  const main = git(app, 'rev-parse', 'HEAD').slice(0, 7)
  const head = git(app, 'rev-parse', 'home-warmer').slice(0, 7)
  assert.deepEqual(canvasCli(hub, '--pr', 'home-warmer'), [1, `mobile: skipped: its repo is at ${main}, not home-warmer's ${head}: check out home-warmer, then run again\n`, ''])
  assert.deepEqual(canvasCli(hub, '--pr', 'no-such-branch'), [1, 'mobile: skipped: its repo has no no-such-branch\n', ''])
  const bare = hubOver(app)
  assert.deepEqual(canvasCli(bare.hub, '--pr', 'main'), [1, `mobile: skipped: no ${path.join(bare.hub, 'sigma', 'design', 'mobile', 'sigma.json')}: run sigma init on main first\n`, ''])
})

test('`sigma baseline --refresh` prints the canvas it drew again, the pictures it deleted and the hub commit', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await canvasHub()
  git(app, 'checkout', '-qb', 'home-warmer')
  warmHome(app)
  await gated({ app, hub, dir })
  assert.equal(canvasCli(hub, '--pr', 'home-warmer', '--write', '--commit')[0], 0)
  git(app, 'checkout', '-q', 'main')
  git(app, 'branch', '-q', '-D', 'home-warmer')
  const env = { ...process.env, SIGMA_GATE_LOCK_DIR: path.join(mkdtempSync(path.join(tmpdir(), 'sigma-canvas-lock-')), 'gate.lock') }
  const result = spawnSync(process.execPath, [SIGMA, 'baseline', '--hub', hub, '--refresh'], { encoding: 'utf8', env })
  const main = git(app, 'rev-parse', 'HEAD').slice(0, 7)
  assert.deepEqual(
    [result.status, result.stdout, result.stderr],
    [
      0,
      [
        `mobile: baseline already at main's ${main}: nothing to refresh`,
        'mobile: canvas: drawn again from main: changed: screens-home--default; 3 files written, 0 removed',
        'mobile: pictures deleted, of branches not checked out: home-warmer',
        `committed ${git(hub, 'rev-parse', 'HEAD').slice(0, 7)} in ${hub}: sigma: canvas of mobile at ${main} (main)`,
        '',
      ].join('\n'),
      '',
    ],
  )
})

test('sigma canvas --pr counts screens and components apart', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await canvasHub()
  git(app, 'checkout', '-qb', 'pill-red')
  rounderPill(app)
  warmHome(app)
  // The pill turns red on its own story; the home screen's pill reads `home 13`.
  const trees = structuredClone(WARMER)
  trees['atoms-pill--time'].children[0].style.backgroundColor = '#ff0000'
  // The pill's other story fails on main and again here (initCapture): known, so allowed.
  await gated({ app, hub, dir }, trees, ['atoms-pill--xp'])
  const head = git(app, 'rev-parse', 'HEAD').slice(0, 7)
  assert.deepEqual(canvasCli(hub, '--pr', 'pill-red'), [0, `mobile: pill-red at ${head}, as the gate captured it: the canvas changes on 1 screen and 1 component: atoms-pill--time, screens-home--default\n`, ''])
})

test('while a state at risk was not looked at, the canvas keeps standing for the commit it did: sigma update still finds what it does not show', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out, design } = await canvasHub()
  const main = git(app, 'rev-parse', 'HEAD')
  const standsFor = () => readJson(path.join(design, 'sigma.json')).upTo ?? readJson(path.join(design, 'sigma.json')).commit
  const pillOnly = structuredClone(TREES)
  pillOnly['atoms-pill--time'].children[0].style = { ...pillOnly['atoms-pill--time'].children[0].style, borderRadius: 8 }
  git(app, 'checkout', '-qb', 'rounder')
  rounderPill(app)
  git(app, 'commit', '-qam', 'a rounder pill')
  const allowFailed = ['atoms-pill--xp']
  const options = { allowFailed, capture: captureAtHead(dir, app, pillOnly), gh: fakeGh([]), exec: async () => ({ code: 0, stdout: '', stderr: '' }) }
  // The home screen holds the pill: at risk, and not picked.
  const listed = await sigma.runGate({ hub, ...refreshOptions(options) })
  assert.equal(listed.status, 'choose', listed.message)
  const gatedPr = await sigma.runGate({ hub, ...refreshOptions({ ...options, check: { states: [], why: 'a radius moves nothing' } }) })
  assert.equal(gatedPr.status, 'stamped', gatedPr.message)
  const [status, stdout] = canvasCli(hub, '--pr', 'rounder', '--write')
  assert.equal(status, 0, stdout)
  assert.match(stdout, /the canvas changes on 1 component: atoms-pill--time\n/)
  assert.equal(standsFor(), main)

  git(app, 'checkout', '-q', 'main')
  git(app, 'merge', '-q', '--ff-only', 'rounder')
  const refresh = (overrides) => sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: captureAtHead(dir, app, pillOnly), ...overrides }) })
  assert.equal((await refresh({})).status, 'done')
  assert.deepEqual([readJson(path.join(out, 'baseline', 'mobile', 'not-checked.json')), standsFor()], [{ 'ios/screens-home--default': main }, main])
})
