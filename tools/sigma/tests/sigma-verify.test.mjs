// grimoire · tests for `npm run sigma:verify` (scripts/sigma-verify.mjs, spec D8a): Sigma's local
// verification behind a stamp. It refuses a dirty tree, runs Sigma's node tests with Chromium
// required, the runtime's Jest under an app, and a one-story device smoke when asked, then writes
// tools/sigma/.verify-green (the committed tree, a line per step) only when every step passed on
// the tree it started on. The steps are a fake runner here: no test suite, no Jest, no device.
//   Run:  node tools/sigma/tests/sigma-verify.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runVerify } from '../../../scripts/sigma-verify.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/** A grimoire checkout in a temp dir: two Sigma test files and the runtime's runner. */
function checkout() {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-verify-root-'))
  mkdirSync(path.join(root, 'tools', 'sigma', 'tests'), { recursive: true })
  mkdirSync(path.join(root, 'tools', 'sigma', 'app'), { recursive: true })
  for (const file of ['b.test.mjs', 'a.test.mjs', 'support.mjs']) writeFileSync(path.join(root, 'tools', 'sigma', 'tests', file), '')
  const app = mkdtempSync(path.join(tmpdir(), 'sigma-verify-app-'))
  return { root, app, stamp: path.join(root, 'tools', 'sigma', '.verify-green') }
}

/** A fake git and runner: the tree and the worktree's status as `state` says; each step's code from `codes`, in order. */
function fakes(state, codes = [], onRun = () => {}) {
  const calls = []
  const lines = []
  return {
    calls,
    lines,
    git: (args) => {
      if (args.join(' ') === 'rev-parse HEAD^{tree}') return state.tree
      if (args.join(' ') === 'status --porcelain') return state.porcelain
      throw new Error(`unexpected git ${args.join(' ')}`)
    },
    run: async (file, args, options) => {
      calls.push({ file, args, cwd: options.cwd, env: Object.fromEntries(Object.entries(options.env).filter(([name]) => name.startsWith('SIGMA_'))) })
      onRun(file, args, calls.length)
      return codes[calls.length - 1] ?? 0
    },
    log: (line) => lines.push(line),
  }
}

test('a clean tree: the node tests with Chromium required, then the runtime tests under the app, then the stamp', async () => {
  const { root, app, stamp } = checkout()
  const state = { tree: 'tree1', porcelain: '' }
  const fake = fakes(state)
  const code = await runVerify({ root, argv: ['--app', app], env: { PATH: '/bin' }, ...fake })
  assert.equal(code, 0, fake.lines.join('\n'))
  assert.deepEqual(fake.calls, [
    { file: process.execPath, args: [path.join(root, 'scripts', 'run-tests.mjs'), 'tools/sigma/tests/a.test.mjs', 'tools/sigma/tests/b.test.mjs'], cwd: root, env: { SIGMA_VERIFY: '1' } },
    { file: 'bash', args: [path.join(root, 'tools', 'sigma', 'app', 'run-tests.sh')], cwd: root, env: { SIGMA_APP_ROOT: app } },
  ])
  assert.equal(readFileSync(stamp, 'utf8'), `tree1\nnode tests: 2 files under tools/sigma/tests, Chromium required\nruntime tests: under ${app}\n`)
  assert.deepEqual(fake.lines.at(-1), `sigma:verify: green, stamped ${stamp} (tree tree1)`)
})

