// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the pinned simulator (by name or UDID) and emulator (by AVD)
// ════════════════════════════════════════════════════════════════════════════

type SimctlDevice = { name: string; udid: string; state: string }

/**
 * UDID of the booted simulator the capture config pins (from `simctl list devices -j`): by its UDID,
 * which tells apart two simulators of one name, else by its name.
 */
export const findBootedSimulator = (simctlJson: string, nameOrUdid: string): string => {
  const { devices } = JSON.parse(simctlJson) as { devices: Record<string, SimctlDevice[]> }
  const booted = Object.values(devices)
    .flat()
    .filter((device) => device.state === 'Booted')
  const match = booted.find((device) => device.udid === nameOrUdid) ?? booted.find((device) => device.name === nameOrUdid)
  if (!match) throw new Error(`No booted simulator named '${nameOrUdid}', nor with that UDID`)
  return match.udid
}

/**
 * Serial of the online emulator running the AVD called `avd`, from `adb devices` output. Each
 * online emulator is asked its AVD through `avdNameOf` (what `adb -s <serial> emu avd name`
 * prints: the name, then `OK`), so a capture never runs on another emulator under the pinned name.
 */
export const findEmulatorForAvd = async (adbDevicesOutput: string, avd: string, avdNameOf: (serial: string) => Promise<string>): Promise<string> => {
  const online = adbDevicesOutput
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial?.startsWith('emulator-') && state === 'device')
    .map(([serial]) => serial as string)
  const found: string[] = []
  for (const serial of online) {
    const name = (await avdNameOf(serial)).split(/\r?\n/)[0]?.trim() ?? ''
    if (name === avd) return serial
    found.push(`${serial} = ${name}`)
  }
  throw new Error(`No online Android emulator runs AVD '${avd}' (found: ${found.length === 0 ? 'none' : found.join(', ')})`)
}
