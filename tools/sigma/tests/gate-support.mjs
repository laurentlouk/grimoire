// grimoire · what the gate's tests share: the fixture app copied into a git repo of its own (its
// toolchain linked from tools/sigma/node_modules), a hub over it with a capture of two iOS stories,
// a fake capture that redraws what `--only` matches, one that stops part way and resumes, and a fake gh;
// and a hub over the fixture web app, with a fake capture of one page.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FIXTURE_APP, FIXTURES, SITE_SETTINGS, fixtureConfig, sigma, story, testPng } from './support.mjs'

const NODE_MODULES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules')
const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }

export const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV, stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** The fixture app in a git repo of its own, committed on `main`. */
export function appRepo() {
  const root = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-gate-app-')), 'app')
  cpSync(FIXTURE_APP, root, { recursive: true })
  symlinkSync(NODE_MODULES, path.join(root, 'node_modules'))
  writeFileSync(path.join(root, '.gitignore'), 'node_modules\n')
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'main')
  return root
}

/** Changes what a file of the app draws: `from` becomes `to` in its code. A comment would show nowhere. */
export const changeCode = (root, file, from, to) => {
  const at = path.join(root, file)
  const text = readFileSync(at, 'utf8')
  if (!text.includes(from)) throw new Error(`${file} holds no ${from}`)
  writeFileSync(at, text.replace(from, to))
}

/** The Pill drawn rounder, the tabs wider apart, the home screen with another Pill: each changes its own code. */
export const rounderPill = (root) => changeCode(root, 'components/atoms/pill/pill.tsx', 'borderRadius: 9999', 'borderRadius: 8')
export const widerTabs = (root) => changeCode(root, 'components/molecules/toggle-tabs/toggle-tabs.tsx', 'flex-row gap-2', 'flex-row gap-3')

const json = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value)}\n`)
}

export const STORY_IDS = ['atoms-pill--time', 'molecules-toggletabs--first-active']

/** The title and name of each story a test's app may have. */
const TITLES = { 'atoms-pill--time': ['Atoms/Pill', 'Time'], 'molecules-toggletabs--first-active': ['Molecules/ToggleTabs', 'First Active'], 'atoms-badge--default': ['Atoms/Badge', 'Default'] }

/**
 * A state's tree as a capture of the code `suffix` draws it: its text says which, so a PR's tree
 * differs from main's (a state changed means its tree hash did, spec D1).
 */
export const stateTree = (id, suffix) => ({ storyId: id, platform: 'ios', window: { width: 4, height: 4, scale: 1, fontScale: 1 }, root: { type: 'RCTText', testID: null, className: null, style: {}, text: `${id}@${suffix}`, owners: [], box: { x: 0, y: 0, width: 4, height: 4 }, children: [] } })

/** One captured iOS story, its image named `hash`. */
const captured = (id, hash, platform = 'ios') => {
  const [title, name] = TITLES[id]
  const entry = story(id, title, name, platform, { status: 'captured', hash })
  entry.image = { hash, width: 4, height: 4 }
  return entry
}

/**
 * Writes a capture of the two stories into `dir`, as made from the app repo's HEAD, each image
 * `<id>@<suffix>`, its pictures the app branch's (capture/pictures.ts), as a capture there marks them.
 * The stories `android` names are captured on Android too.
 */
export function writeCapture(dir, app, { suffix = 'main', versionKey = 'v1', android = [] } = {}) {
  json(path.join(dir, 'pictures.json'), { version: 2, feature: git(app, 'rev-parse', '--abbrev-ref', 'HEAD') })
  const stories = [...STORY_IDS.map((id) => captured(id, `${id}@${suffix}`)), ...android.map((id) => captured(id, `${id}@${suffix}`, 'android'))]
  const countsOf = (platform) => ({ captured: stories.filter((entry) => entry.platform === platform).length, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 })
  const platforms = { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts: countsOf('ios') }, ...(android.length === 0 ? {} : { android: { device: 'example_api36', seconds: 1, clipSeconds: 0, counts: countsOf('android') } }) }
  json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false, platforms, stories })
  for (const entry of stories) {
    json(path.join(dir, 'results', entry.platform, `${entry.id}.json`), { ...entry, versionKey })
    json(path.join(dir, entry.tree), stateTree(entry.id, suffix))
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${entry.image.hash}.png`), testPng(4, 4, () => [0, 0, 255, 255]))
  }
}

