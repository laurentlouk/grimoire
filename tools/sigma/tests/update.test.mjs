// grimoire · tests for `sigma update` (spec 2026-12-12-sigma-atomic-update D2): the canvas brought to
// main's code, where only what a change shows is captured, only what its tree says changed is corrected,
// and every other file keeps its bytes.
//   Run:  node tools/sigma/tests/update.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { needsChromium, NEEDS_DEPS, SIGMA, sigma, story, testPng } from './support.mjs'
import { git, versionKeyOf } from './gate-support.mjs'
import { AT, bytesUnder, cdnFetch, drawFrameIn, homeArtboardOf, init, initApp, initHub, json, node, pillPreviewOf, WINDOW } from './canvas-support.mjs'

const PILL = 'atoms-pill--time'
const XP = 'atoms-pill--xp'
const HOME = 'screens-home--default'
const PILL_FILE = 'components/atoms/pill/pill.tsx'
const STORIES = '.storybook/stories/atoms/pill.stories.tsx'
const YELLOW = '#ffcc00'
const CORAL = '#ff8a65'
const TITLES = { [PILL]: ['Atoms/Pill', 'Time'], [XP]: ['Atoms/Pill', 'Experience'], 'atoms-pill--cool': ['Atoms/Pill', 'Cool'], [HOME]: ['Screens/Home', 'Default'] }

// ── an app of plain boxes: what a screenshot can be painted of by hand ──

const pill = (fill, y, owners) => node('RCTView', owners, { backgroundColor: fill }, { box: { x: 0, y, width: 60, height: 20 } })
const treesOf = (fill, feed = '#eeeeee') => ({
  [PILL]: node('RCTView', [], {}, { box: { x: 0, y: 0, width: 390, height: 844 }, children: [pill(fill, 0, ['Pill'])] }),
  [HOME]: node('RCTView', ['Home'], { backgroundColor: '#ffffff' }, { box: { x: 0, y: 0, width: 390, height: 844 }, children: [node('RCTView', ['Home', 'Feed'], { backgroundColor: feed }, { box: { x: 0, y: 0, width: 390, height: 200 } }), pill(fill, 250, ['Home', 'Pill'])] }),
})
const refOf = (state, at) => `sigma://mobile/ios/${state}#${at}`
const DRAWN = {
  [PILL]: `<div data-sigma-state="${PILL}" data-sigma-ref="${refOf(PILL, 'RCTView/Pill:RCTView')}" style="width: 60px; height: 20px; background-color: ${YELLOW}"></div>`,
  [HOME]: `<div data-sigma-state="${HOME}" data-sigma-ref="${refOf(HOME, 'Home:RCTView')}" style="position: relative; width: 390px; height: 844px; background-color: #ffffff"><div data-sigma-ref="${refOf(HOME, 'Home:RCTView/Feed:RCTView')}" style="height: 200px; background-color: #eeeeee"></div><div data-sigma-ref="${refOf(HOME, 'Home:RCTView/Pill:RCTView')}" style="position: absolute; top: 250px; width: 60px; height: 20px; background-color: ${YELLOW}"></div></div>`,
}
const rgb = (hex) => [...hex.slice(1).match(/../g).map((part) => Number.parseInt(part, 16)), 255]
/** The screenshot of a tree of plain boxes. */
const shotOf = (root) => {
  const boxes = []
  const visit = (value) => {
    if (value.style.backgroundColor !== undefined) boxes.push([value.box, rgb(value.style.backgroundColor)])
    value.children.forEach(visit)
  }
  visit(root)
  boxes.reverse()
  const { width, height, scale } = WINDOW
  return testPng(width * scale, height * scale, (x, y) => boxes.find(([box]) => x >= box.x * scale && x < (box.x + box.width) * scale && y >= box.y * scale && y < (box.y + box.height) * scale)?.[1] ?? [255, 255, 255, 255])
}

/**
 * `sigma capture` on the app's code now, whose stories draw `trees`: those `--only` matches, all without
 * it, each journalled under this code's version, and a manifest of what that journal holds. Its nth run
 * takes `stops[n]` states at most and, when one is left, exits 1 with no manifest.
 */
