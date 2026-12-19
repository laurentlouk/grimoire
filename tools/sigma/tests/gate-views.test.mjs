// grimoire · tests for the device views in the PR gate (spec 2026-12-19-sigma-views-in-the-gate): a view
// the capture config marks `"gate": true` checks the screens the iPhone checks, captured first, the
// posture the device shows first, against main's canvas; a fold the gate needs stops it before the
// iPhone, and the run again keeps what it took.
//   Run:  node tools/sigma/tests/gate-views.test.mjs
// No device runs: one fake capture writes the app's folder, another a view's, and a fake says which
// screen each simulator shows.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, sigma, story, testPng } from './support.mjs'
import { appRepo, changeCode, fakeGh, git, hubOver, readJson, rounderPill, stoppingCapture, versionKeyOf, writeCapture } from './gate-support.mjs'

/** A hub over the app as the gate's tests make it: two component stories, no canvas. */
const gateHubOver = hubOver
import { AT, TITLES, TREES, WINDOW, drawAll, init, initCapture, initApp, json, node, redraw, text } from './canvas-support.mjs'

const HOME = 'screens-home--default'
const CLOSED = { name: 'duo-closed', label: 'Duo · closed', device: 'iPhone Duo', screen: { width: 466, height: 678 }, gate: true }
const OPEN = { name: 'duo-open', label: 'Duo · open', device: 'iPhone Duo', screen: { width: 951, height: 669 }, gate: true }
const GATED_AT = new Date('2026-12-19T09:00:00.000Z')

/** No test reaches the network: the hub names no asset CDN, so no image is fetched. */
const noFetch = async (url) => {
  throw new Error(`no fetch expected: ${url}`)
}

/** The home screen on a view, its text `words`. */
const homeOn = (view, words) => node('RCTView', ['Home'], { flex: 1, backgroundColor: '#ffffff' }, { box: { x: 0, y: 0, ...view.screen }, children: [text(['Home', 'Text'], words, { x: 0, y: 200, width: 80, height: 20 })] })

/** What main's code shows on each view. */
const MAIN_WORDS = { 'duo-closed': 'home duo-closed', 'duo-open': 'home duo-open' }
/** What the PR's code shows: the same closed, its own open. */
const PR_WORDS = { 'duo-closed': 'home duo-closed', 'duo-open': 'home, warm duo-open' }

/**
 * `sigma capture --view` as it writes the view's folder: each screen `--only` names, its text as
 * `words` gives it for the view, or failed as `failures` says.
 */