/** The app's capture config, whole as a project writes it (the gate reads the states it declares from it). */
const CAPTURE_CONFIG = {
  devices: { ios: 'iPhone 18 Pro', android: 'example_api36' },
  app: { bundleId: 'com.example.app', scheme: 'example' },
  metro: { env: {} },
  controlUrl: 'http://localhost:7007',
  settle: { intervalMs: 150, timeoutMs: 10000, identical: 3 },
  treeTimeoutMs: 10000,
  restartEvery: 100,
  quarantineFile: null,
  outDir: 'sigma/captures/mobile',
  channel: { assetHosts: [], screenTitles: ['Screens/'], edgeToEdgeTitles: [] },
  assets: null,
}

/** A hub over the app repo, with its sigma block; `publish` its target. */
export function hubOver(app, { publish = { target: 'local' }, entry = {} } = {}) {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-gate-hub-'))
  json(path.join(hub, 'grimoire.config.json'), {
    repos: [{ name: 'mobile', path: app }],
    sigma: { apps: [{ name: 'mobile', repo: 'mobile', kind: 'react-native', build: 'sigma/mobile/build.json', capture: 'sigma/mobile/capture.json', exclude: [], ...entry }], out: 'sigma/captures', publish },
  })
  json(path.join(hub, 'sigma', 'mobile', 'build.json'), fixtureConfig())
  json(path.join(hub, 'sigma', 'mobile', 'capture.json'), CAPTURE_CONFIG)
  return { hub, dir: path.join(hub, 'sigma', 'captures', 'mobile'), out: path.join(hub, 'sigma', 'captures') }
}

/**
 * A capture as `sigma capture` runs it on the app's current code, whose stories are `stories`: with
 * `--only`, the matching stories redrawn (image `<id>@<suffix>`) and the manifest of the new version
 * holding only them; without, every story redrawn. It takes the platforms `--platform` names, else
 * both, as the capture does; `platforms`, when given, are those it takes instead (a platform it
 * dropped). A platform it takes no story on is not in its manifest.
 */
