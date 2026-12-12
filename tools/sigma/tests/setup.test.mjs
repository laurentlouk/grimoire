// grimoire · tests for `sigma setup`: the questions, the hub files drafted from a discovery, the
// `sigma` block merged into grimoire.config.json, and a re-run as the update.
//   Run:  node tools/sigma/tests/setup.test.mjs
// Each test copies a fixture hub into a temp dir and runs the built command there.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURES, SIGMA, sigma } from './support.mjs'

const copyOf = (fixture) => {
  const hub = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-setup-')), fixture)
  cpSync(path.join(FIXTURES, fixture), hub, { recursive: true })
  return hub
}
const run = (args) => spawnSync(process.execPath, [SIGMA, 'setup', ...args], { encoding: 'utf8' })
const report = (result) => {
  assert.equal(result.stderr, '')
  assert.equal(result.status, 0)
  return JSON.parse(result.stdout)
}
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
/** Every file under `dir`, relative to it, sorted. */
const filesUnder = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name))).sort()

const HUB_REPOS = [
  { name: 'mobile', path: 'repositories/mobile' },
  { name: 'site', path: 'repositories/site' },
]

const PUBLISH_QUESTIONS = [
  {
    id: 'publish',
    kind: 'choice',
    prompt: 'Where is the board published: local (no account), vercel or s3? Creating the hosting project is an account action, done later with your go-ahead.',
    options: ['local', 'vercel', 's3'],
    default: 'local',
    app: null,
    when: null,
  },
  { id: 'publish.project', kind: 'text', prompt: 'The Vercel project the board is published to.', options: [], default: null, app: null, when: { id: 'publish', equals: 'vercel' } },
  { id: 'publish.bucket', kind: 'text', prompt: 'The S3 bucket the board is published to.', options: [], default: null, app: null, when: { id: 'publish', equals: 's3' } },
  { id: 'publish.region', kind: 'text', prompt: "The S3 bucket's region.", options: [], default: null, app: null, when: { id: 'publish', equals: 's3' } },
]

const assetsQuestion = (app) => ({
  id: `assets.${app}`,
  kind: 'text',
  prompt: `${app}'s asset CDN, as \`<bucket> <region> <host>\` (sigma assets lists the bucket, a capture waits for the host's images), or empty for none.`,
  options: [],
  default: '',
  app,
  when: null,
})

/** The questions setup asks about a web app's data source that has a seam (spec D7). */
const dataQuestions = (app, id, described, seam) => {
  const consent = `data.${app}.${id}.consent`
  const when = { id: consent, equals: 'yes' }
  return [
    {
      id: consent,
      kind: 'choice',
      prompt: `May Sigma record ${app}'s ${described} from a local or dev backend you name, and replay it at each capture by pointing ${seam} at its own fixture server? Nothing is recorded or redirected without a yes; recordings are scanned for personal data before they are written.`,
      options: ['no', 'yes'],
      default: 'no',
      app,
      when: null,
    },
    { id: `data.${app}.${id}.from`, kind: 'text', prompt: `The local or dev backend ${app}'s ${id} is recorded from (an address; a production host is refused), or empty to name it when recording.`, options: [], default: '', app, when },
    {
      id: `data.${app}.${id}.store`,
      kind: 'text',
      prompt: `Where ${app}'s ${id} recordings are stored, from the hub. They can hold personal data: a folder git ignores keeps them out of commits.`,
      options: [],
      default: `sigma/${app}/data/${id}`,
      app,
      when,
    },
    { id: `data.${app}.${id}.include`, kind: 'choice', prompt: `Do captures replay ${app}'s ${id}, capturing the pages that reach it in each data scenario?`, options: ['yes', 'no'], default: 'yes', app, when },
  ]
}

const HUB_QUESTIONS = [
  { id: 'apps', kind: 'multi', prompt: 'Which apps does the board cover?', options: ['mobile', 'site'], default: ['mobile', 'site'], app: null, when: null },
  ...PUBLISH_QUESTIONS,
  { id: 'devices.mobile.ios', kind: 'text', prompt: 'The iOS simulator mobile is captured on.', options: [], default: null, app: 'mobile', when: null },
  { id: 'devices.mobile.android', kind: 'text', prompt: 'The Android virtual device (AVD) mobile is captured on.', options: [], default: null, app: 'mobile', when: null },
  assetsQuestion('mobile'),
  {
    id: 'creative.site.src/components/card-3d',
    kind: 'choice',
    prompt: 'Does the board include src/components/card-3d of site? It is creative development (@react-three/fiber; reached by /[lng]/profile/[id]), which can pollute the board.',
    options: ['exclude', 'include'],
    default: 'exclude',
    app: 'site',
    when: null,
  },
  {
    id: 'creative.site.src/components/story',
    kind: 'choice',
    prompt: 'Does the board include src/components/story of site? It is creative development (@react-three/fiber, gsap ScrollTrigger, scroll-story folder, three; reached by /[lng]), which can pollute the board.',
    options: ['exclude', 'include'],
    default: 'exclude',
    app: 'site',
    when: null,
  },
  ...dataQuestions('site', 'api-graphql', 'graphql source (API_GRAPHQL_URL)', 'API_GRAPHQL_URL'),
]

