// reel · what a render or a walk holds while it runs: its child processes (Chrome, FFmpeg, the voice
// environment's Python) and the folders and files it writes. A SIGINT or a SIGTERM stops it cleanly:
// every child killed (with its process group when it leads one, as Chrome does), every folder and
// file removed, then the exit, 130 or 143.
import type { ChildProcess } from 'node:child_process'
import { rmSync } from 'node:fs'

const heldChildren = new Map<ChildProcess, boolean>()
const heldPaths = new Set<string>()
let stoppedBy: string | null = null

const ended = (child: ChildProcess): boolean => child.exitCode !== null || child.signalCode !== null

/** Kills a child at once: with its whole process group when it leads one (Chrome and its helpers). */
export function killNow(child: ChildProcess): void {
  if (ended(child)) return
  try {
    if (heldChildren.get(child) && child.pid) process.kill(-child.pid, 'SIGKILL')
    else child.kill('SIGKILL')
  } catch {
    child.kill('SIGKILL')
  }
}

/** Holds a child until it exits. `group`: it was spawned detached, and leads a process group. */
export function holdChild(child: ChildProcess, group = false): void {
  heldChildren.set(child, group)
  child.once('exit', () => heldChildren.delete(child))
}

/** Holds a folder or a file until `dropPath`: a signal removes it. */
export const holdPath = (path: string): void => void heldPaths.add(path)
export const dropPath = (path: string): void => void heldPaths.delete(path)

/** The signal that is stopping the run, if one is. */
export const stopping = (): string | null => stoppedBy

/** Kills every child held, waits (3 s at most) for them to exit, then removes every path held. */
export async function stopAll(): Promise<void> {
  const children = [...heldChildren.keys()]
  const exits = children.map((c) => (ended(c) ? Promise.resolve() : new Promise<void>((r) => c.once('exit', () => r()))))
  for (const c of children) killNow(c)
  await Promise.race([Promise.all(exits), new Promise((r) => setTimeout(r, 3000))])
  for (const p of heldPaths) rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  heldPaths.clear()
}

/** On SIGINT or SIGTERM: says so, stops everything held, and exits 130 or 143. A second signal kills at once. */
export function stopOnSignals(log: (line: string) => void): void {
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) {
    process.once(signal, () => {
      stoppedBy = signal
      log(`reel: stopped by ${signal}: its children are killed and its work removed`)
      void stopAll().finally(() => process.exit(code))
    })
  }
}
