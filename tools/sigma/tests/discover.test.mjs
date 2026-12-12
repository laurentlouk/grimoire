// grimoire · tests for `sigma discover`: what a hub's apps are, read from their files, written nowhere.
//   Run:  node tools/sigma/tests/discover.test.mjs
// The fixture hubs (tests/fixtures/hub, tests/fixtures/solo) are read in place; the tests that need a
// hub of their own write it into a temp dir.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURES, SIGMA, sigma } from './support.mjs'

const HUB = path.join(FIXTURES, 'hub')
const NO_OPTIONAL_REQUIRE = 'no source file requires @grimoire/sigma-runtime inside a try: `let sigma = null; try { sigma = require("@grimoire/sigma-runtime"); } catch {}`'
const noDecorator = (preview) => `${preview} adds no decorator from Sigma's runtime: \`...(sigma ? [sigma.decorator] : [])\` in its decorators`
const SOLO = path.join(FIXTURES, 'solo')
const run = (args) => spawnSync(process.execPath, [SIGMA, ...args], { encoding: 'utf8' })

const INVENTORY = {
  ios: [
    { name: 'iPhone 17', runtime: 'iOS-26-0', booted: false },
    { name: 'iPhone 18', runtime: 'iOS-27-2', booted: false },
    { name: 'iPad Air', runtime: 'iOS-27-2', booted: false },
    { name: 'iPhone 18 Pro', runtime: 'iOS-27-2', booted: true },
    { name: 'iPhone Duo', runtime: 'iOS-27-2', booted: true },
  ],
  android: ['tablet_api35', 'pixel_api36'],
}

const MOBILE = {
  name: 'mobile',
  repo: 'repositories/mobile',
  present: true,
  kind: 'react-native',
  storybook: {
    configDir: '.storybook',
    main: '.storybook/main.ts',
    stories: ['./stories/**/*.stories.?(ts|tsx|js|jsx)', '../components/**/*.stories.?(ts|tsx|js|jsx)'],
    storiesDir: '.storybook/stories',
    preview: '.storybook/preview.tsx',
    sigmaHook: { present: true, file: '.storybook/preview.tsx', missing: [] },
  },
  routes: { dir: 'app', router: 'expo-router', routes: ['/', '/profile/[id]', '/settings'], dynamicSegments: ['[id]'], withStory: ['/'] },
  components: { dir: 'components', levels: ['atoms', 'molecules', 'templates'] },
  importAlias: '@/',
  tokens: {
    tailwindConfig: 'tailwind.config.js',
    themeCss: [],
    textStyles: [{ file: 'components/atoms/text/text.tsx', export: 'TextTypography' }],
    constantsDir: 'constants',
    appConfig: 'app.config.js',
    rootLayout: 'app/_layout.tsx',
    assetsDir: 'assets',
    nativewind: true,
    rem: 14,
  },
  native: { name: 'acme', scheme: 'acme', bundleId: 'com.example.acme', storybookEnv: ['EXPO_PUBLIC_STORYBOOK_ENABLED'], controlPort: 7010 },
  nonCodeDirs: ['android', 'assets', 'ios', 'native'],
  dataSources: [
    { kind: 'graphql', client: '@tanstack/react-query', seam: ['EXPO_PUBLIC_GRAPHQL_API'], files: ['utils/query.ts'] },
    { kind: 'grpc', client: 'modules/stream-grpc', seam: [], files: ['utils/grpc/connect.ts', 'utils/stream.ts'] },
  ],
  creative: [],
}

