// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · a capture of the app's own routes: no Storybook, data replayed
// ════════════════════════════════════════════════════════════════════════════
//
//  The capture config's `routes` block says which routes are opened, in which scenarios (spec D3,
//  D7). Sigma starts its fixture server for the replayed sources (the hub's sigma block) and its
//  route channel, then Metro on the app's normal root (its Storybook switch off), each replayed
//  seam pointed at the fixture server (Expo inlines EXPO_PUBLIC_* as it bundles), and the run module
//  naming the channel, the fixture server and the hub's project module. On each device, every route
//  state is opened from a cold app (route-session.ts), settled and collected as a story is, and
//  journalled in the same capture folder: the manifest holds stories and routes side by side.
//  Ctrl-C stops what has started, from the first server on.

import { RESTORE_ON_INTERRUPT_MS, createInterrupt } from './interrupt.ts'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { readGitInfo } from '../../capture/git.ts'
import { captureAll } from '../../capture/loop.ts'
import { buildManifest } from '../../capture/manifest.ts'
import type { RunTiming } from '../../types.ts'
import { loadQuarantine } from '../../capture/quarantine.ts'
import { createFsStore } from '../../capture/store.ts'
import type { CaptureStory, QuarantineEntry, TreeSource } from '../../capture/types.ts'
import type { SigmaCaptureConfig } from '../../config.ts'
import { type DataInput, replayedSources } from '../../data/data-config.ts'
import { type FixtureServer, selectScenario, startFixtureServer, takeMisses } from '../../data/fixture-server.ts'
import { reverseCommands } from './launch.ts'
import { freePort, metroOverrideHonoured, type Metro, startMetro, writeMetroOverride } from './metro.ts'
import { type RouteChannel, startRouteChannel } from './route-channel.ts'
import { createRouteSession } from './route-session.ts'
import { ROUTE_STATE_PREFIX, routePlanOf } from './route-states.ts'
import { type CaptureArgs, commandRunner, completeOnResume, keptLine, pause, quarantineExclusion, resolveTarget } from './run.ts'
import { treesInView, type ViewTarget } from './view.ts'

/** Who quarantines a route that is not captured, as the manifest says. */
const ROUTE_SKIP_OWNER = 'sigma route capture'

/** How long a relaunched app may take to reach the channel: its bundle comes from Metro's cache after the first. */
const BOOT_MS = 180_000
/** How long the route's screen may take to show after its deep link. */
const SCREEN_MS = 20_000

/**
 * Captures the app's own routes on the pinned devices, as the config's `routes` block says.
 * Returns the exit code: 0 once the run went through (a failed state is in the manifest, with why).
 */