const viewCapture = (hub, app, calls, words, failures = {}, { untaken = [], treeless = [] } = {}) => async (args) => {
  calls.push(args)
  const view = readJson(args[args.indexOf('--config') + 1]).views.find((entry) => entry.name === args[args.indexOf('--view') + 1])
  const dir = path.join(hub, 'sigma', 'captures', `mobile--${view.name}`)
  const only = new RegExp(args[args.indexOf('--only') + 1])
  const stories = Object.keys(TITLES)
    .filter((id) => only.test(id) && !untaken.includes(`${id}--${view.name}`))
    .map((id) => (failures[`${id}--${view.name}`] === undefined ? story(id, ...TITLES[id], 'ios', { status: 'captured', hash: `${view.name}-${id}-${words[view.name]}` }) : story(id, ...TITLES[id], 'ios', { status: 'failed' })))
  for (const entry of stories) {
    json(path.join(dir, 'results', 'ios', `${entry.id}.json`), { ...entry, versionKey: versionKeyOf(app) })
    if (entry.status !== 'captured' || treeless.includes(`${entry.id}--${view.name}`)) continue
    json(path.join(dir, 'trees', 'ios', `${entry.id}.json`), { storyId: entry.id, platform: 'ios', window: { ...WINDOW, ...view.screen }, root: homeOn(view, words[view.name]) })
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${entry.image.hash}.png`), testPng(4, 4, () => [0, 0, 255, 255]))
  }
  json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: 't', dirty: false, platforms: {}, stories })
  return 0
}

/** The home screen with its pill reading `home 13`: what the PR draws on the iPhone. */
const WARMER = structuredClone(TREES)
WARMER[HOME].children[2].children[0].text = 'home 13'

/** The pill drawn rounder: what a PR that changes the pill alone draws on the iPhone. */
const ROUNDER = structuredClone(TREES)
ROUNDER['atoms-pill--time'].children[0].style.borderRadius = 8

/** A capture of the app's HEAD on the iPhone, as `sigma capture --only` writes it, or a whole one with `--full`; its states drawn from `trees`. */
const iphoneCapture = (dir, app, calls, trees) => async (args) => {
  if (args.includes('--full')) return initCapture(dir, app, calls, { trees, failed: [] })(args)
  const exit = await redraw(dir, calls, trees)(args)
  const file = path.join(dir, 'manifest.json')
  json(file, { ...readJson(file), commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false })
  return exit
}

/** One capture for both: a view's when the arguments name one, else the iPhone's. */
const bothCaptures = (hub, app, dir, calls, { words = PR_WORDS, failures = {}, trees = WARMER, untaken = [], treeless = [] } = {}) => {
  const onView = viewCapture(hub, app, calls, words, failures, { untaken, treeless })
  const onPhone = iphoneCapture(dir, app, calls, trees)
  return (args) => (args.includes('--view') ? onView(args) : onPhone(args))
}

/** What each simulator shows, by name: a device not in `shows` is off. */
const litFrom = (shows, asked = []) => async (device) => {
  asked.push(device)
  if (shows[device] === undefined) throw new Error(`No booted simulator named '${device}', nor with that UDID`)
  return shows[device]
}

/** Which capture each call was: the view's name, or `iphone`. */
const whatOf = (calls) => calls.map((args) => (args.includes('--view') ? args[args.indexOf('--view') + 1] : 'iphone'))

/** The home screen's change, committed on a branch. */
function warmHome(app) {
  git(app, 'checkout', '-qb', 'work')
  changeCode(app, 'app/home.tsx', '<Pill label="home', '<Pill label="home, warm')
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'warmer home')
}

/**
 * main initialised with `views` in its capture config, its canvas drawn; each view captured and written
 * into the canvas when `onMain`; its board built and its baseline recorded; then the home screen's
 * change, committed on a branch.
 */
async function viewsHub({ views = [CLOSED, OPEN], onMain = true, change = warmHome } = {}) {
  const app = initApp()
  const { hub, dir } = hubOver(app)
  const file = path.join(hub, 'sigma', 'mobile', 'capture.json')
  // Pinned to the iPhone alone, as the hub's app is.
  json(file, { ...readJson(file), devices: { ios: 'iPhone 18 Pro' }, views })
  const { report, text: said } = await init(hub, initCapture(dir, app, []), { fetch: noFetch })
  assert.equal(report.status, 'done', said)
  drawAll(hub)
  if (onMain) {
    for (const view of views) {
      const taken = await sigma.captureView({ hub, app: null, view: view.name, only: null, lockWait: 0, lockDir: path.join(hub, '.gate-lock'), pid: process.pid, capture: viewCapture(hub, app, [], MAIN_WORDS), now: () => new Date(AT), log: () => {} })
      assert.equal(taken.status, 'done', taken.message)
    }
    const [{ rewrite }] = await sigma.writeViews({ hub, app: null, fetch: noFetch })
    assert.equal(rewrite.skipped, undefined, rewrite.skipped)
  }
  await sigma.runHubBuild({ hub })
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => new Date(AT), fetch: noFetch })
  change(app)
  return { app, hub, dir, sidecar: () => readJson(path.join(hub, 'sigma', 'design', 'mobile', 'sigma.json')) }
}

const gate = (hub, overrides) =>
  sigma.runGate({
    hub,
    app: null,
    lockWait: 0,
    lockDir: path.join(mkdtempSync(path.join(tmpdir(), 'sigma-gate-views-lock-')), 'gate.lock'),
    pid: process.pid,
    gh: fakeGh([]),
    exec: async () => assert.fail('nothing is published for a local target'),
    now: () => GATED_AT,
    log: () => {},
    fetch: noFetch,
    ...overrides,
  })

const viewDir = (hub, view) => path.join(hub, 'sigma', 'captures', `mobile--${view}`)
const viewArgs = (hub, app, view) => ['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json'), '--view', view, '--only', `^(?:${HOME})$`, '--resume']

// ── the config ──

test('a view joins the gate with "gate": true; any other value is refused', () => {
  const config = (gateValue) => ({ ...readJson(path.join(hubOver(initApp()).hub, 'sigma', 'mobile', 'capture.json')), views: [{ ...CLOSED, gate: gateValue }] })
  assert.deepEqual(sigma.parseCaptureConfig(config(true), '/hub').views, [CLOSED])
  assert.throws(() => sigma.parseCaptureConfig(config('yes'), '/hub'), { message: 'the capture config is not valid:\n  views[0].gate must be true or false' })
})

// ── the gate ──

test('the gate captures the views first, the one the device shows first; it stops for the other posture before the iPhone, then goes on and stamps', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, sidecar } = await viewsHub()
  const calls = []
  const shows = { 'iPhone Duo': CLOSED.screen }
  const capture = bothCaptures(hub, app, dir, calls)

  const first = await gate(hub, { capture, lit: litFrom(shows) })
  assert.deepEqual([first.status, first.message], [
    'posture',
    [
      'mobile: on Duo · open, the gate checks 1 screen, at 951 × 669 pt, and iPhone Duo shows 466 × 678 pt',
      "Set iPhone Duo to that screen: the simulator tool's set_posture, or by hand in the Simulator. Boot it first if it is off. Then run the gate again:",
      `  node ${SIGMA} gate --hub ${hub}`,
      'What the gate took is kept. No stamp.',
    ].join('\n'),
  ])
  assert.deepEqual(calls, [viewArgs(hub, app, 'duo-closed')])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)

  shows['iPhone Duo'] = OPEN.screen
  const second = await gate(hub, { capture, lit: litFrom(shows) })
  assert.equal(second.status, 'stamped', second.message)
  // Closed is kept; open is taken, then the iPhone.
  assert.deepEqual(whatOf(calls), ['duo-closed', 'duo-open', 'iphone'])

  const openRecord = path.join(viewDir(hub, 'duo-open'), 'gate.json')
  assert.deepEqual(
    second.notes.filter((note) => note.includes(' on Duo ')),
    ['mobile: on Duo · closed, 1 screen checked, none changed', `mobile: on Duo · open, 1 screen checked, 1 changed: ${HOME}. Before and after: ${openRecord}`],
  )
  const stamp = readFileSync(path.join(app, '.sigma-green'), 'utf8').split('\n')
  assert.deepEqual(stamp.filter((line) => line.startsWith('view:')), ['view: mobile duo-closed: 1 screen checked, 0 changed', 'view: mobile duo-open: 1 screen checked, 1 changed'])

  // The record: main's frame as the before, the PR's capture as the after.
  const drawn = sidecar().states.find((state) => state.id === `${HOME}--duo-open`)
  const recorded = readJson(openRecord)
  assert.deepEqual(recorded, {
    version: 1,
    at: GATED_AT.toISOString(),
    commit: git(app, 'rev-parse', 'HEAD'),
    view: 'duo-open',
    screen: OPEN.screen,
    states: [{ id: `${HOME}--duo-open`, screen: HOME, status: 'captured', changed: true, before: { tree: drawn.treeHash, canvas: `sigma/design/mobile/${drawn.artboard}` }, after: { tree: recorded.states[0].after.tree, picture: path.join(viewDir(hub, 'duo-open'), 'images', `duo-open-${HOME}-${PR_WORDS['duo-open']}.png`) } }],
  })
  assert.notEqual(recorded.states[0].after.tree, drawn.treeHash)

  // Each view's states stand beside the PR's screen: canvas --pr draws them.
  const iphone = readJson(path.join(dir, 'recaptures', 'latest.json')).states.find((state) => state.id === HOME)
  for (const view of ['duo-closed', 'duo-open']) assert.deepEqual(readJson(path.join(viewDir(hub, view), 'view.json')).base, { [HOME]: iphone.trees.after })
})

test('two views on devices of their own, each set once: the gate runs through with no stop', { skip: NEEDS_DEPS }, async () => {
  const open = { ...OPEN, device: 'iPhone Duo Open' }
  const { app, hub, dir } = await viewsHub({ views: [CLOSED, open] })
  const calls = []
  const asked = []
  const report = await gate(hub, { capture: bothCaptures(hub, app, dir, calls), lit: litFrom({ 'iPhone Duo': CLOSED.screen, 'iPhone Duo Open': OPEN.screen }, asked) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(whatOf(calls), ['duo-closed', 'duo-open', 'iphone'])
  assert.deepEqual(asked, ['iPhone Duo', 'iPhone Duo Open', 'iPhone Duo Open'])
})

test('a device that is off stops the gate before anything is captured, naming each view it was asked for', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await viewsHub()
  const calls = []
  const report = await gate(hub, { capture: bothCaptures(hub, app, dir, calls), lit: litFrom({}), lockWait: 30, allowFailed: ['atoms-pill--xp'] })
  assert.deepEqual([report.status, report.message], [
    'posture',
    [
      "mobile: on Duo · closed, the gate checks 1 screen, at 466 × 678 pt, and iPhone Duo cannot say what it shows: No booted simulator named 'iPhone Duo', nor with that UDID",
      "mobile: on Duo · open, the gate checks 1 screen, at 951 × 669 pt, and iPhone Duo cannot say what it shows: No booted simulator named 'iPhone Duo', nor with that UDID",
      "Set iPhone Duo to one of those screens: the simulator tool's set_posture, or by hand in the Simulator. Boot it first if it is off. Then run the gate again:",
      `  node ${SIGMA} gate --hub ${hub} --lock-wait 30 --allow-failed atoms-pill--xp`,
      'What the gate took is kept. No stamp.',
    ].join('\n'),
  ])
  assert.deepEqual(calls, [])
})

test('a view state that ends failed fails the gate, as an iPhone state does; --allow-failed <state>--<view> lets it through with a note', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await viewsHub({ views: [CLOSED, { ...OPEN, device: 'iPhone Duo Open' }] })
  const lit = litFrom({ 'iPhone Duo': CLOSED.screen, 'iPhone Duo Open': OPEN.screen })
  const failures = { [`${HOME}--duo-open`]: true }
  const failed = await gate(hub, { capture: bothCaptures(hub, app, dir, [], { failures }), lit })
  assert.deepEqual([failed.status, failed.message], [
    'failed',
    [
      'mobile: 1 state the gate captured ended failed, so nobody reviews it: no stamp',
      `  ios/${HOME}--duo-open: timeout: never settled`,
      'Fix its capture, or pass --allow-failed <id> for a state known to be flaky.',
    ].join('\n'),
  ])
  assert.equal(existsSync(path.join(app, '.sigma-green')), false)

  const allowed = await gate(hub, { capture: bothCaptures(hub, app, dir, [], { failures }), lit, allowFailed: [`${HOME}--duo-open`] })
  assert.equal(allowed.status, 'stamped', allowed.message)
  assert.deepEqual(
    allowed.notes.filter((note) => note.includes('duo-open') || note.includes('Duo · open')),
    [`mobile: ios/${HOME}--duo-open ended failed on Duo · open: timeout: never settled; allowed by --allow-failed: nobody reviews it`, 'mobile: on Duo · open, 0 of 1 screen checked, none changed'],
  )
})

test('a view main never captured has no before: the gate captures it, and says nobody can tell whether it changed', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await viewsHub({ views: [CLOSED], onMain: false })
  const report = await gate(hub, { capture: bothCaptures(hub, app, dir, []), lit: litFrom({ 'iPhone Duo': CLOSED.screen }) })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(
    report.notes.filter((note) => note.includes(' on Duo ')),
    [`mobile: on Duo · closed, 1 screen checked, 1 with no before: ${HOME} (main's canvas has no frame of this view beside its screen). Before and after: ${path.join(viewDir(hub, 'duo-closed'), 'gate.json')}`],
  )
  assert.equal(readJson(path.join(viewDir(hub, 'duo-closed'), 'gate.json')).states[0].before, null)
})

