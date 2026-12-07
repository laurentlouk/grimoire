// ════════════════════════════════════════════════════════════════════════════
//  sigma · web · the app's own development server, started and stopped by Sigma
// ════════════════════════════════════════════════════════════════════════════
//
//  The config's command runs through the shell at the app root (`{port}` replaced by the port, which
//  is also in `PORT`), in its own process group, so stopping it stops what it started too (a CSS
//  watcher beside `next dev`). It is ready once its ready path answers with anything but a server
//  error. A production NODE_ENV is refused before anything starts: a production build minifies the
//  component names the board is made of.

import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import type { SigmaWebCaptureConfig } from '../../config.ts'
import { freePort } from '../rn/metro.ts'

export type DevServer = {
  /** `http://localhost:<port>`. */
  origin: string
  /** Stops the server and every process it started; resolves once it has exited. */
  stop(): Promise<void>
}

const isTaken = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(true))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(false)))
  })

const waitMs = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const STOP_GRACE_MS = 5000

/** Signals the server's whole process group. */
const signalGroup = (child: ChildProcess, signal: NodeJS.Signals): void => {
  try {
    if (child.pid !== undefined) process.kill(-child.pid, signal)
  } catch {
    // Already gone.
  }
}

/**
 * Starts the app's dev server as the config says and resolves once it answers. `signal` stops it
 * while it starts (Ctrl-C before it is ready): the server and what it started are stopped, and the
 * start rejects.
 */
export async function startDevServer({ appRoot, server, log, signal }: { appRoot: string; server: SigmaWebCaptureConfig['server']; log: (line: string) => void; signal?: AbortSignal }): Promise<DevServer> {
  if (process.env.NODE_ENV === 'production' || server.env['NODE_ENV'] === 'production') {
    throw new Error('NODE_ENV is production: a production build minifies component names, so Sigma captures the development server only')
  }
  if (server.port !== null && (await isTaken(server.port))) throw new Error(`port ${server.port} is already in use: stop what listens there, or set server.port to null for a free one`)
  const port = server.port ?? (await freePort())
  const command = server.command.replaceAll('{port}', String(port))
  if (signal?.aborted) throw new Error(`the dev server (${command}) was stopped before it started`)
  const origin = `http://localhost:${port}`
  log(`Starting the dev server on ${port}: ${command}`)
  const child = spawn('/bin/sh', ['-c', command], { cwd: appRoot, env: { ...process.env, ...server.env, PORT: String(port) }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  const keep = (chunk: Buffer): void => {
    output = (output + chunk.toString()).slice(-4000)
  }
  child.stdout?.on('data', keep)
  child.stderr?.on('data', keep)
  let exit: string | null = null
  const exited = new Promise<void>((resolve) => {
    child.once('exit', (code, signal) => {
      exit = signal === null ? `code ${code}` : signal
      resolve()
    })
  })
  // Whether the server's process group still has a member: the shell, or what it started.
  const groupLives = (): boolean => {
    if (child.pid === undefined) return false
    try {
      process.kill(-child.pid, 0)
      return true
    } catch {
      return false
    }
  }
  // Waits until the group has no member left, `ms` at most; says whether it emptied.
  const groupGone = async (ms: number): Promise<boolean> => {
    const until = Date.now() + ms
    while (groupLives()) {
      if (Date.now() >= until) return false
      await waitMs(25)
    }
    return true
  }
  // Done once the whole group is gone, not when the shell exits: a shell that cannot exec the
  // command (`npm run dev`) dies at the SIGTERM at once while the server it started still listens,
  // and a shell that already exited can have left it running. Every caller shares the one stop.
  let stopping: Promise<void> | null = null
  const stop = (): Promise<void> => {
    stopping ??= (async () => {
      if (child.pid === undefined) return
      signalGroup(child, 'SIGTERM')
      if (!(await groupGone(STOP_GRACE_MS))) {
        signalGroup(child, 'SIGKILL')
        await groupGone(STOP_GRACE_MS)
      }
      if (exit === null) await Promise.race([exited, waitMs(STOP_GRACE_MS)])
    })()
    return stopping
  }

  // Stopped at once, not at the next poll: a Ctrl-C must not leave the server running.
  const onAbort = (): void => {
    void stop()
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    await untilAnswering()
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
  return { origin, stop }

  async function untilAnswering(): Promise<void> {
    const started = Date.now()
    for (;;) {
      if (signal?.aborted) {
        await stop()
        throw new Error(`the dev server (${command}) was stopped while it started`)
      }
      if (exit !== null) throw new Error(`the dev server (${command}) exited (${exit}) before it answered: ${output.trim().slice(-600)}`)
      try {
        const answer = await fetch(`${origin}${server.readyPath}`, { redirect: 'manual', signal: AbortSignal.timeout(30000) })
        if (answer.status < 500) break
      } catch {
        // Not listening yet, or still compiling.
      }
      if (Date.now() - started > server.readyTimeoutMs) {
        await stop()
        throw new Error(`the dev server (${command}) did not answer ${origin}${server.readyPath} within ${server.readyTimeoutMs} ms: ${output.trim().slice(-600)}`)
      }
      await waitMs(250)
    }
  }
}
