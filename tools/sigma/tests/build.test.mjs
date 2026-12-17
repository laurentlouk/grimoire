// grimoire · tests for `sigma build`: the build config, the dependencies' cache, and the command end
// to end on the fixture app (a capture folder in, its board out).
//   Run:  node tools/sigma/tests/build.test.mjs
// Each test writes into a temp dir; nothing here touches the repository.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURE_APP, NEEDS_DEPS, SIGMA, fixtureConfig, sigma, story, testPng } from './support.mjs'

const temp = () => mkdtempSync(path.join(tmpdir(), 'sigma-build-'))
const run = (args, env = {}) => spawnSync(process.execPath, [SIGMA, ...args], { encoding: 'utf8', env: { ...process.env, ...env } })

test('a build config is read whole: the asset files resolve from the config file, the rest stays as written', () => {
  const dir = temp()
  const file = path.join(dir, 'build-config.json')
  const config = fixtureConfig({ $comment: 'the fixture app', assets: { snapshot: 'assets.json', builders: 'lib/builders.mjs' } })
  writeFileSync(file, JSON.stringify(config))
  const { $comment: _comment, ...rest } = config
  assert.deepEqual(sigma.readBuildConfig(file), { ...rest, assets: { snapshot: path.join(dir, 'assets.json'), builders: path.join(dir, 'lib', 'builders.mjs') } })
})

test('a build config without assets keeps them null, and an asset snapshot without builders keeps that null', () => {
  assert.equal(sigma.parseBuildConfig(fixtureConfig(), '/cfg').assets, null)
  assert.deepEqual(sigma.parseBuildConfig(fixtureConfig({ assets: { snapshot: '/abs/assets.json', builders: null } }), '/cfg').assets, { snapshot: '/abs/assets.json', builders: null })
})

test('a build config is refused with every problem named: missing, mistyped, unknown', () => {
  const { importAlias: _alias, ...config } = fixtureConfig()
  const bad = { ...config, components: { dir: 'components', levels: 'atoms' }, tokens: { ...config.tokens, rem: '14' }, site: { ...config.site, assetFolders: [{ folder: 'coin' }] }, colour: 'blue' }
  assert.throws(
    () => sigma.parseBuildConfig(bad, '/cfg'),
    {
      message: [
        'the build config is not valid:',
        '  components.levels must be a list of strings',
        '  importAlias is missing',
        '  tokens.rem must be a number',
        '  site.assetFolders[0].label is missing',
        '  colour is not a setting',
      ].join('\n'),
    },
  )
})

test('a build config that is not JSON is refused with its file named', () => {
  const file = path.join(temp(), 'broken.json')
  writeFileSync(file, '{ "skipAtRoot": [')
  assert.throws(() => sigma.readBuildConfig(file), (error) => error.message.startsWith(`cannot read the build config ${file}: `))
})

test('the dependencies cache is the one GRIMOIRE_SIGMA_DEPS names, else a per-lockfile folder of the user cache', () => {
  const probe = (env) =>
    spawnSync(process.execPath, ['--input-type=module', '-e', `import { sigmaCacheDir } from ${JSON.stringify(SIGMA)}; process.stdout.write(sigmaCacheDir())`], { encoding: 'utf8', env: { ...process.env, ...env } }).stdout
  assert.equal(probe({ GRIMOIRE_SIGMA_DEPS: '/somewhere/sigma' }), '/somewhere/sigma')
  assert.match(probe({ GRIMOIRE_SIGMA_DEPS: '', XDG_CACHE_HOME: '/cache' }), /^\/cache\/grimoire\/sigma-deps\/[0-9a-f]{12}$/)
})

test('sigma build without a capture, an app or a config prints its usage and exits 2', () => {
  const usage = 'usage: sigma build <capture> --app <app root> --config <build config> [--name <app name>]\n       sigma build --hub <dir>\n'
  for (const args of [['build'], ['build', 'cap'], ['build', 'cap', '--app', 'app'], ['build', 'cap', '--config', 'c.json'], ['build', 'cap', 'other', '--app', 'a', '--config', 'c'], ['build', 'cap', '--app', '--config', 'c'], ['build', 'cap', '--app', 'a', '--config', 'c', '--name'], ['build', '--hub'], ['build', '--hub', 'h', 'cap']]) {
    const r = run(args)
    assert.deepEqual({ status: r.status, stderr: r.stderr, stdout: r.stdout }, { status: 2, stderr: usage, stdout: '' }, args.join(' '))
  }
})

