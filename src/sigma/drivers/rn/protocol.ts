// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the runner's side of the app's channel contract
// ════════════════════════════════════════════════════════════════════════════
//
//  Messages on the Storybook channel between the runner and the app. The Metro-side control
//  server relays every message to the other clients. The app's side is tools/sigma/app/protocol.ts;
//  the contract, tools/sigma/app/CONTRACT.md.

import type { DeclaredParameters, StoryIssues } from '../../capture/types.ts'
import type { Platform } from '../../types.ts'

export const CONFIGURE_EVENT = 'sigma/configure'
export const CONFIGURED_EVENT = 'sigma/configured'
export const COLLECT_EVENT = 'sigma/collect'
export const TREE_EVENT = 'sigma/tree'
/** Turn a story's motion on (reduced motion dropped, story remounted) or off. */
export const MOTION_EVENT = 'sigma/motion'
export const MOTION_DONE_EVENT = 'sigma/motion-done'
export const RUNNER_ID = 'sigma-runner'

/**
 * Route mode (the app's own routes, no Storybook): the runner holds a plain HTTP channel the
 * runtime polls (route-channel.ts). The app's side is tools/sigma/app/route.ts.
 */
export const HELLO_PATH = '/sigma/hello'
export const NEXT_PATH = '/sigma/next'
export const ANSWER_PATH = '/sigma/answer'
/** Put the app in a state before its route opens: the project module prepares it. Answered with the request id, or an error. */
export const PREPARE_EVENT = 'sigma/prepare'

/** The project's values the app applies, from the capture config. */
export type AppConfig = {
  /** Hosts whose https images a capture may load and waits for. */
  assetHosts: string[]
  /** Story title prefixes shown edge to edge, with the status bar. */
  screenTitles: string[]
  /** Story title prefixes shown edge to edge, without it. */
  edgeToEdgeTitles: string[]
}

export type ConfiguredResponse = { requestId: string; platform: Platform }

/** Sent once the story has been mounted again in the requested mode. */
export type MotionResponse = { requestId: string; error?: string }

/**
 * The tree travels as a JSON string: the channel serialises payloads with a depth limit and
 * would replace a deeply nested tree's lower levels with placeholder strings.
 */
export type TreeResponse =
  | {
      requestId: string
      /** Null when the story threw and there is nothing to walk. */
      treeJson: string | null
      issues: StoryIssues
      /** `parameters.designCanvas` of the story, as the app read it. */
      designCanvas: DeclaredParameters
    }
  | { requestId: string; error: string }

/** The two lines of the app's hook, as tools/sigma/app/CONTRACT.md gives them. */
export const HOOK_LINES = ['let sigma = null;', 'try { sigma = require("@grimoire/sigma-runtime"); } catch {}'] as const
/** Where the decorator goes, in the preview's `decorators`. */
export const HOOK_DECORATOR = '...(sigma ? [sigma.decorator] : [])'
