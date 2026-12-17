// grimoire · tests for `sigma baseline`: the board built from main recorded under the hub's captures
// (its manifest, catalog, journal, trees and tree hashes, no picture, and which commit it is, and when), refused when
// the repo is not on main or the board is not of main's commit; and `--refresh`, which brings the
// baseline up to main's HEAD capturing again only what main changed since it.
//   Run:  node tools/sigma/tests/gate-baseline.test.mjs
// The capture is a fake: no device, no browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, sigma, stateTreeHash } from './support.mjs'
import { appRepo, failingCapture, fakeCapture, git, hubOver, readJson, stateTree, stoppingCapture, versionKeyOf, writeCapture } from './gate-support.mjs'

const AT = new Date('2026-12-03T09:30:00.000Z')
const REFRESH_AT = new Date('2026-12-05T08:00:00.000Z')
const TABS = 'components/molecules/toggle-tabs/toggle-tabs.tsx'

/**
 * The note a refresh gets for the states main reaches that the baseline never captured: the
 * fixture's board (writeCapture) holds neither the Pill's other story nor the home screen, which
 * renders the Pill and the feed made of the tabs.
 */
const neverCaptured = (ids) => `mobile: main reaches ${ids}, which the baseline never captured: not captured, and not on it. To add ${ids.includes(',') ? 'them' : 'it'}, main needs a full capture, and only a person can ask for one: sigma baseline --refresh --full.`

async function builtOnMain() {
  const app = appRepo()
  const { hub, dir, out } = hubOver(app)
  writeCapture(dir, app)
  await sigma.runHubBuild({ hub })
  return { app, hub, dir, out }
}

test("main's board is recorded as the baseline: what a recapture and its record need, and which commit it is", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out } = await builtOnMain()
  const report = await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  const base = path.join(out, 'baseline', 'mobile')
  assert.deepEqual(report, { apps: [{ name: 'mobile', recorded: base }] })
  assert.deepEqual(readJson(path.join(base, 'baseline.json')), { version: 1, app: 'mobile', ref: 'main', commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), at: '2026-12-03T09:30:00.000Z' })
  assert.deepEqual(readJson(path.join(base, 'manifest.json')), readJson(path.join(dir, 'manifest.json')))
  assert.deepEqual(readJson(path.join(base, 'catalog.json')), readJson(path.join(dir, 'site', 'data', 'catalog.json')))
  assert.deepEqual(readdirSync(path.join(base, 'results', 'ios')).sort(), ['atoms-pill--time.json', 'molecules-toggletabs--first-active.json'])
  assert.deepEqual(readdirSync(path.join(base, 'trees', 'ios')).sort(), ['atoms-pill--time.json', 'molecules-toggletabs--first-active.json'])
  // Each state's tree hash, read with main's bytes; and no picture or clip: main keeps none (spec D1).
  assert.deepEqual(readJson(path.join(base, 'tree-hashes.json')), {
    'ios/atoms-pill--time': stateTreeHash(stateTree('atoms-pill--time', 'main')),
    'ios/molecules-toggletabs--first-active': stateTreeHash(stateTree('molecules-toggletabs--first-active', 'main')),
  })
  assert.deepEqual(readdirSync(base).sort(), ['baseline.json', 'catalog.json', 'manifest.json', 'results', 'tree-hashes.json', 'trees'])
  // Recorded again, it replaces the last one whole.
  writeFileSync(path.join(base, 'stale.json'), '')
  await sigma.runBaseline({ hub, app: 'mobile', ref: 'main', now: () => AT })
  assert.equal(existsSync(path.join(base, 'stale.json')), false)
})

test('a repo not on main, or a board not captured from its commit, is refused with why, and nothing is recorded', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, out } = await builtOnMain()
  git(app, 'checkout', '-qb', 'feature')
  const branch = await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  assert.deepEqual(branch, { apps: [{ name: 'mobile', skipped: `its repo is on feature, not main: check out main, capture and build its board, then record the baseline` }] })
  git(app, 'checkout', '-q', 'main')
  writeFileSync(path.join(app, 'new.ts'), 'export const x = 1\n')
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'later')
  const stale = await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  assert.deepEqual(stale, { apps: [{ name: 'mobile', skipped: `its board was captured from ${git(app, 'rev-parse', 'HEAD~1').slice(0, 7)}, not main's ${git(app, 'rev-parse', 'HEAD').slice(0, 7)}: capture and build it again on main first` }] })
  assert.equal(existsSync(path.join(out, 'baseline')), false)
})

