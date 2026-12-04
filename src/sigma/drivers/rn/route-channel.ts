// ════════════════════════════════════════════════════════════════════════════
//  sigma · React Native · the route channel: how the runner talks to the app with no Storybook
// ════════════════════════════════════════════════════════════════════════════
//
//  A capture of the app's own routes has no Storybook control server to relay messages. The runner
//  holds this plain HTTP server instead (on 127.0.0.1; an emulator reaches it through `adb reverse`)
//  and the app's runtime polls it (tools/sigma/app/route.ts):
//    POST /sigma/hello  {platform}           → {session}: the app has started (a new session each time)
//    GET  /sigma/next?platform=&session=     → the next request for that platform, 204 when none came
//                                              within the hold, 409 for a session that is not current
//    POST /sigma/answer {session, requestId, …} → 204; an answer from a stale session is dropped
//  Only Node's built-ins: a long poll needs nothing more.
//  A request that carries an Origin header comes from a browser tab, never the app: 403. A body past
//  `maxBodyBytes` (64 MiB: a tree of a long screen fits many times) is refused with 413, unread.

import { randomUUID } from 'node:crypto'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { NativePlatform } from '../../types.ts'
import { ANSWER_PATH, HELLO_PATH, NEXT_PATH } from './protocol.ts'

/** A request to the app: its type and fields; the channel adds the request id. */
export type RouteRequest = { type: string; stateId?: string } & Record<string, unknown>

export type RouteChannel = {
  /** `http://127.0.0.1:<port>`. */
  origin: string
  port: number
  /**
   * The platform's app is about to be (re)launched: its current session ends (its polls are turned
   * away), and `wait` resolves at its next hello.
   */
  expectHello(platform: NativePlatform): { wait(timeoutMs: number): Promise<void> }
  /** Sends a request to the platform's app and resolves with its answer (request id included, session dropped). */
  ask<T = Record<string, unknown>>(platform: NativePlatform, request: RouteRequest, timeoutMs: number): Promise<T>
  close(): Promise<void>
}

const NATIVE_PLATFORMS: readonly NativePlatform[] = ['ios', 'android']
const isNativePlatform = (value: unknown): value is NativePlatform => NATIVE_PLATFORMS.includes(value as NativePlatform)

/** The body was over the cap: answered 413, and the request goes no further. */
class BodyTooLarge extends Error {}

const DEFAULT_MAX_BODY_BYTES = 64 * 1024 * 1024

/** The JSON object a request carries (`{}` when it is not one); rejects with `BodyTooLarge` past `max` bytes, read no further. */
const readChannelBody = (request: IncomingMessage, max: number): Promise<Record<string, unknown>> =>
  new Promise((resolve, reject) => {
    const declared = Number(request.headers['content-length'] ?? '0')
    if (declared > max) return reject(new BodyTooLarge(`the body is over ${max} bytes`))
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > max) {
        request.removeAllListeners('data')
        request.resume()
        reject(new BodyTooLarge(`the body is over ${max} bytes`))
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (size > max) return
      try {
        const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {})
      } catch {
        resolve({})
      }
    })
    request.on('error', () => resolve({}))
  })

const answerPoll = (response: ServerResponse, status: number, value?: unknown): void => {
  if (value === undefined) {
    response.writeHead(status)
    response.end()
    return
  }
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(value))
}

type Pending = { platform: NativePlatform; resolve: (answer: Record<string, unknown>) => void }
type Waiting = { response: ServerResponse; timer: ReturnType<typeof setTimeout> }

