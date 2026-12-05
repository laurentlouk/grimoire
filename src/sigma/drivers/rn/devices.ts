// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the simulator's and the emulator's screenshots
// ════════════════════════════════════════════════════════════════════════════

import type { DeviceDriver, RunFn, ScratchFile } from '../../capture/types.ts'

export const createIosDevice = (simulator: { udid: string; label: string }, run: RunFn, scratch: () => ScratchFile): DeviceDriver => ({
  platform: 'ios',
  label: simulator.label,
  screenshot: async () => {
    const file = scratch()
    await run('xcrun', ['simctl', 'io', simulator.udid, 'screenshot', '--type=png', file.path])
    return file.take()
  },
})

export const createAndroidDevice = (emulator: { serial: string; label: string }, run: RunFn): DeviceDriver => ({
  platform: 'android',
  label: emulator.label,
  screenshot: () => run('adb', ['-s', emulator.serial, 'exec-out', 'screencap', '-p']),
})
