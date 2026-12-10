// grimoire · tests for Metro's start: its cache is cleared only when what it depends on changed (spec D14).
//   Run:  node tools/sigma/tests/metro.test.mjs
// The start is a fake: an `npx` on PATH that records its arguments and reports ready. No test starts Metro.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const RUNTIME_DIR = '/plugins/grimoire/tools/sigma/app'

/** The fake `npx`: appends its arguments to $FAKE_METRO_LOG, then reports ready on the port it was given and stays up until killed (or exits 1 under FAKE_METRO_FAIL). */
const FAKE_NPX = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs')
const args = process.argv.slice(2)
appendFileSync(process.env.FAKE_METRO_LOG, JSON.stringify(args) + '\\n')
if (process.env.FAKE_METRO_FAIL === '1') { console.error('fake Metro failed'); process.exit(1) }
const port = args[args.indexOf('--port') + 1]
console.log('Starting project at ' + process.cwd())
console.log('Waiting on http://localhost:' + port)
setInterval(() => {}, 1000)
process.on('SIGTERM', () => process.exit(0))
`

/**
 * A workspace: a git root holding the app (its metro.config.js and lockfile), Sigma's cache folder
 * with the generated config in it, and a bin folder with the fake npx. `start` starts the fake
 * Metro through `startMetro`, stops it, and returns the arguments it was given and what was logged.
 */
const workspace = ({ lockfileAt = 'app' } = {}) => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-metro-start-'))
  mkdirSync(path.join(root, '.git'))
  const appRoot = path.join(root, 'app')
  mkdirSync(appRoot)
  writeFileSync(path.join(appRoot, 'metro.config.js'), 'module.exports = {}\n')
  const lockfile = path.join(lockfileAt === 'app' ? appRoot : root, 'package-lock.json')
  writeFileSync(lockfile, '{"lockfileVersion":3}\n')
  const bin = path.join(root, 'bin')
  mkdirSync(bin)
  writeFileSync(path.join(bin, 'npx'), FAKE_NPX)
  chmodSync(path.join(bin, 'npx'), 0o755)
  const record = path.join(root, 'metro-log.jsonl')
  const dir = path.join(root, 'cache', 'metro')
  const overrideConfig = sigma.writeMetroOverride({ appRoot, runtimeDir: RUNTIME_DIR, dir })
  const baseEnv = { PATH: `${bin}${path.delimiter}${path.dirname(process.execPath)}`, FAKE_METRO_LOG: record }
  let calls = 0
  const start = async ({ appEnv = { EXPO_PUBLIC_STORYBOOK_ENABLED: 'true' }, env = {}, override = overrideConfig } = {}) => {
    const lines = []
    const metro = await sigma.startMetro({ appRoot, port: 47123, overrideConfig: override, baseEnv: { ...baseEnv, ...env }, appEnv, log: (line) => lines.push(line) })
    metro.stop()
    calls += 1
    const args = readFileSync(record, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    assert.equal(args.length, calls, 'the fake Metro was started once per start')
    return { args: args.at(-1), lines }
  }
  const failingStart = () => sigma.startMetro({ appRoot, port: 47123, overrideConfig, baseEnv: { ...baseEnv, FAKE_METRO_FAIL: '1' }, appEnv: { EXPO_PUBLIC_STORYBOOK_ENABLED: 'true' }, log: () => {} }).finally(() => (calls += 1))
  return { root, appRoot, dir, lockfile, overrideConfig, start, failingStart, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

const CLEARED = ['expo', 'start', '--clear', '--dev-client', '--port', '47123']
const KEPT = ['expo', 'start', '--dev-client', '--port', '47123']
const KEPT_LINE = "Metro's cache kept: the override config, the app's lockfile, the app's Metro config, the app's Babel config and the app's Metro environment are unchanged since the last start"
const clearedLine = (why) => `Metro's cache cleared: ${why} (takes a minute)`

test('the first start clears the cache; a second start with nothing changed keeps it', async () => {
  const ws = workspace()
  try {
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine('no earlier start is recorded')] })
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })
  } finally {
    ws.cleanup()
  }
})