const capturing = (dir, app, calls, trees, { stops = [], failed = [] } = {}) => {
  let runs = 0
  return async (args) => {
    calls.push(args)
    const limit = stops[runs] ?? Number.POSITIVE_INFINITY
    runs += 1
    const versionKey = versionKeyOf(app)
    const at = args.indexOf('--only')
    const only = at === -1 ? null : new RegExp(args[at + 1])
    const journal = (id) => path.join(dir, 'results', 'ios', `${id}.json`)
    const taken = (id) => existsSync(journal(id)) && JSON.parse(readFileSync(journal(id), 'utf8')).versionKey === versionKey
    const asked = [...Object.keys(trees), ...failed].filter((id) => (only === null || only.test(id)) && !(args.includes('--resume') && taken(id)))
    for (const id of asked.slice(0, limit)) {
      const entry = story(id, ...TITLES[id], 'ios', { status: failed.includes(id) ? 'failed' : 'captured', hash: `${id}-image` })
      if (entry.status === 'captured') {
        entry.image = { hash: `${id}-image`, width: WINDOW.width * WINDOW.scale, height: WINDOW.height * WINDOW.scale }
        json(path.join(dir, entry.tree), { storyId: id, platform: 'ios', window: WINDOW, root: trees[id] })
        mkdirSync(path.join(dir, 'images'), { recursive: true })
        writeFileSync(path.join(dir, 'images', `${id}-image.png`), shotOf(trees[id]))
      }
      json(journal(id), { ...entry, versionKey })
      calls.push(id)
    }
    if (asked.length > limit) return 1
    const stories = Object.keys(TITLES).filter(taken).map((id) => JSON.parse(readFileSync(journal(id), 'utf8'))).map(({ versionKey: _, ...entry }) => entry)
    const counts = { captured: stories.filter((entry) => entry.status === 'captured').length, failed: stories.filter((entry) => entry.status === 'failed').length, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 }
    json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false, platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts } }, stories })
    return 0
  }
}

/** A hub whose canvas a whole init wrote, both frames drawn, the run's pictures cleaned up. */
async function drawnHub() {
  const app = initApp()
  const { hub, dir } = initHub(app)
  const { report } = await init(hub, capturing(dir, app, [], treesOf(YELLOW), { failed: [XP] }))
  assert.equal(report.status, 'done', report.message)
  drawFrameIn(homeArtboardOf(hub), HOME, DRAWN[HOME])
  drawFrameIn(pillPreviewOf(hub), PILL, DRAWN[PILL])
  sigma.runInitCleanup({ hub, app: null })
  const design = path.join(hub, 'sigma', 'design', 'mobile')
  return { app, hub, dir, design, was: bytesUnder(design), from: git(app, 'rev-parse', 'HEAD') }
}

/** Writes each file (null removes it) and commits on the app's branch; the commit. */
function commit(app, files) {
  for (const [file, text] of Object.entries(files)) {
    const at = path.join(app, file)
    if (text === null) rmSync(at)
    else {
      mkdirSync(path.dirname(at), { recursive: true })
      writeFileSync(at, typeof text === 'function' ? text(readFileSync(at, 'utf8')) : text)
    }
  }
  git(app, 'add', '-A')
  git(app, 'commit', '-qm', 'change')
  return git(app, 'rev-parse', 'HEAD')
}
const recolour = (app) => commit(app, { [PILL_FILE]: (text) => text.replace('borderRadius: 9999', 'borderRadius: 8') })

const noCapture = async () => assert.fail('nothing was to capture')
async function update(hub, capture = noCapture, options = {}) {
  const logs = []
  const report = await sigma.runUpdate({ hub, app: null, dryRun: false, resume: false, accept: [], lockWait: 0, lockDir: path.join(hub, '.gate-lock'), pid: process.pid, capture, now: () => new Date(AT), log: (line) => logs.push(line), fetch: cdnFetch(), ...options })
  return { report, logs, text: sigma.formatUpdate(report, hub), app: report.apps[0] }
}
/** The design folder's files whose bytes differ from `was`. */
const differing = (design, was) => {
  const is = bytesUnder(design)
  return [...new Set([...is.keys(), ...was.keys()])].filter((file) => !is.get(file)?.equals(was.get(file) ?? Buffer.alloc(0))).sort()
}
const recordIn = (design) => JSON.parse(readFileSync(path.join(design, 'sigma.json'), 'utf8'))
/** The stories a run of the capture was asked for. */
const askedFor = (args) => Object.keys(TITLES).filter((id) => new RegExp(args[args.indexOf('--only') + 1]).test(id))

// ── the update ──

