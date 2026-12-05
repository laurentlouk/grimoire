// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · one route state opened on a device, and its tree collected
// ════════════════════════════════════════════════════════════════════════════
//
//  Each state starts from a cold app: nothing a state before it left (a session, a query cache, a
//  database written in memory) can show in it. The app is relaunched on Sigma's Metro, says hello
//  on the route channel, takes the project's values, is prepared by the hub's project module (a
//  session, say), and only then is the route opened by deep link. The state is open once the app
//  shows the component the route file exports; a route that went elsewhere (to sign-in, for want of
//  a session) fails as redirected.

import { StateFailedError } from '../../capture/loop.ts'
import type { Collected, RunFn, StoryIssues } from '../../capture/types.ts'
import { describeMisses, type ReplayMiss } from '../../data/fixture-server.ts'
import type { CollectedTree, TreeNode } from '../../types.ts'
import { deepLinkCommand, type LaunchedApp, type LaunchTarget } from './launch.ts'
import { type AppConfig, COLLECT_EVENT, CONFIGURE_EVENT, PREPARE_EVENT } from './protocol.ts'
import type { RouteChannel } from './route-channel.ts'
import type { RouteState } from './route-states.ts'

export type RouteSessionDeps = {
  target: LaunchTarget
  app: LaunchedApp
  states: readonly RouteState[]
  channel: Pick<RouteChannel, 'expectHello' | 'ask'>
  run: RunFn
  /** The commands that relaunch the dev client on Sigma's Metro, the app stopped first. */
  launch: string[][]
  /** The project's values (`sigma/configure`). */
  values: AppConfig
  /** The fixture server answering the replayed sources; null when nothing is replayed. */
  fixture: { select(scenario: string): Promise<void>; misses(): Promise<ReplayMiss[]> } | null
  timeouts: {
    /** How long a relaunched app may take to reach the channel (its bundle loads). */
    bootMs: number
    /** How long the app may take to answer one request. */
    answerMs: number
    /** How long the route's screen may take to show after its deep link. */
    screenMs: number
  }
  sleep: (ms: number) => Promise<void>
  now: () => number
}

type Answer = { error?: string; treeJson?: string | null; issues?: StoryIssues }

const SCREEN_POLL_MS = 500

/** Whether any element of the tree is drawn by the component `screen`. */
/** Whether an owner is the component `screen`: expo-router names a route's screen with its file, `Welcome(./auth/index.tsx)`. */
const isScreen = (owner: string, screen: string): boolean => owner === screen || owner.startsWith(`${screen}(`)
const shows = (node: TreeNode, screen: string): boolean => node.owners.some((owner) => isScreen(owner, screen)) || node.children.some((child) => shows(child, screen))

/** Opens and collects the route states of one device, one at a time. */
export function createRouteSession(deps: RouteSessionDeps): { open(id: string): Promise<void>; collect(id: string): Promise<Collected> } {
  const byId = new Map(deps.states.map((state) => [state.id, state]))
  const { platform } = deps.target
  const stateOf = (id: string): RouteState => {
    const state = byId.get(id)
    if (state === undefined) throw new Error(`no route state ${id} on ${platform}`)
    return state
  }

  /** The app's tree for the state, or why it has none: what the app answered. */
  const ask = async (state: RouteState): Promise<Collected> => {
    const answer = await deps.channel.ask<Answer>(platform, { type: COLLECT_EVENT, stateId: state.id }, deps.timeouts.answerMs)
    if (answer.error !== undefined) throw new Error(`the app could not collect the tree: ${answer.error}`)
    return {
      tree: typeof answer.treeJson === 'string' ? (JSON.parse(answer.treeJson) as CollectedTree) : null,
      issues: answer.issues ?? { network: [], remoteImages: [], threw: null },
    }
  }

  const redirected = (state: RouteState): StateFailedError =>
    new StateFailedError(
      'redirected',
      `the app does not show ${state.screen ?? ''}, the screen ${state.file} exports, after the deep link to ${state.path}: it went elsewhere (a route that needs a session, opened without one?)`,
    )

  return {
    async open(id) {
      const state = stateOf(id)
      if (deps.fixture !== null) {
        try {
          await deps.fixture.select(state.scenario)
        } catch (error) {
          throw new StateFailedError('replay-miss', error instanceof Error ? error.message : String(error))
        }
      }
      // A cold app per state: the hello waited for is the relaunched app's.
      const hello = deps.channel.expectHello(platform)
      for (const [cmd, ...args] of deps.launch) await deps.run(cmd as string, args).catch(() => undefined)
      await hello.wait(deps.timeouts.bootMs)
      const configured = await deps.channel.ask<Answer>(platform, { type: CONFIGURE_EVENT, ...deps.values }, deps.timeouts.answerMs)
      if (configured.error !== undefined) throw new Error(`the app did not take the project's values: ${configured.error}`)
      const prepared = await deps.channel.ask<Answer>(platform, { type: PREPARE_EVENT, stateId: state.id, values: state.prepare }, deps.timeouts.answerMs)
      if (prepared.error !== undefined) throw new StateFailedError('threw', `preparing ${state.id} failed in the project module: ${prepared.error}`)
      const [cmd, ...args] = deepLinkCommand(deps.target, deps.app, state.path)
      await deps.run(cmd as string, args)

      // The deep link is handled a moment later: wait until the route's screen is the one shown.
      const started = deps.now()
      for (;;) {
        const collected = await ask(state).catch(() => null)
        if (collected?.tree && (state.screen === null || shows(collected.tree.root, state.screen))) return
        if (collected?.tree === null && collected.issues.threw !== null) return
        if (deps.now() - started >= deps.timeouts.screenMs) {
          if (state.screen === null) throw new Error(`the app showed nothing for ${state.path} within ${deps.timeouts.screenMs} ms`)
          throw redirected(state)
        }
        await deps.sleep(SCREEN_POLL_MS)
      }
    },

    async collect(id) {
      const state = stateOf(id)
      const collected = await ask(state)
      if (collected.tree !== null && state.screen !== null && !shows(collected.tree.root, state.screen)) throw redirected(state)
      if (deps.fixture !== null) {
        const misses = await deps.fixture.misses()
        if (misses.length > 0) throw new StateFailedError('replay-miss', describeMisses(misses))
      }
      return collected
    },
  }
}
