// grimoire · tests for Chromium, the web driver's browser: where it lives, and the download only after a yes.
//   Run:  node tools/sigma/tests/web-browser.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { NEEDS_DEPS, SIGMA } from './support.mjs'

const browsersDirWith = (env) =>
  spawnSync(process.execPath, ['--input-type=module', '-e', `import { sigmaBrowsersDir } from ${JSON.stringify(SIGMA)}; process.stdout.write(sigmaBrowsersDir())`], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  }).stdout

test('sigmaBrowsersDir is GRIMOIRE_SIGMA_BROWSERS when set, else a folder of the user cache that no lockfile change moves', () => {
  assert.equal(browsersDirWith({ GRIMOIRE_SIGMA_BROWSERS: '/tmp/sigma-browsers' }), '/tmp/sigma-browsers')
  assert.equal(browsersDirWith({ GRIMOIRE_SIGMA_BROWSERS: '', XDG_CACHE_HOME: '/tmp/xdg' }), '/tmp/xdg/grimoire/sigma-browsers')
})

test('sigma install-browser without --yes downloads nothing: it says what it would download, and where', { skip: NEEDS_DEPS }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-browsers-'))
  const result = spawnSync(process.execPath, [SIGMA, 'install-browser'], { encoding: 'utf8', env: { ...process.env, GRIMOIRE_SIGMA_BROWSERS: dir } })
  assert.deepEqual(
    { status: result.status, stdout: result.stdout, files: readdirSync(dir) },
    {
      status: 1,
      stdout: `Chromium is not installed. Capturing a web app needs it: Playwright's Chromium, about 250 MB to download (600 MB on disk), into ${dir}.\nRun again with --yes to download it.\n`,
      files: [],
    },
  )
})

test('sigma install-browser refuses an unknown flag', () => {
  const result = spawnSync(process.execPath, [SIGMA, 'install-browser', '--now'], { encoding: 'utf8' })
  assert.deepEqual({ status: result.status, stderr: result.stderr }, { status: 2, stderr: 'usage: sigma install-browser [--yes]\n' })
})
