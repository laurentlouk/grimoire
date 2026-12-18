// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · a capture run: Metro, each device, every story, the manifest
// ════════════════════════════════════════════════════════════════════════════
//
//  Starts Metro itself (the app's config plus Sigma's runtime, its own free port, its cache
//  cleared only when what it depends on changed), relaunches the dev client on it, sends the app
//  the project's values, pins the status bar and the animations, captures each story until N
//  screenshots in a row match, and writes `<out>/manifest.json`. The iPhone simulator must be
//  booted and the Android emulator running. `resume` keeps the stories already taken from this code,
//  and leaves the device of a platform with none left alone (capture/loop.ts `resumePlan`); `again`
//  captures again and marks any story whose image changed as unstable.

import { RESTORE_ON_INTERRUPT_MS, createInterrupt } from './interrupt.ts'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { createClipRecording, type ScreenRecorder } from '../../capture/clip.ts'
import { readGitInfo } from '../../capture/git.ts'
import { captureAll, isRenderTimeout, journalHeld, resumePlan } from '../../capture/loop.ts'
import { buildManifest, clipReport, repeatedImageRuns } from '../../capture/manifest.ts'
import { loadQuarantine } from '../../capture/quarantine.ts'
import { settleLimitMs } from '../../capture/settle.ts'
import { createFsStore } from '../../capture/store.ts'
import { transcodeClip } from '../../capture/transcode.ts'
import type { ControlClient, DeviceDriver, RunFn, ScratchFile } from '../../capture/types.ts'
import { pinnedPlatforms, type SigmaCaptureConfig } from '../../config.ts'
import { BOTH_NATIVE, type NativePlatform, type Platform, type RunTiming } from '../../types.ts'
import { createHttpControl } from './control.ts'
import { createAndroidDevice, createIosDevice } from './devices.ts'
import { findBootedSimulator, findEmulatorForAvd } from './discover.ts'
import { launchCommands, type LaunchTarget } from './launch.ts'
import { freePort, metroOverrideHonoured, startMetro, writeMetroOverride } from './metro.ts'
import { prepareAndroid, prepareIos, type Restore } from './prepare-device.ts'
import type { AppConfig } from './protocol.ts'
import { createAndroidRecorder, createIosRecorder } from './record.ts'
import { ROUTE_STATE_PREFIX } from './route-states.ts'
import { spawnProcess } from './spawn.ts'
import { type AppChannel, createWsTreeSource, type WebSocketCtor } from './tree-source.ts'
import { treesInView, type ViewTarget } from './view.ts'

export const CAPTURE_USAGE =
  'usage: sigma capture --hub <dir> --app <app root> --config <capture config> [--platform ios|android|both] [--view <name>] [--source stories|routes|all] (--only <regex> | --full) [--resume] [--again] [--out <dir>]\n'

export type CaptureArgs = {
  hub: string
  app: string
  config: string
  platforms: NativePlatform[]
  resume: boolean
  again: boolean
  /** A regular expression on story ids: only those are captured. */
  only: string | null
  /** Every story captured: a person asked for it, in those words (full.ts). */
  full: boolean
  /** Where captures land, instead of the config's `outDir`. */
  out: string | null
  /** What is captured: the Storybook stories, the app's own routes (the config's `routes`), or both (routes only when the config has them). */
  source: 'stories' | 'routes' | 'all'
  /** One of the config's device views (views.ts), captured on iOS alone into its own folder; absent: the pinned devices. */
  view?: string
}

/** The command line of `sigma capture`, checked; throws naming what is wrong. */
export const parseCaptureArgs = (argv: string[]): CaptureArgs => {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      hub: { type: 'string' },
      app: { type: 'string' },
      config: { type: 'string' },
      platform: { type: 'string', default: 'both' },
      source: { type: 'string', default: 'all' },
      out: { type: 'string' },
      only: { type: 'string' },
      full: { type: 'boolean', default: false },
      view: { type: 'string' },
      resume: { type: 'boolean', default: false },
      again: { type: 'boolean', default: false },
    },
  })
  const [extra] = positionals
  if (extra !== undefined) throw new Error(`unexpected argument ${extra}`)
  const { hub, app, config } = values
  if (hub === undefined) throw new Error('--hub is required')
  if (app === undefined) throw new Error('--app is required')
  if (config === undefined) throw new Error('--config is required')
  const { view } = values
  if (view !== undefined && values.platform === 'android') throw new Error('--view is captured on iOS: --platform cannot be android')
  const platforms: NativePlatform[] | null =
    view !== undefined && values.platform === 'both' ? ['ios'] : values.platform === 'both' ? [...BOTH_NATIVE] : values.platform === 'ios' || values.platform === 'android' ? [values.platform] : null
  if (platforms === null) throw new Error('--platform must be ios, android or both')
  const only = values.only ?? null
  if (only !== null && values.full) throw new Error('--full captures every story: it takes no --only')
  if (only !== null) {
    try {
      new RegExp(only)
    } catch {
      throw new Error(`--only is not a regular expression: ${only}`)
    }
  }
  const source = values.source
  if (source !== 'stories' && source !== 'routes' && source !== 'all') throw new Error('--source must be stories, routes or all')
  return { hub, app, config, platforms, resume: values.resume, again: values.again, only, full: values.full, out: values.out ?? null, source, ...(view === undefined ? {} : { view }) }
}