test("a component's colour changed: only what shows it is captured, each drawing corrected in place with no model, every other file its bytes", { skip: needsChromium() }, async () => {
  const { app, hub, dir, design, was, from } = await drawnHub()
  const to = recolour(app)
  const calls = []
  const { report, text, app: updated } = await update(hub, capturing(dir, app, calls, treesOf(CORAL), { failed: [XP] }), { drawer: () => sigma.artboardDrawer(() => {}) })
  assert.equal(report.status, 'done', report.message)
  assert.deepEqual(calls.filter((call) => typeof call === 'string'), [PILL, HOME, XP], 'the stories captured: one that failed is tried again')
  assert.deepEqual([updated.from, updated.to, updated.captured, updated.added, updated.gone], [from, to, [PILL, XP, HOME], [], []])
  assert.deepEqual([updated.canvas.changed, updated.canvas.patched, updated.canvas.toDraw], [[PILL, HOME], [PILL, HOME], []])
  const preview = path.relative(design, pillPreviewOf(hub))
  const artboard = path.relative(design, homeArtboardOf(hub))
  // The colour the app draws is one of the system's, in both copies of its tokens and on its cover.
  const tokens = ['system/project', 'screens/project/ds/mobile'].flatMap((root) => ['css', 'json'].map((kind) => `${root}/tokens.${kind}`))
  assert.deepEqual(differing(design, was), [artboard, 'sigma.json', preview, ...tokens, 'system/project/components/Cover/preview.html', `trees/${PILL}.json`, `trees/${HOME}.json`].sort())
  // Each file is what it was but the colour.
  for (const file of [preview, artboard, `trees/${PILL}.json`, `trees/${HOME}.json`]) assert.equal(readFileSync(path.join(design, file), 'utf8'), was.get(file).toString('utf8').replace(YELLOW, file.startsWith('trees') ? CORAL : 'var(--color-ff8a65)'), file)
  assert.equal(recordIn(design).upTo, to)
  assert.deepEqual(text.split('\n'), [`mobile: updated from ${from.slice(0, 7)} to ${to.slice(0, 7)}: 3 captured again`, `mobile: canvas: changed: ${PILL}, ${HOME}; 10 files written, 0 removed; corrected with no model: ${PILL}, ${HOME}`, ''])
  // No picture is kept: nothing is left to draw.
  assert.equal(existsSync(path.join(dir, 'images')), false)
  // Nothing more to do, and nothing captured for it.
  const after = bytesUnder(design)
  assert.equal((await update(hub)).text, `mobile: its canvas stands for main's ${to.slice(0, 7)} already: nothing to update\n`)
  assert.deepEqual(differing(design, after), [])
})

test('an update needs no capture folder: another machine, with the design files git holds, captures only the change', { skip: needsChromium() }, async () => {
  const { app, hub, dir, design, was } = await drawnHub()
  rmSync(dir, { recursive: true, force: true })
  recolour(app)
  const calls = []
  const { report, app: updated } = await update(hub, capturing(dir, app, calls, treesOf(CORAL), { failed: [XP] }), { drawer: () => sigma.artboardDrawer(() => {}) })
  assert.equal(report.status, 'done', report.message)
  assert.deepEqual([updated.canvas.patched, updated.canvas.toDraw, updated.canvas.left], [[PILL, HOME], [], undefined])
  assert.equal(differing(design, was).length, 10)
})

test('with no browser to check a correction in, each changed drawing is a model’s to correct: its brief starts from it, its screenshot waits', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design } = await drawnHub()
  recolour(app)
  const { app: updated } = await update(hub, capturing(dir, app, [], treesOf(CORAL)))
  assert.deepEqual([updated.canvas.patched, updated.canvas.toDraw], [undefined, [PILL, HOME]])
  assert.deepEqual(sigma.toDrawOf(hub, null).map((frame) => [frame.state, existsSync(path.join(dir, 'draw', frame.state, 'seed.html'))]).sort(), [[PILL, true], [HOME, true]])
  assert.equal(existsSync(path.join(dir, 'images', `${HOME}-image.png`)), true)
  assert.equal(recordIn(design).upTo, git(app, 'rev-parse', 'HEAD'))
})

test('a comment, a test or a doc changed: nothing is captured, and the canvas records the commit it stands for', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design, was, from } = await drawnHub()
  const to = commit(app, { [PILL_FILE]: (text) => text.replace('A rounded label.', 'The rounded label.'), 'README.md': '# app\n', 'components/atoms/pill/pill.test.tsx': 'test("pill", () => {});\n' })
  const { text, app: updated } = await update(hub)
  assert.deepEqual([updated.captured, updated.added, updated.gone], [[], [], []])
  assert.equal(updated.unseen.includes(HOME), true, 'the home screen reaches the file, and shows nothing of it')
  assert.deepEqual(differing(design, was), ['sigma.json', 'system/project/components/Pill/README.md'], 'the component’s own description is its comment')
  assert.deepEqual([recordIn(design).upTo, recordIn(design).commit], [to, from])
  assert.match(text, new RegExp(`^mobile: updated from ${from.slice(0, 7)} to ${to.slice(0, 7)}: no state shows the change \\(\\d more reach it and do not show it\\)\nmobile: canvas: no drawing changed; 2 files written, 0 removed\n$`))
})

