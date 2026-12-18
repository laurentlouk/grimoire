// grimoire · tests for the owner's rule of 2026-12-17: Sigma never captures every story by itself. A full
// capture runs only with `--full`, which a person asks for; each command that could do one stops without
// it, saying how many stories, about how long, and the command. And a capture that is resumed touches
// no device of a platform it finished (issue #305).
//   Run:  node tools/sigma/tests/full.test.mjs
// No device, no Metro: every command runs with an `xcrun`, an `adb` and an `npx` that fail, first in its
// PATH, so one that went too far reaches nothing real. The resumed run has its own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { NEEDS_DEPS, SIGMA, sigma, story } from './support.mjs'
import { init, initApp, initCapture, initHub, node, TITLES, TREES } from './canvas-support.mjs'
import { appRepo, fakeCapture, git, hubOver, readJson, versionKeyOf, webHubOver, writeCapture } from './gate-support.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const PILL = 'components/atoms/pill/pill.tsx'
const AT = new Date('2026-12-17T18:06:00.000Z')

const executable = (file, text) => {
  writeFileSync(file, text)
  chmodSync(file, 0o755)
}

/** A folder of the programs a capture starts, each failing at once: no simulator, no emulator, no Metro. */
const NOTHING_REAL = mkdtempSync(path.join(tmpdir(), 'sigma-full-bin-'))
for (const tool of ['xcrun', 'adb', 'npx']) executable(path.join(NOTHING_REAL, tool), `#!/bin/sh\necho "the test reached ${tool} $*" >&2\nexit 1\n`)

/** Runs `sigma` with `args`: its exit code and what it printed. Not spawnSync: a fake server of the test's may have to answer. */
const run = (args, env = {}) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [SIGMA, ...args], { env: { ...process.env, PATH: `${NOTHING_REAL}:${process.env.PATH}`, SIGMA_GATE_LOCK_DIR: path.join(mkdtempSync(path.join(tmpdir(), 'sigma-full-lock-')), 'lock'), ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })

const ask = (size, ...command) => `Only a person can ask for a full capture: ${size}. The command:\n  node ${SIGMA} ${command.join(' ')}`

// ── each command, called without --full ──

test('`sigma capture` with no --only starts nothing: it exits 1 with how many stories, about how long, and the command; a platform or a source asked for is counted alone', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = hubOver(app)
  const args = ['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json')]
  const why = 'sigma capture: with no --only, this is a full capture: nothing was captured.\nFor some stories: --only <regex>. For what a change reaches: sigma recapture.\n'
  assert.deepEqual(await run(args), { status: 1, stdout: '', stderr: `${why}${ask('8 stories on ios and android, about a minute', ...args, '--full')}\n` })
  const ios = [...args, '--platform', 'ios', '--source', 'stories', '--resume']
  assert.deepEqual(await run(ios), { status: 1, stdout: '', stderr: `${why}${ask('8 stories on ios, about a minute', ...ios, '--full')}\n` })
  assert.equal(existsSync(dir), false, 'not even its folder is made')
})

test('an app whose capture config pins iOS alone is counted on iOS alone, and asked for Android it refuses before anything starts', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = hubOver(app)
  const config = path.join(hub, 'sigma', 'mobile', 'capture.json')
  const pinned = readJson(config)
  writeFileSync(config, JSON.stringify({ ...pinned, devices: { ios: pinned.devices.ios } }))
  const args = ['capture', '--hub', hub, '--app', app, '--config', config]
  const why = 'sigma capture: with no --only, this is a full capture: nothing was captured.\nFor some stories: --only <regex>. For what a change reaches: sigma recapture.\n'
  assert.deepEqual(await run(args), { status: 1, stdout: '', stderr: `${why}${ask('8 stories on ios, about a minute', ...args, '--full')}\n` })
  assert.deepEqual(await run([...args, '--platform', 'android', '--only', '^atoms-']), { status: 1, stdout: '', stderr: 'sigma capture: the capture config pins no android device (devices.android): this app is captured on ios\n' })
  assert.equal(existsSync(dir), false, 'not even its folder is made')
})