export const runRouteCapture = async (options: {
  args: CaptureArgs
  config: SigmaCaptureConfig
  /** The owner's data decisions for this app (the hub's sigma block); null when none. */
  data: DataInput | null
  runtimeDir: string
  cacheDir: string
  log: (line: string) => void
  warn: (line: string) => void
  /** The story run's timing, when it ran first in this capture: the manifest holds both runs'. */
  earlier?: RunTiming | null
  /** The device view captured, its screen checked (view.ts); null for the pinned devices. */
  onView?: ViewTarget | null
}): Promise<number> => {
  const { args, config, log, warn } = options
  const onView = options.onView ?? null
  // Where the run's time goes (spec D15), added to the story run's.
  const runStarted = Date.now()
  let metroMs = 0
  let prepareMs = 0
  const routes = config.routes
  if (routes === undefined) throw new Error("the capture config has no routes block: sigma setup drafts one (the app's own routes, captured without Storybook)")
  const appRoot = path.resolve(args.app)
  const runIn = commandRunner(appRoot)

  const outDir = args.out === null ? config.outDir : path.resolve(args.out)
  mkdirSync(outDir, { recursive: true })
  const store = createFsStore(outDir)
  const git = await readGitInfo(runIn, quarantineExclusion(appRoot, config.quarantineFile))
  const { plan, dataSources } = routePlanOf(appRoot, routes)
  const only = args.only === null ? null : new RegExp(args.only)
  const wanted = (id: string): boolean => only === null || only.test(id)
  const states = plan.states.filter((state) => wanted(state.id))
  const journalled = plan.skipped.filter((route) => route.journal && wanted(route.id))
  log(`${states.length} route states to capture, ${plan.skipped.length} not captured, code version ${git.versionKey}`)
  for (const route of plan.skipped) log(`  not captured: ${route.id}: ${route.reason}`)
  const quarantine: QuarantineEntry[] = [
    ...journalled.map((route) => ({ id: route.id, reason: route.reason, date: new Date().toISOString().slice(0, 10), owner: ROUTE_SKIP_OWNER })),
    // The owner's own quarantine of route states.
    ...(config.quarantineFile === null ? [] : loadQuarantine(config.quarantineFile)).filter((held) => held.id.startsWith(ROUTE_STATE_PREFIX) && !journalled.some((route) => route.id === held.id)),
  ]
  const toStory = (entry: { id: string; title: string; name: string }): CaptureStory => ({ id: entry.id, title: entry.title, name: entry.name, type: 'story' })
  const stories = [...states.map(toStory), ...journalled.map(toStory)]

  // Stories and routes side by side: every result the folder holds.
  const finish = (): number => {
    const manifest = buildManifest({
      git,
      devices: { ios: config.devices.ios, android: config.devices.android },
      results: [...store.list('ios'), ...store.list('android')],
      timing: {
        runSeconds: Math.round(((options.earlier?.runSeconds ?? 0) * 1000 + Date.now() - runStarted) / 100) / 10,
        metroSeconds: Math.round(((options.earlier?.metroSeconds ?? 0) * 1000 + metroMs) / 100) / 10,
        prepareSeconds: Math.round(((options.earlier?.prepareSeconds ?? 0) * 1000 + prepareMs) / 100) / 10,
      },
    })
    writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    for (const [platform, summary] of Object.entries(manifest.platforms)) log(`${platform}: ${JSON.stringify(summary.counts)} in ${summary.seconds} s on ${summary.device}`)
    return 0
  }

  // A platform with none left to take is not walked again. The routes are read from the code, so with
  // no platform left, nothing starts: no Metro, no server.
  const platforms = args.platforms.filter((platform) => !completeOnResume({ stories, quarantine, store, platform, versionKey: git.versionKey, resume: args.resume, again: args.again }, log))
  if (platforms.length === 0) return finish()
  const replayed = replayedSources(dataSources, options.data, warn)

  // Ctrl-C or a kill stops whatever has started by then.
  let fixture: FixtureServer | null = null
  let channel: RouteChannel | null = null
  let metro: Metro | null = null
  const stopAll = async (): Promise<void> => {
    metro?.stop()
    await channel?.close()
    await fixture?.close()
  }
  let interrupted = false
  // A signal puts back the device the run prepared (animations, the demo status bar) before it exits.
  const interrupt = createInterrupt({ stop: stopAll, exit: (code) => process.exit(code), warn, restoreTimeoutMs: RESTORE_ON_INTERRUPT_MS })
  const onSignal = (): void => {
    interrupted = true
    void interrupt.interrupt()
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)

  try {
    // The port it had last time: the seams' URLs stay the same, so Metro keeps its cache (spec D14).
    fixture = replayed.length === 0 ? null : await startFixtureServer({ sources: replayed, portFile: path.join(options.cacheDir, 'metro-routes', 'fixture-port') })
    const replaying = fixture
    if (replaying !== null) for (const source of replayed) log(`replaying ${source.id}: ${source.seam}=${replaying.urlOf(source.id)} (${source.store})`)
    channel = await startRouteChannel()
    const open = channel
    const seams = replaying === null ? {} : Object.fromEntries(replayed.map((source) => [source.seam, replaying.urlOf(source.id)]))
    const expo = metroOverrideHonoured(appRoot)
    if (!expo.honoured) throw new Error(expo.reason ?? 'the app\'s Expo cannot run a Sigma capture')
    const overrideConfig = writeMetroOverride({
      appRoot,
      runtimeDir: options.runtimeDir,
      dir: path.join(options.cacheDir, 'metro-routes'),
      run: { mode: 'routes', channel: open.origin, passThrough: replaying === null ? [] : [replaying.origin], project: routes.project },
    })
    const metroPort = await freePort()
    log(`Starting Metro on ${metroPort} on the app's own root…`)
    const metroStarted = Date.now()
    metro = await startMetro({ appRoot, port: metroPort, overrideConfig, baseEnv: process.env, appEnv: { ...routes.metro.env, ...seams }, log })
    metroMs = Date.now() - metroStarted

    const indexIds = [...plan.states.map((state) => state.id), ...plan.skipped.filter((route) => route.journal).map((route) => route.id)]
    for (const platform of platforms) {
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
        // The emulator reaches the channel and the fixture server at 127.0.0.1, as the simulator does.
        for (const [cmd, ...cmdArgs] of reverseCommands(target.launchTarget, [open.port, ...(replaying === null ? [] : [Number(new URL(replaying.origin).port)])])) await runIn(cmd as string, cmdArgs)
        const session = createRouteSession({
          target: target.launchTarget,
          app: config.app,
          states,
          channel: open,
          run: runIn,
          launch: target.commands,
          values: config.channel,
          fixture: replaying === null ? null : { select: (scenario) => selectScenario(replaying.origin, scenario), misses: () => takeMisses(replaying.origin) },
          timeouts: { bootMs: BOOT_MS, answerMs: config.treeTimeoutMs, screenMs: SCREEN_MS },
          sleep: pause,
          now: () => Date.now(),
        })
        const trees: TreeSource = { collect: session.collect, parameters: async () => ({}), motion: () => Promise.reject(new Error('a route state records no clip')) }
        await captureAll({
          stories,
          indexIds,
          quarantine,
          quarantineLabel: 'the route capture plan',
          control: { listStories: async () => [], selectStory: session.open },
          device: target.device,
          trees: onView === null ? trees : treesInView(trees, onView.view),
          clips: { record: () => Promise.reject(new Error('a route state records no clip')) },
          store,
          versionKey: git.versionKey,
          settle: config.settle,
          sleep: pause,
          now: () => Date.now(),
          resume: args.resume,
          again: args.again,
          onKept: (kept, left) => log(keptLine(platform, kept, left)),
          onProgress: (result, at, total) =>
            log(`[${at + 1}/${total}] ${platform} ${result.id} ${result.status}${result.failure ? ` (${result.failure.class}: ${result.failure.reason})` : ''} ${(result.durationMs / 1000).toFixed(1)}s`),
        })
      } finally {
        // The restore a signal would wait for, rather than exit under.
        await interrupt.restore().catch((error: unknown) => warn(`restore failed: ${error instanceof Error ? error.message : String(error)}`))
      }
    }
  } catch (error) {
    if (interrupted) await interrupt.interrupt()
    throw error
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    await stopAll()
  }

  return finish()
}