test('a story added is captured and left to draw; one deleted leaves the canvas with its tree; no other state is taken', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, was } = await drawnHub()
  commit(app, { [STORIES]: (text) => `${text}\nexport const Cool: StoryObj<PillProps> = {\n  args: { tone: "cool", label: "cool" },\n};\n` })
  const calls = []
  const added = await update(hub, capturing(dir, app, calls, { ...treesOf(YELLOW), 'atoms-pill--cool': treesOf('#00ccff')[PILL] }, { failed: [XP] }))
  assert.equal(added.report.status, 'done', added.report.message)
  assert.deepEqual([added.app.added, added.app.gone, added.app.canvas.toDraw], [['atoms-pill--cool'], [], ['atoms-pill--cool']])
  assert.equal(calls.includes(HOME), false, 'the home screen does not show a story of the pill')
  assert.equal(existsSync(path.join(design, 'trees', 'atoms-pill--cool.json')), true)
  assert.equal(readFileSync(homeArtboardOf(hub)).equals(was.get(path.relative(design, homeArtboardOf(hub)))), true)
  assert.equal(readFileSync(pillPreviewOf(hub), 'utf8').includes(DRAWN[PILL]), true, 'the story drawn before keeps its drawing')

  commit(app, { [STORIES]: (text) => text.replace(/\nexport const Cool[\s\S]*$/, '') })
  const gone = await update(hub, capturing(dir, app, [], treesOf(YELLOW), { failed: [XP] }))
  assert.equal(gone.report.status, 'done', gone.report.message)
  assert.deepEqual([gone.app.added, gone.app.gone], [[], ['atoms-pill--cool']])
  assert.equal(existsSync(path.join(design, 'trees', 'atoms-pill--cool.json')), false)
  assert.equal(readFileSync(pillPreviewOf(hub), 'utf8'), was.get(path.relative(design, pillPreviewOf(hub))).toString('utf8'), 'back to its bytes')
})

test('a file no state is tied to stops the update before any capture, until it is accepted; a version bump does not', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design, was, from } = await drawnHub()
  const to = commit(app, { 'babel.config.js': 'module.exports = {}\n' })
  const stopped = await update(hub)
  assert.deepEqual(stopped.report.apps, [{ name: 'mobile', stopped: ['babel.config.js'], from, to }])
  assert.deepEqual(differing(design, was), [])
  const full = `only a person can ask for a full capture: node ${SIGMA} init --hub ${hub} --app mobile --full`
  assert.equal(stopped.text, `mobile: stopped before capturing: main changed babel.config.js since ${from.slice(0, 7)}, which no state is tied to and which may change what renders. Read it: if no drawing changes, run again with --accept babel.config.js; else ${full}\n`)
  const accepted = await update(hub, noCapture, { accept: ['babel.config.js'] })
  assert.deepEqual([accepted.report.status, recordIn(design).upTo], ['done', to])

  commit(app, { 'package.json': '{ "name": "app", "version": "1.0.0", "dependencies": {} }\n' })
  await update(hub, noCapture, { accept: ['package.json'] })
  const bumped = commit(app, { 'package.json': '{ "name": "app", "version": "1.1.0", "dependencies": {} }\n' })
  const release = await update(hub)
  assert.deepEqual([release.report.status, recordIn(design).upTo], ['done', bumped])
  assert.match(release.report.notes.join('\n'), /^mobile: only the app's version changed in package\.json: no state is captured for it\./)
  const dependency = commit(app, { 'package.json': '{ "name": "app", "version": "1.1.0", "dependencies": { "left-pad": "1" } }\n' })
  assert.deepEqual((await update(hub)).report.apps, [{ name: 'mobile', stopped: ['package.json'], from: bumped, to: dependency }])
})