test('sigma with no command names every command', () => {
  const r = run([])
  assert.deepEqual(
    { status: r.status, stderr: r.stderr },
    {
      status: 2,
      stderr:
        [
          'usage: sigma <command>',
          '',
          'commands:',
          "  align            measured boxes checked against a capture's screenshots",
          '  assets           the asset bucket listed into its snapshot',
          "  baseline         main's board recorded as the baseline a PR is compared with, or brought up to main's HEAD",
          "  build            the board of a capture folder, from the project's code",
          "  canvas           what a PR's gate capture changes on each app's canvas, written and committed in the hub after a yes",
          '  capture          the stories of a React Native app on its devices, or the pages of a web app in Chromium: those --only matches, or all with --full',
          '  compare          two capture folders compared by content',
          '  compare-artboard one frame drawn offline against its screenshot: what differs, and where',
          '  discover         every app of a hub, read from its files',
          "  gate             a PR's board captured against the baseline, published, and stamped on its committed tree",
          "  init             each app's Design System and screens written as Claude Design files, from one full capture a person asks for",
          "  install-browser  Playwright's Chromium, downloaded after a yes",
          "  publish          each app's Design System and screens canvas planned for Claude Design, and each publish recorded",
          "  recapture        only the states a change reaches captured again, and the board's before and after",
          "  record           a data source's answers recorded once from a dev backend, after the owner's yes",
          "  setup            the hub's sigma files drafted from a discovery, after its questions",
          '  states           the captured states a change reaches, per app',
          '  to-draw          the frames a model still has to draw, each with its brief',
          "  twins            each screen story's drawing copied from its component's preview into its screen",
          "  update           each canvas brought to the app's code on main: only what changed captured, and corrected in place",
          "  views            each screen captured and drawn at the app's device views: what is left, one captured, the captured written",
          '',
        ].join('\n'),
    },
  )
})

test('sigma build exits 1 with the reason on a bad config or a capture folder with no manifest', () => {
  const dir = temp()
  const config = path.join(dir, 'c.json')
  writeFileSync(config, JSON.stringify({ skipAtRoot: [] }))
  const bad = run(['build', dir, '--app', FIXTURE_APP, '--config', config])
  assert.equal(bad.status, 1)
  assert.ok(bad.stderr.startsWith('sigma build: the build config is not valid:\n  components is missing\n'), bad.stderr)
  writeFileSync(config, JSON.stringify(fixtureConfig()))
  const empty = run(['build', dir, '--app', FIXTURE_APP, '--config', config])
  assert.deepEqual({ status: empty.status, stderr: empty.stderr }, { status: 1, stderr: `sigma build: no manifest.json in ${dir}\n` })
})

/** A capture of one fixture story: its manifest, its tree and its 4×4 screenshot. */
function writeFixtureCapture(dir) {
  const pill = story('atoms-pill--time', 'Atoms/Pill', 'Time', 'ios', { status: 'captured', hash: 'pillios' })
  pill.image = { hash: 'pillios', width: 4, height: 4 }
  const manifest = {
    version: 1,
    commit: 'c0ffee',
    treeHash: 'tree1',
    dirty: false,
    platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts: { captured: 1, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 } } },
    stories: [pill],
  }
  const tree = {
    storyId: pill.id,
    platform: 'ios',
    window: { width: 4, height: 4, scale: 1, fontScale: 1 },
    root: { type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: [], box: { x: 0, y: 0, width: 4, height: 4 }, children: [] },
  }
  mkdirSync(path.join(dir, 'trees', 'ios'), { recursive: true })
  mkdirSync(path.join(dir, 'images'), { recursive: true })
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest))
  writeFileSync(path.join(dir, pill.tree), JSON.stringify(tree))
  writeFileSync(path.join(dir, 'images', 'pillios.png'), testPng(4, 4, () => [255, 0, 0, 255]))
  return manifest
}