test('an app with no board yet is skipped, saying so', async () => {
  const app = appRepo()
  const { hub } = hubOver(app)
  assert.deepEqual(await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT }), { apps: [{ name: 'mobile', skipped: `its board is not built: run sigma build --hub ${hub} on main first` }] })
})

test('`sigma baseline --hub` prints where each baseline went; a bad call prints the usage', { skip: NEEDS_DEPS }, async () => {
  const { hub, out } = await builtOnMain()
  const result = spawnSync(process.execPath, [SIGMA, 'baseline', '--hub', hub], { encoding: 'utf8' })
  assert.equal(result.stderr, '')
  assert.equal(result.status, 0)
  assert.equal(result.stdout, `mobile: baseline recorded in ${path.join(out, 'baseline', 'mobile')}\n`)
  const bad = spawnSync(process.execPath, [SIGMA, 'baseline'], { encoding: 'utf8' })
  assert.deepEqual([bad.status, bad.stderr], [2, USAGE])
})

const USAGE = 'usage: sigma baseline --hub <dir> [--app <name>] [--ref <branch>] [--refresh [--lock-wait <seconds>] [--accept <file>[,<file>…]] [--full]]\n'

/** main captured, built and baselined, then `change` committed on main (a merge, as the refresh sees it). */
async function mergedOnMain(change) {
  const { app, hub, dir, out } = await builtOnMain()
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  const from = git(app, 'rev-parse', 'HEAD')
  change(app)
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'merged')
  return { app, hub, dir, out, base: path.join(out, 'baseline', 'mobile'), from, to: git(app, 'rev-parse', 'HEAD') }
}

const refreshOptions = (overrides) => ({
  app: null,
  ref: 'main',
  lockWait: 0,
  lockDir: path.join(mkdtempSync(path.join(tmpdir(), 'sigma-refresh-lock-')), 'gate.lock'),
  pid: process.pid,
  capture: async () => {
    throw new Error('no capture expected')
  },
  now: () => REFRESH_AT,
  log: () => {},
  ...overrides,
})

const captureArgs = (hub, app, only = null) => ['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json'), ...(only === null ? ['--full'] : ['--only', only, '--platform', 'ios'])]
/** What a stop ends with: what a full capture takes, that only a person asks for it, and the command (full.ts). */
const askForFull = (hub) => `nly a person can ask for a full capture: 8 stories on ios and android, about a minute. The command:\n  node ${SIGMA} baseline --hub ${hub} --app mobile --refresh --full`
/** The pictures of the states on `platform`: a whole capture takes iOS and Android. */
const imagesOf = (dir, platform = 'ios') => readJson(path.join(dir, 'manifest.json')).stories.filter((story) => story.platform === platform).map((story) => [story.id, story.image.hash])
const versionKeysOf = (dir) => readdirSync(path.join(dir, 'results', 'ios')).sort().map((file) => [file, readJson(path.join(dir, 'results', 'ios', file)).versionKey])

test('--refresh after a merge captures again only what main changed, and records main\'s HEAD as the baseline: no whole capture', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, base, from, to } = await mergedOnMain((root) => appendFileSync(path.join(root, TABS), '\n// tabs, rounder\n'))
  const calls = []
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: fakeCapture(dir, app, calls, 'main2') }) })
  assert.deepEqual(report, { status: 'done', message: '', apps: [{ name: 'mobile', refreshed: base, from, to, mode: 'recapture', captured: ['molecules-toggletabs--first-active'], gone: [] }], notes: [neverCaptured('screens-home--default')] , canvas: [], pictures: [], commit: null })
  assert.deepEqual(calls, [captureArgs(hub, app, '^(?:molecules-toggletabs--first-active)$')])
  assert.deepEqual(readJson(path.join(base, 'baseline.json')), { version: 1, app: 'mobile', ref: 'main', commit: to, treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), at: '2026-12-05T08:00:00.000Z' })
  const manifest = readJson(path.join(base, 'manifest.json'))
  assert.deepEqual([manifest.commit, manifest.treeHash, manifest.dirty], [to, git(app, 'rev-parse', 'HEAD^{tree}'), false])
  assert.deepEqual(imagesOf(base), [
    ['atoms-pill--time', 'atoms-pill--time@main'],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main2'],
  ])
  // The state main's change did not reach is carried into its new code version.
  assert.deepEqual(versionKeysOf(base), [
    ['atoms-pill--time.json', 'v-main2'],
    ['molecules-toggletabs--first-active.json', 'v-main2'],
  ])
  // The tree hashes are main's HEAD's; no picture lands in the baseline.
  assert.deepEqual(readJson(path.join(base, 'tree-hashes.json')), {
    'ios/atoms-pill--time': stateTreeHash(stateTree('atoms-pill--time', 'main')),
    'ios/molecules-toggletabs--first-active': stateTreeHash(stateTree('molecules-toggletabs--first-active', 'main2')),
  })
  assert.equal(existsSync(path.join(base, 'images')), false)
  // main's board has no record of before and after: it is compared with nothing.
  assert.equal(existsSync(path.join(dir, 'recaptures', 'latest.json')), false)
  assert.equal(existsSync(path.join(dir, 'site', 'data', 'changed.js')), false)
})