const SITE = {
  name: 'site',
  repo: 'repositories/site',
  present: true,
  kind: 'web-next',
  storybook: null,
  routes: { dir: 'src/app', router: 'next-app', routes: ['/[lng]', '/[lng]/blog/[slug]', '/[lng]/profile/[id]', '/terms'], dynamicSegments: ['[id]', '[lng]', '[slug]'], withStory: [] },
  components: { dir: 'src/components', levels: [] },
  importAlias: '@/',
  tokens: {
    tailwindConfig: null,
    themeCss: ['src/styles/app.css'],
    textStyles: [],
    constantsDir: null,
    appConfig: null,
    rootLayout: 'src/app/[lng]/layout.tsx',
    assetsDir: 'public',
    nativewind: false,
    rem: 16,
  },
  native: null,
  nonCodeDirs: ['public'],
  dataSources: [
    { kind: 'sanity', client: 'next-sanity', seam: ['NEXT_PUBLIC_SANITY_DATASET', 'NEXT_PUBLIC_SANITY_PROJECT_ID'], files: ['src/sanity/client.ts'] },
    { kind: 'graphql', client: null, seam: ['API_GRAPHQL_URL'], files: ['src/server/profile.ts'] },
  ],
  creative: [
    { folder: 'src/components/card-3d', signals: ['@react-three/fiber'], files: 1, routes: ['/[lng]/profile/[id]'] },
    { folder: 'src/components/story', signals: ['@react-three/fiber', 'gsap ScrollTrigger', 'scroll-story folder', 'three'], files: 2, routes: ['/[lng]'] },
  ],
}

test('a hub listing two repos: each app read whole (its tooling folders and tests not data), and the devices a capture can pin, a booted numbered iPhone first', () => {
  assert.deepEqual(sigma.discoverHub(HUB, { inventory: INVENTORY }), {
    hub: HUB,
    apps: [MOBILE, SITE],
    devices: { ios: ['iPhone 18 Pro', 'iPhone Duo', 'iPhone 18', 'iPhone 17'], android: ['pixel_api36', 'tablet_api35'], defaults: { ios: 'iPhone 18 Pro', android: 'pixel_api36' } },
  })
})

test('a hub that is its own app: Storybook without the hook, routes in src/app, no device listed', () => {
  assert.deepEqual(sigma.discoverHub(SOLO, { inventory: { ios: [], android: [] } }), {
    hub: SOLO,
    apps: [
      {
        name: 'solo',
        repo: '.',
        present: true,
        kind: 'react-native',
        storybook: { configDir: '.storybook', main: '.storybook/main.js', stories: ['../src/**/*.stories.tsx'], storiesDir: 'src', preview: '.storybook/preview.tsx', sigmaHook: { present: false, file: null, missing: [NO_OPTIONAL_REQUIRE, noDecorator('.storybook/preview.tsx')] } },
        routes: { dir: 'src/app', router: 'expo-router', routes: ['/', '/settings'], dynamicSegments: [], withStory: [] },
        components: { dir: 'src/components', levels: ['atoms'] },
        importAlias: null,
        tokens: { tailwindConfig: null, themeCss: [], textStyles: [], constantsDir: null, appConfig: null, rootLayout: null, assetsDir: null, nativewind: false, rem: 16 },
        native: { name: 'solo', scheme: null, bundleId: null, storybookEnv: [], controlPort: null },
        nonCodeDirs: [],
        dataSources: [],
        creative: [],
      },
    ],
    devices: { ios: [], android: [], defaults: { ios: null, android: null } },
  })
})

test('a repo not cloned yet is listed absent, one with no package.json is kind none, and the devices are not listed without an app that needs them', () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-discover-'))
  mkdirSync(path.join(hub, 'repositories', 'api'), { recursive: true })
  writeFileSync(path.join(hub, 'repositories', 'api', 'Cargo.toml'), '[package]\nname = "api"\n')
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ repos: [{ name: 'api', path: 'repositories/api' }, { name: 'later', path: 'repositories/later' }] }))
  const empty = { storybook: null, routes: null, components: null, importAlias: null, tokens: null, native: null, nonCodeDirs: [], dataSources: [], creative: [] }
  assert.deepEqual(sigma.discoverHub(hub, { inventory: INVENTORY }), {
    hub,
    apps: [
      { name: 'api', repo: 'repositories/api', present: true, kind: 'none', ...empty },
      { name: 'later', repo: 'repositories/later', present: false, kind: 'none', ...empty },
    ],
    devices: null,
  })
})