test("a changed lockfile, Metro config, override config or Metro environment clears it, once", async () => {
  const ws = workspace()
  try {
    await ws.start()
    writeFileSync(ws.lockfile, '{"lockfileVersion":3,"packages":{}}\n')
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's lockfile changed since the last start")] })
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })

    writeFileSync(path.join(ws.appRoot, 'metro.config.js'), "module.exports = { resolver: { sourceExts: ['ts'] } }\n")
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's Metro config changed since the last start")] })
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })

    sigma.writeMetroOverride({ appRoot: ws.appRoot, runtimeDir: '/plugins/grimoire-next/tools/sigma/app', dir: ws.dir })
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine('the override config changed since the last start')] })
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })

    assert.deepEqual(await ws.start({ appEnv: { EXPO_PUBLIC_STORYBOOK_ENABLED: 'false' } }), { args: CLEARED, lines: [clearedLine("the app's Metro environment changed since the last start")] })
    assert.deepEqual(await ws.start({ appEnv: { EXPO_PUBLIC_STORYBOOK_ENABLED: 'false' } }), { args: KEPT, lines: [KEPT_LINE] })
  } finally {
    ws.cleanup()
  }
})

test('two inputs changed at once are both named', async () => {
  const ws = workspace()
  try {
    await ws.start()
    writeFileSync(ws.lockfile, '{"lockfileVersion":2}\n')
    writeFileSync(path.join(ws.appRoot, 'metro.config.js'), 'module.exports = { projectRoot: __dirname }\n')
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's lockfile and the app's Metro config changed since the last start")] })
  } finally {
    ws.cleanup()
  }
})

test("an EXPO_PUBLIC_ variable of the caller's environment is part of the Metro environment; another variable is not", async () => {
  const ws = workspace()
  try {
    await ws.start({ env: { EXPO_PUBLIC_API_URL: 'http://127.0.0.1:4000', HOME: '/home/a' } })
    assert.deepEqual(await ws.start({ env: { EXPO_PUBLIC_API_URL: 'http://127.0.0.1:4000', HOME: '/home/b' } }), { args: KEPT, lines: [KEPT_LINE] })
    assert.deepEqual(await ws.start({ env: { EXPO_PUBLIC_API_URL: 'http://127.0.0.1:4001', HOME: '/home/b' } }), { args: CLEARED, lines: [clearedLine("the app's Metro environment changed since the last start")] })
  } finally {
    ws.cleanup()
  }
})

test("an app with its lockfile at the repository's root (a workspace) has that lockfile watched", async () => {
  const ws = workspace({ lockfileAt: 'root' })
  try {
    await ws.start()
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })
    writeFileSync(ws.lockfile, '{"lockfileVersion":3,"name":"workspace"}\n')
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's lockfile changed since the last start")] })
  } finally {
    ws.cleanup()
  }
})

test('an app with no lockfile up to its repository root starts with the cache kept once recorded, and a lockfile appearing clears it', async () => {
  const ws = workspace()
  try {
    rmSync(ws.lockfile)
    await ws.start()
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })
    writeFileSync(path.join(ws.appRoot, 'yarn.lock'), '# yarn lockfile v1\n')
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's lockfile changed since the last start")] })
  } finally {
    ws.cleanup()
  }
})

test('a start that fails records nothing: the next start clears again', async () => {
  const ws = workspace()
  try {
    await ws.start()
    writeFileSync(ws.lockfile, '{"lockfileVersion":1}\n')
    await assert.rejects(ws.failingStart(), (error) => error.message.startsWith('Metro exited (1) before it was ready:') && error.message.includes('fake Metro failed'))
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's lockfile changed since the last start")] })
  } finally {
    ws.cleanup()
  }
})

test('SIGMA_METRO_CLEAR=1 clears it whatever changed; a record that cannot be read counts as none', async () => {
  const ws = workspace()
  try {
    await ws.start()
    assert.deepEqual(await ws.start({ env: { SIGMA_METRO_CLEAR: '1' } }), { args: CLEARED, lines: [clearedLine('SIGMA_METRO_CLEAR is set')] })
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })
    writeFileSync(path.join(ws.dir, 'metro-inputs.json'), '{ not json')
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine('no earlier start is recorded')] })
  } finally {
    ws.cleanup()
  }
})

