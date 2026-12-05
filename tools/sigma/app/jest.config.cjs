// Sigma's React Native runtime, under the consuming app's Jest.
//
// The runtime needs React Native, its renderer and the app's Babel setup, none of which
// grimoire installs. So its tests run with the app's own `jest-expo` preset and `node_modules`,
// with this folder as the root. grimoire's CI never runs them (spec D8a): `npm run sigma:verify
// -- --app <path>` (scripts/sigma-verify.mjs) does, on the developer's machine, through
// run-tests.sh, and stamps the tree only when they pass.
//
//   Run:  SIGMA_APP_ROOT=/path/to/app tools/sigma/app/run-tests.sh [jest args…]
//
// SIGMA_APP_ROOT is the app's folder: the one holding its package.json, babel.config.js and
// node_modules (with jest-expo, @testing-library/react-native, react-native-safe-area-context).
const path = require('node:path')
const { existsSync } = require('node:fs')

const appRoot = process.env.SIGMA_APP_ROOT
if (!appRoot) throw new Error('SIGMA_APP_ROOT is not set: the folder of the React Native app whose Jest runs these tests')
const appModules = path.join(path.resolve(appRoot), 'node_modules')
if (!existsSync(path.join(appModules, 'jest-expo'))) throw new Error(`SIGMA_APP_ROOT has no node_modules/jest-expo: ${appRoot}`)

// SDK 56's `expo/fetch` getter crashes the preset's setup in a plain Node process: keep React
// Native's fetch for the tests (inlined by babel-preset-expo at transform time).
process.env.EXPO_PUBLIC_USE_RN_FETCH ??= '1'

const preset = require(path.join(appModules, 'jest-expo/jest-preset'))

// The preset points Babel at the working directory. Point it at the app, wherever Jest starts.
const JS = '\\.[jt]sx?$'
const [babelJest, babelOptions] = preset.transform[JS]
const appBabel = {
  ...babelOptions,
  root: path.resolve(appRoot),
  babelrcRoots: path.resolve(appRoot),
  extends: path.join(path.resolve(appRoot), 'babel.config.js'),
}

// The app's `@/` alias is the app's, not the runtime's.
const { '^@/(.*)$': _appAlias, ...moduleNameMapper } = preset.moduleNameMapper

module.exports = {
  ...preset,
  rootDir: __dirname,
  roots: ['<rootDir>'],
  testMatch: ['<rootDir>/__tests__/**/*.test.ts?(x)'],
  modulePaths: [appModules],
  moduleNameMapper,
  setupFilesAfterEnv: ['<rootDir>/__tests__/setup.ts'],
  transform: { ...preset.transform, [JS]: [babelJest, appBabel], '\\.mjs$': [babelJest, appBabel] },
  // React's own microtasks stay real; every other timer may be faked by a test.
  fakeTimers: { doNotFake: ['queueMicrotask'] },
}