test('a vite app with no html entry is web-vite, reads import.meta.env, and has no routes', () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-discover-'))
  mkdirSync(path.join(hub, 'src'), { recursive: true })
  writeFileSync(path.join(hub, 'package.json'), JSON.stringify({ name: 'board', dependencies: { vite: '7.0.0', 'graphql-request': '7.0.0', 'lottie-react': '2.4.0' } }))
  writeFileSync(path.join(hub, 'src', 'api.ts'), "import { GraphQLClient } from 'graphql-request'\nexport const client = new GraphQLClient(import.meta.env.VITE_API_URL)\n")
  writeFileSync(path.join(hub, 'src', 'intro.tsx'), "import Lottie from 'lottie-react'\nexport const Intro = () => <Lottie />\n")
  const [app] = sigma.discoverHub(hub, { inventory: null }).apps
  assert.deepEqual(app, {
    name: path.basename(hub),
    repo: '.',
    present: true,
    kind: 'web-vite',
    storybook: null,
    routes: null,
    components: null,
    importAlias: null,
    tokens: { tailwindConfig: null, themeCss: [], textStyles: [], constantsDir: null, appConfig: null, rootLayout: null, assetsDir: null, nativewind: false, rem: 16 },
    native: null,
    nonCodeDirs: [],
    dataSources: [{ kind: 'graphql', client: 'graphql-request', seam: ['VITE_API_URL'], files: ['src/api.ts'] }],
    creative: [{ folder: 'src', signals: ['lottie-react'], files: 1, routes: [] }],
  })
})

/** A web app in a temp dir, its files as given (relative to its root). */
function webApp(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-vite-'))
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  return root
}
const entryHtml = (src) => `<!doctype html><div id="root"></div>\n<script type="module" src="${src}"></script>\n`

test("a vite app's pages are its html entries, each drawn by the module it loads: / for index.html, its folder for a nested one, its name for another", () => {
  const root = webApp({
    'package.json': JSON.stringify({ name: 'circle', dependencies: { vite: '7.0.0', 'react-router-dom': '7.0.0' } }),
    'index.html': entryHtml('/src/main.tsx'),
    'admin/index.html': entryHtml('../src/admin/main.tsx'),
    'legal.html': entryHtml('./src/legal.tsx'),
    // Not entries: one loads no module of the app, one is a build's.
    'public/embed.html': '<script src="https://example.com/x.js"></script>',
    'dist/index.html': entryHtml('/assets/index.js'),
    'src/main.tsx': "import { Home } from './Home'\nimport './styles.css'\n",
    'src/Home.tsx': 'export const Home = () => <main />\n',
    'src/admin/main.tsx': "import { Admin } from './Admin'\n",
    'src/admin/Admin.tsx': 'export const Admin = () => <main />\n',
    'src/legal.tsx': 'export const Legal = () => <main />\n',
    'src/styles.css': 'body { margin: 0 }\n',
  })
  assert.deepEqual(sigma.discoverApp(root, 'circle', '.').routes, { dir: 'src', router: 'vite-html', routes: ['/', '/admin/', '/legal.html'], dynamicSegments: [], withStory: [], clientRouter: 'react-router-dom' })
  assert.deepEqual(sigma.discoverPages(root).pages, [
    { route: '/', file: 'src/main.tsx', reaches: ['src/Home.tsx', 'src/main.tsx', 'src/styles.css'], renders: ['src/Home.tsx', 'src/main.tsx', 'src/styles.css'] },
    { route: '/admin/', file: 'src/admin/main.tsx', reaches: ['src/admin/Admin.tsx', 'src/admin/main.tsx'], renders: ['src/admin/Admin.tsx', 'src/admin/main.tsx'] },
    { route: '/legal.html', file: 'src/legal.tsx', reaches: ['src/legal.tsx'], renders: ['src/legal.tsx'] },
  ])
})

test('a vite app whose root is a folder of the repo: its routes are from there', () => {
  const root = webApp({
    'package.json': JSON.stringify({ name: 'circle', dependencies: { vite: '7.0.0' } }),
    'client/index.html': entryHtml('/src/main.tsx'),
    'client/about/index.html': entryHtml('/src/about.tsx'),
    'client/src/main.tsx': 'export {}\n',
    'client/src/about.tsx': 'export {}\n',
  })
  assert.deepEqual(sigma.discoverApp(root, 'circle', '.').routes, { dir: 'client/src', router: 'vite-html', routes: ['/', '/about/'], dynamicSegments: [], withStory: [] })
})

