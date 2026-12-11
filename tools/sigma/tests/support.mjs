// grimoire · what the `sigma build` tests share: the built module, its dependencies, the fixture
// apps and their layout, the fixture captures, a test PNG encoder, and the built site opened in jsdom.
// The tests that read a project need Sigma's dependencies (npm ci --prefix tools/sigma): without
// them they skip, as the graph's tests do without the parser runtime.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { after } from 'node:test'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { deflateSync } from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as sigma from '../sigma.mjs'

// No test reaches GitHub: every `sigma` command a test spawns finds no gh (the gate's tests give a fake runner).
process.env.SIGMA_GH = path.join(path.sep, 'nonexistent', 'sigma-test-gh')

export { sigma }

const HERE = path.dirname(fileURLToPath(import.meta.url))

// the run lock's state folder for a folder outside a repo (src/sigma/gate/run-lock.ts): the test file's own, never the user's
const LOCK_STATE = mkdtempSync(path.join(tmpdir(), 'sigma-test-state-'))
process.env.XDG_STATE_HOME = LOCK_STATE
after(() => rmSync(LOCK_STATE, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
export const SIGMA = path.join(HERE, '..', 'sigma.mjs')
export const SITE_DIR = path.join(HERE, '..', 'site')
export const FIXTURES = path.join(HERE, 'fixtures')
export const FIXTURE_APP = path.join(FIXTURES, 'app')
export const SCREENS_APP = path.join(FIXTURES, 'screens-app')

const NODE_MODULES = path.join(HERE, '..', 'node_modules')
/** Sigma's dependencies and the tests' own (jsdom, the fixture apps' toolchain) are installed in tools/sigma. */
export const HAS_DEPS = ['typescript', 'playwright', 'jsdom', 'tailwindcss', '@react-native/normalize-colors', '@types/react'].every((name) => existsSync(path.join(NODE_MODULES, name, 'package.json')))
/** Set by `npm run sigma:verify` (scripts/sigma-verify.mjs): nothing may skip, so what a test needs and lacks fails it. */
export const VERIFYING = process.env.SIGMA_VERIFY === '1'
const mayNotSkip = (what) => {
  throw new Error(`SIGMA_VERIFY is set: Sigma's tests may not skip, and ${what}`)
}
if (VERIFYING && !HAS_DEPS) mayNotSkip("Sigma's dependencies are not installed: npm ci --prefix tools/sigma")
/** The `skip` option of a test that needs them. */
export const NEEDS_DEPS = HAS_DEPS ? false : "needs Sigma's dependencies: npm ci --prefix tools/sigma"

if (HAS_DEPS) await sigma.loadTypeScript({ install: false })

/** Whether Playwright's Chromium is installed (sigma install-browser --yes). */
export const HAS_CHROMIUM = HAS_DEPS && sigma.installedChromium(await sigma.loadPlaywright({ install: false })) !== null
/** The `skip` option of a test that needs Chromium; under sigma:verify a missing Chromium fails the file instead. */
export const needsChromium = () => {
  if (HAS_CHROMIUM) return false
  if (VERIFYING) mayNotSkip("Playwright's Chromium is not installed: node tools/sigma/sigma.mjs install-browser --yes")
  return "needs Playwright's Chromium: node tools/sigma/sigma.mjs install-browser --yes"
}

/** The fixture apps' layout: the build config of an app laid out as they are. */
export const FIXTURE_LAYOUT = {
  skipAtRoot: [],
  components: { dir: 'components', levels: ['atoms', 'molecules', 'organisms', 'templates'] },
  routes: { dir: 'app' },
  stories: { dir: '.storybook', screensTitle: 'Screens' },
  importAlias: '@/',
  tokens: {
    textStyles: { file: 'components/atoms/text/text.tsx', export: 'TextTypography' },
    appConfig: 'app.config.js',
    rootLayout: 'app/_layout.tsx',
    tailwindConfig: 'tailwind.config.ts',
    constantsDir: 'constants',
    assetsDir: 'assets',
    rem: 14,
  },
}

/** The site settings the views are opened with. */
export const SITE_SETTINGS = {
  title: 'Design canvas',
  sampleText: 'Acme',
  storiesDir: '.storybook/stories',
  assetFolders: [
    { folder: 'levels', label: 'Levels' },
    { folder: 'levels-lock', label: 'Levels locked' },
    { folder: 'participates', label: 'Rewards: participates' },
    { folder: 'participates-lock', label: 'Rewards: participates locked' },
    { folder: 'creations', label: 'Rewards: creations' },
    { folder: 'creations-lock', label: 'Rewards: creations locked' },
    { folder: 'likes', label: 'Rewards: likes' },
    { folder: 'likes-lock', label: 'Rewards: likes locked' },
    { folder: 'bonuses', label: 'Bonuses' },
    { folder: 'coin', label: 'Coin' },
  ],
  rem: 14,
}

/** A whole build config for the fixture apps (what `--config` holds). */
export const fixtureConfig = (overrides = {}) => {
  const { rem: _rem, ...site } = SITE_SETTINGS
  return { ...FIXTURE_LAYOUT, assets: null, site, ...overrides }
}

let toolchainCache = null
/** The fixture apps' toolchain: Tailwind and the colour parser, resolved from tools/sigma/node_modules. */
export const toolchain = () => (toolchainCache ??= sigma.loadToolchain(FIXTURE_APP))

/** The catalog of a fixture app, laid out as `FIXTURE_LAYOUT` says. */
export const catalogOf = (options) => sigma.buildCatalog({ layout: FIXTURE_LAYOUT, toolchain: toolchain(), ...options })

/** A record of the manifest: one story on one platform. */
export const story = (id, title, name, platform, state) => ({
  id,
  title,
  name,
  level: title.split('/')[0]?.toLowerCase() ?? '',
  platform,
  status: state.status,
  durationMs: 1000,
  image: state.status === 'captured' ? { hash: state.hash, width: 1206, height: 2622 } : null,
  tree: state.status === 'captured' ? `trees/${platform}/${id}.json` : null,
  clip: null,
  failure: state.status === 'failed' ? { class: 'timeout', reason: 'never settled' } : null,
  quarantine: state.status === 'quarantined' ? { reason: 'loops', date: '2026-12-01', owner: 'app' } : null,
})

const counts = (captured, failed, quarantined) => ({ captured, failed, quarantined, rendersNothing: 0, clips: 0, clipFailures: 0 })

/** A capture of the fixture app's stories: one of each status, `Experience` only on iOS. */
export const FIXTURE_MANIFEST = {
  version: 1,
  commit: 'c0ffee',
  treeHash: 'tree1',
  dirty: false,
  platforms: {
    ios: { device: 'iPhone 18 Pro', seconds: 4, clipSeconds: 0, counts: counts(3, 0, 1) },
    android: { device: 'example_api36_arm64', seconds: 1, clipSeconds: 0, counts: counts(0, 1, 0) },
  },
  stories: [
    story('atoms-pill--time', 'Atoms/Pill', 'Time', 'ios', { status: 'captured', hash: 'pilltimeios' }),
    story('atoms-pill--time', 'Atoms/Pill', 'Time', 'android', { status: 'failed' }),
    story('atoms-pill--xp', 'Atoms/Pill', 'Experience', 'ios', { status: 'quarantined' }),
    story('molecules-toggletabs--first-active', 'Molecules/ToggleTabs', 'First Active', 'ios', { status: 'captured', hash: 'tabsios' }),
    story('tools-probe--boxes', 'Tools/Probe', 'Boxes', 'ios', { status: 'captured', hash: 'probe' }),
  ],
}

/** A capture of the stories of `fixtures/screens-app`. */
export const SCREENS_MANIFEST = {
  version: 1,
  commit: '5c4eed5',
  treeHash: 'tree2',
  dirty: false,
  platforms: {
    ios: { device: 'iPhone 18 Pro', seconds: 9, clipSeconds: 0, counts: counts(9, 0, 1) },
    android: { device: 'example_api36_arm64', seconds: 3, clipSeconds: 0, counts: counts(1, 2, 0) },
  },
  stories: [
    story('screens-guild--joinable', 'Screens/Guild', 'Joinable', 'ios', { status: 'captured', hash: 'guildjoinios' }),
    story('screens-guild--joinable', 'Screens/Guild', 'Joinable', 'android', { status: 'captured', hash: 'guildjoinand' }),
    story('screens-guild--locked', 'Screens/Guild', 'Locked guild', 'ios', { status: 'captured', hash: 'guildlockios' }),
    story('screens-guild--locked', 'Screens/Guild', 'Locked guild', 'android', { status: 'failed' }),
    story('screens-home--default', 'Screens/Home', 'Default', 'ios', { status: 'captured', hash: 'homeios' }),
    story('screens-either--default', 'Screens/Either', 'Default', 'ios', { status: 'captured', hash: 'eitherios' }),
    story('screens-nowhere--default', 'Screens/Nowhere', 'Default', 'ios', { status: 'quarantined' }),
    story('screens-removed--default', 'Screens/Removed', 'Default', 'android', { status: 'failed' }),
    story('settings-editprofile--default', 'Settings/EditProfile', 'Default', 'ios', { status: 'captured', hash: 'editios' }),
    story('organisms-guildactionssheet--default', 'Organisms/GuildActionsSheet', 'Default', 'ios', { status: 'captured', hash: 'actionsios' }),
    story('organisms-guildactionssheet--open', 'Organisms/GuildActionsSheet', 'Open', 'ios', { status: 'captured', hash: 'actionsopenios' }),
    story('organisms-sharesheet--default', 'Organisms/ShareSheet', 'Default', 'ios', { status: 'captured', hash: 'shareios' }),
  ],
}

// ─── a PNG encoder of the tests' own, independent of the one under test ───

const TEST_CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

const testCrc32 = (bytes) => {
  let c = 0xffffffff
  for (const byte of bytes) c = TEST_CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const testPaeth = (a, b, c) => {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

const testChunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(testCrc32(body))
  return Buffer.concat([length, body, crc])
}

/**
 * Encodes an 8-bit RGBA PNG (no interlacing). Rows use PNG filter types 0 to 4 in turn (None, Sub,
 * Up, Average, Paeth), as real encoders do, so a decoder is exercised on all of them. `pixel(x, y)`
 * returns `[r, g, b, a]`.
 */
export const testPng = (width, height, pixel) => {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = 6 // colour type: RGBA
  const stride = width * 4
  const raw = []
  for (let y = 0; y < height; y++) {
    const row = []
    for (let x = 0; x < width; x++) row.push(...pixel(x, y))
    raw.push(row)
  }
  const rows = []
  raw.forEach((row, y) => {
    const filter = y % 5
    rows.push(filter)
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? row[i - 4] : 0
      const up = y > 0 ? raw[y - 1][i] : 0
      const upLeft = y > 0 && i >= 4 ? raw[y - 1][i - 4] : 0
      const predictor = [0, left, up, (left + up) >> 1, testPaeth(left, up, upLeft)][filter]
      rows.push((row[i] - predictor) & 0xff)
    }
  })
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    testChunk('IHDR', header),
    testChunk('IDAT', deflateSync(Buffer.from(rows))),
    testChunk('IEND', Buffer.alloc(0)),
  ])
}

