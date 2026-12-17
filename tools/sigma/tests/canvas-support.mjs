// grimoire · what the canvas tests share (init, the recapture's rewrite, the refresh and "commit the
// canvas?"): the fixture app with a font and a texture, the trees a fake capture takes of it, `sigma
// init` run in process, a fake asset CDN, a fake recapture that redraws what `--only` matches, and
// the model pass on the home screen.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { sigma, story, testPng } from './support.mjs'
import { appRepo, git, hubOver, versionKeyOf } from './gate-support.mjs'

export const AT = '2026-12-10T10:00:00.000Z'
export const FONT = 'assets/fonts/Inter-Regular.ttf'

export const json = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value)}\n`)
}
/** Every file under `dir`, relative to it, sorted. */
export const filesUnder = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name))).sort()
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** Keys sorted at every depth, as a state's tree is hashed. */
export const sortedJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(',')}]`
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${sortedJson(value[key])}`).join(',')}}`
  return JSON.stringify(value)
}
/** A state's tree hash: its tree, then a line per bundled image and font it names, with the hash of its bytes. */
export const treeHash = (tree, named) => sha256(`${sortedJson(tree)}${named.map((line) => `\n${line}`).join('')}`)

/** The fixture app on main, with an embedded font and a bundled texture. */
export function initApp({ font = 'inter v1', noise = [10, 20, 30, 255] } = {}) {
  const app = appRepo()
  writeFileSync(path.join(app, 'app.config.js'), `module.exports = { expo: { plugins: [['expo-font', { fonts: ['./${FONT}'] }]] } }\n`)
  mkdirSync(path.join(app, 'assets', 'fonts'), { recursive: true })
  writeFileSync(path.join(app, FONT), font)
  writeFileSync(path.join(app, 'assets', 'noise.png'), testPng(8, 4, () => noise))
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'font and texture')
  return app
}

export const node = (type, owners, style, extra = {}) => ({ type, testID: null, className: null, style, text: null, owners, box: null, children: [], ...extra })
export const WINDOW = { width: 390, height: 844, scale: 3, fontScale: 1 }
export const text = (owners, value, box = null) => node('RCTText', owners, { fontFamily: 'Inter', fontSize: 14, color: '#111111' }, { text: value, box })

/** The trees a capture of the fixture app takes: the pill alone, and the home screen with a feed, a native switch and a pill. */
export const TREES = {
  'atoms-pill--time': node('RCTView', [], {}, {
    box: { x: 0, y: 0, width: 390, height: 40 },
    children: [node('RCTView', ['Pill'], { flexDirection: 'row', borderRadius: 9999, backgroundColor: '#ffcc00', paddingHorizontal: 8 }, { box: { x: 0, y: 0, width: 60, height: 20 }, children: [text(['Pill', 'Text'], '18:00 14', { x: 8, y: 0, width: 44, height: 20 })] })],
  }),
  'screens-home--default': node('RCTView', ['Home'], { flex: 1, backgroundColor: '#ffffff' }, {
    box: { x: 0, y: 0, width: 390, height: 844 },
    children: [
      node('RCTView', ['Home', 'Feed'], { height: 200 }, {
        asset: { file: 'noise.png', resizeMode: 'repeat' },
        box: { x: 0, y: 0, width: 390, height: 200 },
        children: [node('RCTImageView', ['Home', 'Feed'], { width: 100, height: 100 }, { images: ['https://cdn.example.com/a.png'], box: { x: 0, y: 0, width: 100, height: 100 } })],
      }),
      node('RCTSwitch', ['Home'], { marginTop: 12 }, { box: { x: 0, y: 212, width: 51, height: 31 } }),
      node('RCTView', ['Home', 'Pill'], { flexDirection: 'row', borderRadius: 9999, backgroundColor: '#ffcc00' }, { box: { x: 0, y: 250, width: 60, height: 20 }, children: [text(['Home', 'Pill', 'Text'], 'home 12')] }),
    ],
  }),
}
export const TITLES = { 'atoms-pill--time': ['Atoms/Pill', 'Time'], 'atoms-pill--xp': ['Atoms/Pill', 'Experience'], 'screens-home--default': ['Screens/Home', 'Default'] }

