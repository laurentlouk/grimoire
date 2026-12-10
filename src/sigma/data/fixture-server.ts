// ════════════════════════════════════════════════════════════════════════════
//  sigma · data · the fixture server: recorded answers replayed, one scenario at a time
// ════════════════════════════════════════════════════════════════════════════
//
//  Sigma starts one per capture run (spec D7). Each data source is mounted at `/<source id>`: the
//  capture points the source's seam (its env var) there, so the app asks Sigma instead of its
//  backend, and its pages are drawn from the same answers at every capture.
//
//  It is driven over HTTP, so it serves the same way in Sigma's process or out of it:
//    PUT /__sigma/scenario  {"scenario": "empty"}  → 204 once every source's answers are loaded (a
//                                                    source with no folder for it answers from its
//                                                    default set); 400 when an answers file is not
//                                                    valid
//    GET /__sigma/misses                           → the requests answered by no recording since
//                                                    the last call, as { source, scenario, request }
//  A miss is answered 502 (a GraphQL source gets a GraphQL error body), so the app fails as it
//  would on a broken backend, and the capture fails the state, naming the request. A held request
//  (a still-loading scenario) is never answered; closing the server ends it.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import path from 'node:path'
import type { DataSource } from '../setup/types.ts'
import { type AnswerSet, DEFAULT_SCENARIO, loadAnswerSet } from './answers.ts'
import { requestKey } from './keys.ts'

/** A source the fixture server replays: its id (the mount path), protocol, and store folder. */
export type ReplaySource = { id: string; kind: DataSource['kind']; store: string }

export type ReplayMiss = { source: string; scenario: string; request: string }

export type FixtureServer = {
  /** `http://127.0.0.1:<port>`. */
  origin: string
  /** Where a source's seam points: `<origin>/<id>`. */
  urlOf(id: string): string
  /** Stops listening and ends every held request. */
  close(): Promise<void>
}

const CONTROL_SCENARIO = '/__sigma/scenario'
const CONTROL_MISSES = '/__sigma/misses'

const readBody = (request: IncomingMessage): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => resolve(Buffer.concat(chunks)))
    request.on('error', reject)
  })

const sendJson = (response: ServerResponse, status: number, value: unknown): void => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(value))
}

/** The port a port file remembers, or null when it holds none. */
const rememberedPort = (portFile: string): number | null => {
  try {
    const port = Number(readFileSync(portFile, 'utf8').trim())
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : null
  } catch {
    return null
  }
}

/**
 * Starts the fixture server on a free port of 127.0.0.1 (or `port`), serving the default scenario.
 * With `portFile`, it first takes the port it had last time, so the seam URLs an app's bundle inlines
 * stay the same from run to run and Metro keeps its cache (spec D14). A port taken since gives a free
 * one, and the file remembers whichever it got.
 */
export async function startFixtureServer({ sources, port = 0, portFile }: { sources: readonly ReplaySource[]; port?: number; portFile?: string }): Promise<FixtureServer> {
  const byId = new Map(sources.map((source) => [source.id, source]))
  let scenario = DEFAULT_SCENARIO
  let sets = new Map<string, AnswerSet>(sources.map((source) => [source.id, loadAnswerSet(source.store, source.kind, DEFAULT_SCENARIO)]))
  let misses: ReplayMiss[] = []
  const sockets = new Set<Socket>()

  const select = (name: string): { status: number; message: string } => {
    try {
      sets = new Map(sources.map((source) => [source.id, loadAnswerSet(source.store, source.kind, name)]))
    } catch (error) {
      return { status: 400, message: error instanceof Error ? error.message : String(error) }
    }
    scenario = name
    misses = []
    return { status: 204, message: '' }
  }

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? '/', 'http://fixture.invalid')
    const body = await readBody(request)
    if (url.pathname === CONTROL_SCENARIO && request.method === 'PUT') {
      let name: unknown
      try {
        name = (JSON.parse(body.toString('utf8')) as Record<string, unknown>)['scenario']
      } catch {
        name = undefined
      }
      if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
        response.end('the body must be {"scenario": "<name>"}, a name of letters, digits, - and _')
        return
      }
      const outcome = select(name)
      response.writeHead(outcome.status, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(outcome.message)
      return
    }
    if (url.pathname === CONTROL_MISSES && request.method === 'GET') {
      const taken = misses
      misses = []
      sendJson(response, 200, taken)
      return
    }
    const [, id = '', ...rest] = url.pathname.split('/')
    const source = byId.get(id)
    if (source === undefined) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(`no data source is mounted at /${id} (the fixture server mounts ${sources.map((known) => `/${known.id}`).join(', ')})`)
      return
    }
    const key = requestKey(source.kind, { method: request.method ?? 'GET', path: `/${rest.join('/')}`, query: url.search.slice(1), body: body.toString('utf8') })
    const set = sets.get(source.id)
    const answer = set?.answers.get(key)
    if (answer?.kind === 'hold' || (answer === undefined && set?.otherwise === 'hold')) return // never answered: still loading
    if (answer === undefined) {
      misses.push({ source: source.id, scenario, request: key })
      const message = `sigma replay-miss: no recorded answer for ${key} in scenario ${scenario} of ${source.id}`
      sendJson(response, 502, source.kind === 'graphql' ? { errors: [{ message }] } : { error: message })
      return
    }
    response.writeHead(answer.status, answer.headers)
    response.end(answer.body)
  }

  const server = http.createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(`the fixture server failed: ${error instanceof Error ? error.message : String(error)}`)
    })
  })
  server.on('connection', (socket: Socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  const listen = (on: number): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(on, '127.0.0.1', () => {
        server.off('error', reject)
        resolve()
      })
    })
  const remembered = portFile === undefined ? null : rememberedPort(portFile)
  if (remembered === null) await listen(port)
  else await listen(remembered).catch(() => listen(port))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('the fixture server has no port')
  if (portFile !== undefined && address.port !== remembered) {
    try {
      mkdirSync(path.dirname(portFile), { recursive: true })
      writeFileSync(portFile, `${address.port}\n`)
    } catch {
      // Not remembered: the next run takes a free port, and Metro clears its cache for the new URL.
    }
  }
  const origin = `http://127.0.0.1:${address.port}`
  return {
    origin,
    urlOf: (id) => `${origin}/${id}`,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      }),
  }
}

/** Tells the fixture server at `origin` to answer from `scenario`; throws its reason when it cannot. */
export async function selectScenario(origin: string, scenario: string): Promise<void> {
  const answer = await fetch(`${origin}${CONTROL_SCENARIO}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scenario }) })
  if (answer.status !== 204) throw new Error(await answer.text())
}

/** Misses as a failed state names them. */
export const describeMisses = (misses: readonly ReplayMiss[]): string => misses.map((miss) => `no recorded answer for ${miss.request} (${miss.source}, scenario ${miss.scenario})`).join('; ')

/** The requests the fixture server at `origin` had no answer for since it was last asked. */
export async function takeMisses(origin: string): Promise<ReplayMiss[]> {
  const answer = await fetch(`${origin}${CONTROL_MISSES}`)
  if (!answer.ok) throw new Error(`the fixture server answered ${answer.status} for its misses`)
  return (await answer.json()) as ReplayMiss[]
}
