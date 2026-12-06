// grimoire · tests for what reel does on a shared machine: Chrome looked up in REEL_CHROME, the
// system paths, then Sigma's Chromium (never downloaded); a render that waits while a lock file
// named in REEL_WAIT_LOCKS is held, and gives up after REEL_WAIT_TIMEOUT minutes.
//   Run:  node tools/reel/tests/machine.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { REEL, reel, renderEnv, runCli, temp } from './support.mjs'

test('Chrome is looked up in REEL_CHROME, then the system paths, then Sigma\'s Chromium, and never downloaded', () => {
  const browsers = temp('sigma-browsers')
  const sigma = (revision, executable) => {
    const file = path.join(browsers, `chromium-${revision}`, executable)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, '')
    return file
  }
  sigma(1100, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium')
  const newest = sigma(1200, 'chrome-linux64/chrome')
  const present = new Set(['/sys/chrome', '/own/chrome'])
  const exists = (p) => present.has(p) || (p.startsWith(browsers) && existsSync(p))
  const env = { GRIMOIRE_SIGMA_BROWSERS: browsers }
  assert.deepEqual(reel.findChrome({ ...env, REEL_CHROME: '/own/chrome' }, { systemPaths: ['/sys/chrome'], exists }), { path: '/own/chrome', source: 'REEL_CHROME' })
  assert.throws(() => reel.findChrome({ ...env, REEL_CHROME: '/gone/chrome' }, { systemPaths: ['/sys/chrome'], exists }), /REEL_CHROME names \/gone\/chrome, which does not exist/)
  assert.deepEqual(reel.findChrome(env, { systemPaths: ['/none', '/sys/chrome'], exists }), { path: '/sys/chrome', source: 'system' })
  assert.deepEqual(reel.findChrome(env, { systemPaths: ['/none'], exists }), { path: newest, source: 'sigma' })
  assert.throws(() => reel.findChrome({ GRIMOIRE_SIGMA_BROWSERS: temp('empty') }, { systemPaths: ['/none'], exists: () => false }), /no Chrome found: install Google Chrome, or set REEL_CHROME/)
  // Sigma's folder is the one src/sigma/deps.ts uses: under the user cache unless GRIMOIRE_SIGMA_BROWSERS moves it
  assert.equal(reel.sigmaBrowsersDir({ XDG_CACHE_HOME: '/cache' }), '/cache/grimoire/sigma-browsers')
})

test('waiting on the machine: resolves once no lock file named in REEL_WAIT_LOCKS exists', async () => {
  const dir = temp('locks')
  const a = path.join(dir, 'a.lock')
  const b = path.join(dir, 'b.lock')
  assert.deepEqual(reel.lockPaths({ REEL_WAIT_LOCKS: `${a}::${b} ` }), [a, b])
  assert.deepEqual(reel.lockPaths({}), [])
  writeFileSync(b, '')
  const lines = []
  let done = false
  const waiting = reel.waitForLocks([a, b], { pollMs: 20, log: (l) => lines.push(l) }).then(() => (done = true))
  await new Promise((r) => setTimeout(r, 120))
  assert.equal(done, false, 'it waits while b is held')
  assert.deepEqual(lines, [`reel: waiting: ${b} is held by another heavy run (REEL_WAIT_LOCKS); checking every 20 ms`])
  rmSync(b)
  await waiting
  assert.equal(done, true)
})

test('a render waits while a lock file named in REEL_WAIT_LOCKS is held, then goes on', async () => {
  const dir = temp('render-waits')
  const lock = path.join(dir, 'heavy.lock')
  writeFileSync(lock, '')
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Wait', chapters: [{ id: 'a', title: 'A', scenes: [{ kind: 'title', tab: 'T', heading: 'H' }] }] }))
  // past the wait, a missing REEL_CHROME stops it: no Chrome is needed to see it wait
  const env = renderEnv({ REEL_WAIT_LOCKS: lock, REEL_CHROME: path.join(dir, 'no-chrome') })
  const child = spawn(process.execPath, [REEL, 'render', path.join(dir, 'reel.json'), path.join(dir, 'out.mp4')], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', (d) => (stderr += d))
  const closed = new Promise((r) => child.on('close', r))
  for (let i = 0; i < 100 && !stderr.includes('waiting'); i++) await new Promise((r) => setTimeout(r, 50))
  assert.match(stderr, /reel: waiting: .*heavy\.lock is held by another heavy run \(REEL_WAIT_LOCKS\)/)
  await new Promise((r) => setTimeout(r, 300))
  assert.equal(child.exitCode, null, 'it is still waiting')
  rmSync(lock)
  const code = await closed
  assert.equal(code, 1)
  assert.match(stderr, /reel: the render failed: REEL_CHROME names .*no-chrome, which does not exist/)
})

test('the wait ends: after REEL_WAIT_TIMEOUT minutes (60 by default), the render fails naming the lock and how long it waited', async () => {
  assert.equal(reel.waitTimeoutMs({}), 60 * 60000)
  assert.equal(reel.waitTimeoutMs({ REEL_WAIT_TIMEOUT: '2.5' }), 150000)
  assert.throws(() => reel.waitTimeoutMs({ REEL_WAIT_TIMEOUT: 'soon' }), /REEL_WAIT_TIMEOUT is a number of minutes above 0, not "soon"/)

  const dir = temp('stuck')
  const lock = path.join(dir, 'heavy.lock')
  writeFileSync(lock, '')
  writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ title: 'Stuck', chapters: [{ id: 'a', title: 'A', scenes: [{ kind: 'title', tab: 'T', heading: 'H' }] }] }))
  // 0.003 minutes: 0.18 s
  const r = await runCli(['render', path.join(dir, 'reel.json'), path.join(dir, 'out.mp4')], renderEnv({ REEL_WAIT_LOCKS: lock, REEL_WAIT_TIMEOUT: '0.003' }))
  assert.equal(r.code, 1, r.stderr)
  assert.ok(r.stderr.includes(`reel: gave up waiting: ${lock} is still held after 0.`), r.stderr)
  assert.match(r.stderr, / s \(REEL_WAIT_TIMEOUT: 0\.003 min\)/)
  const bad = await runCli(['render', path.join(dir, 'reel.json'), path.join(dir, 'out.mp4')], renderEnv({ REEL_WAIT_TIMEOUT: '0' }))
  assert.equal(bad.code, 2)
  assert.match(bad.stderr, /REEL_WAIT_TIMEOUT is a number of minutes above 0, not "0"/)
})