const HUB_LATER = [
  { app: 'mobile', topic: 'data', what: 'graphql via @tanstack/react-query, seam EXPO_PUBLIC_GRAPHQL_API' },
  { app: 'mobile', topic: 'data', what: 'grpc via modules/stream-grpc, no seam' },
  {
    app: 'site',
    topic: 'data',
    what: "sanity via next-sanity, no seam: the Sanity client finds its API from its project id (NEXT_PUBLIC_SANITY_DATASET, NEXT_PUBLIC_SANITY_PROJECT_ID), so its address cannot be pointed elsewhere. It would need `apiHost` read from an env var (e.g. NEXT_PUBLIC_SANITY_API_HOST) with `useProjectHostname: false` in its createClient call (src/sanity/client.ts); the app's owner decides",
  },
]

const HUB_ANSWERS = {
  apps: ['mobile', 'site'],
  publish: 'vercel',
  'publish.project': 'board',
  'devices.mobile.ios': 'iPhone 18 Pro',
  'devices.mobile.android': 'pixel_api36',
  'assets.mobile': 'acme-assets eu-west-1 cdn.example.com',
  'creative.site.src/components/story': 'exclude',
  'creative.site.src/components/card-3d': 'include',
  'data.site.api-graphql.consent': 'no',
}

/** A source the owner said no to: recorded as declined, so a re-run does not ask again. */
const DECLINED = { kind: 'graphql', seam: 'API_GRAPHQL_URL', consent: false, from: null, store: 'sigma/site/data/api-graphql', include: false, devHosts: [], redact: [] }

const MOBILE_BUILD = {
  $comment: "mobile's layout for grimoire's sigma build, drafted by sigma setup from what sigma discover found. Paths are relative to the app root, except the asset files, relative to this file.",
  $todo: [
    "assets.builders: the app's asset address builders cannot be discovered; write a module beside this file that exports assetBuilders and name it here, or keep null",
    'site.assetFolders: the order and headings of the asset folders on the board; empty shows them by name',
  ],
  skipAtRoot: ['android', 'assets', 'ios', 'native'],
  components: { dir: 'components', levels: ['atoms', 'molecules', 'templates'] },
  routes: { dir: 'app' },
  stories: { dir: '.storybook', screensTitle: 'Screens' },
  importAlias: '@/',
  tokens: {
    textStyles: { file: 'components/atoms/text/text.tsx', export: 'TextTypography' },
    appConfig: 'app.config.js',
    rootLayout: 'app/_layout.tsx',
    tailwindConfig: 'tailwind.config.js',
    constantsDir: 'constants',
    assetsDir: 'assets',
    rem: 14,
  },
  assets: { snapshot: 'assets.json', builders: null },
  site: { title: 'Acme · Sigma', sampleText: 'Acme', storiesDir: '.storybook/stories', assetFolders: [] },
}

const MOBILE_CAPTURE = {
  $comment: "mobile's capture config for grimoire's sigma capture, drafted by sigma setup from what sigma discover found. Relative paths resolve from the hub.",
  $todo: [
    'routes.scenarios: /profile/[id] has a dynamic segment; a scenario that opens it gives its value (params)',
    "routes.project: a route that needs a session, or anything else set before it opens, needs the hub's project module (its prepare(values)) and a scenario whose prepare names it; none is drafted",
  ],
  devices: { ios: 'iPhone 18 Pro', android: 'pixel_api36' },
  app: { bundleId: 'com.example.acme', scheme: 'acme' },
  metro: { env: { EXPO_PUBLIC_STORYBOOK_ENABLED: 'true' } },
  controlUrl: 'http://localhost:7010',
  settle: { intervalMs: 150, timeoutMs: 10000, identical: 3 },
  treeTimeoutMs: 10000,
  restartEvery: 100,
  quarantineFile: null,
  outDir: 'sigma/captures/mobile',
  channel: { assetHosts: ['cdn.example.com'], screenTitles: ['Screens/'], edgeToEdgeTitles: ['Templates/'] },
  assets: { bucket: 'acme-assets', region: 'eu-west-1', host: 'cdn.example.com', snapshot: 'sigma/mobile/assets.json' },
  routes: {
    $comment: "The app's own routes, captured without Storybook (sigma capture --source routes): each scenario opens the routes it names by deep link, its data replayed. Drafted: the routes no story renders.",
    metro: { env: { EXPO_PUBLIC_STORYBOOK_ENABLED: 'false' } },
    project: null,
    scenarios: [{ name: 'default', pages: [{ route: '/settings', params: {} }], prepare: null }],
  },
}

const SITE_BUILD = {
  $comment: "site's layout for grimoire's sigma build, drafted by sigma setup from what sigma discover found. Paths are relative to the app root, except the asset files, relative to this file.",
  $todo: [
    'stories: the app has no Storybook; stories.dir and site.storiesDir name a folder it does not have',
  ],
  skipAtRoot: ['public'],
  components: { dir: 'src/components', levels: [] },
  routes: { dir: 'src/app' },
  stories: { dir: '.storybook', screensTitle: 'Screens' },
  importAlias: '@/',
  tokens: { textStyles: null, appConfig: null, rootLayout: 'src/app/[lng]/layout.tsx', tailwindConfig: null, constantsDir: null, assetsDir: 'public', rem: 16, themeCss: ['src/styles/app.css'] },
  exclude: ['src/components/story'],
  assets: null,
  site: { title: 'Site · Sigma', sampleText: 'Site', storiesDir: '.storybook/stories', assetFolders: [] },
}