test('a view not marked for the gate is never captured by it, and its device never read', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await viewsHub({ views: [{ ...CLOSED, gate: undefined }] })
  const calls = []
  const report = await gate(hub, { capture: bothCaptures(hub, app, dir, calls), lit: async () => assert.fail('no device is read') })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(whatOf(calls), ['iphone'])
  assert.deepEqual(readFileSync(path.join(app, '.sigma-green'), 'utf8').split('\n').filter((line) => line.startsWith('view:')), [])
})

test('a PR whose own states hold no screen asks nothing of the device, and leaves no record of an earlier PR on the views; the screen the AI picks is then checked on them', { skip: NEEDS_DEPS }, async () => {
  const rounder = (app) => {
    git(app, 'checkout', '-qb', 'work')
    changeCode(app, 'components/atoms/pill/pill.tsx', 'borderRadius: 9999', 'borderRadius: 8')
    git(app, 'add', '-A')
    git(app, 'commit', '-qm', 'rounder pill')
  }
  const { app, hub, dir } = await viewsHub({ views: [CLOSED, { ...OPEN, device: 'iPhone Duo Open' }], change: rounder })
  const calls = []
  // What an earlier PR's gate left on each view.
  for (const view of ['duo-closed', 'duo-open']) json(path.join(viewDir(hub, view), 'gate.json'), { version: 1, commit: 'an earlier one', states: [] })
  const first = await gate(hub, { capture: bothCaptures(hub, app, dir, calls, { trees: ROUNDER }), lit: async () => assert.fail('no device is read'), allowFailed: ['atoms-pill--xp'] })
  assert.equal(first.status, 'choose', first.message)
  assert.deepEqual(whatOf(calls), ['iphone'])
  assert.deepEqual(['duo-closed', 'duo-open'].map((view) => existsSync(path.join(viewDir(hub, view), 'gate.json'))), [false, false])

  const picked = await gate(hub, { capture: bothCaptures(hub, app, dir, calls, { trees: ROUNDER }), lit: litFrom({ 'iPhone Duo': CLOSED.screen, 'iPhone Duo Open': OPEN.screen }), allowFailed: ['atoms-pill--xp'], check: { states: [HOME], why: 'the home screen shows the pill' } })
  assert.equal(picked.status, 'stamped', picked.message)
  assert.deepEqual(whatOf(calls).slice(1, 3), ['duo-closed', 'duo-open'])
})

