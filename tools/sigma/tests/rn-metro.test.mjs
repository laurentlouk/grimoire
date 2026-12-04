// grimoire · tests for the Metro config Sigma generates: the app's own, plus the runtime it resolves.
//   Run:  node tools/sigma/tests/rn-metro.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const RUNTIME_DIR = '/plugins/grimoire/tools/sigma/app'

/** An app folder holding `metro.config.js` with `source` as its text. */
const appWith = (source) => {
  const appRoot = mkdtempSync(path.join(tmpdir(), 'sigma-metro-app-'))
  writeFileSync(path.join(appRoot, 'metro.config.js'), source)
  return appRoot
}

/** The generated config, written apart from the app (as Sigma writes it to its cache) and loaded as Metro loads it. */
const loadGenerated = (appRoot) => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-metro-out-')), 'metro.config.js')
  writeFileSync(file, sigma.metroOverrideSource({ appRoot, runtimeDir: RUNTIME_DIR }))
  return createRequire(file)(file)
}

const UPSTREAM_APP = `
module.exports = {
  projectRoot: '/app',
  watchFolders: ['/app/shared'],
  transformer: { babelTransformerPath: '/app/transformer.js' },
  resolver: {
    sourceExts: ['ts', 'tsx', 'js'],
    nodeModulesPaths: ['/app/vendor'],
    resolveRequest: (context, moduleName, platform) => ({ type: 'sourceFile', filePath: '/upstream/' + moduleName + '/' + platform + '/' + context.origin }),
  },
}
`

test('the generated config is the app config, its runtime folder watched and the app node_modules searched', () => {
  const appRoot = appWith(UPSTREAM_APP)
  const { resolver, ...rest } = loadGenerated(appRoot)
  const { resolveRequest, ...resolverRest } = resolver
  assert.deepEqual(rest, {
    projectRoot: '/app',
    watchFolders: ['/app/shared', RUNTIME_DIR],
    transformer: { babelTransformerPath: '/app/transformer.js' },
  })
  assert.deepEqual(resolverRest, { sourceExts: ['ts', 'tsx', 'js'], nodeModulesPaths: ['/app/vendor', path.join(appRoot, 'node_modules')] })
  assert.equal(typeof resolveRequest, 'function')
})

test('@grimoire/sigma-runtime resolves to the runtime entry, whatever the platform', () => {
  const { resolver } = loadGenerated(appWith(UPSTREAM_APP))
  const context = { origin: '/app/.storybook/preview.tsx', resolveRequest: () => assert.fail('the default resolver is not asked') }
  assert.deepEqual(
    ['ios', 'android'].map((platform) => resolver.resolveRequest(context, '@grimoire/sigma-runtime', platform)),
    [
      { type: 'sourceFile', filePath: `${RUNTIME_DIR}/index.ts` },
      { type: 'sourceFile', filePath: `${RUNTIME_DIR}/index.ts` },
    ],
  )
})

test("any other module is the app's own resolver's", () => {
  const { resolver } = loadGenerated(appWith(UPSTREAM_APP))
  const context = { origin: 'preview', resolveRequest: () => assert.fail('the default resolver is not asked') }
  assert.deepEqual(
    ['react', '@grimoire/sigma-runtime/index', '@grimoire/other'].map((name) => resolver.resolveRequest(context, name, 'ios')),
    [
      { type: 'sourceFile', filePath: '/upstream/react/ios/preview' },
      { type: 'sourceFile', filePath: '/upstream/@grimoire/sigma-runtime/index/ios/preview' },
      { type: 'sourceFile', filePath: '/upstream/@grimoire/other/ios/preview' },
    ],
  )
})

test("without a resolver of the app's, any other module is Metro's default resolver's", () => {
  const appRoot = appWith("module.exports = { projectRoot: '/app' }\n")
  const { resolver, ...rest } = loadGenerated(appRoot)
  const context = { resolveRequest: (_context, name, platform) => ({ type: 'sourceFile', filePath: `/default/${name}.${platform}.js` }) }
  assert.deepEqual(
    {
      rest,
      nodeModulesPaths: resolver.nodeModulesPaths,
      runtime: resolver.resolveRequest(context, '@grimoire/sigma-runtime', 'android'),
      other: resolver.resolveRequest(context, 'react-native', 'android'),
    },
    {
      rest: { projectRoot: '/app', watchFolders: [RUNTIME_DIR] },
      nodeModulesPaths: [path.join(appRoot, 'node_modules')],
      runtime: { type: 'sourceFile', filePath: `${RUNTIME_DIR}/index.ts` },
      other: { type: 'sourceFile', filePath: '/default/react-native.android.js' },
    },
  )
})

