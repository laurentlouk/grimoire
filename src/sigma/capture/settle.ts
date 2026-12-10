// ════════════════════════════════════════════════════════════════════════════
//  sigma · a screen that has stopped changing
// ════════════════════════════════════════════════════════════════════════════

import { createHash } from 'node:crypto'

/** Content name of an image (or a clip): the first 16 hex digits of its SHA-256. */
export const imageHash = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex').slice(0, 16)

export class SettleTimeoutError extends Error {
  constructor(screenshots: number, elapsedMs: number, identical: number) {
    super(`did not settle: ${screenshots} screenshots in ${elapsedMs} ms without ${identical} identical in a row`)
    this.name = 'SettleTimeoutError'
  }
}

export type SettleOptions = {
  screenshot: () => Promise<Buffer>
  sleep: (ms: number) => Promise<void>
  now: () => number
  intervalMs: number
  timeoutMs: number
  /** How many screenshots in a row must be byte-identical. */
  identical: number
  /** A wait of `ms` that can be cancelled, which bounds a screenshot call: the real clock unless given (tests pass a fake). */
  timer?: Timer
}

/** A wait of `ms`: `done` resolves once it is over, unless `cancel` was called first. */
export type Timer = (ms: number) => { done: Promise<void>; cancel: () => void }

const realTimer: Timer = (ms) => {
  let id: ReturnType<typeof setTimeout> | undefined
  const done = new Promise<void>((resolve) => {
    id = setTimeout(resolve, ms)
  })
  return { done, cancel: () => clearTimeout(id) }
}

/** The screenshot, or null when `ms` passed first: the call is left to settle in the background. */
async function screenshotWithin(options: SettleOptions, ms: number): Promise<Buffer | null> {
  const call = options.screenshot()
  // A call that fails after the time ran out has no one waiting for it.
  call.catch(() => undefined)
  const wait = (options.timer ?? realTimer)(ms)
  try {
    return await Promise.race([call, wait.done.then(() => null)])
  } finally {
    wait.cancel()
  }
}

/** Screenshots past `identical` the timeout waits for: a screen that changed once more still has its chance to hold. */
const MORE_THAN_IDENTICAL = 2

/** However few screenshots a device takes, settling stops at this many times the timeout. */
const HARD_LIMIT_TIMES = 6

/**
 * Screenshots until `identical` in a row are the same bytes: the screen has stopped changing
 * (animations done, images decoded, layout final). It fails once `timeoutMs` has passed and it has
 * taken `identical` + 2 screenshots: a slow device (an emulator under load) can take seconds per
 * screenshot, too few in `timeoutMs` to see a still screen as still. A fast device takes those long
 * before the timeout, so it fails on the clock as before. Past HARD_LIMIT_TIMES the timeout, it
 * fails however few it took, a screenshot call still running included: the call is raced against
 * the time left, and left to settle in the background. The error names the screenshots taken and
 * the time they took.
 */
export const settle = async (options: SettleOptions): Promise<{ png: Buffer; hash: string; screenshots: number }> => {
  const start = options.now()
  let screenshots = 0
  let streak = 0
  let lastHash = ''
  const limit = HARD_LIMIT_TIMES * options.timeoutMs
  for (;;) {
    const left = limit - (options.now() - start)
    const png = left > 0 ? await screenshotWithin(options, left) : null
    if (png === null) throw new SettleTimeoutError(screenshots, options.now() - start, options.identical)
    const hash = imageHash(png)
    screenshots += 1
    streak = hash === lastHash ? streak + 1 : 1
    lastHash = hash
    if (streak >= options.identical) return { png, hash, screenshots }
    const elapsed = options.now() - start
    const enoughTaken = screenshots >= options.identical + MORE_THAN_IDENTICAL
    if ((elapsed >= options.timeoutMs && enoughTaken) || elapsed >= limit) throw new SettleTimeoutError(screenshots, elapsed, options.identical)
    await options.sleep(options.intervalMs)
  }
}
