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
 * fails however few it took. The error names the screenshots taken and the time they took.
 */
export const settle = async (options: SettleOptions): Promise<{ png: Buffer; hash: string; screenshots: number }> => {
  const start = options.now()
  let screenshots = 0
  let streak = 0
  let lastHash = ''
  for (;;) {
    const png = await options.screenshot()
    const hash = imageHash(png)
    screenshots += 1
    streak = hash === lastHash ? streak + 1 : 1
    lastHash = hash
    if (streak >= options.identical) return { png, hash, screenshots }
    const elapsed = options.now() - start
    const enoughTaken = screenshots >= options.identical + MORE_THAN_IDENTICAL
    if ((elapsed >= options.timeoutMs && enoughTaken) || elapsed >= HARD_LIMIT_TIMES * options.timeoutMs) throw new SettleTimeoutError(screenshots, elapsed, options.identical)
    await options.sleep(options.intervalMs)
  }
}