test('`sigma capture` with an --only that matches every story is a full capture too; one that names stories, or matches some, is not', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub } = hubOver(app)
  const config = path.join(hub, 'sigma', 'mobile', 'capture.json')
  const args = ['capture', '--hub', hub, '--app', app, '--config', config]
  assert.deepEqual(await run([...args, '--only', '.*']), {
    status: 1,
    stdout: '',
    stderr: `sigma capture: --only .* matches every story, so this is a full capture: nothing was captured.\nFor some stories: --only <regex>. For what a change reaches: sigma recapture.\n${ask('8 stories on ios and android, about a minute', ...args, '--full')}\n`,
  })
  const stops = async (only, full = false) => (await sigma.captureStop({ hub, config, args, only, full, scope: {} })) !== null
  const ids = (await sigma.declaredStates(sigma.readHub(hub).apps[0], hub)).map((state) => state.id)
  assert.deepEqual(
    [await stops('-'), await stops(''), await stops('^atoms-'), await stops('^(?:atoms-pill--time)$'), await stops(sigma.onlyPattern(ids)), await stops(null, true)],
    // The gate and a recapture hand their selection over as a list of names: they stopped before it, when it was every story.
    [true, true, false, false, false, false],
  )
})

test('a web app’s `sigma capture` stops the same way, its pages counted', async () => {
  const { app, hub, dir } = webHubOver()
  const args = ['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'site', 'capture.json')]
  const { status, stdout, stderr } = await run(args)
  assert.deepEqual([status, stdout], [1, ''])
  assert.match(stderr, /^sigma capture: with no --only, this is a full capture: nothing was captured\.\n.*\nOnly a person can ask for a full capture: \d+ states, about a minute\. The command:\n/)
  assert.equal(stderr.endsWith(`node ${SIGMA} ${args.join(' ')} --full\n`), true, stderr)
  assert.equal(existsSync(dir), false)
})

test('a hub with no sigma block cannot count the stories: `sigma capture` still needs --full', async () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-full-bare-'))
  const args = ['capture', '--hub', hub, '--app', hub, '--config', path.join(hub, 'capture.json')]
  assert.deepEqual(await run(args), {
    status: 1,
    stdout: '',
    stderr: `sigma capture: with no --only, this is a full capture: nothing was captured.\nFor some stories: --only <regex>. For what a change reaches: sigma recapture.\nOnly a person can ask for a full capture. The command:\n  node ${SIGMA} ${args.join(' ')} --full\n`,
  })
})

test('an --only that takes any name is a full capture where the stories cannot be read too; one that asks for some names runs', async () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-full-bare-'))
  const stops = async (only) => (await sigma.captureStop({ hub, config: path.join(hub, 'capture.json'), args: [], only, full: false, scope: {} })) !== null
  const patterns = ['.*', '.+', '\\w', '[a-z]', '-', '--', '^atoms-', 'button', '^(?:atoms-pill--time)$']
  assert.deepEqual(await Promise.all(patterns.map(stops)), [true, true, true, true, true, true, false, false, false])
})

test('`sigma init` with neither --full nor --only skips each app before it captures, and takes no lock', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir } = hubOver(app)
  const why = 'mobile: skipped: sigma init starts with a full capture: nothing was captured.\nFor some states: --only <state>[,<state>…].\n'
  assert.deepEqual(await run(['init', '--hub', hub]), { status: 1, stdout: `${why}${ask('8 stories on ios and android, about a minute', 'init', '--hub', hub, '--app', 'mobile', '--full')}\n`, stderr: '' })
  assert.deepEqual(await run(['init', '--hub', hub, '--platform', 'ios', '--resume']), { status: 1, stdout: `${why}${ask('8 stories on ios, about a minute', 'init', '--hub', hub, '--app', 'mobile', '--platform', 'ios', '--resume', '--full')}\n`, stderr: '' })
  assert.equal(existsSync(dir), false)
})

/** Sets the hub's preview cap: the most stories Sigma may take of them all without a person's word. */
function capPreview(hub, max) {
  const file = path.join(hub, 'grimoire.config.json')
  const config = readJson(file)
  writeFileSync(file, JSON.stringify({ ...config, sigma: { ...config.sigma, preview: { max } } }))
}