test('the app may come from SIGMA_APP_ROOT; without either it is refused, as is an app folder that is not there', async () => {
  const { root, app, stamp } = checkout()
  const fromEnv = fakes({ tree: 'tree1', porcelain: '' })
  assert.equal(await runVerify({ root, argv: [], env: { SIGMA_APP_ROOT: app }, ...fromEnv }), 0)
  assert.equal(fromEnv.calls[1].env.SIGMA_APP_ROOT, app)

  const none = fakes({ tree: 'tree1', porcelain: '' })
  assert.equal(await runVerify({ root, argv: [], env: {}, ...none }), 2)
  assert.deepEqual(none.calls, [])
  assert.match(none.lines.join('\n'), /^sigma:verify: name the React Native app whose Jest runs the runtime's tests: --app <path> or SIGMA_APP_ROOT\nusage: npm run sigma:verify -- --app <path>/)

  const missing = fakes({ tree: 'tree1', porcelain: '' })
  assert.equal(await runVerify({ root, argv: ['--app', path.join(app, 'nowhere')], env: {}, ...missing }), 2)
  assert.deepEqual(missing.calls, [])
  assert.match(missing.lines[0], /^sigma:verify: --app .*nowhere is not a folder$/)
  // A refused run leaves no stamp, not even the one from before.
  assert.equal(existsSync(stamp), false)
})

test('a dirty tree is refused before anything runs, and the old stamp goes', async () => {
  const { root, app, stamp } = checkout()
  writeFileSync(stamp, 'old\n')
  const fake = fakes({ tree: 'tree1', porcelain: ' M src/sigma/cli.ts' })
  assert.equal(await runVerify({ root, argv: ['--app', app], env: {}, ...fake }), 2)
  assert.deepEqual(fake.calls, [])
  assert.deepEqual(fake.lines, ['sigma:verify: the tree has uncommitted changes: commit everything first, the stamp certifies the committed tree:\n   M src/sigma/cli.ts'])
  assert.equal(existsSync(stamp), false)
})

test('a failed step stops the run: no later step, no stamp', async () => {
  const { root, app, stamp } = checkout()
  writeFileSync(stamp, 'old\n')
  const fake = fakes({ tree: 'tree1', porcelain: '' }, [1])
  assert.equal(await runVerify({ root, argv: ['--app', app], env: {}, ...fake }), 1)
  assert.equal(fake.calls.length, 1)
  assert.deepEqual(fake.lines.at(-1), "sigma:verify: Sigma's node tests failed (exit 1): no stamp")
  assert.equal(existsSync(stamp), false)

  const jest = fakes({ tree: 'tree1', porcelain: '' }, [0, 1])
  assert.equal(await runVerify({ root, argv: ['--app', app], env: {}, ...jest }), 1)
  assert.deepEqual(jest.lines.at(-1), "sigma:verify: the runtime's tests failed (exit 1): no stamp")
  assert.equal(existsSync(stamp), false)
})

test('a tree that changes during the run, or a run that leaves the worktree dirty, gets no stamp', async () => {
  const { root, app, stamp } = checkout()
  const state = { tree: 'tree1', porcelain: '' }
  const moved = fakes(state, [], (_file, _args, count) => {
    if (count === 2) state.tree = 'tree2'
  })
  assert.equal(await runVerify({ root, argv: ['--app', app], env: {}, ...moved }), 1)
  assert.deepEqual(moved.lines.at(-1), 'sigma:verify: the committed tree was tree1 when the run started, it is tree2: no stamp. Commit, then run it again.')
  assert.equal(existsSync(stamp), false)

  const dirtied = { tree: 'tree1', porcelain: '' }
  const left = fakes(dirtied, [], () => {
    dirtied.porcelain = '?? scratch.txt'
  })
  assert.equal(await runVerify({ root, argv: ['--app', app], env: {}, ...left }), 1)
  assert.deepEqual(left.lines.at(-1), 'sigma:verify: the run left uncommitted changes: no stamp.\n  ?? scratch.txt')
  assert.equal(existsSync(stamp), false)
})

/** A hub whose sigma block lists one React Native app, its capture config pinning both devices. */
function hubWithApp(app) {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-verify-hub-'))
  const json = (file, value) => {
    mkdirSync(path.dirname(path.join(hub, file)), { recursive: true })
    writeFileSync(path.join(hub, file), JSON.stringify(value))
  }
  json('grimoire.config.json', {
    repos: [{ name: 'mobile', path: app }],
    sigma: { apps: [{ name: 'mobile', repo: 'mobile', kind: 'react-native', build: 'sigma/mobile/build.json', capture: 'sigma/mobile/capture.json', exclude: [] }], out: 'sigma/captures', publish: { target: 'local' } },
  })
  json('sigma/mobile/capture.json', { devices: { ios: 'iPhone 18 Pro', android: 'Pixel_9_API_36' } })
  return hub
}

/** A capture that records the story it is asked for into its --out folder, with `status` per platform. */
const smokeCapture = (statuses) => (file, args) => {
  if (args[1] !== 'capture') return
  const out = args[args.indexOf('--out') + 1]
  const platform = args[args.indexOf('--platform') + 1]
  mkdirSync(out, { recursive: true })
  writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ stories: [{ id: 'atoms-pill--time', platform, status: statuses[platform] }] }))
}