test("a change every story of the canvas shows stops the update before any capture, past the hub's preview cap: only a person can ask for the app whole", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design, was, from } = await drawnHub()
  const file = path.join(hub, 'grimoire.config.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  json(file, { ...config, sigma: { ...config.sigma, preview: { max: 2 } } })
  const to = recolour(app)
  for (const options of [{}, { dryRun: true }]) {
    const { report, text } = await update(hub, noCapture, options)
    assert.deepEqual(report.apps, [{ name: 'mobile', every: [PILL_FILE], from, to }])
    assert.equal(text, `mobile: stopped before capturing: every story shows what main changed since ${from.slice(0, 7)}, through ${PILL_FILE}: only a person can ask for a full capture: node ${SIGMA} init --hub ${hub} --app mobile --full\n`)
  }
  assert.deepEqual(differing(design, was), [])
  const run = spawnSync(process.execPath, [SIGMA, 'update', '--hub', hub], { encoding: 'utf8', env: { ...process.env, SIGMA_GATE_LOCK_DIR: path.join(hub, '.gate-lock') } })
  assert.deepEqual([run.status, run.stdout.startsWith('mobile: stopped before capturing: every story shows')], [1, true], 'a stop is no success')
})

test('a capture that stops leaves the canvas as it was; the next update goes on from the states it took', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, was, from } = await drawnHub()
  const to = recolour(app)
  const calls = []
  const capture = capturing(dir, app, calls, treesOf(CORAL), { stops: [1, 0] })
  const stopped = await update(hub, capture)
  assert.deepEqual([stopped.report.status, calls.filter((call) => typeof call === 'string')], ['failed', [PILL]])
  assert.equal(stopped.report.message, `mobile: the capture failed (exit 1): its canvas still stands for ${from.slice(0, 7)}. Run sigma update again: it goes on from the states it took`)
  assert.deepEqual(differing(design, was), [])
  calls.length = 0
  const done = await update(hub, capture)
  assert.deepEqual([done.report.status, calls.filter((call) => typeof call === 'string')], ['done', [HOME]])
  assert.deepEqual([done.app.canvas.changed, recordIn(design).upTo], [[PILL, HOME], to])
})

test('a canvas written before the trees were kept keeps them first, from the capture folder that drew it; with none, it says init is needed once, a full capture only a person can ask for', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, design, was, from } = await drawnHub()
  const forget = () => {
    rmSync(path.join(design, 'trees'), { recursive: true })
    rmSync(path.join(design, 'trees.json'))
  }
  forget()
  const planned = await update(hub, noCapture, { dryRun: true })
  assert.equal(planned.text, `mobile: would keep the trees its canvas was drawn from beside it, then update it from ${from.slice(0, 7)} to ${from.slice(0, 7)}\n`)
  assert.equal(existsSync(path.join(design, 'trees.json')), false)
  const kept = await update(hub)
  assert.equal(kept.report.status, 'done', kept.report.message)
  assert.deepEqual(differing(design, was), [], 'every file back, the trees to the byte')

  forget()
  rmSync(dir, { recursive: true, force: true })
  const lost = await update(hub)
  assert.match(lost.app.skipped, /^its canvas was written before Sigma kept the trees beside it, and its capture folder holds none\. It needs sigma init --app mobile --full once, a full capture only a person can ask for:/)
})

test('a dry run says what an update would capture, and captures and writes nothing', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design, was, from } = await drawnHub()
  const to = recolour(app)
  const { text, app: planned } = await update(hub, noCapture, { dryRun: true })
  assert.deepEqual(planned, { name: 'mobile', planned: true, from, to, captured: [PILL, XP, HOME], added: [], gone: [], unseen: planned.unseen })
  assert.equal(text.split('\n')[1], `  again: ${PILL}, ${XP}, ${HOME}`)
  assert.deepEqual(differing(design, was), [])
})

test('an update is of main, committed: a branch, uncommitted changes or no canvas are said, and nothing is done', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, design } = await drawnHub()
  writeFileSync(path.join(app, 'wip.txt'), 'wip\n')
  assert.match((await update(hub)).app.skipped, /^its repo has uncommitted changes/)
  rmSync(path.join(app, 'wip.txt'))
  git(app, 'checkout', '-qb', 'work')
  assert.match((await update(hub)).app.skipped, /^its repo is on work, not main: the canvas is main's/)
  git(app, 'checkout', '-q', 'main')
  rmSync(design, { recursive: true })
  const run = spawnSync(process.execPath, [SIGMA, 'update', '--hub', hub, '--lock-wait', '0'], { encoding: 'utf8' })
  assert.deepEqual([run.status, run.stdout], [1, 'mobile: skipped: no canvas yet: run sigma init\n'])
  const bad = spawnSync(process.execPath, [SIGMA, 'update'], { encoding: 'utf8' })
  assert.deepEqual([bad.status, bad.stderr.startsWith('usage: sigma update --hub <dir>')], [2, true])
})
