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
  /** The device is prepared: a signal from now on restores it first. */
  prepared(restore: () => Promise<void>): void
  /** The run restores the device itself from now on. */
  released(): void
  /** Restore what is pending, stop what runs, exit 130. A second call waits for the first. */
  interrupt(): Promise<void>
}

export const createInterrupt = (deps: {
  stop: () => Promise<void> | void
  exit: (code: number) => void
  warn: (line: string) => void
  restoreTimeoutMs: number
}): Interrupt => {
  let pending: (() => Promise<void>) | null = null
  let running: Promise<void> | null = null

  const restoreBounded = async (restore: () => Promise<void>): Promise<void> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), deps.restoreTimeoutMs)
    })
    try {
      const outcome = await Promise.race([restore().then(() => 'done' as const), late])
      if (outcome === 'late') deps.warn(`restoring the device on interrupt took over ${deps.restoreTimeoutMs} ms: left as it is`)
    } catch (error) {
      deps.warn(`restoring the device on interrupt failed: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    prepared(restore) {
      pending = restore
    },
    released() {
      pending = null
    },
    interrupt() {
      running ??= (async () => {
        const restore = pending
        pending = null
        if (restore !== null) await restoreBounded(restore)
        await deps.stop()
        deps.exit(130)
      })()
      return running
    },
  }
}
