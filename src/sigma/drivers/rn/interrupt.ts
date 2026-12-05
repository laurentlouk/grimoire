// ════════════════════════════════════════════════════════════════════════════
//  What a Ctrl-C or a kill does to an RN capture
// ════════════════════════════════════════════════════════════════════════════
//
//  A capture prepares its device: animations off, a demo status bar at 09:41, notifications hidden.
//  `process.exit` skips every pending `finally`, so a signal that only stopped Metro and exited left
//  the developer's simulator or emulator in that state. The run tells the interrupt which restore is
//  pending; a signal runs it first, bounded, then stops what runs, then exits 130.

/** How long a signal waits for the device's restore before exiting anyway. */
export const RESTORE_ON_INTERRUPT_MS = 15_000

export type Interrupt = {
  /** The device is being prepared: a signal from now on waits for the preparation, then restores what it set. */
  preparing(restore: Promise<() => Promise<void>>): void
  /** The device is prepared: a signal from now on restores it first. */
  prepared(restore: () => Promise<void>): void
  /**
   * The run's own restore. It runs the pending restore once; a signal that comes while it runs waits for
   * it rather than exiting under it, and a signal after it only stops and exits.
   */
  restore(): Promise<void>
  /** Restore what is pending (or wait for the restore in flight), stop what runs, exit 130. A second call waits for the first. */
  interrupt(): Promise<void>
}

export const createInterrupt = (deps: {
  stop: () => Promise<void> | void
  exit: (code: number) => void
  warn: (line: string) => void
  restoreTimeoutMs: number
}): Interrupt => {
  let pending: (() => Promise<void>) | null = null
  let restoring: Promise<void> | null = null
  let running: Promise<void> | null = null

  const startRestore = (): Promise<void> | null => {
    if (restoring !== null) return restoring
    const restore = pending
    if (restore === null) return null
    pending = null
    restoring = restore()
    return restoring
  }

  const bounded = async (job: Promise<void>): Promise<void> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), deps.restoreTimeoutMs)
    })
    try {
      const outcome = await Promise.race([job.then(() => 'done' as const), late])
      if (outcome === 'late') deps.warn(`restoring the device on interrupt took over ${deps.restoreTimeoutMs} ms: left as it is`)
    } catch (error) {
      deps.warn(`restoring the device on interrupt failed: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    preparing(restore) {
      restoring = null
      // A failed preparation rejects here too: handled now, reported by whoever awaits it.
      restore.catch(() => undefined)
      pending = async () => {
        const undo = await restore
        await undo()
      }
    },
    prepared(restore) {
      restoring = null
      pending = restore
    },
    restore() {
      return startRestore() ?? Promise.resolve()
    },
    interrupt() {
      running ??= (async () => {
        const job = startRestore()
        if (job !== null) await bounded(job)
        await deps.stop()
        deps.exit(130)
      })()
      return running
    },
  }
}