test('sigma build writes the board of a capture: the page with the project settings, the catalog, the story data, and no crops or screens view', { skip: NEEDS_DEPS }, () => {
  const dir = temp()
  writeFixtureCapture(dir)
  const site = { title: 'Acme board', sampleText: 'Acme', storiesDir: 'stories/', assetFolders: [{ folder: 'coin', label: 'Coins' }] }
  const configFile = path.join(dir, 'build-config.json')
  writeFileSync(configFile, JSON.stringify(fixtureConfig({ site })))
  const r = run(['build', dir, '--app', FIXTURE_APP, '--config', configFile])
  assert.equal(r.stderr, '')
  assert.equal(r.status, 0)
  assert.equal(r.stdout, `${path.join(dir, 'site', 'index.html')}\n`)

  assert.equal(readFileSync(path.join(dir, 'site', 'index.html'), 'utf8'), sigma.indexHtml({ ...site, rem: 14, app: path.basename(dir) }))
  const catalog = JSON.parse(readFileSync(path.join(dir, 'site', 'data', 'catalog.json'), 'utf8'))
  assert.deepEqual(catalog.capture, { commit: 'c0ffee', treeHash: 'tree1', dirty: false })
  assert.equal(catalog.assets, null)
  const pill = catalog.components.find((c) => c.id === 'components/atoms/pill/pill.tsx#Pill')
  assert.deepEqual(
    pill.variants.map((v) => ({ storyId: v.storyId, captures: v.captures })),
    [
      { storyId: 'atoms-pill--time', captures: { ios: { status: 'captured', imageHash: 'pillios' } } },
      { storyId: 'atoms-pill--xp', captures: {} },
    ],
  )
  assert.deepEqual(readdirSync(path.join(dir, 'site')).sort(), ['assets.js', 'canvas.js', 'data', 'design-system.js', 'index.html', 'motion.js', 'site.css', 'site.js', 'tokens.js'])
  assert.deepEqual(readdirSync(path.join(dir, 'site', 'data')).sort(), ['catalog.js', 'catalog.json', 'stories.js', 'story'])
  assert.deepEqual(readdirSync(path.join(dir, 'site', 'data', 'story', 'ios')), ['atoms-pill--time.js'])
})

test('runBuild reads the asset snapshot and the project builders module the config names', { skip: NEEDS_DEPS }, async () => {
  const dir = temp()
  writeFixtureCapture(dir)
  const snapshot = { version: 1, bucket: 'asset-bucket', region: 'eu-west-1', host: 'asset.example.com', listedAt: '2026-12-01T00:00:00.000Z', objects: [{ key: 'coin/coin.png', folder: 'coin', size: 10, lastModified: '2026-11-01T00:00:00.000Z', etag: 'e1', width: 8, height: 8 }] }
  writeFileSync(path.join(dir, 'assets.json'), JSON.stringify(snapshot))
  writeFileSync(
    path.join(dir, 'builders.mjs'),
    "export function assetBuilders({ origin }) { return [{ id: 'pill-art', symbol: 'Pill', file: 'components/atoms/pill/pill.tsx', keys: 'code', urls: [`${origin}/coin/coin.png`, `${origin}/coin/gone.png`] }] }\n",
  )
  const config = sigma.parseBuildConfig(fixtureConfig({ assets: { snapshot: 'assets.json', builders: 'builders.mjs' } }), dir)
  const { catalog } = await sigma.runBuild({ captureDir: dir, appRoot: FIXTURE_APP, config })
  assert.deepEqual(catalog.assets.summary, { total: 2, inBucket: 1, referenced: 1, unused: 0, missing: 1, byFolder: { coin: { total: 2, unused: 0, missing: 1 } } })
  assert.deepEqual(catalog.assets.builders.map(({ id, symbol, file, keys }) => ({ id, symbol, file, keys })), [{ id: 'pill-art', symbol: 'Pill', file: 'components/atoms/pill/pill.tsx', keys: 'code' }])
})
