// ════════════════════════════════════════════════════════════════════════════
//  sigma · web · the app's own development server, started and stopped by Sigma
// ════════════════════════════════════════════════════════════════════════════
//
//  The config's command runs through the shell at the app root (`{port}` replaced by the port, which
//  is also in `PORT`), in its own process group, so stopping it stops what it started too (a CSS
//  watcher beside `next dev`). It is ready once its ready path answers with anything but a server
//  error. A production NODE_ENV is refused before anything starts: a production build minifies the
//  component names the board is made of.

import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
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

/** One process as the process table shows it: its process group and its state (`Z`: a zombie). */
export type ProcessRow = { pgid: number; state: string }

/**
 * The rows of a process table: `proc` reads the text of the `/proc/<pid>/stat` files (Linux), one
 * per line; `ps` reads what `ps -A -o pgid= -o stat=` prints.
 */
export function processRows(text: string, from: 'proc' | 'ps'): ProcessRow[] {
  const rows: ProcessRow[] = []
  for (const line of text.split('\n')) {
    let fields: string[]
    if (from === 'proc') {
      // The name, in parentheses, can hold spaces and parentheses itself: the fields start after the last `)`.
      const end = line.lastIndexOf(')')
      if (end < 0) continue
      const rest = line.slice(end + 1).trim().split(/\s+/)
      fields = [rest[2] ?? '', rest[0] ?? '']
    } else {
      fields = line.trim().split(/\s+/)
    }
    const pgid = Number(fields[0])
    const state = fields[1] ?? ''
    if (Number.isInteger(pgid) && pgid > 0 && state !== '') rows.push({ pgid, state })
  }
  return rows
}

/** Whether the group has a member that still runs: a zombie (`Z`) or a dead one (`X`) is only waiting to be collected. */
export const hasLivingMember = (rows: ProcessRow[], pgid: number): boolean => rows.some((row) => row.pgid === pgid && !/^[ZX]/.test(row.state))

/** The process table, from /proc on Linux, else from ps; null when neither can be read. */
export async function processTable(): Promise<ProcessRow[] | null> {
  if (process.platform === 'linux') {
    try {
      const pids = (await readdir('/proc')).filter((name) => /^\d+$/.test(name))
      const stats = await Promise.all(pids.map((pid) => readFile(`/proc/${pid}/stat`, 'utf8').catch(() => '')))
      return processRows(stats.join('\n'), 'proc')
    } catch {
      // No /proc: ps below.
    }
  }
  return new Promise((resolve) => {
    execFile('ps', ['-A', '-o', 'pgid=', '-o', 'stat='], { timeout: 2000 }, (error, stdout) => resolve(error ? null : processRows(stdout, 'ps')))
  })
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
  // Waits until the group has no member left, `ms` at most; says whether it emptied. A member that
  // exited but was never collected (a zombie: its parent gone, and the process that inherits it
  // collects nothing, such as a container whose first process is node) keeps the group's id taken,
  // so every 250 ms the process table says whether any member still runs.
  const groupGone = async (ms: number): Promise<boolean> => {
    const until = Date.now() + ms
    for (let look = 1; groupLives(); look++) {
      if (look % 10 === 0 && child.pid !== undefined) {
        const table = await processTable()
        if (table !== null && !hasLivingMember(table, child.pid)) return true
      }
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
      // The shell gone and its group empty: nothing is left to stop, and the group's id may already
      // be another process's, which a signal would reach.
      if (exit !== null && !groupLives()) return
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
      if (exit !== null) {
        // What the shell left running (a server it put in the background) is stopped with it.
        await stop()
        throw new Error(`the dev server (${command}) exited (${exit}) before it answered: ${output.trim().slice(-600)}`)
      }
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