/** The quarantine file as git names it in the app's repository (relative to the app), or null when the app does not hold it. */
export const quarantineExclusion = (appRoot: string, quarantineFile: string | null): string | null => {
  if (quarantineFile === null) return null
  const relative = path.relative(path.resolve(appRoot), path.resolve(quarantineFile))
  return relative.startsWith('..') || path.isAbsolute(relative) ? null : relative.split(path.sep).join('/')
}

/** How long a launch waits on answers that are not a story nor a time-out (no app connected yet, the server down): this many tries, this far apart. */
const APP_WAIT_TRIES = 30
const APP_WAIT_MS = 5000
/**
 * How many times the project's values are sent before the launch fails. A relaunched app can show
 * a story before its runtime listens on the channel (seen on Android, story 581 of a full run).
 */
const CONFIGURE_TRIES = 6

/** Relaunches a launch makes, each with the next probe story, before it fails. */
const PROBE_RELAUNCHES = 3

/**
 * Time-outs (408) each launch waits for: 12, 5 s apart, so 60 s. The control server answers a cold
 * app (its bundle still loading, after the first launch as after every relaunch) and an app hung on
 * the probe story alike, and has no other sign of a connection: past them, the app is taken as hung
 * and launched again with the next probe.
 */
const COLD_WAIT_TRIES = 12

/**
 * (Re)starts the app on Sigma's Metro: the launch commands (a failing one, such as stopping an
 * app that was not running, is no error), then a select of a probe story until the app shows it
 * (it connects to the control server a while after it launches), then the project's values sent
 * and applied. Every launch starts a cold app, so the control server's 408 cannot tell it from one
 * hung on the probe: each launch waits COLD_WAIT_TRIES of them, then launches the app again and
 * asks the next probe, up to PROBE_RELAUNCHES times. An app that showed stories before is no
 * exception: the capture loop's restarts and its relaunches of a hung app start it cold too. A
 * relaunched app starts with no values, so every launch sends them again, until it takes them. An
 * app that never took them lacks the hook (the channel's reason says so); one that took them on an
 * earlier launch is still loading or stuck, and the error says that instead.
 */
export const createLauncher = (deps: {
  run: RunFn
  commands: string[][]
  control: ControlClient
  channel: Pick<AppChannel, 'configure'>
  values: AppConfig
  /** The stories a launch may probe, in order: the run's own, so a story outside `--only` is never asked. */
  probeIds: readonly string[]
  sleep: (ms: number) => Promise<void>
}): (() => Promise<void>) => {
  let configuredBefore = false
  // Whether the app showed a story since this launcher was made: only the error a failed launch ends with reads it.
  let shownBefore = false
  const launchCommands = async (): Promise<void> => {
    for (const [cmd, ...args] of deps.commands) await deps.run(cmd as string, args).catch(() => undefined)
  }
  return async () => {
    await launchCommands()
    if (deps.probeIds.length === 0) return
    // The relaunches for a probe that did not render are counted per call of this launcher: each
    // launch, and each relaunch the capture loop asks for, has its own PROBE_RELAUNCHES. Using them
    // up throws, and the throw ends the run (its results are saved for --resume).
    let relaunches = 0
    // Since the app was last launched: the answers that were neither a story nor a time-out, and
    // the time-outs. Each has its own count, so neither wait cuts the other short.
    let waits = 0
    let cold = 0
    for (;;) {
      const probe = deps.probeIds[relaunches % deps.probeIds.length] as string
      try {
        await deps.control.selectStory(probe)
        shownBefore = true
        break
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (isRenderTimeout(message)) {
          cold += 1
          if (cold >= COLD_WAIT_TRIES) {
            const waited = (COLD_WAIT_TRIES * APP_WAIT_MS) / 1000
            if (relaunches >= PROBE_RELAUNCHES) {
              throw new Error(
                shownBefore
                  ? `The app rendered no story after ${PROBE_RELAUNCHES} relaunches, each waited ${waited} s: each probe story timed out (last: ${message})`
                  : `The app showed no story on ${PROBE_RELAUNCHES + 1} launches, each waited ${waited} s and asked another probe story: its bundle may not build, the app may not open, or each probe hangs it (last: ${message})`,
              )
            }
            relaunches += 1
            waits = 0
            cold = 0
            await launchCommands()
            continue
          }
        } else {
          waits += 1
          if (waits >= APP_WAIT_TRIES) throw error
        }
        await deps.sleep(APP_WAIT_MS)
      }
    }
    for (let sent = 1; ; sent++) {
      try {
        await deps.channel.configure(deps.values)
        configuredBefore = true
        return
      } catch (error) {
        if (sent >= CONFIGURE_TRIES) {
          if (!configuredBefore) throw error
          const reason = error instanceof Error ? error.message.split('\n')[0] : String(error)
          throw new Error(
            `After a relaunch the app showed a story but did not take the project values in ${CONFIGURE_TRIES} tries: it answered them before, so it is still loading or stuck, not missing its Sigma hook (last: ${reason})`,
          )
        }
        await deps.sleep(APP_WAIT_MS)
      }
    }
  }
}

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The scratch folders not yet taken or discarded: removed when the process exits (a command that ended late never took its file). */
const leftScratch = new Set<string>()
let removesScratchOnExit = false