test('with --full, every screen of main’s canvas is checked on each view, before the iPhone is captured whole', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await viewsHub({ views: [CLOSED, { ...OPEN, device: 'iPhone Duo Open' }] })
  const calls = []
  const report = await gate(hub, { capture: bothCaptures(hub, app, dir, calls), lit: litFrom({ 'iPhone Duo': CLOSED.screen, 'iPhone Duo Open': OPEN.screen }), full: true })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(whatOf(calls), ['duo-closed', 'duo-open', 'iphone'])
  assert.deepEqual(calls[0], viewArgs(hub, app, 'duo-closed'))
})

test('a stop that asks for --full says the views would check every screen of main’s canvas too', { skip: NEEDS_DEPS }, async () => {
  const babel = (app) => {
    git(app, 'checkout', '-qb', 'work')
    writeFileSync(path.join(app, 'babel.config.js'), "module.exports = { presets: ['babel-preset-expo'] }\n")
    git(app, 'add', '-A')
    git(app, 'commit', '-qm', 'a Babel config')
  }
  const { app, hub, dir } = await viewsHub({ change: babel })
  const report = await gate(hub, { capture: bothCaptures(hub, app, dir, []), lit: async () => assert.fail('no device is read') })
  assert.equal(report.status, 'refused', report.message)
  assert.equal(report.message.split('\n').at(-1), "With --full, the views check every screen of main's canvas too: 1 screen, on Duo · closed and on Duo · open.")
})

