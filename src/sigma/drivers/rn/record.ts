// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the simulator's and the emulator's screen, recorded
// ════════════════════════════════════════════════════════════════════════════

import type { ScreenRecorder } from '../../capture/clip.ts'
import type { RunFn, ScratchFile } from '../../capture/types.ts'
import { ANIMATION_SCALES } from './prepare-device.ts'
import type { SpawnFn } from './spawn.ts'

type Scratch = (name: string) => ScratchFile

export const createIosRecorder = (simulator: { udid: string }, spawnFn: SpawnFn, scratch: Scratch): ScreenRecorder => ({
  async start() {
    const file = scratch('clip.mov')
    const recording = spawnFn('xcrun', ['simctl', 'io', simulator.udid, 'recordVideo', '--codec=h264', '--force', file.path], /Recording started/i)
    await recording.ready
    return {
      stop: async () => {
        recording.interrupt()
        await recording.exited
        return file
      },
    }
  },
})

const REMOTE_CLIP = '/sdcard/sigma-clip.mp4'

/** screenrecord takes a moment to be recording once it has started. */
const ANDROID_STARTUP_MS = 400

export const createAndroidRecorder = (
  emulator: { serial: string },
  spawnFn: SpawnFn,
  run: RunFn,
  sleep: (ms: number) => Promise<void>,
  scratch: Scratch,
): ScreenRecorder => ({
  async start(seconds) {
    const file = scratch('clip.mp4')
    const adb = ['-s', emulator.serial]
    // A capture run sets the system animation scales to 0 (prepareAndroid), which makes Android
    // end every animator at once: the clip would show nothing moving. They are on while
    // recording, and back to 0 after.
    const scales = async (value: '0' | '1'): Promise<void> => {
      for (const name of ANIMATION_SCALES) await run('adb', [...adb, 'shell', 'settings', 'put', 'global', name, value])
    }
    await scales('1')
    // `screenrecord` finishes its file only when its time limit ends it: killing the adb client
    // would leave a broken one on the device.
    const recording = spawnFn('adb', [...adb, 'shell', 'screenrecord', '--time-limit', String(Math.ceil(seconds)), REMOTE_CLIP])
    try {
      await recording.ready
    } catch (error) {
      await scales('0')
      throw error
    }
    await sleep(ANDROID_STARTUP_MS)
    return {
      stop: async () => {
        try {
          await recording.exited
        } finally {
          await scales('0')
        }
        await run('adb', [...adb, 'pull', REMOTE_CLIP, file.path])
        await run('adb', [...adb, 'shell', 'rm', REMOTE_CLIP])
        return file
      },
    }
  },
})