const SITE_CAPTURE = {
  $comment: "site's capture config for grimoire's sigma capture (the web driver), drafted by sigma setup from what sigma discover found. Relative paths resolve from the hub.",
  $todo: [
    "server.command: the app's package.json has no dev script; `npx next dev` is the framework's own",
    "locales.values: the values of [lng] each page is captured in; 'en' is a guess",
  ],
  platform: 'web',
  server: { command: 'npx next dev', port: null, env: {}, readyPath: '/', readyTimeoutMs: 180000 },
  viewports: [
    { width: 390, height: 844, scale: 2 },
    { width: 1440, height: 900, scale: 1 },
  ],
  locales: { segment: '[lng]', values: ['en'] },
  exclude: ['src/components/story'],
  network: { allow: [], ignore: [] },
  settle: { intervalMs: 200, timeoutMs: 20000, identical: 3 },
  outDir: 'sigma/captures/site',
}

const HUB_BLOCK = {
  apps: [
    { name: 'mobile', repo: 'mobile', kind: 'react-native', build: 'sigma/mobile/build.json', capture: 'sigma/mobile/capture.json', exclude: [] },
    {
      name: 'site',
      repo: 'site',
      kind: 'web-next',
      build: 'sigma/site/build.json',
      capture: 'sigma/site/capture.json',
      exclude: ['src/components/story'],
      creative: { 'src/components/card-3d': 'include', 'src/components/story': 'exclude' },
      data: { 'api-graphql': DECLINED },
    },
  ],
  out: 'sigma/captures',
  design: 'sigma/design',
  publish: { target: 'vercel', project: 'board' },
}

const SOLO_HOOK_MISSING = [
  'no source file requires @grimoire/sigma-runtime inside a try: `let sigma = null; try { sigma = require("@grimoire/sigma-runtime"); } catch {}`',
  ".storybook/preview.tsx adds no decorator from Sigma's runtime: `...(sigma ? [sigma.decorator] : [])` in its decorators",
]

const HOOK_LINES = [
  'let sigma = null;',
  'try { sigma = require("@grimoire/sigma-runtime"); } catch {}',
  '',
  'const preview = {',
  '  decorators: [',
  "    // …the app's own decorators…",
  '    ...(sigma ? [sigma.decorator] : []), // last: it wraps everything the story shows',
  '  ],',
  '};',
].join('\n')

test('without answers, setup returns its questions and what comes later, and writes nothing', () => {
  const hub = copyOf('hub')
  const before = filesUnder(hub)
  assert.deepEqual(report(run(['--hub', hub, '--json', '--no-devices'])), {
    questions: HUB_QUESTIONS,
    later: HUB_LATER,
    dryRun: true,
    changes: {
      newApps: ['mobile', 'site'],
      goneApps: [],
      openCandidates: [
        { app: 'site', folder: 'src/components/card-3d' },
        { app: 'site', folder: 'src/components/story' },
      ],
      goneExclusions: [],
    },
    files: [],
    block: null,
    config: null,
    hooks: [{ app: 'mobile', preview: '.storybook/preview.tsx', present: true, file: '.storybook/preview.tsx', missing: [], expo: { honoured: false, reason: "the app has no @expo/cli: Sigma captures a React Native app through Expo's Metro" } }],
    hookLines: null,
  })
  assert.deepEqual(filesUnder(hub), before)
  assert.deepEqual(readJson(path.join(hub, 'grimoire.config.json')), { repos: HUB_REPOS })
})

test('with answers, setup drafts each app’s files from the discovery and adds the sigma block to grimoire.config.json', () => {
  const hub = copyOf('hub')
  const result = report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify(HUB_ANSWERS)]))
  assert.deepEqual(result, {
    questions: HUB_QUESTIONS,
    later: HUB_LATER,
    dryRun: false,
    changes: {
      newApps: ['mobile', 'site'],
      goneApps: [],
      openCandidates: [
        { app: 'site', folder: 'src/components/card-3d' },
        { app: 'site', folder: 'src/components/story' },
      ],
      goneExclusions: [],
    },
    files: [
      { file: 'sigma/mobile/build.json', outcome: 'written', differences: [] },
      { file: 'sigma/mobile/capture.json', outcome: 'written', differences: [] },
      { file: 'sigma/site/build.json', outcome: 'written', differences: [] },
      { file: 'sigma/site/capture.json', outcome: 'written', differences: [] },
    ],
    block: HUB_BLOCK,
    config: { file: path.join(hub, 'grimoire.config.json'), added: ['sigma'], changed: [], notApplied: [], written: true },
    hooks: [{ app: 'mobile', preview: '.storybook/preview.tsx', present: true, file: '.storybook/preview.tsx', missing: [], expo: { honoured: false, reason: "the app has no @expo/cli: Sigma captures a React Native app through Expo's Metro" } }],
    hookLines: null,
  })
  assert.deepEqual(readJson(path.join(hub, 'sigma/mobile/build.json')), MOBILE_BUILD)
  assert.deepEqual(readJson(path.join(hub, 'sigma/mobile/capture.json')), MOBILE_CAPTURE)
  assert.deepEqual(readJson(path.join(hub, 'sigma/site/build.json')), SITE_BUILD)
  assert.deepEqual(readJson(path.join(hub, 'sigma/site/capture.json')), SITE_CAPTURE)
  assert.equal(sigma.readWebCaptureConfig(path.join(hub, 'sigma/site/capture.json'), hub).outDir, path.join(hub, 'sigma/captures/site'))
  assert.deepEqual(readJson(path.join(hub, 'grimoire.config.json')), { repos: HUB_REPOS, sigma: HUB_BLOCK })
  // The drafts are valid for the commands that read them.
  assert.equal(sigma.readBuildConfig(path.join(hub, 'sigma/mobile/build.json')).tokens.rem, 14)
  assert.equal(sigma.readCaptureConfig(path.join(hub, 'sigma/mobile/capture.json'), hub).outDir, path.join(hub, 'sigma/captures/mobile'))
  assert.equal(sigma.readBuildConfig(path.join(hub, 'sigma/site/build.json')).routes.dir, 'src/app')
  // Nothing is written in an app repo.
  assert.deepEqual(filesUnder(path.join(hub, 'repositories')), filesUnder(path.join(FIXTURES, 'hub', 'repositories')))
})

