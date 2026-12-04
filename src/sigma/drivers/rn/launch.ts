// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the dev client (re)started on Sigma's Metro
// ════════════════════════════════════════════════════════════════════════════

export type LaunchTarget = { platform: 'ios'; udid: string } | { platform: 'android'; serial: string }

/** The app as the device knows it: its bundle id (iOS) or application id (Android), and the scheme its dev client opens. */
export type LaunchedApp = { bundleId: string; scheme: string }

/**
 * Commands that (re)start the dev client on the Metro server. The launch parameters finish the
 * dev menu's onboarding for this launch and keep its floating tools button and auto-open out of
 * the screenshot. The first command stops the app.
 */
export const launchCommands = (target: LaunchTarget, metroPort: number, app: LaunchedApp): string[][] => {
  const params = '__expo_disable_onboarding=1&__expo_disable_fab=1&__expo_disable_auto_launch=1'
  const deepLink = (host: string): string => `${app.scheme}://expo-development-client/?url=${encodeURIComponent(`http://${host}:${metroPort}`)}&${params}`

  if (target.platform === 'ios') {
    return [
      ['xcrun', 'simctl', 'terminate', target.udid, app.bundleId],
      ['xcrun', 'simctl', 'openurl', target.udid, deepLink('localhost')],
    ]
  }
  const adb = ['adb', '-s', target.serial, 'shell']
  return [
    [...adb, 'am', 'force-stop', app.bundleId],
    // The device shell would read `&` as a command separator: the address is quoted.
    [...adb, 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${deepLink('10.0.2.2')}'`, app.bundleId],
  ]
}

/**
 * The command that opens a route of the running app by deep link: `<scheme>://<path>` (expo-router
 * reads what follows the scheme as the path). The device shell would read `&` as a separator: the
 * address is quoted on Android.
 */
export const deepLinkCommand = (target: LaunchTarget, app: LaunchedApp, path: string): string[] => {
  const url = `${app.scheme}://${path.replace(/^\//, '')}`
  if (target.platform === 'ios') return ['xcrun', 'simctl', 'openurl', target.udid, url]
  return ['adb', '-s', target.serial, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'${url}'`, app.bundleId]
}

/**
 * Commands that let the app reach the host's `ports` at 127.0.0.1, as the host does: `adb reverse`
 * on the emulator (its own 127.0.0.1 is not the host's); the simulator shares the host's network.
 */
export const reverseCommands = (target: LaunchTarget, ports: readonly number[]): string[][] =>
  target.platform === 'ios' ? [] : ports.map((port) => ['adb', '-s', target.serial, 'reverse', `tcp:${port}`, `tcp:${port}`])