/**
 * A whole capture as `sigma capture` writes it on iOS: each of `trees` captured (its image named
 * after it), each of `failed` failed. With `stops`, its first runs exit 1 having written nothing more.
 */
export const initCapture = (dir, app, calls, { trees = TREES, titles = TITLES, failed = ['atoms-pill--xp'], stops = 0 } = {}) => async (args) => {
  calls.push(args)
  if (calls.length <= stops) return 1
  const stories = []
  for (const [id, root] of Object.entries(trees)) {
    const [title, name] = titles[id]
    const entry = story(id, title, name, 'ios', { status: 'captured', hash: `${id}-image` })
    stories.push(entry)
    // The capture's journal: one result per state, stamped with the code version it was made from.
    json(path.join(dir, 'results', 'ios', `${id}.json`), { ...entry, versionKey: versionKeyOf(app) })
    json(path.join(dir, entry.tree), { storyId: id, platform: 'ios', window: WINDOW, root })
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${id}-image.png`), testPng(4, 4, () => [0, 0, 255, 255]))
  }
  for (const id of failed) {
    const entry = story(id, titles[id][0], titles[id][1], 'ios', { status: 'failed' })
    stories.push(entry)
    // A state that failed is journalled too, as the capture's store journals every state it tried.
    json(path.join(dir, 'results', 'ios', `${id}.json`), { ...entry, versionKey: versionKeyOf(app) })
  }
  mkdirSync(path.join(dir, 'clips'), { recursive: true })
  writeFileSync(path.join(dir, 'clips', 'moving.mp4'), 'a clip')
  const counts = { captured: Object.keys(trees).length, failed: failed.length, quarantined: 0, rendersNothing: 0, clips: 1, clipFailures: 0 }
  json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false, platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts } }, stories })
  return 0
}

/** `sigma init` in process, as `sigma init --hub <hub> --full` runs it (or with `--only`, when `only` is given), with the capture faked and the lock in the hub. */
export const init = (hub, capture, options = {}) => {
  const logs = []
  const run = sigma.runInit({ hub, app: null, full: options.only === undefined, resume: false, dryRun: false, lockWait: 0, lockDir: path.join(hub, '.gate-lock'), pid: process.pid, capture, now: () => new Date(AT), log: (line) => logs.push(line), fetch: cdnFetch(), ...options })
  return run.then((report) => ({ report, logs, text: sigma.formatInitReport(report) }))
}

/** What an artboard's script gives its markup: the JSON `renderVals()` returns, as written. */
export const renderValsOf = (html) => /renderVals\(\) \{\nreturn (.*);\n\}/.exec(html)[1]

/** The fixture hub, its capture config naming the asset CDN `cdn.example.com`. */
export function initHub(app) {
  const made = hubOver(app)
  const file = path.join(made.hub, 'sigma', 'mobile', 'capture.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  json(file, { ...config, channel: { ...config.channel, assetHosts: ['cdn.example.com'] } })
  return made
}

/** The asset CDN's images, by address. */
export const CDN_A = testPng(2, 2, () => [0, 128, 255, 255])
export const CDN = { 'https://cdn.example.com/a.png': CDN_A }

/**
 * A fake fetch over `images` (an address's bytes, or an Error it throws): each call recorded in
 * `calls`, an address it does not hold answered 404. No test reaches the network.
 */
export const cdnFetch = (images = CDN, calls = []) => async (url, init) => {
  calls.push(url)
  assert.equal(init.redirect, 'error')
  const held = images[url]
  if (held instanceof Error) throw held
  return held === undefined ? new Response('not found', { status: 404 }) : new Response(held)
}

export const captureArgs = (hub, app) => ['capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json')]
/** What a whole capture is run with: `--full`, as a person asked for it. */
export const fullArgs = (hub, app) => [...captureArgs(hub, app), '--full']

/** Every file under `dir`, with its bytes. */
export const bytesUnder = (dir) => new Map(filesUnder(dir).map((file) => [file, readFileSync(path.join(dir, file))]))

/**
 * A recapture as `sigma capture --only` writes it on the app's current code: each captured state the
 * pattern matches drawn again from `trees` (its picture `<id>-after`), each failed one failed again,
 * journalled under the new code version, and the manifest holding only those, as the journal of
 * that version gives it.
 */
export const redraw = (dir, calls, trees) => async (args) => {
  calls.push(args)
  const only = new RegExp(args[args.indexOf('--only') + 1])
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  const redrawn = manifest.stories.filter((entry) => entry.status === 'captured' && only.test(entry.id)).map((entry) => ({ ...entry, image: { hash: `${entry.id}-after`, width: 4, height: 4 } }))
  for (const entry of redrawn) {
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${entry.image.hash}.png`), testPng(4, 4, () => [255, 0, 0, 255]))
    json(path.join(dir, 'results', 'ios', `${entry.id}.json`), { ...entry, versionKey: 'v-after' })
    json(path.join(dir, entry.tree), { storyId: entry.id, platform: 'ios', window: WINDOW, root: trees[entry.id] })
  }
  // A state that failed fails again, as it was.
  const failedAgain = manifest.stories.filter((entry) => entry.status === 'failed' && only.test(entry.id))
  for (const entry of failedAgain) json(path.join(dir, 'results', 'ios', `${entry.id}.json`), { ...entry, versionKey: 'v-after' })
  const counts = { captured: redrawn.length, failed: failedAgain.length, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 }
  json(path.join(dir, 'manifest.json'), { ...manifest, platforms: { ios: { ...manifest.platforms.ios, counts } }, stories: [...redrawn, ...failedAgain] })
  return 0
}