test('re-running setup with nothing new writes nothing: every file the same, the config untouched', () => {
  const hub = copyOf('hub')
  report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify(HUB_ANSWERS)]))
  // Both creative candidates were decided, the kept one as much as the excluded one: neither is asked again.
  const again = report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify({ apps: ['mobile', 'site'] })]))
  assert.deepEqual(again.questions, [{ id: 'apps', kind: 'multi', prompt: 'Which apps does the board cover?', options: ['mobile', 'site'], default: ['mobile', 'site'], app: null, when: null }])
  assert.deepEqual(again.changes, { newApps: [], goneApps: [], openCandidates: [], goneExclusions: [] })
  assert.deepEqual(again.files, [
    { file: 'sigma/mobile/build.json', outcome: 'same', differences: [] },
    { file: 'sigma/mobile/capture.json', outcome: 'same', differences: [] },
    { file: 'sigma/site/build.json', outcome: 'same', differences: [] },
    { file: 'sigma/site/capture.json', outcome: 'same', differences: [] },
  ])
  assert.deepEqual(again.config, { file: path.join(hub, 'grimoire.config.json'), added: [], changed: [], notApplied: [], written: false })
  assert.deepEqual(readJson(path.join(hub, 'grimoire.config.json')), { repos: HUB_REPOS, sigma: HUB_BLOCK })
})

test('the update: a new app is added, a gone one reported and kept, and an edited file reported as would-change, never overwritten', () => {
  const hub = copyOf('hub')
  report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify(HUB_ANSWERS)]))
  const edited = { ...MOBILE_BUILD, site: { ...MOBILE_BUILD.site, title: 'Acme board' } }
  writeFileSync(path.join(hub, 'sigma/mobile/build.json'), `${JSON.stringify(edited, null, 2)}\n`)
  rmSync(path.join(hub, 'repositories/site'), { recursive: true })
  mkdirSync(path.join(hub, 'repositories/extra/src'), { recursive: true })
  writeFileSync(path.join(hub, 'repositories/extra/package.json'), JSON.stringify({ name: 'extra', dependencies: { vite: '7.0.0' } }))
  writeFileSync(path.join(hub, 'repositories/extra/src/main.ts'), "document.body.append('extra')\n")
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ repos: [...HUB_REPOS, { name: 'extra', path: 'repositories/extra' }], sigma: HUB_BLOCK }, null, 2))

  const extraEntry = { name: 'extra', repo: 'extra', kind: 'web-vite', build: 'sigma/extra/build.json', capture: 'sigma/extra/capture.json', exclude: [] }
  assert.deepEqual(report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify({ apps: ['mobile', 'extra'] })])), {
    questions: [{ id: 'apps', kind: 'multi', prompt: 'Which apps does the board cover?', options: ['mobile', 'extra'], default: ['mobile', 'extra'], app: null, when: null }],
    later: HUB_LATER.slice(0, 2),
    dryRun: false,
    changes: { newApps: ['extra'], goneApps: ['site'], openCandidates: [], goneExclusions: [] },
    files: [
      { file: 'sigma/mobile/build.json', outcome: 'would-change', differences: ['site.title'] },
      { file: 'sigma/mobile/capture.json', outcome: 'same', differences: [] },
      { file: 'sigma/extra/build.json', outcome: 'written', differences: [] },
      { file: 'sigma/extra/capture.json', outcome: 'written', differences: [] },
    ],
    block: { ...HUB_BLOCK, apps: [...HUB_BLOCK.apps, extraEntry] },
    config: { file: path.join(hub, 'grimoire.config.json'), added: [], changed: ['sigma.apps'], notApplied: [], written: true },
    hooks: [{ app: 'mobile', preview: '.storybook/preview.tsx', present: true, file: '.storybook/preview.tsx', missing: [], expo: { honoured: false, reason: "the app has no @expo/cli: Sigma captures a React Native app through Expo's Metro" } }],
    hookLines: null,
  })
  assert.deepEqual(readJson(path.join(hub, 'sigma/mobile/build.json')), edited)
  assert.deepEqual(readJson(path.join(hub, 'sigma/extra/build.json')), {
    $comment: "extra's layout for grimoire's sigma build, drafted by sigma setup from what sigma discover found. Paths are relative to the app root, except the asset files, relative to this file.",
    $todo: [
      'components: no components folder was found; components.dir names one the app does not have',
      'routes: no file router was found; routes.dir names a folder the app does not have',
      'stories: the app has no Storybook; stories.dir and site.storiesDir name a folder it does not have',
      'importAlias: tsconfig names no path alias; @/ is a guess',
      'tokens.assetsDir: no assets folder was found; it names one the app does not have',
    ],
    skipAtRoot: [],
    components: { dir: 'components', levels: [] },
    routes: { dir: 'app' },
    stories: { dir: '.storybook', screensTitle: 'Screens' },
    importAlias: '@/',
    tokens: { textStyles: null, appConfig: null, rootLayout: null, tailwindConfig: null, constantsDir: null, assetsDir: 'assets', rem: 16, themeCss: [] },
    exclude: [],
    assets: null,
    site: { title: 'Extra · Sigma', sampleText: 'Extra', storiesDir: '.storybook/stories', assetFolders: [] },
  })
  assert.deepEqual(readJson(path.join(hub, 'sigma/extra/capture.json')), {
    $comment: "extra's capture config for grimoire's sigma capture (the web driver), drafted by sigma setup from what sigma discover found. Relative paths resolve from the hub.",
    $todo: ["server.command: the app's package.json has no dev script; `npx vite` is the framework's own", 'routes: no file router was found; a capture lists no page until there is one'],
    platform: 'web',
    server: { command: 'npx vite --port {port} --strictPort', port: null, env: {}, readyPath: '/', readyTimeoutMs: 180000 },
    viewports: [
      { width: 390, height: 844, scale: 2 },
      { width: 1440, height: 900, scale: 1 },
    ],
    locales: null,
    exclude: [],
    network: { allow: [], ignore: [] },
    settle: { intervalMs: 200, timeoutMs: 20000, identical: 3 },
    outDir: 'sigma/captures/extra',
  })
  assert.deepEqual(readJson(path.join(hub, 'grimoire.config.json')), {
    repos: [...HUB_REPOS, { name: 'extra', path: 'repositories/extra' }],
    sigma: { ...HUB_BLOCK, apps: [...HUB_BLOCK.apps, extraEntry] },
  })
})