/** Removes every scratch folder still left. */
export const removeLeftScratch = (): void => {
  for (const dir of leftScratch) rmSync(dir, { recursive: true, force: true })
  leftScratch.clear()
}

/** A scratch file the device tools write to, deleted once read, or discarded unread. */
export const scratchFile = (name = 'screenshot.png'): ScratchFile => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sigma-shot-'))
  leftScratch.add(dir)
  if (!removesScratchOnExit) {
    removesScratchOnExit = true
    process.once('exit', removeLeftScratch)
  }
  const file = path.join(dir, name)
  const remove = (): void => {
    rmSync(dir, { recursive: true, force: true })
    leftScratch.delete(dir)
  }
  return {
    path: file,
    take: async () => {
      const bytes = readFileSync(file)
      remove()
      return bytes
    },
    discard: remove,
  }
}

/** Runs commands in `cwd`. Given a signal or a time limit, the command is killed once either is reached: none is left running. */
export const commandRunner =
  (cwd: string): RunFn =>
  (cmd, cmdArgs, options = {}) =>
    new Promise((resolve, reject) => {
      const bounds = { ...(options.signal === undefined ? {} : { signal: options.signal }), ...(options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }) }
      execFile(cmd, cmdArgs, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, cwd, ...bounds }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
    })

/** A pinned device, found running: its driver, its screen recorder, the launch commands, and how to prepare it (status bar, animations). */
export type Target = { launchTarget: LaunchTarget; device: DeviceDriver; recorder: ScreenRecorder; commands: string[][]; prepare: () => Promise<Restore> }

/**
 * The platforms a capture asked for `asked` takes: those of them `devices` pins a device for. Asked
 * for one alone that it pins none for, it is an error, which names the platforms it does pin.
 */
export function capturedOn(asked: readonly NativePlatform[], devices: SigmaCaptureConfig['devices']): NativePlatform[] {
  const pinned = pinnedPlatforms(devices)
  const taken = asked.filter((platform) => pinned.includes(platform))
  const [alone] = asked
  if (asked.length === 1 && alone !== undefined && taken.length === 0) throw new Error(`the capture config pins no ${alone} device (devices.${alone}): this app is captured on ${pinned.join(' and ')}`)
  return taken
}

/** The device `devices` pins for `platform`; the capture asks only for those it pins (`capturedOn`). */
const pinnedDevice = (devices: SigmaCaptureConfig['devices'], platform: NativePlatform): string => {
  const label = devices[platform]
  if (label === undefined) throw new Error(`the capture config pins no ${platform} device (devices.${platform})`)
  return label
}

