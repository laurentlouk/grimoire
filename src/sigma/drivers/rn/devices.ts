// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the simulator's and the emulator's screenshots
// ════════════════════════════════════════════════════════════════════════════

import type { DeviceDriver, RunFn, RunOptions, ScratchFile } from '../../capture/types.ts'

/** How a screenshot command runs: stopped with `signal`, and past `limitMs` (the longest settling takes). */
const bounded = (signal: AbortSignal | undefined, limitMs: number | undefined): RunOptions => ({ ...(signal === undefined ? {} : { signal }), ...(limitMs === undefined ? {} : { timeoutMs: limitMs }) })

/** How many times a screenshot command is tried: a device under load can fail one (`adb exec-out` killed at its limit), and the next works. */
const SCREENSHOT_TRIES = 3

/**
 * `once`, tried again when it fails, up to SCREENSHOT_TRIES in a row; the last failure is thrown.
 * Once `signal` aborts (settle gave up on the call), it is not tried again.
 */
async function tried<T>(signal: AbortSignal | undefined, once: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await once()
    } catch (error) {
      if (attempt >= SCREENSHOT_TRIES || signal?.aborted === true) throw error
    }
  }
}

/** The simulator's screenshots; `display`: the one of its screens to take, for a simulator with two (view.ts). */
export const createIosDevice = (simulator: { udid: string; label: string; display?: number }, run: RunFn, scratch: () => ScratchFile, limitMs?: number): DeviceDriver => ({
  platform: 'ios',
  label: simulator.label,
  screenshot: (signal) =>
    tried(signal, async () => {
      const file = scratch()
      try {
        await run('xcrun', ['simctl', 'io', simulator.udid, 'screenshot', '--type=png', ...(simulator.display === undefined ? [] : [`--display=${simulator.display}`]), file.path], bounded(signal, limitMs))
      } catch (error) {
        file.discard?.()
        throw error
      }
      return file.take()
    }),
})

export const createAndroidDevice = (emulator: { serial: string; label: string }, run: RunFn, limitMs?: number): DeviceDriver => ({
  platform: 'android',
  label: emulator.label,
  screenshot: (signal) => tried(signal, () => run('adb', ['-s', emulator.serial, 'exec-out', 'screencap', '-p'], bounded(signal, limitMs))),
})