test('--yes takes every default: what discovery could not know is a TODO the file names, and a missing hook is shown with its lines', () => {
  const hub = copyOf('solo')
  const result = report(run(['--hub', hub, '--json', '--no-devices', '--yes']))
  assert.deepEqual(result.questions, [
    { id: 'apps', kind: 'multi', prompt: 'Which apps does the board cover?', options: ['solo'], default: ['solo'], app: null, when: null },
    ...PUBLISH_QUESTIONS,
    { id: 'devices.solo.ios', kind: 'text', prompt: 'The iOS simulator solo is captured on.', options: [], default: null, app: 'solo', when: null },
    { id: 'devices.solo.android', kind: 'text', prompt: 'The Android virtual device (AVD) solo is captured on.', options: [], default: null, app: 'solo', when: null },
    { id: 'app.solo.bundleId', kind: 'text', prompt: "solo's iOS bundle identifier (its app config names none).", options: [], default: null, app: 'solo', when: null },
    { id: 'app.solo.scheme', kind: 'text', prompt: "solo's deep-link scheme (its app config names none).", options: [], default: null, app: 'solo', when: null },
    assetsQuestion('solo'),
  ])
  assert.deepEqual(result.files, [
    { file: 'sigma/solo/build.json', outcome: 'written', differences: [] },
    { file: 'sigma/solo/capture.json', outcome: 'written', differences: [] },
  ])
  assert.deepEqual(result.hooks, [{ app: 'solo', preview: '.storybook/preview.tsx', present: false, file: null, missing: SOLO_HOOK_MISSING, expo: { honoured: false, reason: "the app has no @expo/cli: Sigma captures a React Native app through Expo's Metro" } }])
  assert.equal(result.hookLines, HOOK_LINES)
  assert.deepEqual(readJson(path.join(hub, 'sigma/solo/build.json')), {
    $comment: "solo's layout for grimoire's sigma build, drafted by sigma setup from what sigma discover found. Paths are relative to the app root, except the asset files, relative to this file.",
    $todo: ['importAlias: tsconfig names no path alias; @/ is a guess', 'tokens.assetsDir: no assets folder was found; it names one the app does not have'],
    skipAtRoot: [],
    components: { dir: 'src/components', levels: ['atoms'] },
    routes: { dir: 'src/app' },
    stories: { dir: '.storybook', screensTitle: 'Screens' },
    importAlias: '@/',
    tokens: { textStyles: null, appConfig: null, rootLayout: null, tailwindConfig: null, constantsDir: null, assetsDir: 'assets', rem: 16 },
    assets: null,
    site: { title: 'Solo · Sigma', sampleText: 'Solo', storiesDir: 'src', assetFolders: [] },
  })
  assert.deepEqual(readJson(path.join(hub, 'sigma/solo/capture.json')), {
    $comment: "solo's capture config for grimoire's sigma capture, drafted by sigma setup from what sigma discover found. Relative paths resolve from the hub.",
    $todo: [
      'devices.ios: no simulator was chosen; name one (sigma discover lists them)',
      'devices.android: no Android virtual device was chosen; name one (sigma discover lists them)',
      'app.bundleId: the app config names no iOS bundle identifier',
      'app.scheme: the app config names no deep-link scheme',
      'metro.env: no env var switching Storybook on was found in the code; name the one metro.config reads',
      "controlUrl: metro.config names no Storybook websockets port; 7007 is Storybook's default",
      "routes.project: a route that needs a session, or anything else set before it opens, needs the hub's project module (its prepare(values)) and a scenario whose prepare names it; none is drafted",
    ],
    devices: { ios: 'TODO', android: 'TODO' },
    app: { bundleId: 'TODO', scheme: 'TODO' },
    metro: { env: {} },
    controlUrl: 'http://localhost:7007',
    settle: { intervalMs: 150, timeoutMs: 10000, identical: 3 },
    treeTimeoutMs: 10000,
    restartEvery: 100,
    quarantineFile: null,
    outDir: 'sigma/captures/solo',
    channel: { assetHosts: [], screenTitles: ['Screens/'], edgeToEdgeTitles: [] },
    assets: null,
    routes: {
      $comment: "The app's own routes, captured without Storybook (sigma capture --source routes): each scenario opens the routes it names by deep link, its data replayed. Drafted: the routes no story renders.",
      metro: { env: {} },
      project: null,
      scenarios: [{ name: 'default', pages: [{ route: '/', params: {} }, { route: '/settings', params: {} }], prepare: null }],
    },
  })
  assert.deepEqual(readJson(path.join(hub, 'grimoire.config.json')), {
    sigma: {
      apps: [{ name: 'solo', repo: '.', kind: 'react-native', build: 'sigma/solo/build.json', capture: 'sigma/solo/capture.json', exclude: [] }],
      out: 'sigma/captures',
      design: 'sigma/design',
      publish: { target: 'local' },
    },
  })
  // The hub's own sigma folder is not the app's: a re-run drafts the same files.
  assert.deepEqual(
    report(run(['--hub', hub, '--json', '--no-devices', '--yes'])).files.map((file) => file.outcome),
    ['same', 'same'],
  )
})