/** Starts the channel on a free port of 127.0.0.1. `holdMs`: how long a poll is held when there is nothing to hand out; `maxBodyBytes`: the largest body read. */
export async function startRouteChannel({ holdMs = 20000, maxBodyBytes = DEFAULT_MAX_BODY_BYTES }: { holdMs?: number; maxBodyBytes?: number } = {}): Promise<RouteChannel> {
  const sessions = new Map<NativePlatform, string>()
  const hellos = new Map<NativePlatform, () => void>()
  const queues = new Map<NativePlatform, Record<string, unknown>[]>(NATIVE_PLATFORMS.map((platform) => [platform, []]))
  const polls = new Map<NativePlatform, Waiting>()
  const pending = new Map<string, Pending>()
  const sockets = new Set<Socket>()

  /** Hands the platform's next request to its held poll, if both are there. */
  const deliver = (platform: NativePlatform): void => {
    const waiting = polls.get(platform)
    const queue = queues.get(platform) ?? []
    if (waiting === undefined || queue.length === 0) return
    polls.delete(platform)
    clearTimeout(waiting.timer)
    answerPoll(waiting.response, 200, queue.shift())
  }

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? '/', 'http://channel.invalid')
    // The app's fetch sends no Origin; a page open in a browser does.
    if (request.headers.origin !== undefined) return answerPoll(response, 403, { error: "a browser page may not use Sigma's route channel" })
    if (url.pathname === HELLO_PATH && request.method === 'POST') {
      const { platform } = await readChannelBody(request, maxBodyBytes)
      if (!isNativePlatform(platform)) return answerPoll(response, 400, { error: 'platform must be ios or android' })
      const session = randomUUID()
      sessions.set(platform, session)
      answerPoll(response, 200, { session })
      hellos.get(platform)?.()
      return
    }
    if (url.pathname === NEXT_PATH && request.method === 'GET') {
      const platform = url.searchParams.get('platform')
      if (!isNativePlatform(platform)) return answerPoll(response, 400, { error: 'platform must be ios or android' })
      if (url.searchParams.get('session') !== sessions.get(platform)) return answerPoll(response, 409, { error: 'not the current session: say hello again' })
      const previous = polls.get(platform)
      if (previous !== undefined) {
        clearTimeout(previous.timer)
        answerPoll(previous.response, 204)
      }
      const timer = setTimeout(() => {
        if (polls.get(platform)?.response === response) polls.delete(platform)
        answerPoll(response, 204)
      }, holdMs)
      polls.set(platform, { response, timer })
      response.on('close', () => {
        if (polls.get(platform)?.response === response) {
          clearTimeout(timer)
          polls.delete(platform)
        }
      })
      deliver(platform)
      return
    }
    if (url.pathname === ANSWER_PATH && request.method === 'POST') {
      const { session, ...answer } = await readChannelBody(request, maxBodyBytes)
      const requestId = typeof answer['requestId'] === 'string' ? answer['requestId'] : ''
      const waiting = pending.get(requestId)
      if (waiting !== undefined && session === sessions.get(waiting.platform)) {
        pending.delete(requestId)
        waiting.resolve(answer)
      }
      return answerPoll(response, 204)
    }
    answerPoll(response, 404, { error: `no ${request.method ?? 'GET'} ${url.pathname} on Sigma's route channel` })
  }

  const server = http.createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (response.headersSent) return
      if (error instanceof BodyTooLarge) {
        response.setHeader('connection', 'close')
        return answerPoll(response, 413, { error: error.message })
      }
      answerPoll(response, 500, { error: error instanceof Error ? error.message : String(error) })
    })
  })
  server.on('connection', (socket: Socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error("Sigma's route channel has no port")

  return {
    origin: `http://127.0.0.1:${address.port}`,
    port: address.port,
    expectHello(platform) {
      sessions.delete(platform)
      queues.set(platform, [])
      const waiting = polls.get(platform)
      if (waiting !== undefined) {
        clearTimeout(waiting.timer)
        polls.delete(platform)
        answerPoll(waiting.response, 409, { error: 'not the current session: say hello again' })
      }
      const hello = new Promise<void>((resolve) => hellos.set(platform, resolve))
      return {
        wait: (timeoutMs) =>
          new Promise<void>((resolve, reject) => {
            const timer = setTimeout(
              () => reject(new Error(`The ${platform} app did not reach Sigma's route channel within ${timeoutMs} ms: is Sigma's runtime in its bundle (CONTRACT.md, route mode)?`)),
              timeoutMs,
            )
            void hello.then(() => {
              clearTimeout(timer)
              resolve()
            })
          }),
      }
    },
    ask<T>(platform: NativePlatform, request: RouteRequest, timeoutMs: number): Promise<T> {
      const requestId = randomUUID()
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId)
          queues.set(platform, (queues.get(platform) ?? []).filter((queued) => queued['requestId'] !== requestId))
          reject(new Error(`The ${platform} app did not answer ${request.type}${request.stateId === undefined ? '' : ` for ${request.stateId}`} within ${timeoutMs} ms`))
        }, timeoutMs)
        pending.set(requestId, {
          platform,
          resolve: (answer) => {
            clearTimeout(timer)
            resolve(answer as T)
          },
        })
        queues.get(platform)?.push({ ...request, requestId })
        deliver(platform)
      })
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const { timer } of polls.values()) clearTimeout(timer)
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      }),
  }
}
