// ════════════════════════════════════════════════════════════════════════════
//  sigma · data · recording: a proxy between the app and a backend the owner names
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma record` (spec D7) records a data source's real answers once, so captures replay them. It
//  runs a proxy on 127.0.0.1; the owner points the app's seam at it and opens the pages; each request
//  is forwarded, as the app sent it, to the backend the owner named, and its answer is kept.
//
//  The guards:
//    • the backend is local (localhost, 127.0.0.1, [::1], *.localhost, *.test) or labelled as a test
//      environment (a dev, staging, test, qa, sandbox or preview label, as in staging.example.com; a
//      top-level domain is not a label), or listed as a dev backend in the source's `devHosts`: never
//      production;
//    • only an answer's status, content type and body are kept, never a request header, a cookie or
//      a REST request's body (its hash is the key);
//    • the backend's address is shown and stored without its user, password, query or fragment, and
//      a line about a request names its path without its query;
//    • a GraphQL source keeps GraphQL operations only (anything else is forwarded, and listed).

import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import type { DataSource } from '../setup/types.ts'
import type { StoredAnswer, StoredResponse } from './answers.ts'
import { bodyHashOf, graphqlOperationOf, requestKey } from './keys.ts'

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const TEST_ENVIRONMENT_LABELS = new Set(['dev', 'staging', 'stage', 'test', 'qa', 'sandbox', 'preview'])

/** Why Sigma refuses to record from `url`, or null when it may: see the guards above. */
export function recordingRefusal(url: string, devHosts: readonly string[]): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return `${url} is not an http:// or https:// address`
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return `${url} is not an http:// or https:// address`
  const hostname = parsed.hostname.toLowerCase()
  if (LOCAL_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost') || hostname.endsWith('.test')) return null
  if (devHosts.some((listed) => listed.toLowerCase() === hostname || listed.toLowerCase() === parsed.host.toLowerCase())) return null
  // Every label but the top-level domain, and each hyphenated part of one (api-staging).
  const labels = hostname.split('.').slice(0, -1)
  if (labels.some((label) => TEST_ENVIRONMENT_LABELS.has(label) || label.split('-').some((part) => TEST_ENVIRONMENT_LABELS.has(part)))) return null
  return `${hostname} is not a local or dev backend: Sigma records only from localhost, *.localhost, *.test, or a host labelled dev, staging, test, qa, sandbox or preview, never production. A dev backend under another name can be listed in the source's devHosts.`
}

/** `url` as it is shown and stored: without its user and password, query or fragment, which can hold secrets. */
export function recordedFrom(url: string): string {
  const parsed = new URL(url)
  return `${parsed.origin}${parsed.pathname}`
}

export type RecordingProxy = {
  /** `http://127.0.0.1:<port>`: what the app's seam points at while recording. */
  origin: string
  /** What was kept, in the order each request was first seen (a request asked again keeps its last answer), and what was forwarded but not kept, with why. */
  recorded(): { answers: StoredAnswer[]; skipped: string[] }
  close(): Promise<void>
}

/** Headers that belong to one hop, or to the body's encoding, which fetch undoes: never passed on. */
const HOP_HEADERS = new Set(['host', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'content-encoding', 'accept-encoding', 'upgrade', 'proxy-connection', 'te', 'trailer'])

const readAll = (request: IncomingMessage): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => resolve(Buffer.concat(chunks)))
    request.on('error', reject)
  })

/** What a stored answer keeps of a backend's answer: its status, content type, and body as JSON, text or base64. */
function storedResponseOf(status: number, contentType: string | null, body: Buffer): StoredResponse {
  const headers = contentType === null ? undefined : { 'content-type': contentType }
  const base = headers === undefined ? { status } : { status, headers }
  if (body.length === 0) return base
  const type = (contentType ?? '').toLowerCase()
  if (/[/+]json\b/.test(type)) {
    try {
      return { ...base, json: JSON.parse(body.toString('utf8')) as unknown }
    } catch {
      // Not JSON after all: kept as text below.
    }
  }
  const text = body.toString('utf8')
  if (type === '' || /^text\/|[/+](json|xml|javascript)\b|charset=/.test(type)) {
    if (!text.includes('�')) return { ...base, text }
  }
  return { ...base, base64: body.toString('base64') }
}

/** Starts the recording proxy for a `kind` source whose backend is `from`, on 127.0.0.1 (a free port unless `port`). */
export async function startRecordingProxy({ from, kind, port = 0 }: { from: string; kind: DataSource['kind']; port?: number }): Promise<RecordingProxy> {
  const target = new URL(from)
  const basePath = target.pathname.replace(/\/$/, '')
  const kept = new Map<string, StoredAnswer>()
  const skipped: string[] = []
  const sockets = new Set<Socket>()

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? '/', 'http://proxy.invalid')
    const body = await readAll(request)
    const method = (request.method ?? 'GET').toUpperCase()
    const relative = url.pathname === '/' ? '' : url.pathname
    const forwardTo = `${target.origin}${basePath}${relative}${url.search}`
    const headers = new Headers()
    for (const [name, value] of Object.entries(request.headers)) {
      if (value === undefined || HOP_HEADERS.has(name.toLowerCase())) continue
      for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one)
    }
    headers.set('accept-encoding', 'identity')
    const incoming = { method, path: url.pathname, query: url.search.slice(1), body: body.toString('utf8') }
    const named = `${method} ${url.pathname}`
    let answer: Response
    try {
      answer = await fetch(forwardTo, { method, headers, body: method === 'GET' || method === 'HEAD' ? undefined : body, redirect: 'manual' })
    } catch (error) {
      skipped.push(`${named}: the backend did not answer (${error instanceof Error ? error.message : String(error)})`)
      response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(`sigma record: ${target.origin}${basePath}${relative} did not answer`)
      return
    }
    const answerBody = Buffer.from(await answer.arrayBuffer())
    const passed: Record<string, string> = {}
    answer.headers.forEach((value, name) => {
      if (!HOP_HEADERS.has(name.toLowerCase())) passed[name] = value
    })
    response.writeHead(answer.status, passed)
    response.end(answerBody)

    const stored = storedResponseOf(answer.status, answer.headers.get('content-type'), answerBody)
    if (kind === 'graphql') {
      const operation = graphqlOperationOf(incoming)
      if (operation === null) {
        skipped.push(`${named}: not a GraphQL operation`)
        return
      }
      const variables = typeof operation.variables === 'object' && operation.variables !== null && !Array.isArray(operation.variables) ? (operation.variables as Record<string, unknown>) : {}
      kept.set(requestKey(kind, incoming), { request: { operation: operation.operation, variables }, response: stored })
      return
    }
    const sortedQuery = new URLSearchParams(incoming.query)
    sortedQuery.sort()
    const query = sortedQuery.toString()
    const bodySha256 = bodyHashOf(incoming.body)
    kept.set(requestKey(kind, incoming), {
      request: { method, path: url.pathname, ...(query === '' ? {} : { query }), ...(bodySha256 === null ? {} : { bodySha256 }) },
      response: stored,
    })
  }

  const server = http.createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(`sigma record failed: ${error instanceof Error ? error.message : String(error)}`)
    })
  })
  server.on('connection', (socket: Socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('the recording proxy has no port')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    recorded: () => ({ answers: [...kept.values()], skipped: [...skipped] }),
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      }),
  }
}
