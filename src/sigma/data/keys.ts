// ════════════════════════════════════════════════════════════════════════════
//  sigma · data · the key of a request, the same when it is recorded and when it is replayed
// ════════════════════════════════════════════════════════════════════════════
//
//  A recorded answer is found again by its request's key (spec D7):
//    • GraphQL: the operation's name and its variables, in canonical JSON (keys sorted at every
//      depth), so `{id, locale}` and `{locale, id}` are one request. The name is the body's
//      `operationName`, else the first one the document declares; an anonymous document is named by
//      a hash of its text. A GET carries the same in its query string.
//    • REST (any other protocol over HTTP): the method, the path from the seam's base URL, the query
//      with its parameters sorted, and a hash of the body (canonical JSON when it is JSON).
//  The key is also how a request is named to a person: a replay miss quotes it.

import { createHash } from 'node:crypto'
import type { DataSource } from '../setup/types.ts'

/** A request as the fixture server or the recording proxy receives it: the path from the seam's base URL, the raw query string (no `?`) and body. */
export type IncomingRequest = { method: string; path: string; query: string; body: string }

const sha256Hex = (text: string): string => createHash('sha256').update(text).digest('hex')

/** `value` as JSON with every object's keys sorted, at any depth. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

const parseJsonOrNull = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The operation a GraphQL document declares first, or its anonymous name. */
const operationOfDocument = (document: string): string => {
  const named = /\b(?:query|mutation|subscription)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(document)?.[1]
  return named ?? `(anonymous ${sha256Hex(document.trim().replace(/\s+/g, ' ')).slice(0, 8)})`
}

/** The key of a GraphQL operation named `operation`, with `variables`. */
export const graphqlKey = (operation: string, variables: unknown): string => `graphql ${operation} ${canonicalJson(variables ?? {})}`

/** The key of a REST request; `bodyHash` is the first 16 hex of the canonical body's sha256, or null for no body. */
export const restKey = (method: string, path: string, query: string, bodyHash: string | null): string => {
  const sorted = new URLSearchParams(query)
  sorted.sort()
  const search = sorted.toString()
  return `${method.toUpperCase()} ${path === '' ? '/' : path}${search === '' ? '' : `?${search}`}${bodyHash === null ? '' : ` body:${bodyHash}`}`
}

/** The hash a REST key carries for `body`: canonical JSON when it parses, the text as it is otherwise; null when there is none. */
export const bodyHashOf = (body: unknown): string | null => {
  if (body === undefined || body === null || body === '') return null
  if (typeof body === 'string') {
    const parsed = parseJsonOrNull(body)
    return sha256Hex(parsed === undefined ? body : canonicalJson(parsed)).slice(0, 16)
  }
  return sha256Hex(canonicalJson(body)).slice(0, 16)
}

/** What a GraphQL request carries: its operation and variables, from a POST's JSON body or a GET's query; null when it is not one. */
export function graphqlOperationOf(request: IncomingRequest): { operation: string; variables: unknown } | null {
  let fields: Record<string, unknown> | null = null
  if (request.method.toUpperCase() === 'GET') {
    const params = new URLSearchParams(request.query)
    const variables = params.get('variables')
    fields = { query: params.get('query'), operationName: params.get('operationName'), variables: variables === null ? {} : parseJsonOrNull(variables) }
  } else {
    const parsed = parseJsonOrNull(request.body)
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) fields = parsed as Record<string, unknown>
  }
  if (fields === null || typeof fields['query'] !== 'string') return null
  const operation = typeof fields['operationName'] === 'string' && fields['operationName'] !== '' ? fields['operationName'] : operationOfDocument(fields['query'])
  return { operation, variables: fields['variables'] ?? {} }
}

/** The key of `request` to a source of `kind`: a GraphQL source keys by operation, any other by REST's rule (as does a GraphQL source's request that carries no document). */
export function requestKey(kind: DataSource['kind'], request: IncomingRequest): string {
  if (kind === 'graphql') {
    const operation = graphqlOperationOf(request)
    if (operation !== null) return graphqlKey(operation.operation, operation.variables)
  }
  return restKey(request.method, request.path, request.query, bodyHashOf(request.body))
}