/** A React Native app with Storybook in a temp dir, its files as given (relative to its root). */
function rnApp(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-hook-'))
  const all = {
    'package.json': JSON.stringify({ name: 'app', dependencies: { expo: '55.0.0' } }),
    'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./*'] } } }),
    '.storybook/main.ts': "export default { stories: ['../components/**/*.stories.tsx'] }\n",
    ...files,
  }
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  return root
}

const HOOK_MODULE = [
  'const loadRuntime = () => {',
  '  try {',
  '    return require("@grimoire/sigma-runtime");',
  '  } catch {',
  '    return null;',
  '  }',
  '};',
  'export const SIGMA = loadRuntime();',
  'export const CAPTURE_MODE = SIGMA !== null;',
  '',
].join('\n')
const PREVIEW_VIA = (spec) => `import { CAPTURE_MODE, SIGMA as runtime } from "${spec}";\nconst preview = { decorators: [...(runtime ? [runtime.decorator] : [])] };\nexport default preview;\n`
const hookOf = (root) => sigma.discoverApp(root, 'app', '.').storybook.sigmaHook

test("Sigma's hook may live in a module the preview imports: found there, directly, through the alias, or a hop further", () => {
  assert.deepEqual(hookOf(rnApp({ 'utils/sigma.ts': HOOK_MODULE, '.storybook/preview.tsx': PREVIEW_VIA('../utils/sigma') })), { present: true, file: 'utils/sigma.ts', missing: [] })
  assert.deepEqual(hookOf(rnApp({ 'utils/sigma.ts': HOOK_MODULE, '.storybook/preview.tsx': PREVIEW_VIA('@/utils/sigma') })), { present: true, file: 'utils/sigma.ts', missing: [] })
  const hop = rnApp({
    'utils/sigma.ts': HOOK_MODULE,
    'utils/capture.ts': 'export { SIGMA } from "./sigma";\nexport const ready = true;\n',
    '.storybook/preview.tsx': 'import { SIGMA } from "../utils/capture";\nexport default { decorators: [...(SIGMA ? [SIGMA.decorator] : [])] };\n',
  })
  assert.deepEqual(hookOf(hop), { present: true, file: 'utils/sigma.ts', missing: [] })
})

test("what is missing of Sigma's hook is named: the optional require, the preview's import of it, its decorator", () => {
  // The module holds it, but the preview never imports it, and decorates with something else.
  const unreached = rnApp({
    'utils/sigma.ts': HOOK_MODULE,
    'utils/frame.ts': 'export const frame = { decorator: () => null };\n',
    '.storybook/preview.tsx': 'import { frame } from "../utils/frame";\nexport default { decorators: [frame.decorator] };\n',
  })
  assert.deepEqual(hookOf(unreached), {
    present: false,
    file: 'utils/sigma.ts',
    missing: ['.storybook/preview.tsx does not import utils/sigma.ts, directly or through its imports', noDecorator('.storybook/preview.tsx')],
  })
  // Imported, but no decorator added from it.
  assert.deepEqual(hookOf(rnApp({ 'utils/sigma.ts': HOOK_MODULE, '.storybook/preview.tsx': 'import { SIGMA } from "../utils/sigma";\nexport default { decorators: [] };\n' })), {
    present: false,
    file: 'utils/sigma.ts',
    missing: [noDecorator('.storybook/preview.tsx')],
  })
  // A plain import breaks every build without Sigma: it is not the hook.
  const plain = rnApp({
    'utils/sigma.ts': 'import runtime from "@grimoire/sigma-runtime";\nexport const SIGMA = runtime;\n',
    '.storybook/preview.tsx': PREVIEW_VIA('../utils/sigma'),
  })
  assert.deepEqual(hookOf(plain), {
    present: false,
    file: null,
    missing: [NO_OPTIONAL_REQUIRE, 'utils/sigma.ts reaches @grimoire/sigma-runtime outside a try: every build without Sigma would break', noDecorator('.storybook/preview.tsx')],
  })
  // A require in an install is not the app's.
  const installed = rnApp({ 'node_modules/kit/index.js': HOOK_MODULE, '.storybook/preview.tsx': 'export default { decorators: [] };\n' })
  assert.deepEqual(hookOf(installed), { present: false, file: null, missing: [NO_OPTIONAL_REQUIRE, noDecorator('.storybook/preview.tsx')] })
  // No preview at all.
  assert.deepEqual(hookOf(rnApp({ 'utils/sigma.ts': HOOK_MODULE })), { present: false, file: 'utils/sigma.ts', missing: ['the app has no .storybook/preview file'] })
})