/** The fixture app captured on main, its board built; then a change of the Pill, which both its stories show. */
async function boardWithPillChanged(max) {
  const app = appRepo()
  const { hub, dir } = hubOver(app)
  capPreview(hub, max)
  writeCapture(dir, app)
  await sigma.runHubBuild({ hub })
  appendFileSync(path.join(app, PILL), '\n// a new colour\n')
  return { app, hub, dir }
}

test("`sigma recapture` of a change that reaches every story stops, past the hub's preview cap, naming the preview and the command; with --full it captures every state of the board", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await boardWithPillChanged(1)
  const before = readJson(path.join(dir, 'manifest.json'))
  const why = `mobile: the change reaches every story, through ${PILL}: no capture. For what shows it first, at most 1 story: sigma recapture --preview.\n${ask('8 stories on ios and android, about a minute', 'recapture', '--hub', hub, '--app', 'mobile', '--full')}`
  const stopped = await run(['recapture', '--hub', hub])
  assert.deepEqual([stopped.status, stopped.stderr], [1, `sigma recapture: ${why}\n`])
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')), before)
  // A dry run captures nothing anyway: it says what a recapture would stop for, and is no failure.
  const dry = await run(['recapture', '--hub', hub, '--dry-run'])
  assert.deepEqual([dry.status, dry.stderr], [0, `sigma recapture: ${why}\n`])

  const calls = []
  const recapture = (options) => sigma.runRecapture({ hub, app: null, since: 'HEAD', files: null, dryRun: false, capture: fakeCapture(dir, app, calls), now: () => AT, ...options })
  // The tabs alone reach one story of two; --full takes both, as the person asked.
  const tabs = ['components/molecules/toggle-tabs/toggle-tabs.tsx']
  const full = await recapture({ files: tabs, full: true })
  assert.deepEqual([full.apps[0].captured, full.apps[0].selection.states], [true, [{ id: 'atoms-pill--time', platforms: ['ios'], via: [] }, { id: 'molecules-toggletabs--first-active', platforms: ['ios'], via: tabs }]])
  assert.deepEqual(calls.map((args) => args.slice(args.indexOf('--only'))), [['--only', '^(?:atoms-pill--time|molecules-toggletabs--first-active)$', '--platform', 'ios']])
  // A preview is held to its cap, so it never stops.
  const preview = await recapture({ preview: { named: [] } })
  assert.deepEqual([preview.apps[0].captured, preview.apps[0].selection.states.map((state) => state.id)], [true, ['atoms-pill--time']])
  const usage = await run(['recapture', '--hub', hub, '--full', '--preview'])
  assert.equal(usage.status, 2)
  assert.equal((await run(['states', '--hub', hub, '--full'])).status, 2, 'sigma states captures nothing: it takes no --full')
})

test("a change that reaches every story of a board within the hub's preview cap is captured: the owner set that number", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await boardWithPillChanged(2)
  const calls = []
  const report = await sigma.runRecapture({ hub, app: null, since: 'HEAD', files: null, dryRun: false, capture: fakeCapture(dir, app, calls), now: () => AT })
  assert.deepEqual([report.apps[0].captured, report.apps[0].stopped, calls.length], [true, undefined, 1])
})

/** A hub whose canvas draws two screens, the home and the shop, with a device view, and a preview cap of `max`. */
async function twoScreens(max) {
  const app = initApp()
  writeFileSync(path.join(app, 'app', 'shop.tsx'), 'export default function Shop() {\n  return <div />;\n}\n')
  writeFileSync(path.join(app, '.storybook', 'stories', 'screens', 'shop.stories.tsx'), 'import Shop from "../../../app/shop";\n\nexport default { title: "Screens/Shop", component: Shop };\nexport const Default = { args: {} };\n')
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'a shop')
  const { hub, dir } = initHub(app)
  const captureFile = path.join(hub, 'sigma', 'mobile', 'capture.json')
  writeFileSync(captureFile, JSON.stringify({ ...readJson(captureFile), views: [{ name: 'duo-open', label: 'Duo · open', device: 'iPhone Duo', screen: { width: 951, height: 669 } }] }))
  capPreview(hub, max)
  const shop = node('RCTView', ['Shop'], { flex: 1 }, { box: { x: 0, y: 0, width: 390, height: 844 } })
  const { report } = await init(hub, initCapture(dir, app, [], { trees: { [HOME]: TREES[HOME], [SHOP]: shop }, titles: { ...TITLES, [SHOP]: ['Screens/Shop', 'Default'] }, failed: [] }))
  assert.equal(report.status, 'done', report.message)
  return { app, hub }
}
const HOME = 'screens-home--default'
const SHOP = 'screens-shop--default'