/** What a model draws for the home screen: its frame, no longer to draw. */
export const DRAWN_HOME = '<div data-sigma-state="screens-home--default" data-sigma-ref="sigma://mobile/ios/screens-home--default#Home:RCTView" style="width: 390px; height: 844px; background-color: #ffffff">home 12</div>'

/** What a model draws for the pill's story, in its preview: the box the story shows it in, 60 × 20. */
export const DRAWN_PILL = '<div data-sigma-state="atoms-pill--time" data-sigma-ref="sigma://mobile/ios/atoms-pill--time#RCTView/Pill:RCTView" style="width: 60px; height: 20px; border-radius: 9999px; background-color: #ffcc00; padding: 0 8px; box-sizing: border-box; white-space: nowrap; font: 14px/20px system-ui, sans-serif; color: #111111">18:00 14</div>'

/** Replaces the frame of `state` in `file` (to draw, as Sigma wrote it) with `drawing`: what the model pass writes. */
export function drawFrameIn(file, state, drawing) {
  const html = readFileSync(file, 'utf8')
  const open = `<div data-sigma-state="${state}" data-sigma-draw="to draw"`
  const at = html.indexOf(open)
  assert.notEqual(at, -1, `${state} is not to draw in ${file}`)
  writeFileSync(file, `${html.slice(0, at)}${drawing}${html.slice(html.indexOf('</div>', at) + '</div>'.length)}`)
}

/** The home screen's artboard, and the pill's preview, in the hub's design folder. */
export const homeArtboardOf = (hub) => path.join(hub, 'sigma', 'design', 'mobile', 'screens', 'project', 'screens-home--default.dc.html')
export const pillPreviewOf = (hub) => path.join(hub, 'sigma', 'design', 'mobile', 'system', 'project', 'components', 'Pill', 'preview.html')

/** The model pass on the home screen: its artboard's frame replaced by a drawing. */
export function drawHome(hub) {
  drawFrameIn(homeArtboardOf(hub), 'screens-home--default', DRAWN_HOME)
}

/** The model pass on every frame the fixture capture takes: the home screen, and the pill's story. */
export function drawAll(hub) {
  drawHome(hub)
  drawFrameIn(pillPreviewOf(hub), 'atoms-pill--time', DRAWN_PILL)
}

/**
 * A state's brief as written in the capture folder's `draw/<state>/`: its index, the system, the
 * tree's lines, and each source's lines joined again (`file:line` → its excerpt).
 */
export function briefIn(dir, state) {
  const folder = path.join(dir, 'draw', state)
  const read = (name) => JSON.parse(readFileSync(path.join(folder, name), 'utf8'))
  const sources = {}
  let at = null
  for (const line of read('sources.json')) {
    if (typeof line === 'string') sources[at] = sources[at] === undefined ? line : `${sources[at]}\n${line}`
    else at = line.source
  }
  return { index: read('index.json'), system: read('system.json'), tree: read('tree.json'), sources, folder }
}