test('the questions in text, the hook to add, and the later items', () => {
  const hub = copyOf('solo')
  const result = run(['--hub', hub, '--no-devices'])
  assert.equal(result.status, 0)
  assert.equal(
    result.stdout,
    [
      "sigma setup: nothing written. Answer these with --answers '<json>' (an object keyed by id), or take every default with --yes.",
      '',
      'apps (multi): Which apps does the board cover?',
      '  options: solo; default: solo',
      'publish (choice): Where is the board published: local (no account), vercel or s3? Creating the hosting project is an account action, done later with your go-ahead.',
      '  options: local, vercel, s3; default: local',
      'publish.project (text, when publish is vercel): The Vercel project the board is published to.',
      '  no default',
      'publish.bucket (text, when publish is s3): The S3 bucket the board is published to.',
      '  no default',
      "publish.region (text, when publish is s3): The S3 bucket's region.",
      '  no default',
      'devices.solo.ios (text, for solo): The iOS simulator solo is captured on.',
      '  no default',
      'devices.solo.android (text, for solo): The Android virtual device (AVD) solo is captured on.',
      '  no default',
      "app.solo.bundleId (text, for solo): solo's iOS bundle identifier (its app config names none).",
      '  no default',
      "app.solo.scheme (text, for solo): solo's deep-link scheme (its app config names none).",
      '  no default',
      "assets.solo (text, for solo): solo's asset CDN, as `<bucket> <region> <host>` (sigma assets lists the bucket, a capture waits for the host's images), or empty for none.",
      '  default: (empty)',
      '',
      "solo: the app has no @expo/cli: Sigma captures a React Native app through Expo's Metro.",
      '',
      "solo: Sigma's hook is not complete (tools/sigma/app/CONTRACT.md, setup never edits an app). Missing:",
      ...SOLO_HOOK_MISSING.map((line) => `  - ${line}`),
      'The hook, in .storybook/preview or in a module it imports:',
      '',
      HOOK_LINES,
      '',
    ].join('\n'),
  )
})

test("a hook in a module the preview imports is reported there", () => {
  const hub = copyOf('solo')
  writeFileSync(path.join(hub, 'src', 'sigma.ts'), 'let runtime = null;\ntry { runtime = require("@grimoire/sigma-runtime"); } catch {}\nexport const SIGMA = runtime;\n')
  writeFileSync(path.join(hub, '.storybook', 'preview.tsx'), 'import { SIGMA } from "../src/sigma";\nconst preview = { decorators: [...(SIGMA ? [SIGMA.decorator] : [])] };\nexport default preview;\n')
  const result = report(run(['--hub', hub, '--json', '--no-devices']))
  assert.deepEqual([result.hooks, result.hookLines], [[{ app: 'solo', preview: '.storybook/preview.tsx', present: true, file: 'src/sigma.ts', missing: [], expo: { honoured: false, reason: "the app has no @expo/cli: Sigma captures a React Native app through Expo's Metro" } }], null])
  const text = run(['--hub', hub, '--no-devices'])
  assert.match(text.stdout, /\nsolo: Sigma's hook is in src\/sigma\.ts, which \.storybook\/preview\.tsx imports\.\n$/)
})

test('a creative candidate is asked once, whichever way it was decided: a re-run asks only about a new one, and records it in the block', () => {
  const hub = copyOf('hub')
  report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify(HUB_ANSWERS)]))
  mkdirSync(path.join(hub, 'repositories/site/src/components/globe'), { recursive: true })
  writeFileSync(path.join(hub, 'repositories/site/src/components/globe/globe.tsx'), "import { Canvas } from '@react-three/fiber'\nexport const Globe = () => <Canvas />\n")
  const again = report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify({ apps: ['mobile', 'site'], 'creative.site.src/components/globe': 'include' })]))
  assert.deepEqual(again.questions.map((question) => question.id), ['apps', 'creative.site.src/components/globe'])
  assert.deepEqual(again.changes.openCandidates, [{ app: 'site', folder: 'src/components/globe' }])
  const site = readJson(path.join(hub, 'grimoire.config.json')).sigma.apps[1]
  assert.deepEqual([site.exclude, site.creative], [['src/components/story'], { 'src/components/card-3d': 'include', 'src/components/globe': 'include', 'src/components/story': 'exclude' }])
  assert.deepEqual(again.config.changed, ['sigma.apps'])
  // The third run has nothing left to ask.
  assert.deepEqual(report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify({ apps: ['mobile', 'site'] })])).questions.map((question) => question.id), ['apps'])
})