test('the record is kept beside the generated config, in hashes only', async () => {
  const ws = workspace()
  try {
    await ws.start()
    const record = JSON.parse(readFileSync(path.join(ws.dir, 'metro-inputs.json'), 'utf8'))
    assert.deepEqual(Object.keys(record), ['overrideConfig', 'lockfile', 'metroConfig', 'babelConfig', 'metroEnv'])
    for (const value of Object.values(record)) assert.match(value, /^[0-9a-f]{64}$/)
  } finally {
    ws.cleanup()
  }
})

test("a local file metro.config.js requires, and the files that one requires, are part of the app's Metro config; a package is not followed", async () => {
  const ws = workspace()
  try {
    mkdirSync(path.join(ws.root, 'shared'))
    writeFileSync(path.join(ws.root, 'shared', 'base.cjs'), "module.exports = { resolver: { sourceExts: ['js'] } }\n")
    writeFileSync(path.join(ws.appRoot, 'metro.shared.mjs'), "import base from '../shared/base.cjs'\nexport default base\n")
    writeFileSync(
      path.join(ws.appRoot, 'metro.config.js'),
      "const { getDefaultConfig } = require('some-bundler/metro-config')\nconst shared = require('./metro.shared')\nconst extra = require(\"./missing-file\")\nmodule.exports = { ...getDefaultConfig(__dirname), ...shared }\n",
    )
    await ws.start()
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })
    writeFileSync(path.join(ws.root, 'shared', 'base.cjs'), "module.exports = { resolver: { sourceExts: ['ts'] } }\n")
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's Metro config changed since the last start")] })
    writeFileSync(path.join(ws.appRoot, 'metro.shared.mjs'), "import base from '../shared/base.cjs'\nexport default { ...base }\n")
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's Metro config changed since the last start")] })
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })
  } finally {
    ws.cleanup()
  }
})

test('a required file that requires the config back is read once: the walk ends', async () => {
  const ws = workspace()
  try {
    writeFileSync(path.join(ws.appRoot, 'metro.config.js'), "require('./loop.js')\nmodule.exports = {}\n")
    writeFileSync(path.join(ws.appRoot, 'loop.js'), "require('./metro.config.js')\nmodule.exports = 1\n")
    await ws.start()
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })
    writeFileSync(path.join(ws.appRoot, 'loop.js'), "require('./metro.config.js')\nmodule.exports = 2\n")
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's Metro config changed since the last start")] })
  } finally {
    ws.cleanup()
  }
})

test("the app's Babel config, and a local file it requires, clear the cache when changed; one appearing does too", async () => {
  const ws = workspace()
  try {
    await ws.start()
    writeFileSync(path.join(ws.appRoot, 'babel.config.js'), "module.exports = require('./babel.plugins.js')\n")
    writeFileSync(path.join(ws.appRoot, 'babel.plugins.js'), "module.exports = { presets: ['some-preset'] }\n")
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's Babel config changed since the last start")] })
    assert.deepEqual(await ws.start(), { args: KEPT, lines: [KEPT_LINE] })
    writeFileSync(path.join(ws.appRoot, 'babel.plugins.js'), "module.exports = { presets: ['some-preset'], plugins: ['another-plugin'] }\n")
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's Babel config changed since the last start")] })
    writeFileSync(path.join(ws.appRoot, '.babelrc'), '{ "presets": ["some-preset"] }\n')
    assert.deepEqual(await ws.start(), { args: CLEARED, lines: [clearedLine("the app's Babel config changed since the last start")] })
  } finally {
    ws.cleanup()
  }
})

test('a record that cannot be written leaves Metro running and says the next start clears: and it does', async () => {
  const ws = workspace()
  try {
    const record = path.join(ws.dir, 'metro-inputs.json')
    mkdirSync(record)
    let refusal = ''
    try {
      writeFileSync(record, '{}\n')
    } catch (error) {
      refusal = error.message
    }
    assert.notEqual(refusal, '', 'a folder cannot be written as a file')
    assert.deepEqual(await ws.start(), {
      args: CLEARED,
      lines: [clearedLine('no earlier start is recorded'), `Metro's cache record not written (${refusal}): the next start clears it`],
    })
    assert.deepEqual((await ws.start()).args, CLEARED)
  } finally {
    ws.cleanup()
  }
})