test('`sigma views --capture` of every screen is a full capture of that view: it stops past the preview cap; what a stopped one left, or a list of some, is taken', { skip: NEEDS_DEPS }, async () => {
  const { app, hub } = await twoScreens(1)
  const calls = []
  const capture = (options = {}) =>
    sigma.captureView({ hub, app: null, view: 'duo-open', only: null, lockWait: 0, lockDir: path.join(hub, '.gate-lock'), pid: process.pid, capture: async (args) => (calls.push(args), 1), now: () => AT, log: () => {}, ...options })
  const why = `mobile: every screen on Duo · open is a full capture of that view: nothing was captured.\nFor some screens: --only <state>[,<state>…].\n${ask('2 screens on ios, about a minute', 'views', '--hub', hub, '--app', 'mobile', '--capture', 'duo-open', '--full')}`
  for (const only of [null, [HOME, SHOP]]) assert.deepEqual(await capture({ only }), { status: 'refused', message: why, captured: [], failed: [] })
  assert.deepEqual([calls, existsSync(path.join(hub, 'sigma', 'captures', 'mobile--duo-open'))], [[], false])
  const command = await run(['views', '--hub', hub, '--capture', 'duo-open'])
  assert.deepEqual([command.status, command.stdout, command.stderr], [1, '', `sigma views: ${why}\n`])
  const named = () => calls.splice(0).map((args) => args[args.indexOf('--only') + 1])
  await capture({ only: [HOME] })
  assert.deepEqual(named(), [`^(?:${HOME})$`, `^(?:${HOME})$`], 'one screen: captured, and resumed once as it stopped')
  const stopped = await capture({ full: true })
  assert.deepEqual(named(), [`^(?:${HOME}|${SHOP})$`, `^(?:${HOME}|${SHOP})$`])
  // Nothing taken: every screen is still to take, so the way on is the same word.
  assert.equal(stopped.message, 'mobile: the capture on Duo · open stopped (exit 1), 0 of 2 screens taken: run it again, with --full, for the 2 left')
  // One taken, then it stops: what is left is taken with no flag, and --full never takes the first again.
  const takesHome = async (args) => {
    calls.push(args)
    const dir = path.join(hub, 'sigma', 'captures', 'mobile--duo-open')
    const entry = story(HOME, 'Screens/Home', 'Default', 'ios', { status: 'captured', hash: 'home-open' })
    for (const [file, value] of [[`results/ios/${HOME}.json`, { ...entry, versionKey: versionKeyOf(app) }], [entry.tree, { storyId: HOME, platform: 'ios', window: { width: 951, height: 669, scale: 3, fontScale: 1 }, root: TREES[HOME] }]]) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
      writeFileSync(path.join(dir, file), JSON.stringify(value))
    }
    return 1
  }
  assert.equal((await capture({ full: true, capture: takesHome })).message, 'mobile: the capture on Duo · open stopped (exit 1), 1 of 2 screens taken: run it again for the 1 left')
  named()
  for (const options of [{}, { full: true }]) {
    await capture(options)
    assert.deepEqual(named(), [`^(?:${SHOP})$`, `^(?:${SHOP})$`], JSON.stringify(options))
  }
  assert.equal((await run(['views', '--hub', hub, '--full'])).status, 2)
  assert.equal((await run(['views', '--hub', hub, '--capture', 'duo-open', '--full', '--only', HOME])).status, 2)
})

