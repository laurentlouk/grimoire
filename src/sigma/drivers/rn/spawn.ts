// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · a command started, not waited for (a screen recording)
// ════════════════════════════════════════════════════════════════════════════

import { spawn } from 'node:child_process'

/** A command still running: `ready` once it records, `exited` once it is done. */
export type Process = {
  ready: Promise<void>
  exited: Promise<void>
  /** SIGINT: the way `simctl io recordVideo` is told to finish the file. */
  interrupt(): void
}

/**
 * Starts a command and does not wait for it. `readyPattern`, when given, is what the command
 * prints (stdout or stderr) once it is up; without one it is ready as soon as it has started.
 */
export type SpawnFn = (cmd: string, args: string[], readyPattern?: RegExp) => Process

/**
 * Starts a command and does not wait for it. A command that fails to start, or exits non-zero
 * without having been interrupted, rejects `ready` (while it was not ready yet) and `exited`.
 */
export const spawnProcess: SpawnFn = (cmd, args, readyPattern): Process => {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  let interrupted = false
  let output = ''

  const exited = new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) => {
      if (code === 0 || interrupted) resolve()
      else reject(new Error(`${cmd} exited with ${signal ?? `code ${code}`}: ${output.trim().slice(-300)}`))
    })
  })
  // `exited` is awaited later; a failure before that must not be unhandled.
  exited.catch(() => undefined)

  const ready = new Promise<void>((resolve, reject) => {
    if (readyPattern === undefined) {
      child.once('spawn', resolve)
    } else {
      const onData = (chunk: Buffer): void => {
        output += chunk.toString()
        if (readyPattern.test(output)) resolve()
      }
      child.stdout.on('data', onData)
      child.stderr.on('data', onData)
    }
    exited.then(() => reject(new Error(`${cmd} ended before it said it was ready: ${output.trim()}`)), reject)
  })
  ready.catch(() => undefined)
  if (readyPattern === undefined) {
    child.stdout.resume()
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString()
    })
  }

  return {
    ready,
    exited,
    interrupt: () => {
      interrupted = true
      child.kill('SIGINT')
    },
  }
}