test('a block written before kept candidates were recorded (excludes only) asks only about the undecided ones, then records every decision', () => {
  const hub = copyOf('hub')
  const legacy = { ...HUB_BLOCK, apps: [HUB_BLOCK.apps[0], { ...HUB_BLOCK.apps[1], creative: undefined }] }
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ repos: HUB_REPOS, sigma: legacy }, null, 2))
  const result = report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify({ apps: ['mobile', 'site'], 'creative.site.src/components/card-3d': 'include' })]))
  assert.deepEqual(result.questions.map((question) => question.id), ['apps', 'creative.site.src/components/card-3d'])
  assert.deepEqual(readJson(path.join(hub, 'grimoire.config.json')).sigma.apps[1].creative, { 'src/components/card-3d': 'include', 'src/components/story': 'exclude' })
})

test('a creative map that is not folder to include or exclude is refused, naming it', () => {
  const hub = copyOf('hub')
  writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ repos: HUB_REPOS, sigma: { ...HUB_BLOCK, apps: [HUB_BLOCK.apps[0], { ...HUB_BLOCK.apps[1], creative: { 'src/components/story': 'maybe' } }] } }))
  const result = run(['--hub', hub, '--no-devices'])
  assert.deepEqual([result.status, result.stderr], [1, 'sigma setup: the sigma block of grimoire.config.json is not valid:\n  apps[1].creative.src/components/story must be include or exclude\n'])
})

test('missing, unknown and invalid answers are refused, naming each, and nothing is written', () => {
  const hub = copyOf('hub')
  const before = filesUnder(hub)
  const missing = run(['--hub', hub, '--no-devices', '--answers', JSON.stringify({ apps: ['mobile'], publish: 's3', 'publish.bucket': 'boards' })])
  assert.deepEqual([missing.status, missing.stdout, missing.stderr], [
    2,
    '',
    'sigma setup: the answers are not complete:\n  publish.region has no answer\n  devices.mobile.ios has no answer\n  devices.mobile.android has no answer\n  assets.mobile has no answer\n',
  ])
  const wrong = run(['--hub', hub, '--no-devices', '--yes', '--answers', JSON.stringify({ apps: ['mobile', 'web'], publish: 'ftp', colour: 'blue', 'assets.mobile': 'one two' })])
  assert.deepEqual([wrong.status, wrong.stderr], [
    2,
    'sigma setup: the answers are not complete:\n  colour is not a question\n  apps: web is not one of mobile, site\n  publish: ftp is not one of local, vercel, s3\n  assets.mobile must be `<bucket> <region> <host>` or empty\n',
  ])
  const notJson = run(['--hub', hub, '--answers', '{apps'])
  assert.deepEqual([notJson.status, notJson.stderr], [2, 'sigma setup: --answers is neither JSON nor a readable file\n'])
  assert.deepEqual(filesUnder(hub), before)
})

test('--app sets up one app: its questions only, the others left out of the block', () => {
  const hub = copyOf('hub')
  const result = report(run(['--hub', hub, '--json', '--no-devices', '--app', 'site', '--answers', JSON.stringify({ publish: 'local', 'creative.site.src/components/card-3d': 'exclude', 'creative.site.src/components/story': 'exclude', 'data.site.api-graphql.consent': 'no' })]))
  assert.deepEqual(result.questions.map((question) => question.id), [
    'publish',
    'publish.project',
    'publish.bucket',
    'publish.region',
    'creative.site.src/components/card-3d',
    'creative.site.src/components/story',
    'data.site.api-graphql.consent',
    'data.site.api-graphql.from',
    'data.site.api-graphql.store',
    'data.site.api-graphql.include',
  ])
  assert.deepEqual(result.files, [
    { file: 'sigma/site/build.json', outcome: 'written', differences: [] },
    { file: 'sigma/site/capture.json', outcome: 'written', differences: [] },
  ])
  assert.deepEqual(readJson(path.join(hub, 'sigma/site/capture.json')).exclude, ['src/components/card-3d', 'src/components/story'])
  assert.deepEqual(readJson(path.join(hub, 'grimoire.config.json')).sigma, {
    apps: [
      {
        name: 'site',
        repo: 'site',
        kind: 'web-next',
        build: 'sigma/site/build.json',
        capture: 'sigma/site/capture.json',
        exclude: ['src/components/card-3d', 'src/components/story'],
        creative: { 'src/components/card-3d': 'exclude', 'src/components/story': 'exclude' },
        data: { 'api-graphql': DECLINED },
      },
    ],
    out: 'sigma/captures',
    design: 'sigma/design',
    publish: { target: 'local' },
  })
  const unknown = run(['--hub', hub, '--app', 'nope', '--yes'])
  assert.deepEqual([unknown.status, unknown.stderr], [2, 'sigma setup: no app nope in the hub (its apps: mobile, site)\n'])
  assert.equal(existsSync(path.join(hub, 'sigma', 'mobile')), false)
})

