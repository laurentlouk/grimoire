// ════════════════════════════════════════════════════════════════════════════
//  sigma · a screen that has stopped changing
// ════════════════════════════════════════════════════════════════════════════

import { createHash } from 'node:crypto'

/** Content name of an image (or a clip): the first 16 hex digits of its SHA-256. */
export const imageHash = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex').slice(0, 16)

export class SettleTimeoutError extends Error {
  constructor(screenshots: number, timeoutMs: number, identical: number) {
    super(`did not settle: ${screenshots} screenshots in ${timeoutMs} ms without ${identical} identical in a row`)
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

/**
 * Screenshots until `identical` in a row are the same bytes: the screen has stopped changing
 * (animations done, images decoded, layout final).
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
    if (options.now() - start >= options.timeoutMs) throw new SettleTimeoutError(screenshots, options.timeoutMs, options.identical)
    await options.sleep(options.intervalMs)
  }
}