test('a state the view never took, or took with no tree, fails the gate as missing', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await viewsHub({ views: [CLOSED, { ...OPEN, device: 'iPhone Duo Open' }] })
  const capture = bothCaptures(hub, app, dir, [], { treeless: [`${HOME}--duo-closed`], untaken: [`${HOME}--duo-open`] })
  const report = await gate(hub, { capture, lit: litFrom({ 'iPhone Duo': CLOSED.screen, 'iPhone Duo Open': OPEN.screen }) })
  assert.deepEqual([report.status, report.message], [
    'failed',
    [
      'mobile: 2 states the gate captured ended missing, so nobody reviews them: no stamp',
      `  ios/${HOME}--duo-closed: missing: captured on Duo · closed, but its tree is gone`,
      `  ios/${HOME}--duo-open: missing: the capture on Duo · open did not take it`,
      'Fix their capture, or pass --allow-failed <id> for a state known to be flaky.',
    ].join('\n'),
  ])
})

test('a view state that fails blocks the gate before the AI is asked to pick, as an iPhone state does', { skip: NEEDS_DEPS }, async () => {
  // The text the pill uses has no story: what uses it is at risk. The home screen is the PR's own.
  const textAndHome = (app) => {
    git(app, 'checkout', '-qb', 'work')
    changeCode(app, 'components/atoms/text/text.tsx', '<span className={className}>', '<span className={className} style={{ letterSpacing: 1 }}>')
    changeCode(app, 'app/home.tsx', '<Pill label="home', '<Pill label="home, warm')
    git(app, 'add', '-A')
    git(app, 'commit', '-qm', 'spaced text, warmer home')
  }
  const { app, hub, dir } = await viewsHub({ views: [CLOSED, { ...OPEN, device: 'iPhone Duo Open' }], change: textAndHome })
  const lit = litFrom({ 'iPhone Duo': CLOSED.screen, 'iPhone Duo Open': OPEN.screen })
  const failed = await gate(hub, { capture: bothCaptures(hub, app, dir, [], { failures: { [`${HOME}--duo-open`]: true } }), lit })
  assert.deepEqual([failed.status, failed.message], [
    'failed',
    [
      'mobile: 1 state the gate captured ended failed, so nobody reviews it: no stamp',
      `  ios/${HOME}--duo-open: timeout: never settled`,
      'Fix its capture, or pass --allow-failed <id> for a state known to be flaky.',
    ].join('\n'),
  ])
  // Fixed, the same code puts the pill's states at risk: the AI picks.
  const fixed = await gate(hub, { capture: bothCaptures(hub, app, dir, []), lit })
  assert.equal(fixed.status, 'choose', fixed.message)
})

test('an app whose views are marked but whose canvas is not written checks no view, and says so', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = gateHubOver(app)
  const file = path.join(hub, 'sigma', 'mobile', 'capture.json')
  json(file, { ...readJson(file), devices: { ios: 'iPhone 18 Pro' }, views: [CLOSED] })
  writeCapture(dir, app)
  await sigma.runHubBuild({ hub })
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => new Date(AT) })
  git(app, 'checkout', '-qb', 'work')
  rounderPill(app)
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'rounder pill')
  const calls = []
  // The pill's own state looks as on main: nothing that uses it is at risk.
  const report = await gate(hub, { capture: stoppingCapture(dir, app, calls, { suffix: 'main' }), lit: async () => assert.fail('no device is read') })
  assert.equal(report.status, 'stamped', report.message)
  assert.deepEqual(whatOf(calls.filter((call) => typeof call !== 'string')), ['iphone'])
  assert.deepEqual(report.notes.filter((note) => note.includes('view')), ["mobile: no view is checked: main's canvas is not written yet (sigma init)"])
})