test('--refresh after a merge that reaches no state (a doc, a test) captures nothing: the baseline is stamped with main\'s code version, as a capture of it would be', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, base, from, to } = await mergedOnMain((root) => {
    writeFileSync(path.join(root, 'README.md'), '# app\n')
    writeFileSync(path.join(root, 'components/atoms/pill/pill.test.tsx'), "import { Pill } from './pill'\ntest('pill', () => Pill)\n")
  })
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) })
  assert.deepEqual(report, { status: 'done', message: '', apps: [{ name: 'mobile', refreshed: base, from, to, mode: 'recapture', captured: [], gone: [] }], notes: [] , canvas: [], pictures: [], commit: null })
  const manifest = readJson(path.join(base, 'manifest.json'))
  assert.deepEqual([manifest.commit, manifest.treeHash, manifest.dirty], [to, git(app, 'rev-parse', 'HEAD^{tree}'), false])
  assert.deepEqual(imagesOf(base), [
    ['atoms-pill--time', 'atoms-pill--time@main'],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main'],
  ])
  // The capture's code version: the committed tree listed, hashed (capture/git.ts).
  const versionKey = createHash('sha256').update(`${git(app, 'ls-tree', '-r', 'HEAD')}\n`).digest('hex').slice(0, 16)
  assert.deepEqual(versionKeysOf(base), [
    ['atoms-pill--time.json', versionKey],
    ['molecules-toggletabs--first-active.json', versionKey],
  ])
})

test('--refresh whose capture does not find a state main changed leaves it off the baseline, saying so: never main\'s old image stamped as its new code', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, base, from, to } = await mergedOnMain((root) => appendFileSync(path.join(root, TABS), '\n// tabs, rounder\n'))
  const calls = []
  // The capture's story index holds no tabs: `--only` matches nothing, and it exits 0.
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: fakeCapture(dir, app, calls, 'main2', ['atoms-pill--time']) }) })
  assert.deepEqual(report, {
    status: 'done',
    message: '',
    apps: [{ name: 'mobile', refreshed: base, from, to, mode: 'recapture', captured: [], gone: [] }],
    notes: [neverCaptured('screens-home--default'), 'mobile: the capture did not find molecules-toggletabs--first-active, which main changed since the baseline: left off it until a capture finds it'],
    canvas: [],
    pictures: [],
    commit: null,
  })
  assert.deepEqual(calls, [captureArgs(hub, app, '^(?:molecules-toggletabs--first-active)$')])
  const manifest = readJson(path.join(base, 'manifest.json'))
  assert.deepEqual([manifest.commit, manifest.treeHash, manifest.dirty], [to, git(app, 'rev-parse', 'HEAD^{tree}'), false])
  assert.deepEqual(imagesOf(base), [['atoms-pill--time', 'atoms-pill--time@main']])
  const versionKey = createHash('sha256').update(`${git(app, 'ls-tree', '-r', 'HEAD')}\n`).digest('hex').slice(0, 16)
  assert.deepEqual(versionKeysOf(base), [['atoms-pill--time.json', versionKey]])
})

/** The note a refresh gets for a state it captured that ended failed. */
const endedFailed = (key, reason) => `mobile: ${key} ended failed (timeout: ${reason}): the baseline records it failed, with no tree. A PR that reaches it has no before to compare with, and the canvas draws a note saying why, not an artboard.`