test('`sigma init --only` that names every state of the canvas, or of the code with no canvas yet, is a full capture: it stops past the preview cap', { skip: NEEDS_DEPS }, async () => {
  const { hub } = await twoScreens(1)
  const calls = []
  const only = (...ids) => init(hub, async (args) => (calls.push(args), 1), { only: ids })
  const every = await only(HOME, SHOP)
  assert.equal(every.text, `mobile: skipped: --only names every state, which is a full capture: nothing was captured.\n${ask('9 stories on ios and android, about a minute', 'init', '--hub', hub, '--app', 'mobile', '--full')}\n`)
  assert.deepEqual(calls, [])
  await only(HOME)
  assert.equal(calls.length, 2, 'one state: captured, and resumed once as it stopped')

  const app = appRepo()
  const bare = hubOver(app).hub
  capPreview(bare, 1)
  const ids = (await sigma.declaredStates(sigma.readHub(bare).apps[0], bare)).map((state) => state.id)
  assert.match((await run(['init', '--hub', bare, '--only', ids.join(',')])).stdout, /^mobile: skipped: --only names every state, which is a full capture: nothing was captured\.\n/)
})

// ── what is every story, and what it takes ──

const on = (platform, ...ids) => ids.map((id) => ({ id, platform }))
const selected = (platforms, ...ids) => ids.map((id) => ({ id, platforms, via: ['tailwind.config.ts'] }))

test('a selection reaches every story when it takes them all on one platform: route states, states gone and those no file is tied to are aside; never at or under the cap', () => {
  const reaches = (states, stories, { gone = [], unmapped = [], max = 2 } = {}) => sigma.reachesEveryStory({ states, gone, unmapped }, { stories }, max)
  const three = on('ios', 'a--x', 'b--x', 'c--x')
  assert.equal(reaches(selected(['ios'], 'a--x', 'b--x', 'c--x'), three), true)
  assert.equal(reaches(selected(['ios'], 'a--x', 'b--x'), three), false, 'one story is left')
  assert.equal(reaches(selected(['ios'], 'a--x', 'b--x', 'c--x'), three, { max: 3 }), false, 'within the cap')
  // Every story on iOS is a full capture of iOS, whatever Android holds.
  assert.equal(reaches(selected(['ios'], 'a--x', 'b--x', 'c--x'), [...three, ...on('android', 'a--x', 'b--x', 'c--x')]), true)
  // Storybook's preview reaches every story and no route: still every story.
  assert.equal(reaches(selected(['ios'], 'a--x', 'b--x', 'c--x'), [...three, ...on('ios', 'route-home--default')]), true)
  assert.equal(reaches(selected(['ios'], 'route-home--default'), [...three, ...on('ios', 'route-home--default')]), false)
  // Nothing can reach a state no file is tied to, or one that is gone.
  assert.equal(reaches(selected(['ios'], 'a--x', 'b--x', 'c--x'), [...three, ...on('ios', 'd--x', 'e--x')], { gone: selected(['ios'], 'd--x'), unmapped: ['e--x'] }), true)
  // A web app's pages are all its states.
  assert.equal(reaches(selected(['web'], 'route-a', 'route-b', 'c'), on('web', 'route-a', 'route-b', 'c')), true)
})

test('a time is said as a person says it, and a command is one a person can paste', () => {
  assert.deepEqual([5, 89, 91, 1500, 3600, 4400, 7167].map(sigma.aboutTime), ['about a minute', 'about a minute', 'about 2 min', 'about 25 min', 'about 1 h', 'about 1 h 15 min', 'about 2 h'])
  assert.equal(sigma.sigmaCommand(['capture', '--only', "^(?:a|b's)$", '--hub', '/my hub']), `node ${SIGMA} capture --only '^(?:a|b'\\''s)$' --hub '/my hub'`)
})