test('with --hub, --rn-app and --story: one story captured on each configured device, into a folder of its own', async () => {
  const { root, app, stamp } = checkout()
  const hub = hubWithApp(app)
  const fake = fakes({ tree: 'tree1', porcelain: '' }, [], smokeCapture({ ios: 'captured', android: 'captured' }))
  const code = await runVerify({ root, argv: ['--app', app, '--hub', hub, '--rn-app', 'mobile', '--story', 'atoms-pill--time'], env: {}, ...fake })
  assert.equal(code, 0, fake.lines.join('\n'))
  const captures = fake.calls.slice(2)
  assert.deepEqual(
    captures.map((call) => [call.file, call.args.slice(0, -2)]),
    ['ios', 'android'].map((platform) => [
      process.execPath,
      [path.join(root, 'tools', 'sigma', 'sigma.mjs'), 'capture', '--hub', hub, '--app', app, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json'), '--source', 'stories', '--only', '^(?:atoms-pill--time)$', '--platform', platform],
    ]),
  )
  // Never the app's own capture folder: the smoke's capture is thrown away.
  for (const [call, platform] of captures.map((call, index) => [call, ['ios', 'android'][index]])) {
    assert.equal(call.args.at(-2), '--out')
    assert.equal(path.dirname(call.args.at(-1)), tmpdir())
    assert.match(path.basename(call.args.at(-1)), new RegExp(`^sigma-verify-smoke-${platform}-`))
    // Thrown away once read.
    assert.equal(existsSync(call.args.at(-1)), false)
  }
  assert.equal(
    readFileSync(stamp, 'utf8'),
    `tree1\nnode tests: 2 files under tools/sigma/tests, Chromium required\nruntime tests: under ${app}\ndevice smoke ios: atoms-pill--time captured\ndevice smoke android: atoms-pill--time captured\n`,
  )
})

test('a smoke story that is not captured fails the run; the smoke options come all three or not at all', async () => {
  const { root, app, stamp } = checkout()
  const hub = hubWithApp(app)
  const fake = fakes({ tree: 'tree1', porcelain: '' }, [], smokeCapture({ ios: 'captured', android: 'failed' }))
  assert.equal(await runVerify({ root, argv: ['--app', app, '--hub', hub, '--rn-app', 'mobile', '--story', 'atoms-pill--time'], env: {}, ...fake }), 1)
  assert.deepEqual(fake.lines.at(-1), 'sigma:verify: the device smoke on android: atoms-pill--time is failed, not captured: no stamp')
  assert.equal(existsSync(stamp), false)

  const partial = fakes({ tree: 'tree1', porcelain: '' })
  assert.equal(await runVerify({ root, argv: ['--app', app, '--hub', hub, '--story', 'atoms-pill--time'], env: {}, ...partial }), 2)
  assert.deepEqual(partial.calls, [])
  assert.match(partial.lines[0], /^sigma:verify: the device smoke needs --hub, --rn-app and --story together/)
})

test('SIGMA_VERIFY turns the skip of a test that needs Chromium into a failure', { timeout: 60000 }, () => {
  const browsers = mkdtempSync(path.join(tmpdir(), 'sigma-verify-no-browser-'))
  const file = path.join(HERE, 'web-capture.test.mjs')
  const skipped = spawnSync(process.execPath, [file], { encoding: 'utf8', env: { ...process.env, GRIMOIRE_SIGMA_BROWSERS: browsers, SIGMA_VERIFY: '' } })
  assert.equal(skipped.status, 0, skipped.stderr)
  assert.match(skipped.stdout, /# SKIP needs Playwright's Chromium|﹣ .*needs Playwright's Chromium|ℹ skipped [1-9]/)
  const required = spawnSync(process.execPath, [file], { encoding: 'utf8', env: { ...process.env, GRIMOIRE_SIGMA_BROWSERS: browsers, SIGMA_VERIFY: '1' } })
  assert.notEqual(required.status, 0)
  assert.match(`${required.stdout}${required.stderr}`, /SIGMA_VERIFY is set: Sigma's tests may not skip, and Playwright's Chromium is not installed/)
})