test('--refresh whose capture leaves a state main changed failed records the baseline, noting the state and why: the next gate is not left to compare with nothing unsaid', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, base, from, to } = await mergedOnMain((root) => appendFileSync(path.join(root, TABS), '\n// tabs, rounder\n'))
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: failingCapture(dir, fakeCapture(dir, app, [], 'main2'), { 'molecules-toggletabs--first-active': 'the screen never settled' }) }) })
  assert.deepEqual(report, {
    status: 'done',
    message: '',
    apps: [{ name: 'mobile', refreshed: base, from, to, mode: 'recapture', captured: ['molecules-toggletabs--first-active'], gone: [] }],
    notes: [neverCaptured('screens-home--default'), endedFailed('ios/molecules-toggletabs--first-active', 'the screen never settled')],
    canvas: [],
    pictures: [],
    commit: null,
  })
  assert.deepEqual(readJson(path.join(base, 'manifest.json')).stories.map((story) => [story.id, story.status]), [
    ['atoms-pill--time', 'captured'],
    ['molecules-toggletabs--first-active', 'failed'],
  ])
  assert.deepEqual(Object.keys(readJson(path.join(base, 'tree-hashes.json'))), ['ios/atoms-pill--time'])
})

test('--refresh --full notes each state that ended failed', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir } = await mergedOnMain((root) => writeFileSync(path.join(root, 'package.json'), '{ "name": "app" }\n'))
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ full: true, capture: failingCapture(dir, fakeCapture(dir, app, [], 'main2'), { 'atoms-pill--time': 'the app did not answer' }) }) })
  assert.equal(report.status, 'done', report.message)
  assert.deepEqual(report.notes, [
    'mobile: captured whole, as --full asked',
    endedFailed('ios/atoms-pill--time', 'the app did not answer'),
    endedFailed('android/atoms-pill--time', 'the app did not answer'),
  ])
})

test('--refresh resumes a capture that stops once before it fails, and the next refresh resumes one that stopped twice', { skip: NEEDS_DEPS }, async () => {
  const PILL = 'components/atoms/pill/pill.tsx'
  const { app, hub, dir, base, from, to } = await mergedOnMain((root) => appendFileSync(path.join(root, PILL), '\n// pill, rounder\n'))
  const args = captureArgs(hub, app, '^(?:atoms-pill--time|molecules-toggletabs--first-active)$')
  const first = []
  const failed = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: stoppingCapture(dir, app, first, { stops: [1, 0], suffix: 'main2' }) }) })
  assert.deepEqual([failed.status, failed.message], ['failed', `mobile: the capture failed (exit 1): its baseline stays at ${from.slice(0, 7)}`])
  assert.deepEqual(first, [args, 'took atoms-pill--time', [...args, '--resume']])
  assert.equal(readJson(path.join(base, 'baseline.json')).commit, from)
  const second = []
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: stoppingCapture(dir, app, second, { suffix: 'main2' }) }) })
  assert.deepEqual(report, { status: 'done', message: '', apps: [{ name: 'mobile', refreshed: base, from, to, mode: 'recapture', captured: ['atoms-pill--time', 'molecules-toggletabs--first-active'], gone: [] }], notes: [neverCaptured('atoms-pill--xp, screens-home--default')] , canvas: [], pictures: [], commit: null })
  assert.deepEqual(second, [[...args, '--resume'], 'took molecules-toggletabs--first-active'])
  assert.deepEqual(imagesOf(base), [
    ['atoms-pill--time', 'atoms-pill--time@main2'],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main2'],
  ])
  assert.deepEqual(versionKeysOf(base), [
    ['atoms-pill--time.json', versionKeyOf(app)],
    ['molecules-toggletabs--first-active.json', versionKeyOf(app)],
  ])
})

