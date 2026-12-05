// grimoire · tests for the gate's machine-global lock: one `sigma gate` per machine, a wait behind a
// live holder, a dead holder's lock broken, and BLOCKED naming the holder when the wait runs out.
//   Run:  node tools/sigma/tests/gate-lock.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const lockDir = () => path.join(mkdtempSync(path.join(tmpdir(), 'sigma-lock-')), 'gate.lock')
const SINCE = '2026-12-04T10:00:00.000Z'
const holderFile = (dir, owner) => {
  mkdirSync(dir)
  writeFileSync(path.join(dir, 'owner'), `${JSON.stringify(owner)}\n`)
}

test('a free lock is taken: its owner file names the pid, the hub and since when; release removes it', async () => {
  const dir = lockDir()
  const lock = await sigma.takeGateLock({ dir, waitSeconds: 0, owner: { pid: 4242, hub: '/hub', since: SINCE }, isAlive: () => true, sleep: async () => {}, clock: () => 0 })
  assert.equal(lock.taken, true)
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'owner'), 'utf8')), { pid: 4242, hub: '/hub', since: SINCE })
  lock.release()
  assert.equal(existsSync(dir), false)
})

test('a live holder blocks once the wait runs out, and is named; the wait polls until then', async () => {
  const dir = lockDir()
  holderFile(dir, { pid: 77, hub: '/other-hub', since: SINCE })
  const sleeps = []
  let now = 0
  const lock = await sigma.takeGateLock({
    dir,
    waitSeconds: 40,
    pollMs: 15000,
    owner: { pid: 4242, hub: '/hub', since: SINCE },
    isAlive: (pid) => pid === 77,
    sleep: async (ms) => {
      sleeps.push(ms)
      now += ms
    },
    clock: () => now,
  })
  assert.deepEqual(lock, { taken: false, holder: { pid: 77, hub: '/other-hub', since: SINCE } })
  assert.deepEqual(sleeps, [15000, 15000, 10000])
  assert.equal(sigma.lockHolderText(lock.holder), `pid 77, gating /other-hub since ${SINCE}`)
  // The holder's lock is left as it was.
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'owner'), 'utf8')).pid, 77)
})

test('a holder that finishes during the wait hands the lock over', async () => {
  const dir = lockDir()
  holderFile(dir, { pid: 77, hub: '/other-hub', since: SINCE })
  let now = 0
  const lock = await sigma.takeGateLock({
    dir,
    waitSeconds: 600,
    pollMs: 15000,
    owner: { pid: 4242, hub: '/hub', since: SINCE },
    isAlive: () => true,
    sleep: async (ms) => {
      now += ms
      rmSync(dir, { recursive: true, force: true })
    },
    clock: () => now,
  })
  assert.equal(lock.taken, true)
  assert.equal(now, 15000)
  lock.release()
})

test("a dead holder's lock is broken, saying so, and taken", async () => {
  const dir = lockDir()
  holderFile(dir, { pid: 77, hub: '/other-hub', since: SINCE })
  const logs = []
  const lock = await sigma.takeGateLock({ dir, waitSeconds: 0, owner: { pid: 4242, hub: '/hub', since: SINCE }, isAlive: () => false, sleep: async () => {}, clock: () => 0, log: (line) => logs.push(line) })
  assert.equal(lock.taken, true)
  assert.deepEqual(logs, [`breaking the gate lock ${dir}: its holder, pid 77, is gone`])
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'owner'), 'utf8')).pid, 4242)
})

test('a lock with no owner yet is pending while fresh, and broken once older than its grace', async () => {
  const fresh = lockDir()
  mkdirSync(fresh)
  const blocked = await sigma.takeGateLock({ dir: fresh, waitSeconds: 0, owner: { pid: 1, hub: '/hub', since: SINCE }, isAlive: () => true, sleep: async () => {}, clock: () => Date.now() })
  assert.deepEqual(blocked, { taken: false, holder: 'pending' })
  assert.equal(sigma.lockHolderText('pending'), 'a gate starting up (its lock has no owner yet)')
  const old = lockDir()
  mkdirSync(old)
  const past = new Date(Date.now() - 120_000)
  utimesSync(old, past, past)
  const taken = await sigma.takeGateLock({ dir: old, waitSeconds: 0, owner: { pid: 1, hub: '/hub', since: SINCE }, isAlive: () => true, sleep: async () => {}, clock: () => Date.now(), log: () => {} })
  assert.equal(taken.taken, true)
  taken.release()
})

test('the default lock is one per machine, under /tmp, and SIGMA_GATE_LOCK_DIR moves it', () => {
  assert.equal(sigma.gateLockDir({}), '/tmp/grimoire-sigma-gate.lock')
  assert.equal(sigma.gateLockDir({ SIGMA_GATE_LOCK_DIR: '/var/run/x.lock' }), '/var/run/x.lock')
})
