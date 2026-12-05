// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the app, asked over the control server's websocket
// ════════════════════════════════════════════════════════════════════════════

import { parseAssetImageError } from '../../asset-cdn.ts'
import { TreeTimeoutError } from '../../capture/loop.ts'
import type { DeclaredParameters, TreeSource } from '../../capture/types.ts'
import type { CollectedTree, Platform } from '../../types.ts'
import {
  type AppConfig,
  COLLECT_EVENT,
  CONFIGURE_EVENT,
  CONFIGURED_EVENT,
  type ConfiguredResponse,
  HOOK_DECORATOR,
  HOOK_LINES,
  MOTION_DONE_EVENT,
  MOTION_EVENT,
  type MotionResponse,
  RUNNER_ID,
  TREE_EVENT,
  type TreeResponse,
} from './protocol.ts'

type SocketLike = {
  send(data: string): void
  close(): void
  onopen: (() => void) | null
  onmessage: ((event: { data: string }) => void) | null
  onerror: ((event: unknown) => void) | null
}

/** The slice of WebSocket the source uses. */
export type WebSocketCtor = new (url: string) => SocketLike

/** The app's channel: the tree source the loop reads, and the project's values sent once per launch. */
export type AppChannel = TreeSource & {
  /** Sends the project's values; resolves once this platform's app has applied them. */
  configure(config: AppConfig): Promise<void>
}

type WsOptions = {
  /** The control server's websocket, e.g. `ws://localhost:7007`. */
  url: string
  /** Which app should answer. */
  platform: Platform
  WebSocketImpl: WebSocketCtor
  timeoutMs: number
  newRequestId: () => string
}

type ChannelMessage = { type?: unknown; args?: unknown }

/** An answer to this request id that another platform's app sent: the request keeps waiting. */
const NOT_THIS_APP = Symbol('not this app')

/** What the runner says when the app never answers `sigma/configure`: it has no Sigma hook. */
export const missingHookMessage = (platform: Platform, timeoutMs: number): string =>
  [
    `The ${platform} app did not answer ${CONFIGURE_EVENT} within ${timeoutMs} ms: its Storybook preview has no Sigma hook.`,
    'Add to .storybook/preview (tools/sigma/app/CONTRACT.md, "The hook"):',
    ...HOOK_LINES.map((line) => `  ${line}`),
    `and, last in its decorators: ${HOOK_DECORATOR}`,
  ].join('\n')

/**
 * Talks to the app over the control server's websocket: sends a request, waits for the response
 * carrying the same request id (one socket per request).
 */
export const createWsTreeSource = (options: WsOptions): AppChannel => {
  const exchange = <Response extends { requestId: string }, T>(request: {
    send: { type: string; args: Record<string, unknown> }
    answerEvent: string
    timeout: () => Error
    answer: (response: Response) => T | Error | typeof NOT_THIS_APP
  }): Promise<T> =>
    new Promise((resolve, reject) => {
      const requestId = options.newRequestId()
      const socket = new options.WebSocketImpl(options.url)
      const finish = (done: () => void): void => {
        clearTimeout(timer)
        socket.close()
        done()
      }
      const timer = setTimeout(() => finish(() => reject(request.timeout())), options.timeoutMs)

      socket.onopen = () => {
        socket.send(JSON.stringify({ type: request.send.type, args: [{ requestId, ...request.send.args }], from: RUNNER_ID }))
      }
      socket.onerror = () => finish(() => reject(new Error(`Cannot reach the control server at ${options.url}`)))
      socket.onmessage = ({ data }) => {
        let message: ChannelMessage
        try {
          message = JSON.parse(data) as ChannelMessage
        } catch {
          return
        }
        if (message.type !== request.answerEvent || !Array.isArray(message.args)) return
        const response = message.args[0] as Response | undefined
        if (!response || response.requestId !== requestId) return
        const answered = request.answer(response)
        if (answered === NOT_THIS_APP) return
        finish(() => (answered instanceof Error ? reject(answered) : resolve(answered)))
      }
    })

  const ask = <T>(storyId: string, paramsOnly: boolean, answer: (response: Extract<TreeResponse, { treeJson: unknown }>) => T): Promise<T> =>
    exchange<TreeResponse, T>({
      send: { type: COLLECT_EVENT, args: { storyId, platform: options.platform, ...(paramsOnly ? { paramsOnly: true } : {}) } },
      answerEvent: TREE_EVENT,
      timeout: () => new TreeTimeoutError(storyId, options.timeoutMs),
      answer: (response) => ('error' in response ? (parseAssetImageError(response.error) ?? new Error(`App could not collect the tree: ${response.error}`)) : answer(response)),
    })

  return {
    collect: (storyId) =>
      ask(storyId, false, (response) => ({
        tree: response.treeJson === null ? null : (JSON.parse(response.treeJson) as CollectedTree),
        issues: response.issues,
      })),
    parameters: (storyId) => ask(storyId, true, (response): DeclaredParameters => response.designCanvas),
    motion: (storyId, on) => {
      const mode = on ? 'on' : 'off'
      return exchange<MotionResponse, undefined>({
        send: { type: MOTION_EVENT, args: { storyId, platform: options.platform, on } },
        answerEvent: MOTION_DONE_EVENT,
        timeout: () => new Error(`No answer to motion ${mode} for '${storyId}' within ${options.timeoutMs} ms: is the app open on Storybook?`),
        answer: (response) => (response.error === undefined ? undefined : new Error(`App could not switch motion ${mode}: ${response.error}`)),
      })
    },
    configure: (config) =>
      exchange<ConfiguredResponse, undefined>({
        send: { type: CONFIGURE_EVENT, args: { assetHosts: config.assetHosts, screenTitles: config.screenTitles, edgeToEdgeTitles: config.edgeToEdgeTitles } },
        answerEvent: CONFIGURED_EVENT,
        timeout: () => new Error(missingHookMessage(options.platform, options.timeoutMs)),
        // Every app on the control server applies it and answers: wait for this platform's.
        answer: (response) => (response.platform === options.platform ? undefined : NOT_THIS_APP),
      }),
  }
}
