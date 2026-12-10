// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the simulator's and the emulator's screenshots
// ════════════════════════════════════════════════════════════════════════════

import type { DeviceDriver, RunFn, RunOptions, ScratchFile } from '../../capture/types.ts'

/** How a screenshot command runs: stopped with `signal`, and past `limitMs` (the longest settling takes). */
const bounded = (signal: AbortSignal | undefined, limitMs: number | undefined): RunOptions => ({ ...(signal === undefined ? {} : { signal }), ...(limitMs === undefined ? {} : { timeoutMs: limitMs }) })

export const createIosDevice = (simulator: { udid: string; label: string }, run: RunFn, scratch: () => ScratchFile, limitMs?: number): DeviceDriver => ({
  platform: 'ios',
  label: simulator.label,
  screenshot: async (signal) => {
    const file = scratch()
    try {
      await run('xcrun', ['simctl', 'io', simulator.udid, 'screenshot', '--type=png', file.path], bounded(signal, limitMs))
    } catch (error) {
      file.discard?.()
      throw error
    }
    return file.take()
  },
})

export const createAndroidDevice = (emulator: { serial: string; label: string }, run: RunFn, limitMs?: number): DeviceDriver => ({
  platform: 'android',
  label: emulator.label,
  screenshot: (signal) => run('adb', ['-s', emulator.serial, 'exec-out', 'screencap', '-p'], bounded(signal, limitMs)),
})
