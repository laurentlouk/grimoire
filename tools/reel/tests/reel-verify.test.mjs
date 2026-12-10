// grimoire · tests for `npm run reel:verify` (scripts/reel-verify.mjs): reel's local verification
// behind a stamp. It refuses a dirty tree, runs reel's tests with REEL_VERIFY=1 (nothing may skip),
// then writes tools/reel/.verify-green (the committed tree, a line on what ran) only when they passed
// on the tree it started on. The tests are a fake runner here.
//   Run:  node tools/reel/tests/reel-verify.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { runVerify } from '../../../scripts/reel-verify.mjs'
import { temp } from './support.mjs'

/** A grimoire checkout in a temp dir, with two reel test files. */
function checkout() {
  const root = temp('verify-root')
  mkdirSync(path.join(root, 'tools', 'reel', 'tests'), { recursive: true })
  for (const file of ['b.test.mjs', 'a.test.mjs', 'support.mjs']) writeFileSync(path.join(root, 'tools', 'reel', 'tests', file), '')
  return { root, stamp: path.join(root, 'tools', 'reel', '.verify-green') }
}

/** A fake git and runner: the tree and the worktree's status as `state` says; the tests exit with `code`. */
function fakes(state, code = 0, onRun = () => {}) {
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
      calls.push({ file, args, cwd: options.cwd, verify: options.env.REEL_VERIFY })
      onRun()
      return code
    },
    log: (line) => lines.push(line),
  }
}

test('reel:verify runs reel\'s tests with nothing skipped, then stamps the committed tree', async () => {
  const { root, stamp } = checkout()
  const fake = fakes({ tree: 'tree1', porcelain: '' })
  assert.equal(await runVerify({ root, argv: [], env: {}, ...fake }), 0, fake.lines.join('\n'))
  assert.deepEqual(fake.calls, [{ file: process.execPath, args: [path.join(root, 'scripts', 'run-tests.mjs'), 'tools/reel/tests/a.test.mjs', 'tools/reel/tests/b.test.mjs'], cwd: root, verify: '1' }])
  assert.equal(readFileSync(stamp, 'utf8'), 'tree1\nreel tests: 2 files under tools/reel/tests, Chrome, FFmpeg, Python and Kitten required\n')
})

test('reel:verify refuses a dirty tree, and a failed run leaves no stamp', async () => {
  const { root, stamp } = checkout()
  writeFileSync(stamp, 'an old stamp\n')
  const dirty = fakes({ tree: 'tree1', porcelain: ' M src/reel/cli.ts' })
  assert.equal(await runVerify({ root, argv: [], env: {}, ...dirty }), 2)
  assert.equal(dirty.calls.length, 0)
  assert.equal(existsSync(stamp), false, 'the old stamp goes first')
  assert.match(dirty.lines[0], /the tree has uncommitted changes/)

  const failed = fakes({ tree: 'tree1', porcelain: '' }, 1)
  assert.equal(await runVerify({ root, argv: [], env: {}, ...failed }), 1)
  assert.equal(existsSync(stamp), false)
  assert.match(failed.lines.at(-1), /reel's tests failed \(exit 1\): no stamp/)
})

test('reel:verify leaves no stamp when the tree changed during the run', async () => {
  const { root, stamp } = checkout()
  const state = { tree: 'tree1', porcelain: '' }
  const fake = fakes(state, 0, () => (state.tree = 'tree2'))
  assert.equal(await runVerify({ root, argv: [], env: {}, ...fake }), 1)
  assert.equal(existsSync(stamp), false)
  assert.match(fake.lines.at(-1), /was tree1 when the run started, it is tree2: no stamp/)
})