test('an app config that is a function stays one: Metro calls it, the result is extended', async () => {
  const appRoot = appWith("module.exports = async (defaults) => ({ projectRoot: defaults.projectRoot, watchFolders: ['/app/shared'] })\n")
  const generated = loadGenerated(appRoot)
  assert.equal(typeof generated, 'function')
  const config = await generated({ projectRoot: '/from-metro' })
  assert.deepEqual(
    { projectRoot: config.projectRoot, watchFolders: config.watchFolders, nodeModulesPaths: config.resolver.nodeModulesPaths, runtime: config.resolver.resolveRequest({}, '@grimoire/sigma-runtime', 'ios') },
    { projectRoot: '/from-metro', watchFolders: ['/app/shared', RUNTIME_DIR], nodeModulesPaths: [path.join(appRoot, 'node_modules')], runtime: { type: 'sourceFile', filePath: `${RUNTIME_DIR}/index.ts` } },
  )
})

test('a runtime folder the app already watches is not added twice', () => {
  const appRoot = appWith(`module.exports = { watchFolders: [${JSON.stringify(RUNTIME_DIR)}] }\n`)
  assert.deepEqual(loadGenerated(appRoot).watchFolders, [RUNTIME_DIR])
})

test('writeMetroOverride writes the generated config and a story run module into its folder, and returns the config path', () => {
  const appRoot = appWith('module.exports = {}\n')
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-metro-cache-'))
  const file = sigma.writeMetroOverride({ appRoot, runtimeDir: RUNTIME_DIR, dir })
  const runFile = path.join(dir, 'sigma-run.js')
  assert.deepEqual(
    { file, text: readFileSync(file, 'utf8'), packageJson: JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')), run: createRequire(runFile)(runFile) },
    { file: path.join(dir, 'metro.config.js'), text: sigma.metroOverrideSource({ appRoot, runtimeDir: RUNTIME_DIR, runFile, watch: [] }), packageJson: { type: 'commonjs' }, run: { mode: 'stories' } },
  )
})

test('@grimoire/sigma-runtime/run resolves to the run module Sigma wrote; its folder and the extra ones are watched', () => {
  const appRoot = appWith(UPSTREAM_APP)
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-metro-out-')), 'metro.config.js')
  writeFileSync(file, sigma.metroOverrideSource({ appRoot, runtimeDir: RUNTIME_DIR, runFile: '/cache/metro/sigma-run.js', watch: ['/hub/sigma/app'] }))
  const { resolver, watchFolders } = createRequire(file)(file)
  const context = { origin: '/plugins/grimoire/tools/sigma/app/run.ts', resolveRequest: () => assert.fail('the default resolver is not asked') }
  assert.deepEqual(
    { watchFolders, run: resolver.resolveRequest(context, '@grimoire/sigma-runtime/run', 'android') },
    { watchFolders: ['/app/shared', RUNTIME_DIR, '/cache/metro', '/hub/sigma/app'], run: { type: 'sourceFile', filePath: '/cache/metro/sigma-run.js' } },
  )
})

test("a route run module names the channel and the fixture server, and loads the hub's project module", () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-metro-hub-'))
  const project = path.join(hub, 'routes.project.js')
  writeFileSync(project, 'module.exports = { prepare: (values) => values }\n')
  const runFile = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-metro-run-')), 'sigma-run.js')
  writeFileSync(runFile, sigma.runModuleSource({ mode: 'routes', channel: 'http://127.0.0.1:47000', passThrough: ['http://127.0.0.1:47001'], project }))
  const run = createRequire(runFile)(runFile)
  assert.deepEqual({ ...run, project: Object.keys(run.project) }, { mode: 'routes', channel: 'http://127.0.0.1:47000', passThrough: ['http://127.0.0.1:47001'], project: ['prepare'], projectError: null })
})