/** The pinned device of `platform`; on a device view (view.ts), its simulator and the screen of it that is lit. */
export const resolveTarget = async (platform: NativePlatform, metroPort: number, config: SigmaCaptureConfig, runIn: RunFn, onView: ViewTarget | null = null): Promise<Target> => {
  if (platform === 'ios') {
    const label = pinnedDevice(config.devices, 'ios')
    const udid = onView?.udid ?? findBootedSimulator((await runIn('xcrun', ['simctl', 'list', 'devices', '-j'])).toString(), label)
    return {
      launchTarget: { platform, udid },
      device: createIosDevice({ udid, label, ...(onView === null ? {} : { display: onView.display }) }, runIn, scratchFile, settleLimitMs(config.settle.timeoutMs)),
      recorder: createIosRecorder({ udid }, spawnProcess, scratchFile),
      commands: launchCommands({ platform, udid }, metroPort, config.app),
      prepare: () => prepareIos(udid, runIn),
    }
  }
  const label = pinnedDevice(config.devices, 'android')
  const serial = await findEmulatorForAvd((await runIn('adb', ['devices'])).toString(), label, async (candidate) => (await runIn('adb', ['-s', candidate, 'emu', 'avd', 'name'])).toString())
  return {
    launchTarget: { platform, serial },
    device: createAndroidDevice({ serial, label }, runIn, settleLimitMs(config.settle.timeoutMs)),
    recorder: createAndroidRecorder({ serial }, spawnProcess, runIn, pause, scratchFile),
    commands: launchCommands({ platform, serial }, metroPort, config.app),
    prepare: () => prepareAndroid(serial, runIn),
  }
}

/**
 * Whether a resumed run has nothing left to take on a platform, each of its stories taken or held. It
 * then says so, journals the held ones, and leaves the device alone.
 */
export const completeOnResume = (input: Parameters<typeof resumePlan>[0] & Parameters<typeof journalHeld>[0], log: (line: string) => void): boolean => {
  if (!input.resume || input.stories.length === 0 || resumePlan(input).left > 0) return false
  journalHeld(input)
  log(`${input.platform}: complete: its ${input.stories.length} stories were all taken from this code before the capture stopped`)
  return true
}

/** What a resumed run says, once, of the stories it keeps. */
export const keptLine = (platform: Platform, kept: number, left: number): string => `${platform}: ${kept} ${kept === 1 ? 'story' : 'stories'} kept from the capture of this code that stopped, ${left} left to take`

/** Milliseconds as seconds, to a tenth. */
const tenths = (ms: number): number => Math.round(ms / 100) / 10

/**
 * Captures every story of the app on the pinned devices. Returns the process exit code: 1 when
 * stories in a row show the same image (the app was probably stuck), else 0.
 */
