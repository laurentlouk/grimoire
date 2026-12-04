// grimoire · tests for starting a command without waiting for it
//   Run:  node tools/sigma/tests/rn-spawn.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { spawnProcess } = sigma

/** A child that prints `message` once up, then waits to be interrupted. */
const waiting = (message) => [
  '-e',
  `process.stderr.write(${JSON.stringify(message)});process.on("SIGINT",()=>process.exit(0));setInterval(()=>{},1000)`,
]

describe('spawnProcess', () => {
  it('is ready once the command prints its ready line, and ends when interrupted', async () => {
    const child = spawnProcess(
      process.execPath,
      waiting('Recording started\n'),
      /Recording started/,
    )

    assert.equal(await child.ready, undefined)
    child.interrupt()
    assert.equal(await child.exited, undefined)
  })

  it('is ready at once without a pattern, and rejects `exited` when the command fails', async () => {
    const child = spawnProcess(process.execPath, [
      '-e',
      'process.stderr.write("no such device");process.exit(3)',
    ])

    assert.equal(await child.ready, undefined)
    await assert.rejects(child.exited, { message: `${process.execPath} exited with code 3: no such device` })
  })

  it('rejects `ready` when the command ends before it says it is ready', async () => {
    const child = spawnProcess(
      process.execPath,
      ['-e', 'process.stderr.write("boot failed");process.exit(1)'],
      /Recording started/,
    )

    await assert.rejects(child.ready, { message: `${process.execPath} exited with code 1: boot failed` })
  })
})
