// grimoire · tests for `sigma baseline`: the board built from main recorded under the hub's captures
// (its manifest, catalog, journal, trees and images, and which commit it is, and when), refused when
// the repo is not on main or the board is not of main's commit.
//   Run:  node tools/sigma/tests/gate-baseline.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA, sigma } from './support.mjs'
import { appRepo, git, hubOver, readJson, writeCapture } from './gate-support.mjs'

const AT = new Date('2026-12-03T09:30:00.000Z')

async function builtOnMain() {
  const app = appRepo()
  const { hub, dir, out } = hubOver(app)
  writeCapture(dir, app)
  await sigma.runHubBuild({ hub })
  return { app, hub, dir, out }
}

test("main's board is recorded as the baseline: what the Changed view and a recapture need, and which commit it is", { skip: NEEDS_DEPS }, async () => {
  const { app, hub, dir, out } = await builtOnMain()
  const report = sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  const base = path.join(out, 'baseline', 'mobile')
  assert.deepEqual(report, { apps: [{ name: 'mobile', recorded: base }] })
  assert.deepEqual(readJson(path.join(base, 'baseline.json')), { version: 1, app: 'mobile', ref: 'main', commit: git(app, 'rev-parse', 'HEAD'), treeHash: git(app, 'rev-parse', 'HEAD^{tree}'), at: '2026-12-03T09:30:00.000Z' })
  assert.deepEqual(readJson(path.join(base, 'manifest.json')), readJson(path.join(dir, 'manifest.json')))
  assert.deepEqual(readJson(path.join(base, 'catalog.json')), readJson(path.join(dir, 'site', 'data', 'catalog.json')))
  assert.deepEqual(readdirSync(path.join(base, 'results', 'ios')).sort(), ['atoms-pill--time.json', 'molecules-toggletabs--first-active.json'])
  assert.deepEqual(readdirSync(path.join(base, 'trees', 'ios')).sort(), ['atoms-pill--time.json', 'molecules-toggletabs--first-active.json'])
  assert.deepEqual(readdirSync(path.join(base, 'images')).sort(), ['atoms-pill--time@main.png', 'molecules-toggletabs--first-active@main.png'])
  // Recorded again, it replaces the last one whole.
  writeFileSync(path.join(base, 'images', 'stale.png'), '')
  sigma.runBaseline({ hub, app: 'mobile', ref: 'main', now: () => AT })
  assert.equal(existsSync(path.join(base, 'images', 'stale.png')), false)
})

test('a repo not on main, or a board not captured from its commit, is refused with why, and nothing is recorded', { skip: NEEDS_DEPS }, async () => {
  const { app, hub, out } = await builtOnMain()
  git(app, 'checkout', '-qb', 'feature')
  const branch = sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  assert.deepEqual(branch, { apps: [{ name: 'mobile', skipped: `its repo is on feature, not main: check out main, capture and build its board, then record the baseline` }] })
  git(app, 'checkout', '-q', 'main')
  writeFileSync(path.join(app, 'new.ts'), 'export const x = 1\n')
  git(app, 'add', '.')
  git(app, 'commit', '-qm', 'later')
  const stale = sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT })
  assert.deepEqual(stale, { apps: [{ name: 'mobile', skipped: `its board was captured from ${git(app, 'rev-parse', 'HEAD~1').slice(0, 7)}, not main's ${git(app, 'rev-parse', 'HEAD').slice(0, 7)}: capture and build it again on main first` }] })
  assert.equal(existsSync(path.join(out, 'baseline')), false)
})

test('an app with no board yet is skipped, saying so', () => {
  const app = appRepo()
  const { hub } = hubOver(app)
  assert.deepEqual(sigma.runBaseline({ hub, app: null, ref: 'main', now: () => AT }), { apps: [{ name: 'mobile', skipped: `its board is not built: run sigma build --hub ${hub} on main first` }] })
})

test('`sigma baseline --hub` prints where each baseline went; a bad call prints the usage', { skip: NEEDS_DEPS }, async () => {
  const { hub, out } = await builtOnMain()
  const result = spawnSync(process.execPath, [SIGMA, 'baseline', '--hub', hub], { encoding: 'utf8' })
  assert.equal(result.stderr, '')
  assert.equal(result.status, 0)
  assert.equal(result.stdout, `mobile: baseline recorded in ${path.join(out, 'baseline', 'mobile')}\n`)
  const bad = spawnSync(process.execPath, [SIGMA, 'baseline'], { encoding: 'utf8' })
  assert.deepEqual([bad.status, bad.stderr], [2, 'usage: sigma baseline --hub <dir> [--app <name>] [--ref <branch>]\n'])
})
