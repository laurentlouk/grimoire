// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the status bar and the animations pinned for a capture
// ════════════════════════════════════════════════════════════════════════════

import type { RunFn } from '../../capture/types.ts'

/** Undoes what a `prepare*` call changed on the device. */
export type Restore = () => Promise<void>

/** Pins the simulator's status bar so two captures of the same story differ by nothing the clock or battery did. */
export const prepareIos = async (udid: string, run: RunFn): Promise<Restore> => {
  await run('xcrun', ['simctl', 'bootstatus', udid])
  await run('xcrun', [
    'simctl', 'status_bar', udid, 'override',
    '--time', '09:41',
    '--dataNetwork', 'wifi',
    '--wifiMode', 'active',
    '--wifiBars', '3',
    '--cellularMode', 'active',
    '--cellularBars', '4',
    '--batteryState', 'charged',
    '--batteryLevel', '100',
  ])
  return async () => {
    await run('xcrun', ['simctl', 'status_bar', udid, 'clear'])
  }
}

export const ANIMATION_SCALES = ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'] as const

/**
 * Android demo mode (fixed clock, full battery and bars, no notification icons) and the three
 * system animation scales at 0. Restore puts back the scales it found, deleting a setting that
 * was unset.
 */
export const prepareAndroid = async (serial: string, run: RunFn): Promise<Restore> => {
  const shell = (...args: string[]): Promise<Buffer> => run('adb', ['-s', serial, 'shell', ...args])
  const demo = (...args: string[]): Promise<Buffer> => shell('am', 'broadcast', '-a', 'com.android.systemui.demo', '-e', 'command', ...args)

  const previous: Record<string, string> = {}
  for (const name of ANIMATION_SCALES) previous[name] = (await shell('settings', 'get', 'global', name)).toString().trim()
  for (const name of ANIMATION_SCALES) await shell('settings', 'put', 'global', name, '0')
  await shell('settings', 'put', 'global', 'sysui_demo_allowed', '1')
  await demo('enter')
  await demo('clock', '-e', 'hhmm', '0941')
  await demo('battery', '-e', 'level', '100', '-e', 'plugged', 'false')
  await demo('network', '-e', 'wifi', 'show', '-e', 'level', '4', '-e', 'fully', 'true')
  // The emulator's own cellular state (3G or LTE, a filled or an outlined signal) changes from
  // one run to the next and demo mode's `mobile show` does not pin it, so the mobile indicators
  // are hidden.
  await demo('network', '-e', 'mobile', 'hide')
  await demo('notifications', '-e', 'visible', 'false')

  return async () => {
    await demo('exit')
    for (const name of ANIMATION_SCALES) {
      const value = previous[name] as string
      if (value === '' || value === 'null') await shell('settings', 'delete', 'global', name)
      else await shell('settings', 'put', 'global', name, value)
    }
  }
}