export const fakeCapture = (dir, app, calls, suffix = 'pr', stories = STORY_IDS, platforms = null) => async (args) => {
  calls.push(args)
  const at = args.indexOf('--only')
  const only = at >= 0 ? new RegExp(args[at + 1]) : null
  const named = args.indexOf('--platform')
  const taking = platforms ?? (named >= 0 ? [args[named + 1]] : ['ios', 'android'])
  const ids = stories.filter((id) => only === null || only.test(id))
  const shot = taking.flatMap((platform) => ids.map((id) => captured(id, `${id}@${suffix}`, platform)))
  for (const entry of shot) {
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${entry.image.hash}.png`), testPng(4, 4, () => [255, 0, 0, 255]))
    json(path.join(dir, 'results', entry.platform, `${entry.id}.json`), { ...entry, versionKey: `v-${suffix}` })
    json(path.join(dir, entry.tree), stateTree(entry.id, suffix))
  }
  const devices = { ios: 'iPhone 18 Pro', android: 'example_api36' }
  const manifestPlatforms = Object.fromEntries(
    taking
      .filter((platform) => shot.some((entry) => entry.platform === platform))
      .map((platform) => {
        const on = shot.filter((entry) => entry.platform === platform)
        return [platform, { device: devices[platform], seconds: 1, clipSeconds: 0, counts: { captured: on.length, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 } }]
      }),
  )
  json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false, platforms: manifestPlatforms, stories: shot })
  return 0
}

/** The code version a capture of the app's HEAD records (capture/git.ts): its committed tree listed, hashed. */
export const versionKeyOf = (app) => createHash('sha256').update(`${git(app, 'ls-tree', '-r', 'HEAD')}\n`).digest('hex').slice(0, 16)

/**
 * A capture as `sigma capture` runs it on the app's current code, the code version as it records it,
 * that stops part way, as one does when the app stops answering. Its `n`th run takes at most
 * `stops[n]` states (all, past the list), journalling each, and exits 1 if any was left; with
 * `--resume` it skips the states the journal holds as captured from this code. Each state it takes
 * is logged in `calls` as `took <id>`; its manifest holds every state of this code.
 */
export const stoppingCapture = (dir, app, calls, { stops = [], suffix = 'pr', stories = STORY_IDS } = {}) => {
  let runs = 0
  return async (args) => {
    calls.push(args)
    const versionKey = versionKeyOf(app)
    const limit = stops[runs] ?? Infinity
    runs += 1
    const at = args.indexOf('--only')
    const only = at >= 0 ? new RegExp(args[at + 1]) : null
    const resume = args.includes('--resume')
    // The platforms `--platform` names, else both, as the capture takes them; a state is taken on each.
    const named = args.indexOf('--platform')
    const taking = named >= 0 ? [args[named + 1]] : ['ios', 'android']
    let taken = 0
    let left = false
    for (const id of stories.filter((candidate) => only === null || only.test(candidate))) {
      // Resumed, a state already taken on every platform of this code is skipped.
      const journalled = (platform) => {
        const file = path.join(dir, 'results', platform, `${id}.json`)
        return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
      }
      if (resume && taking.every((platform) => journalled(platform)?.versionKey === versionKey && journalled(platform).status === 'captured')) continue
      if (taken >= limit) {
        left = true
        continue
      }
      for (const platform of taking) {
        const entry = captured(id, `${id}@${suffix}`, platform)
        mkdirSync(path.join(dir, 'images'), { recursive: true })
        writeFileSync(path.join(dir, 'images', `${entry.image.hash}.png`), testPng(4, 4, () => [255, 0, 0, 255]))
        json(path.join(dir, 'results', platform, `${id}.json`), { ...entry, versionKey })
        json(path.join(dir, entry.tree), stateTree(entry.id, suffix))
      }
      calls.push(`took ${id}`)
      taken += 1
    }
    // As the capture leaves it when the app stops answering: the journal written, no manifest.
    if (left) return 1
    const shot = taking.flatMap((platform) =>
      STORY_IDS.flatMap((id) => {
        const file = path.join(dir, 'results', platform, `${id}.json`)
        if (!existsSync(file)) return []
        const { versionKey: key, ...entry } = JSON.parse(readFileSync(file, 'utf8'))
        return key === versionKey ? [entry] : []
      }),
    )
    const devices = { ios: 'iPhone 18 Pro', android: 'example_api36' }
    const platforms = Object.fromEntries(
      taking
        .filter((platform) => shot.some((entry) => entry.platform === platform))
        .map((platform) => [platform, { device: devices[platform], seconds: 1, clipSeconds: 0, counts: { captured: shot.filter((entry) => entry.platform === platform).length, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 } }]),
    )
    json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false, platforms, stories: shot })
    return 0
  }
}

/**
 * `capture`, after which each state `failures` names (`id` → its reason) ended failed, as the capture
 * leaves a state that failed again at the end-of-run retry: its result and manifest entry failed, with
 * no image and no tree. A state the run did not take is left as it was.
 */
export const failingCapture = (dir, capture, failures) => async (args) => {
  const exit = await capture(args)
  const fail = (entry) => (failures[entry.id] === undefined ? entry : { ...entry, status: 'failed', image: null, tree: null, failure: { class: 'timeout', reason: failures[entry.id] } })
  const manifestFile = path.join(dir, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
  const stories = manifest.stories.map(fail)
  for (const entry of stories) {
    const file = path.join(dir, 'results', entry.platform, `${entry.id}.json`)
    if (failures[entry.id] !== undefined && existsSync(file)) json(file, fail(JSON.parse(readFileSync(file, 'utf8'))))
  }
  const countsOf = (platform) => {
    const on = stories.filter((entry) => entry.platform === platform)
    return { ...manifest.platforms[platform].counts, captured: on.filter((entry) => entry.status === 'captured').length, failed: on.filter((entry) => entry.status === 'failed').length }
  }
  const platforms = Object.fromEntries(Object.entries(manifest.platforms).map(([platform, entry]) => [platform, { ...entry, counts: countsOf(platform) }]))
  json(manifestFile, { ...manifest, platforms, stories })
  return exit
}

/** A gh that answers `answer` (a list of PRs, as `gh pr list --json` prints them) and records its calls. */
export const fakeGh = (prs, calls = []) => async (args, cwd) => {
  calls.push({ args, cwd })
  return { code: 0, stdout: JSON.stringify(prs), stderr: '', missing: false }
}

export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

/** The fixture web app in a git repo of its own, on a feature branch one commit past main, and a hub over it (app `site`): no baseline. */
export function webHubOver() {
  const app = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-gate-web-')), 'site')
  cpSync(path.join(FIXTURES, 'web-app'), app, { recursive: true })
  symlinkSync(NODE_MODULES, path.join(app, 'node_modules'))
  writeFileSync(path.join(app, '.gitignore'), 'node_modules\n')
  git(app, 'init', '-q', '-b', 'main')
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'main')
  git(app, 'checkout', '-qb', 'first')
  writeFileSync(path.join(app, 'NOTES.md'), 'Notes.\n')
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'first')
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-gate-hub-'))
  json(path.join(hub, 'grimoire.config.json'), {
    repos: [{ name: 'site', path: app }],
    sigma: { apps: [{ name: 'site', repo: 'site', kind: 'web-next', build: 'sigma/site/build.json', capture: 'sigma/site/capture.json', exclude: [] }], out: 'sigma/captures', publish: { target: 'local' } },
  })
  const { rem: _rem, ...site } = SITE_SETTINGS
  json(path.join(hub, 'sigma', 'site', 'build.json'), {
    skipAtRoot: [],
    components: { dir: 'src/components', levels: [] },
    routes: { dir: 'src/app' },
    stories: { dir: '.storybook', screensTitle: 'Screens' },
    importAlias: '@/',
    tokens: { textStyles: null, appConfig: null, rootLayout: null, tailwindConfig: null, constantsDir: null, assetsDir: 'public', rem: 16, themeCss: ['src/styles/app.css'] },
    exclude: ['src/components/story'],
    assets: null,
    site,
  })
  json(path.join(hub, 'sigma', 'site', 'capture.json'), {
    platform: 'web',
    server: { command: 'npm run dev', port: null, env: {}, readyPath: '/', readyTimeoutMs: 120000 },
    viewports: [{ width: 40, height: 60, scale: 1 }],
    locales: null,
    exclude: [],
    network: { allow: [], ignore: [] },
    settle: { intervalMs: 200, timeoutMs: 15000, identical: 3 },
    outDir: 'sigma/captures/site',
  })
  return { app, hub, dir: path.join(hub, 'sigma', 'captures', 'site') }
}

/** A web capture of one page on each of `platforms` (web, or none: a capture that took nothing), exiting 0. */
export const webCapture = (dir, app, platforms = ['web']) => async () => {
  const png = testPng(4, 4, () => [255, 0, 0, 255])
  const hash = sigma.imageHash(png)
  const window = { width: 40, height: 60, scale: 1, fontScale: 1 }
  const root = { type: 'main', testID: null, className: null, style: {}, text: null, owners: [], box: { x: 0, y: 0, width: 40, height: 60 }, children: [] }
  const stories = platforms.map((platform) => ({ id: 'home--40x60', title: 'Pages/home', name: '40×60', level: 'pages', platform, status: 'captured', image: { hash, width: 4, height: 4 }, tree: `trees/${platform}/home--40x60.json`, clip: null, failure: null }))
  mkdirSync(path.join(dir, 'images'), { recursive: true })
  writeFileSync(path.join(dir, 'images', `${hash}.png`), png)
  for (const entry of stories) json(path.join(dir, entry.tree), { storyId: entry.id, platform: entry.platform, window, root })
  const counts = { captured: 1, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 }
  const manifestPlatforms = Object.fromEntries(platforms.map((platform) => [platform, { device: 'Chromium 159.0', seconds: 1, clipSeconds: 0, counts }]))
  json(path.join(dir, 'manifest.json'), { version: 1, commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), dirty: false, platforms: manifestPlatforms, stories })
  return 0
}