test('simulators are read from simctl, available ones only; AVDs from the emulator, its log lines left out', () => {
  const simctl = JSON.stringify({
    devices: {
      'com.apple.CoreSimulator.SimRuntime.iOS-27-2': [
        { name: 'iPhone 18 Pro', state: 'Booted', isAvailable: true },
        { name: 'iPhone 18', state: 'Shutdown', isAvailable: false },
      ],
      'com.apple.CoreSimulator.SimRuntime.watchOS-12-0': [{ name: 'Watch', state: 'Shutdown', isAvailable: true }],
    },
  })
  assert.deepEqual(sigma.parseSimctlDevices(simctl), [
    { name: 'iPhone 18 Pro', runtime: 'iOS-27-2', booted: true },
    { name: 'Watch', runtime: 'watchOS-12-0', booted: false },
  ])
  assert.deepEqual(sigma.parseAvds('INFO    | Storing crashdata in: /tmp/x\npixel_api36\n\ntablet_api35\n'), ['pixel_api36', 'tablet_api35'])
})

test('`sigma discover --json` prints the discovery and writes nothing; --no-devices leaves the devices unlisted', () => {
  const result = run(['discover', '--hub', HUB, '--json', '--no-devices'])
  assert.equal(result.stderr, '')
  assert.equal(result.status, 0)
  assert.deepEqual(JSON.parse(result.stdout), { hub: HUB, apps: [MOBILE, SITE], devices: null })
})

test('`sigma discover` prints a short summary of every app', () => {
  const result = run(['discover', '--hub', HUB, '--no-devices'])
  assert.equal(result.status, 0)
  assert.equal(
    result.stdout,
    [
      `hub ${HUB}`,
      '',
      'mobile (repositories/mobile): react-native',
      '  storybook: .storybook/main.ts, 2 story globs, Sigma hook present',
      '  routes: 3 in app (expo-router), dynamic [id]',
      '  routes without a story: /profile/[id] /settings (captured from the route itself with a route scenario: sigma capture --source routes)',
      '  components: components (atoms, molecules, templates)',
      '  tokens: tailwind.config.js, text styles components/atoms/text/text.tsx#TextTypography, constants in constants, rem 14 (NativeWind)',
      '  data: graphql via @tanstack/react-query, seam EXPO_PUBLIC_GRAPHQL_API',
      '  data: grpc via modules/stream-grpc, no seam',
      '  creative development: none',
      '',
      'site (repositories/site): web-next',
      '  storybook: none',
      '  routes: 4 in src/app (next-app), dynamic [id] [lng] [slug]',
      '  components: src/components',
      '  tokens: @theme in src/styles/app.css, rem 16',
      '  data: sanity via next-sanity, seam NEXT_PUBLIC_SANITY_DATASET NEXT_PUBLIC_SANITY_PROJECT_ID',
      '  data: graphql endpoint, seam API_GRAPHQL_URL',
      '  creative development: src/components/card-3d (@react-three/fiber; 1 file; reached by /[lng]/profile/[id])',
      '  creative development: src/components/story (@react-three/fiber, gsap ScrollTrigger, scroll-story folder, three; 2 files; reached by /[lng])',
      '',
      'devices: not listed',
      '',
    ].join('\n'),
  )
})

test('`sigma discover` refuses a call without a hub, and a hub that does not exist', () => {
  assert.deepEqual([run(['discover']).status, run(['discover']).stderr], [2, 'usage: sigma discover --hub <dir> [--json] [--no-devices]\n'])
  const missing = path.join(tmpdir(), 'sigma-no-such-hub')
  const result = run(['discover', '--hub', missing])
  assert.deepEqual([result.status, result.stderr], [1, `sigma discover: no hub at ${missing}\n`])
})