test('--refresh notes a state main reaches that the baseline never captured, and one no file is tied to: neither is captured', { skip: NEEDS_DEPS }, async () => {
  const PILL = 'components/atoms/pill/pill.tsx'
  const { app, hub, dir, base, from, to } = await mergedOnMain((root) => appendFileSync(path.join(root, PILL), '\n// pill, rounder\n'))
  // A probe the capture took, its story since gone from the index: neither the catalog nor the code ties it to a file.
  const manifest = readJson(path.join(base, 'manifest.json'))
  const pill = manifest.stories.find((entry) => entry.id === 'atoms-pill--time')
  const probe = { ...pill, id: 'tools-probe--boxes', title: 'Tools/Probe', name: 'Boxes', level: 'tools', tree: 'trees/ios/tools-probe--boxes.json' }
  writeFileSync(path.join(base, 'manifest.json'), JSON.stringify({ ...manifest, stories: [...manifest.stories, probe] }))
  writeFileSync(path.join(base, 'results', 'ios', 'tools-probe--boxes.json'), JSON.stringify({ ...readJson(path.join(base, 'results', 'ios', 'atoms-pill--time.json')), ...probe }))
  writeFileSync(path.join(base, probe.tree), JSON.stringify({ ...readJson(path.join(base, pill.tree)), storyId: probe.id }))
  const calls = []
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: fakeCapture(dir, app, calls, 'main2') }) })
  assert.deepEqual(report, {
    status: 'done',
    message: '',
    apps: [{ name: 'mobile', refreshed: base, from, to, mode: 'recapture', captured: ['atoms-pill--time', 'molecules-toggletabs--first-active'], gone: [] }],
    notes: [
      "mobile: the baseline holds tools-probe--boxes, which neither its catalog nor main's code ties to a file: no change reaches it, so it keeps the baseline's capture.",
      neverCaptured('atoms-pill--xp, screens-home--default'),
    ],
    canvas: [],
    pictures: [],
    commit: null,
  })
  assert.deepEqual(calls, [captureArgs(hub, app, '^(?:atoms-pill--time|molecules-toggletabs--first-active)$')])
  assert.deepEqual(imagesOf(base), [
    ['atoms-pill--time', 'atoms-pill--time@main2'],
    ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main2'],
    ['tools-probe--boxes', 'atoms-pill--time@main'],
  ])
})

test('--refresh that fails names every app in its report: the one that failed, with why, and each after it', { skip: NEEDS_DEPS }, async () => {
  const { hub, from } = await mergedOnMain((root) => appendFileSync(path.join(root, TABS), '\n// tabs, rounder\n'))
  const config = readJson(path.join(hub, 'grimoire.config.json'))
  config.sigma.apps.push({ name: 'tablet', repo: 'mobile', kind: 'react-native', build: 'sigma/mobile/build.json', exclude: [] })
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify(config))
  const message = `mobile: the capture failed (exit 1): its baseline stays at ${from.slice(0, 7)}`
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: async () => 1 }) })
  assert.deepEqual(report, {
    status: 'failed',
    message,
    apps: [
      { name: 'mobile', failed: message },
      { name: 'tablet', skipped: 'it has no capture config in the sigma block: nothing captures it' },
    ],
    notes: [],
    canvas: [],
    pictures: [],
    commit: null,
  })
})

test('--refresh that waits on the lock while its holder brings the baseline to main\'s HEAD finds it current once it holds the lock: it captures nothing', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, base, to } = await mergedOnMain((root) => appendFileSync(path.join(root, TABS), '\n// tabs, rounder\n'))
  const options = refreshOptions({ lockWait: 60 })
  const held = await sigma.takeGateLock({ dir: options.lockDir, waitSeconds: 0, owner: { pid: process.pid, hub: 'another-hub', since: '2026-12-05T07:00:00.000Z' } })
  // While this refresh waits, the holder captures main's HEAD, records it as the baseline, and lets go.
  const sleep = async () => {
    if (!existsSync(options.lockDir)) return
    writeCapture(dir, app, { suffix: 'main2', versionKey: versionKeyOf(app) })
    await sigma.runHubBuild({ hub })
    await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
    held.release()
  }
  const report = await sigma.runBaselineRefresh({ hub, ...options, sleep })
  assert.deepEqual(report, { status: 'done', message: '', apps: [{ name: 'mobile', current: base, commit: to }], notes: [] , canvas: [], pictures: [], commit: null })
  assert.equal(readJson(path.join(base, 'baseline.json')).commit, to)
})