test("a yes to a data source records the owner's consent, backend, store and choice in the block; a production backend is refused; a re-run does not ask again", () => {
  const hub = copyOf('hub')
  const answers = { ...HUB_ANSWERS, 'data.site.api-graphql.consent': 'yes', 'data.site.api-graphql.from': 'https://api.example.com/graphql', 'data.site.api-graphql.store': '../recordings/site', 'data.site.api-graphql.include': 'yes' }
  const production = run(['--hub', hub, '--no-devices', '--answers', JSON.stringify(answers)])
  assert.deepEqual([production.status, production.stderr], [
    2,
    "sigma setup: the answers are not complete:\n  data.site.api-graphql.from: api.example.com is not a local or dev backend: Sigma records only from localhost, *.localhost, *.test, or a host labelled dev, staging, test, qa, sandbox or preview, never production. A dev backend under another name can be listed in the source's devHosts.\n",
  ])
  assert.equal(existsSync(path.join(hub, 'sigma')), false)

  const result = report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify({ ...answers, 'data.site.api-graphql.from': 'http://localhost:4000/graphql' })]))
  const site = result.block.apps.find((app) => app.name === 'site')
  assert.deepEqual(site.data, {
    'api-graphql': { kind: 'graphql', seam: 'API_GRAPHQL_URL', consent: true, from: 'http://localhost:4000/graphql', store: '../recordings/site', include: true, devHosts: [], redact: [] },
  })
  assert.deepEqual(readJson(path.join(hub, 'grimoire.config.json')).sigma.apps[1].data, site.data)
  // What record and capture read back.
  assert.deepEqual(sigma.readAppData(hub, 'site'), site.data)
  assert.deepEqual(sigma.appDataForCapture(hub, path.join(hub, 'sigma/site/capture.json')), { app: 'site', data: site.data })

  // An empty backend is named at record time.
  const later = copyOf('hub')
  report(run(['--hub', later, '--json', '--no-devices', '--answers', JSON.stringify({ ...answers, 'data.site.api-graphql.from': '' })]))
  assert.equal(sigma.readAppData(later, 'site')['api-graphql'].from, null)

  // Asked once: a re-run has nothing to ask about it, and lists it no more.
  const again = report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify({ apps: ['mobile', 'site'] })]))
  assert.deepEqual(again.questions.map((question) => question.id), ['apps'])
  assert.deepEqual(again.later, HUB_LATER)
  assert.equal(again.config.written, false)
})

test('--yes never says yes for the owner: every data source is recorded as declined', () => {
  const hub = copyOf('hub')
  const result = report(run(['--hub', hub, '--json', '--no-devices', '--yes']))
  assert.deepEqual(result.block.apps.find((app) => app.name === 'site').data, { 'api-graphql': DECLINED })
})

test('in text, the sources not asked about are listed for later, with what each lacks', () => {
  const hub = copyOf('hub')
  const result = run(['--hub', hub, '--no-devices'])
  assert.equal(result.status, 0)
  const later = result.stdout.slice(result.stdout.indexOf('Later, not asked now'))
  assert.equal(
    later.split('\n\n')[0],
    [
      'Later, not asked now (a React Native app\'s data comes with its screens from routes; a source with no seam stays out until the app exposes one, spec D7):',
      '  mobile: data: graphql via @tanstack/react-query, seam EXPO_PUBLIC_GRAPHQL_API',
      '  mobile: data: grpc via modules/stream-grpc, no seam',
      `  site: data: ${HUB_LATER[2].what}`,
    ].join('\n'),
  )
})

test('a design folder git ignores stops setup before it asks or writes anything, naming the rule; one git keeps is recorded in the block', () => {
  const hub = copyOf('hub')
  const git = (...args) => spawnSync('git', args, { cwd: hub, encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  writeFileSync(path.join(hub, '.gitignore'), 'node_modules\nsigma/\n')
  for (const args of [['--no-devices'], ['--json', '--no-devices', '--answers', JSON.stringify(HUB_ANSWERS)]]) {
    const result = run(['--hub', hub, ...args])
    assert.deepEqual([result.status, result.stdout, result.stderr], [
      1,
      '',
      'sigma setup: git ignores the design folder sigma/design/ (.gitignore:2:sigma/): sigma init writes each app\'s design files there, for git to keep. Remove the rule, or name a tracked folder as the sigma block\'s "design".\n',
    ])
  }
  assert.equal(existsSync(path.join(hub, 'sigma')), false)
  assert.equal(JSON.parse(readFileSync(path.join(hub, 'grimoire.config.json'), 'utf8')).sigma, undefined)
  // The captures stay ignored; the design folder is kept.
  writeFileSync(path.join(hub, '.gitignore'), 'node_modules\nsigma/captures/\n')
  const result = report(run(['--hub', hub, '--json', '--no-devices', '--answers', JSON.stringify(HUB_ANSWERS)]))
  assert.deepEqual(result.block, HUB_BLOCK)
})