// ─── the built site, opened as a browser would from disk ───

const siteSource = (file) => readFileSync(path.join(SITE_DIR, file), 'utf8')

/** The site, as a browser would run it from disk, opened at `hash`, with `settings` as the build config gives them, and the other open PRs when `others` lists them. */
export const openSite = (catalog, manifest, hash, settings = SITE_SETTINGS, others = null) => {
  const { JSDOM } = createRequire(path.join(NODE_MODULES, 'package.json'))('jsdom')
  const dom = new JSDOM('<!doctype html><div id="app"></div>', { url: `file:///captures/site/index.html${hash}`, runScripts: 'outside-only' })
  const win = dom.window
  win.SIGMA_SITE = JSON.parse(JSON.stringify(settings))
  win.CANVAS_STORIES = JSON.parse(JSON.stringify(sigma.buildStoryIndex(manifest)))
  win.CANVAS_CATALOG = JSON.parse(JSON.stringify(catalog))
  if (others !== null) win.SIGMA_OTHERS = JSON.parse(JSON.stringify(others))
  win.scrollTo = () => undefined
  // jsdom plays no media: record what the site asks of a video.
  const media = win.HTMLMediaElement.prototype
  media.calls = []
  media.play = function () {
    media.calls.push(`play ${this.getAttribute('src')}`)
    return Promise.resolve()
  }
  media.pause = function () {
    media.calls.push(`pause ${this.getAttribute('src')}`)
  }
  for (const file of ['motion.js', 'canvas.js', 'tokens.js', 'design-system.js', 'assets.js', 'site.js']) win.eval(siteSource(file))
  return win.document
}

/** What the site asked of videos (play, pause) in the document, in order. */
export const mediaCalls = (doc) => (doc.defaultView.HTMLMediaElement.prototype.calls ?? []).slice()

/** Fires `type` on a node, as a pointer entering or leaving would. */
export const fire = (doc, node, type) => node.dispatchEvent(new doc.defaultView.MouseEvent(type, { bubbles: false }))

export const texts = (nodes) => [...nodes].map((node) => node.textContent?.trim() ?? '')

export const click = (doc, node) => node.dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }))

export const button = (doc, label) => {
  const found = [...doc.querySelectorAll('button')].find((node) => node.textContent === label)
  if (!found) throw new Error(`no button ${label}`)
  return found
}

/** Keys sorted at every depth, as a state's tree is hashed. */
const sortedJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(',')}]`
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${sortedJson(value[key])}`).join(',')}}`
  return JSON.stringify(value)
}

/** A state's tree hash, written apart from Sigma's: its tree, then a line per bundled image, CDN image and font it names (`named`, sorted). */
export const stateTreeHash = (tree, named = []) => createHash('sha256').update(`${sortedJson(tree)}${[...named].sort().map((line) => `\n${line}`).join('')}`).digest('hex')