export const runCapture = async (options: { args: CaptureArgs; config: SigmaCaptureConfig; runtimeDir: string; cacheDir: string; log: (line: string) => void; warn: (line: string) => void; onTiming?: (timing: RunTiming) => void; onView?: ViewTarget | null }): Promise<number> => {
  const { args, config, log, warn } = options
  const onView = options.onView ?? null
  // Where the run's time goes (spec D15): the whole run, Metro's start, the devices' preparation.
  const runStarted = Date.now()
  let prepareMs = 0
  const appRoot = path.resolve(args.app)
  const runIn = commandRunner(appRoot)

  const outDir = args.out === null ? config.outDir : path.resolve(args.out)
  mkdirSync(outDir, { recursive: true })
  const store = createFsStore(outDir)
  const git = await readGitInfo(runIn, quarantineExclusion(appRoot, config.quarantineFile))
  // A route state's entry (`route-…`) belongs to the route capture (route-run.ts).
  const quarantine = (config.quarantineFile === null ? [] : loadQuarantine(config.quarantineFile)).filter((held) => !held.id.startsWith(ROUTE_STATE_PREFIX))
  const only = args.only === null ? null : new RegExp(args.only)

  const expo = metroOverrideHonoured(appRoot)
  if (!expo.honoured) throw new Error(expo.reason ?? 'the app\'s Expo cannot run a Sigma capture')
  const overrideConfig = writeMetroOverride({ appRoot, runtimeDir: options.runtimeDir, dir: path.join(options.cacheDir, 'metro') })
  const metroPort = await freePort()
  log(`Starting Metro on ${metroPort}…`)
  const metroStarted = Date.now()
  const metro = await startMetro({ appRoot, port: metroPort, overrideConfig, baseEnv: process.env, appEnv: config.metro.env, log })
  const metroMs = Date.now() - metroStarted
  // Ctrl-C or a kill must not leave Metro (and its control server) behind. Taken off at the end: a
  // route capture may follow in the same process, with its own.
  // A signal puts back the device the run prepared (animations, the demo status bar) before it exits.
  const interrupt = createInterrupt({ stop: () => metro.stop(), exit: (code) => process.exit(code), warn, restoreTimeoutMs: RESTORE_ON_INTERRUPT_MS })
  const onSignal = (): void => {
    void interrupt.interrupt()
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  const control = createHttpControl(config.controlUrl, fetch)

  try {
    const index = await control.listStories()
    const stories = index.filter((entry) => !only || only.test(entry.id))
    log(`${stories.length} stories, code version ${git.versionKey}`)

    for (const platform of args.platforms) {
      // Complete already: its device is not touched, however many times the run is resumed. Metro did
      // start: only its control server says which stories there are.
      if (completeOnResume({ stories, quarantine, store, platform, versionKey: git.versionKey, resume: args.resume, again: args.again }, log)) continue
      const target = await resolveTarget(platform, metroPort, config, runIn, onView)
      const [terminate] = target.commands
      // Registered before the device changes, so a signal during the preparation still undoes it.
      const preparing = target.prepare()
      interrupt.preparing(
        preparing.then((undo) => async () => {
          await undo()
          if (terminate) await runIn(terminate[0] as string, terminate.slice(1)).catch(() => undefined)
        }),
      )
      const prepareStarted = Date.now()
      await preparing
      prepareMs += Date.now() - prepareStarted
      try {
        const channel = createWsTreeSource({
          url: config.controlUrl.replace(/^http/, 'ws'),
          platform,
          // Node's global WebSocket has the DOM's richer handler signatures.
          WebSocketImpl: WebSocket as unknown as WebSocketCtor,
          timeoutMs: config.treeTimeoutMs,
          newRequestId: () => randomUUID(),
        })
        const launchApp = createLauncher({ run: runIn, commands: target.commands, control, channel, values: config.channel, probeIds: stories.map((entry) => entry.id), sleep: pause })
        await launchApp()
        await captureAll({
          stories,
          indexIds: index.map((entry) => entry.id),
          quarantine,
          ...(config.quarantineFile === null ? {} : { quarantineLabel: path.basename(config.quarantineFile) }),
          control,
          device: target.device,
          trees: onView === null ? channel : treesInView(channel, onView.view),
          clips: createClipRecording({
            recorder: target.recorder,
            trees: channel,
            transcode: (raw, motion) => transcodeClip({ raw, motion, run: runIn, scratch: scratchFile }),
            store,
            sleep: pause,
          }),
          store,
          versionKey: git.versionKey,
          settle: config.settle,
          sleep: pause,
          now: () => Date.now(),
          recover: launchApp,
          relaunchAfterClip: platform === 'android',
          restartEvery: config.restartEvery,
          resume: args.resume,
          again: args.again,
          onNote: (line) => warn(`${platform}: ${line}`),
          onKept: (kept, left) => log(keptLine(platform, kept, left)),
          onProgress: (result, at, total) =>
            log(
              `[${at + 1}/${total}] ${platform} ${result.id} ${result.status}${result.failure ? ` (${result.failure.class}: ${result.failure.reason})` : ''} ${(result.durationMs / 1000).toFixed(1)}s`,
            ),
        })
      } finally {
        // The restore a signal would wait for, rather than exit under.
        await interrupt.restore().catch((error: unknown) => warn(`restore failed: ${error instanceof Error ? error.message : String(error)}`))
      }
    }
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    metro.stop()
  }

  const manifest = buildManifest({
    git,
    // The reference devices are pinned in config, whichever ran this time; a platform it pins none for is not the app's.
    devices: config.devices,
    results: pinnedPlatforms(config.devices).flatMap((platform) => store.list(platform)),
    timing: { runSeconds: tenths(Date.now() - runStarted), metroSeconds: tenths(metroMs), prepareSeconds: tenths(prepareMs) },
  })
  writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  if (manifest.timing !== undefined) options.onTiming?.(manifest.timing)
  // The platforms this run took: a --platform ios run is not failed by the journal's Android results.
  const stuck = repeatedImageRuns(manifest.stories, undefined, args.platforms)
  for (const group of stuck) {
    warn(
      `${group.platform}: ${group.ids.length} stories in a row show the same image ${group.hash} (${group.ids[0]} to ${group.ids[group.ids.length - 1]}): the app was probably stuck on one screen`,
    )
  }
  for (const [platform, summary] of Object.entries(manifest.platforms)) {
    log(`${platform}: ${JSON.stringify(summary.counts)} in ${summary.seconds} s (+${summary.clipSeconds} s recording clips) on ${summary.device}`)
  }
  if (manifest.timing !== undefined) log(`run: ${manifest.timing.runSeconds} s in all, Metro ${manifest.timing.metroSeconds} s to start, devices ${manifest.timing.prepareSeconds} s to prepare`)
  for (const line of clipReport(manifest.stories)) log(line)
  return stuck.length > 0 ? 1 : 0
}