test('--refresh after a merge it cannot tie to a story (package.json) captures nothing and leaves the baseline where it is, saying what to do; --full, which a person asks for, captures the app whole', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, base, from, to } = await mergedOnMain((root) => writeFileSync(path.join(root, 'package.json'), '{ "name": "app" }\n'))
  const recorded = readJson(path.join(base, 'baseline.json'))
  // A feature's pictures, which a refresh that captures would delete.
  mkdirSync(path.join(dir, 'images'), { recursive: true })
  writeFileSync(path.join(dir, 'pictures.json'), JSON.stringify({ version: 2, feature: 'a-feature' }))
  const pictures = readdirSync(path.join(dir, 'images'))
  const calls = []
  const refresh = (options = {}) => sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: fakeCapture(dir, app, calls, 'main2'), ...options }) })
  assert.deepEqual(await refresh(), {
    status: 'done',
    message: '',
    apps: [
      {
        name: 'mobile',
        skipped: [
          `main changes 1 file that Sigma cannot tie to a story, and that may change what is drawn: no capture, and the baseline stays at ${from.slice(0, 7)}.`,
          '  package.json',
          `Read it. If it draws nothing, run the refresh again:\n  node ${SIGMA} baseline --hub ${hub} --app mobile --refresh --accept package.json`,
          `If it may change every story: o${askForFull(hub)}`,
        ].join('\n'),
      },
    ],
    notes: [],
    canvas: [],
    pictures: [],
    commit: null,
  })
  assert.deepEqual([calls, readJson(path.join(base, 'baseline.json')), readdirSync(path.join(dir, 'images'))], [[], recorded, pictures])
  const report = await refresh({ full: true })
  assert.deepEqual([report.status, report.apps, report.notes], ['done', [{ name: 'mobile', refreshed: base, from, to, mode: 'whole' }], ['mobile: captured whole, as --full asked']])
  assert.deepEqual(calls, [captureArgs(hub, app)])
  for (const platform of ['ios', 'android'])
    assert.deepEqual(imagesOf(base, platform), [
      ['atoms-pill--time', 'atoms-pill--time@main2'],
      ['molecules-toggletabs--first-active', 'molecules-toggletabs--first-active@main2'],
    ])
  assert.equal(readJson(path.join(base, 'baseline.json')).commit, to)
})

test("--refresh after a merge that reaches every story captures nothing, past the hub's preview cap", { skip: NEEDS_DEPS }, async () => {
  const PILL = 'components/atoms/pill/pill.tsx'
  const { hub, from } = await mergedOnMain((root) => appendFileSync(path.join(root, PILL), '\n// pill, rounder\n'))
  const file = path.join(hub, 'grimoire.config.json')
  const config = readJson(file)
  writeFileSync(file, JSON.stringify({ ...config, sigma: { ...config.sigma, preview: { max: 1 } } }))
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) })
  assert.deepEqual(report.apps, [{ name: 'mobile', skipped: `main reaches every story, through ${PILL}: no capture, and the baseline stays at ${from.slice(0, 7)}.\nO${askForFull(hub)}` }])
})

test("--refresh --full captures a baseline already at main's HEAD whole again: after a change to the hub's capture config, which no reach sees", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out } = await builtOnMain()
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  const head = git(app, 'rev-parse', 'HEAD')
  const calls = []
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ full: true, capture: fakeCapture(dir, app, calls, 'main2') }) })
  assert.deepEqual([report.status, report.apps, calls], ['done', [{ name: 'mobile', refreshed: path.join(out, 'baseline', 'mobile'), from: head, to: head, mode: 'whole' }], [captureArgs(hub, app)]])
})

test('--refresh after a merge whose file reach cannot decide is one --accept names (read, and found to draw nothing) captures again only what main changed, saying so', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, base, from, to } = await mergedOnMain((root) => {
    appendFileSync(path.join(root, TABS), '\n// tabs, rounder\n')
    writeFileSync(path.join(root, 'package.json'), '{ "name": "app" }\n')
  })
  const calls = []
  const report = await sigma.runBaselineRefresh({ hub, ...refreshOptions({ capture: fakeCapture(dir, app, calls, 'main2'), accept: ['package.json'] }) })
  assert.deepEqual(report, {
    status: 'done',
    message: '',
    apps: [{ name: 'mobile', refreshed: base, from, to, mode: 'recapture', captured: ['molecules-toggletabs--first-active'], gone: [] }],
    notes: [`mobile: main changed package.json since the baseline at ${from.slice(0, 7)}, which no captured state is known to reach and which --accept says draws nothing: not captured for it`, neverCaptured('screens-home--default')],
    canvas: [],
    pictures: [],
    commit: null,
  })
  assert.deepEqual(calls, [captureArgs(hub, app, '^(?:molecules-toggletabs--first-active)$')])
})

