// grimoire · tests for what a render, a walk or a film holds (src/reel/held.ts): a child that leads a
// process group is killed with its whole group. The group can outlive its leader, when the leader left
// a helper running and exited, so the group is still killed once the leader has exited:
//   • killNow on such a leader kills the helper it left;
//   • stopAll (what a SIGINT or a SIGTERM runs) still holds that group, and kills the helper too.
//   Run:  node tools/reel/tests/held.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { reel } from './support.mjs'

/** A shell in its own process group that starts a helper (a sleep, in the same group), prints its pid, and exits. */
async function leaderThatLeaves() {
  const child = spawn('/bin/sh', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] })
  reel.holdChild(child, true)
  let out = ''
  child.stdout.on('data', (d) => (out += String(d)))
  await once(child, 'exit')
  const helper = Number(out.trim())
  assert.ok(helper > 0, `the helper's pid, printed: ${JSON.stringify(out)}`)
  return { child, helper }
}

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Waits (2 s at most) until the helper is gone: a killed orphan lasts until its new parent reaps it. */
async function gone(pid) {
  for (let i = 0; i < 40 && alive(pid); i++) await new Promise((r) => setTimeout(r, 50))
  return !alive(pid)
}

const reap = (pid) => {
  try {
    process.kill(pid, 'SIGKILL')
  } catch {}
}

test('killNow on a leader that has exited still kills the helper its group kept', async () => {
  const { child, helper } = await leaderThatLeaves()
  try {
    assert.ok(alive(helper), 'the helper outlives its leader')
    reel.killNow(child)
    assert.ok(await gone(helper), 'the helper is killed with its group')
  } finally {
    reap(helper)
  }
})

test('stopAll still holds a group whose leader has exited, and kills what it left', async () => {
  const { helper } = await leaderThatLeaves()
  try {
    assert.ok(alive(helper), 'the helper outlives its leader')
    await reel.stopAll()
    assert.ok(await gone(helper), 'the helper is killed when everything held is stopped')
  } finally {
    reap(helper)
  }
})