test('how long a full capture takes is read from the app’s last captures, platform by platform, the fullest one of each', { skip: NEEDS_DEPS }, async () => {
  const app = appRepo()
  const { hub, dir, out } = hubOver(app)
  const capture = (folder, ios, seconds) => {
    mkdirSync(folder, { recursive: true })
    const stories = Array.from({ length: ios }, (_, at) => ({ id: `s--${at}`, platform: 'ios' }))
    writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({ platforms: { ios: { device: 'd', seconds, clipSeconds: 0 } }, stories }))
  }
  // The last recapture took one slow story; the baseline holds ten, at 60 s each. Android was never captured.
  capture(dir, 1, 500)
  capture(path.join(out, 'baseline', 'mobile'), 10, 600)
  const read = sigma.readHub(hub)
  assert.deepEqual(
    [await sigma.fullSize(read.apps[0], read, { platforms: ['ios'] }), await sigma.fullSize(read.apps[0], read, { platforms: ['android'] }), await sigma.fullSize(read.apps[0], read, { source: 'routes' })],
    ['8 stories on ios, about 8 min', '8 stories on android, about a minute', '0 stories on ios and android, about a minute'],
  )
})

// ── what tells an agent to run Sigma ──

test('no skill, agent, brief, workflow or hook shows a Sigma command with --full but the sigma skill, which says only a person asks for it', () => {
  const texts = (folder) => (existsSync(path.join(ROOT, folder)) ? readdirSync(path.join(ROOT, folder), { recursive: true }) : []).map((file) => path.join(folder, String(file))).filter((file) => /\.(md|json|js|mjs|sh)$/.test(file) && !/node_modules|\/evals\/|\/tests\/|\.test\.mjs$/.test(file))
  const showing = ['skills', 'agents', 'workflows', 'hooks', 'templates', 'mods', 'tools/sigma/hooks'].flatMap(texts).filter((file) => /sigma(?:\.mjs)? (?:capture|init|gate|baseline|recapture|views)[^`\n]*--full/.test(readFileSync(path.join(ROOT, file), 'utf8')))
  assert.deepEqual(showing, ['skills/sigma/SKILL.md'])
  assert.match(readFileSync(path.join(ROOT, 'skills/sigma/SKILL.md'), 'utf8'), /\*\*Never pass `--full` on your own\.\*\*/)
})

// ── a resumed capture, and the platform it finished (issue #305) ──

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

/**
 * An Expo app of two stories (`still`, and `moving`, which quarantines itself), its capture folder, and
 * the programs a capture runs, first in its PATH: an `npx` that stands for Metro and its control
 * server, an `xcrun` and an `adb` that log each call and fail. The real ones are never reached.
 */
async function expoApp({ held = [] } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-full-expo-'))
  const app = path.join(root, 'app')
  const cli = path.join(app, 'node_modules', '@expo', 'cli')
  mkdirSync(path.join(cli, 'build', 'src', 'start', 'server', 'metro'), { recursive: true })
  writeFileSync(path.join(cli, 'package.json'), '{ "name": "@expo/cli", "version": "1.0.0" }')
  writeFileSync(path.join(cli, 'build', 'src', 'start', 'server', 'metro', 'instantiate.js'), '// reads EXPO_OVERRIDE_METRO_CONFIG\n')
  writeFileSync(path.join(app, 'package.json'), '{ "name": "app" }')
  writeFileSync(path.join(app, 'metro.config.js'), 'module.exports = {}\n')
  writeFileSync(path.join(app, '.gitignore'), 'node_modules\n')
  git(app, 'init', '-q', '-b', 'main')
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'main')
  const port = await freePort()
  const config = path.join(root, 'capture.json')
  const dir = path.join(root, 'captures')
  writeFileSync(config, JSON.stringify({ ...readJson(path.join(hubOver(app).hub, 'sigma', 'mobile', 'capture.json')), controlUrl: `http://127.0.0.1:${port}`, outDir: dir, quarantineFile: path.join(root, 'quarantine.json') }))
  writeFileSync(path.join(root, 'quarantine.json'), JSON.stringify(held))
  const bin = path.join(root, 'bin')
  const log = path.join(root, 'devices.log')
  mkdirSync(bin)
  writeFileSync(log, '')
  const entries = Object.fromEntries(['a-still--x', 'b-moving--x'].map((id) => [id, { id, title: id, name: 'X', type: 'story' }]))
  executable(path.join(bin, 'npx'), `#!/usr/bin/env node\nconst port = process.argv[process.argv.indexOf('--port') + 1]\nrequire('node:http').createServer((_, response) => response.end(${JSON.stringify(JSON.stringify({ entries }))})).listen(${port}, '127.0.0.1', () => console.log('Waiting on http://localhost:' + port))\n`)
  for (const tool of ['xcrun', 'adb']) executable(path.join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> '${log}'\nexit 1\n`)
  const env = { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, GRIMOIRE_SIGMA_DEPS: path.join(root, 'cache') }
  const taken = (platform, id, status) => {
    const entry = { ...story(id, id, 'X', platform, { status: status === 'quarantined' ? 'failed' : status, hash: `${platform}-${id}` }), versionKey: versionKeyOf(app) }
    const result = status === 'quarantined' ? { ...entry, status, image: null, tree: null, failure: null, quarantine: { reason: 'motion: a loop', date: '2026-12-17', owner: 'story parameter designCanvas.skip' } } : entry
    mkdirSync(path.join(dir, 'results', platform), { recursive: true })
    writeFileSync(path.join(dir, 'results', platform, `${id}.json`), JSON.stringify(result))
  }
  const resume = () => run(['capture', '--hub', root, '--app', app, '--config', config, '--full', '--resume'], env)
  return { dir, taken, resume, devices: () => readFileSync(log, 'utf8').split('\n').filter((line) => line !== '') }
}

test('a resumed capture whose platforms are both complete touches no device, a self-quarantined story on each, and writes its manifest', async () => {
  const { dir, taken, resume, devices } = await expoApp()
  for (const platform of ['ios', 'android']) {
    taken(platform, 'a-still--x', 'captured')
    taken(platform, 'b-moving--x', 'quarantined')
  }
  const { status, stdout, stderr } = await resume()
  assert.deepEqual([status, stderr, devices()], [0, '', []], stdout)
  assert.deepEqual(stdout.split('\n').filter((line) => /complete|kept|^\[/.test(line)), ['ios', 'android'].map((platform) => `${platform}: complete: its 2 stories were all taken from this code before the capture stopped`))
  assert.deepEqual(readJson(path.join(dir, 'manifest.json')).stories.map((entry) => [entry.platform, entry.id, entry.status]), [
    ['ios', 'a-still--x', 'captured'],
    ['ios', 'b-moving--x', 'quarantined'],
    ['android', 'a-still--x', 'captured'],
    ['android', 'b-moving--x', 'quarantined'],
  ])
})

test('a story the quarantine file holds is journalled so on a platform that is complete, with no device touched for it', async () => {
  const held = { id: 'a-still--x', reason: 'renders a native map', date: '2026-12-01', owner: 'app-engineer' }
  const { dir, taken, resume, devices } = await expoApp({ held: [held] })
  // Never journalled on iOS; captured on Android before the file held it.
  taken('ios', 'b-moving--x', 'quarantined')
  taken('android', 'a-still--x', 'captured')
  taken('android', 'b-moving--x', 'quarantined')
  const { status, stdout } = await resume()
  assert.deepEqual([status, devices()], [0, []], stdout)
  const stories = readJson(path.join(dir, 'manifest.json')).stories.filter((entry) => entry.id === held.id)
  assert.deepEqual(stories.map((entry) => [entry.platform, entry.status, entry.quarantine]), ['ios', 'android'].map((platform) => [platform, 'quarantined', { reason: held.reason, date: held.date, owner: held.owner }]))
})

test('a capture that stopped on the second platform goes on there: the first one, complete, is not walked through again', async () => {
  const { taken, resume, devices } = await expoApp()
  taken('ios', 'a-still--x', 'captured')
  taken('ios', 'b-moving--x', 'quarantined')
  taken('android', 'a-still--x', 'captured')
  const { status, stdout } = await resume()
  // The emulator is asked for, and is not there: the run ends on it. The simulator is never looked for.
  assert.deepEqual([status, devices()], [1, ['adb devices']], stdout)
  assert.match(stdout, /^ios: complete: its 2 stories were all taken from this code before the capture stopped$/m)
})