test('a project module that throws as it loads, or none at all, is carried as such: the runtime names it when a state is prepared', () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-metro-hub-'))
  const project = path.join(hub, 'broken.js')
  writeFileSync(project, "throw new Error('cannot find @/context/identifier')\n")
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-metro-run-'))
  const broken = path.join(dir, 'broken-run.js')
  writeFileSync(broken, sigma.runModuleSource({ mode: 'routes', channel: 'http://127.0.0.1:47000', passThrough: [], project }))
  const none = path.join(dir, 'none-run.js')
  writeFileSync(none, sigma.runModuleSource({ mode: 'routes', channel: 'http://127.0.0.1:47000', passThrough: [], project: null }))
  assert.deepEqual(
    [createRequire(broken)(broken), createRequire(none)(none)],
    [
      { mode: 'routes', channel: 'http://127.0.0.1:47000', passThrough: [], project: null, projectError: 'cannot find @/context/identifier' },
      { mode: 'routes', channel: 'http://127.0.0.1:47000', passThrough: [], project: null, projectError: null },
    ],
  )
})

test("writeMetroOverride for a route run writes its run module and watches the project module's folder", () => {
  const appRoot = appWith('module.exports = {}\n')
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-metro-cache-'))
  const file = sigma.writeMetroOverride({ appRoot, runtimeDir: RUNTIME_DIR, dir, run: { mode: 'routes', channel: 'http://127.0.0.1:1', passThrough: [], project: '/hub/sigma/app/routes.project.js' } })
  const runFile = path.join(dir, 'sigma-run.js')
  assert.deepEqual(
    { text: readFileSync(file, 'utf8'), run: readFileSync(runFile, 'utf8') },
    {
      text: sigma.metroOverrideSource({ appRoot, runtimeDir: RUNTIME_DIR, runFile, watch: ['/hub/sigma/app'] }),
      run: sigma.runModuleSource({ mode: 'routes', channel: 'http://127.0.0.1:1', passThrough: [], project: '/hub/sigma/app/routes.project.js' }),
    },
  )
})

test('writeMetroOverride refuses an app with no metro.config.js, naming the file', () => {
  const appRoot = mkdtempSync(path.join(tmpdir(), 'sigma-metro-none-'))
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-metro-cache-'))
  assert.throws(() => sigma.writeMetroOverride({ appRoot, runtimeDir: RUNTIME_DIR, dir }), {
    message: `${path.join(appRoot, 'metro.config.js')} does not exist: Sigma starts Metro with the app's own config and extends it (EXPO_OVERRIDE_METRO_CONFIG)`,
  })
})

test('metroEnv points Expo at the generated config, keeps the caller env and adds the app env, with no capture flag', () => {
  assert.deepEqual(sigma.metroEnv({ PATH: '/bin', HOME: '/home/a' }, '/cache/metro.config.js', { EXPO_PUBLIC_STORYBOOK_ENABLED: 'true' }), {
    PATH: '/bin',
    HOME: '/home/a',
    EXPO_PUBLIC_STORYBOOK_ENABLED: 'true',
    EXPO_OVERRIDE_METRO_CONFIG: '/cache/metro.config.js',
    CI: '1',
  })
})

test("the app's Expo is checked for the variable Sigma's Metro config rides on: honoured, gone, or no Expo at all", () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-expo-'))
  try {
    const appWith = (source) => {
      const app = path.join(root, `app-${Math.random().toString(36).slice(2)}`)
      mkdirSync(app, { recursive: true })
      writeFileSync(path.join(app, 'package.json'), '{"name":"app"}')
      if (source !== null) {
        const metroDir = path.join(app, 'node_modules', '@expo', 'cli', 'build', 'src', 'start', 'server', 'metro')
        mkdirSync(metroDir, { recursive: true })
        writeFileSync(path.join(app, 'node_modules', '@expo', 'cli', 'package.json'), '{"name":"@expo/cli","version":"58.1.23"}')
        writeFileSync(path.join(metroDir, 'instantiateMetro.js'), source)
      }
      return app
    }
    assert.deepEqual(
      [
        sigma.metroOverrideHonoured(appWith('const c = loadUserConfig({ overrideConfigPath: env.EXPO_OVERRIDE_METRO_CONFIG })')),
        sigma.metroOverrideHonoured(appWith('const c = loadUserConfig({ projectRoot })')),
        sigma.metroOverrideHonoured(appWith(null)),
      ],
      [
        { honoured: true, reason: null },
        { honoured: false, reason: "@expo/cli 58.1.23 no longer reads EXPO_OVERRIDE_METRO_CONFIG, which Sigma's Metro config rides on (spec D8): the in-app fallback folder is not built yet, so a capture cannot run on this Expo" },
        { honoured: false, reason: 'the app has no @expo/cli: Sigma captures a React Native app through Expo\'s Metro' },
      ],
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