test('--refresh with the baseline already at main\'s HEAD does nothing; one with no baseline, off main or with uncommitted changes is skipped with why; a held lock blocks', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, out } = await builtOnMain()
  const base = path.join(out, 'baseline', 'mobile')
  assert.deepEqual(await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) }), {
    status: 'done',
    message: '',
    apps: [{ name: 'mobile', skipped: `no baseline to refresh. The first one needs a full capture of main, and only a person can ask for it: sigma capture --full, sigma build, then sigma baseline --hub ${hub}` }],
    notes: [],
    canvas: [],
    pictures: [],
    commit: null,
  })
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  const recorded = readJson(path.join(base, 'baseline.json'))
  assert.deepEqual(await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) }), { status: 'done', message: '', apps: [{ name: 'mobile', current: base, commit: git(app, 'rev-parse', 'HEAD') }], notes: [] , canvas: [], pictures: [], commit: null })
  assert.deepEqual(readJson(path.join(base, 'baseline.json')), recorded)
  git(app, 'checkout', '-qb', 'feature')
  assert.deepEqual((await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) })).apps, [{ name: 'mobile', skipped: 'its repo is on feature, not main: check out main, then refresh' }])
  git(app, 'checkout', '-q', 'main')
  writeFileSync(path.join(app, 'README.md'), '# app\n')
  assert.deepEqual((await sigma.runBaselineRefresh({ hub, ...refreshOptions({}) })).apps, [{ name: 'mobile', skipped: "its repo has uncommitted changes: the baseline is main's committed code, so commit them or set them aside first" }])
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'docs')
  const options = refreshOptions({})
  const held = await sigma.takeGateLock({ dir: options.lockDir, waitSeconds: 0, owner: { pid: process.pid, hub: 'another-hub', since: '2026-12-05T07:00:00.000Z' } })
  try {
    assert.deepEqual(await sigma.runBaselineRefresh({ hub, ...options }), {
      status: 'blocked',
      message: `BLOCKED: another sigma gate or baseline refresh holds ${options.lockDir} (pid ${process.pid}, gating another-hub since 2026-12-05T07:00:00.000Z). Wait for it, or pass a longer --lock-wait.`,
      apps: [],
      notes: [],
      canvas: [],
      pictures: [],
      commit: null,
    })
  } finally {
    held.release()
  }
  assert.deepEqual(readJson(path.join(base, 'baseline.json')), recorded)
})

test('`sigma baseline --hub --refresh` says what it did per app; --lock-wait without --refresh prints the usage', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, out } = await builtOnMain()
  await sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  const env = { ...process.env, SIGMA_GATE_LOCK_DIR: path.join(mkdtempSync(path.join(tmpdir(), 'sigma-refresh-lock-')), 'gate.lock') }
  const current = spawnSync(process.execPath, [SIGMA, 'baseline', '--hub', hub, '--refresh', '--lock-wait', '60'], { encoding: 'utf8', env })
  assert.deepEqual([current.status, current.stdout, current.stderr], [0, `mobile: baseline already at main's ${git(app, 'rev-parse', 'HEAD').slice(0, 7)}: nothing to refresh\n`, ''])
  git(app, 'checkout', '-qb', 'feature')
  const off = spawnSync(process.execPath, [SIGMA, 'baseline', '--hub', hub, '--refresh'], { encoding: 'utf8', env })
  assert.deepEqual([off.status, off.stdout], [1, 'mobile: skipped: its repo is on feature, not main: check out main, then refresh\n'])
  assert.equal(existsSync(path.join(out, 'baseline', 'mobile', 'baseline.json')), true)
  const bad = spawnSync(process.execPath, [SIGMA, 'baseline', '--hub', hub, '--lock-wait', '60'], { encoding: 'utf8', env })
  assert.deepEqual([bad.status, bad.stderr], [2, USAGE])
  // --accept is a refresh's alone: it says what a change to main draws.
  const acceptAlone = spawnSync(process.execPath, [SIGMA, 'baseline', '--hub', hub, '--accept', 'package.json'], { encoding: 'utf8', env })
  assert.deepEqual([acceptAlone.status, acceptAlone.stderr], [2, USAGE])
  // So is --full: recording a baseline captures nothing.
  const fullAlone = spawnSync(process.execPath, [SIGMA, 'baseline', '--hub', hub, '--full'], { encoding: 'utf8', env })
  assert.deepEqual([fullAlone.status, fullAlone.stderr], [2, USAGE])
})
