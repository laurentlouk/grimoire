// grimoire · tests for what a Ctrl-C or a kill does to an RN capture: the device is put back before the run exits.
//   Run:  node tools/sigma/tests/rn-interrupt.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const harness = ({ restoreMs = 0, restoreFails = false, timeoutMs = 1000 } = {}) => {
  const log = []
  const interrupt = sigma.createInterrupt({
    stop: async () => { log.push('stop') },
    exit: (code) => { log.push(`exit ${code}`) },
    warn: (line) => { log.push(`warn ${line}`) },
    restoreTimeoutMs: timeoutMs,
  })
  const restore = async () => {
    await new Promise((resolve) => setTimeout(resolve, restoreMs))
    if (restoreFails) throw new Error('adb: device offline')
    log.push('restore')
  }
  return { log, interrupt, restore }
}

test('a signal while a device is prepared restores it, then stops what runs, then exits 130', async () => {
  const { log, interrupt, restore } = harness()
  interrupt.prepared(restore)
  await interrupt.interrupt()
  assert.deepEqual(log, ['restore', 'stop', 'exit 130'])
})

test('a signal before any device is prepared, or after its restore was taken back, only stops and exits', async () => {
  const before = harness()
  await before.interrupt.interrupt()
  assert.deepEqual(before.log, ['stop', 'exit 130'])

  const after = harness()
  after.interrupt.prepared(after.restore)
  after.interrupt.released()
  await after.interrupt.interrupt()
  assert.deepEqual(after.log, ['stop', 'exit 130'])
})

test('a restore that fails or hangs never keeps the run from exiting: it is warned about, bounded by the timeout', async () => {
  const failing = harness({ restoreFails: true })
  failing.interrupt.prepared(failing.restore)
  await failing.interrupt.interrupt()
  assert.deepEqual(failing.log, ['warn restoring the device on interrupt failed: adb: device offline', 'stop', 'exit 130'])

  const hanging = harness({ restoreMs: 5000, timeoutMs: 50 })
  hanging.interrupt.prepared(hanging.restore)
  const started = Date.now()
  await hanging.interrupt.interrupt()
  assert.deepEqual(hanging.log, ['warn restoring the device on interrupt took over 50 ms: left as it is', 'stop', 'exit 130'])
  assert.ok(Date.now() - started < 1000)
})

test('a second signal while the first is restoring does not restore twice', async () => {
  const { log, interrupt, restore } = harness({ restoreMs: 30 })
  interrupt.prepared(restore)
  await Promise.all([interrupt.interrupt(), interrupt.interrupt()])
  assert.deepEqual(log, ['restore', 'stop', 'exit 130'])
})
