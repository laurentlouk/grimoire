// ════════════════════════════════════════════════════════════════════════════
//  sigma · data · the answers a source gives in one scenario, as stored on disk
// ════════════════════════════════════════════════════════════════════════════
//
//  A source's store (the folder the owner chose at setup, spec D7) holds one folder per scenario,
//  each with an `answers.json`:
//
//    <store>/default/answers.json   what the source answers unless a scenario says otherwise
//    <store>/empty/answers.json     a scenario: its answers win over the default set's
//    <store>/loading/answers.json   `"otherwise": "hold"`: what it does not list never answers
//
//  {
//    "otherwise": "default",                       // or "hold"; "default" when left out
//    "recorded": { "from": "http://localhost:8080/graphql", "at": "2026-12-04T10:00:00.000Z" },
//    "answers": [
//      { "request": { "operation": "Orbit", "variables": { "id": "o1" } },          // a GraphQL source
//        "response": { "status": 200, "json": { "data": { "orbit": null } } } },
//      { "request": { "method": "GET", "path": "/v1/posts", "query": "a=1" },        // any other source
//        "response": { "status": 500, "text": "boom" } },
//      { "request": { "method": "POST", "path": "/v1/search", "bodySha256": "bbd4cc666967b857" }, "hold": true }
//    ]
//  }
//
//  A response's body is one of `json`, `text` (UTF-8) or `base64`, or none. A REST request names
//  its body by `body` (hand-written) or `bodySha256` (the recorder keeps the hash, never the body).
//  The recorder writes this file, and a person can write one by hand: it is checked as strictly as
//  a config, naming every problem.

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { DataSource } from '../setup/types.ts'
import { bodyHashOf, graphqlKey, restKey } from './keys.ts'

export type StoredGraphqlRequest = { operation: string; variables: Record<string, unknown> }
export type StoredRestRequest = { method: string; path: string; query?: string; body?: unknown; bodySha256?: string }
export type StoredResponse = { status: number; headers?: Record<string, string>; json?: unknown; text?: string; base64?: string }
export type StoredAnswer = { request: StoredGraphqlRequest | StoredRestRequest; response?: StoredResponse; hold?: true }
export type AnswersFile = { otherwise?: 'default' | 'hold'; recorded?: { from: string; at: string }; answers: StoredAnswer[] }

/** What the fixture server does for one request: answer it, or never answer (still loading). */
export type Answer = { kind: 'answer'; status: number; headers: Record<string, string>; body: Buffer } | { kind: 'hold' }

/** A scenario's answers by request key, and what it does for a request it does not list. */
export type AnswerSet = { answers: Map<string, Answer>; otherwise: 'miss' | 'hold' }

export const DEFAULT_SCENARIO = 'default'
export const ANSWERS_FILE = 'answers.json'

const isPlainRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Every problem `value` has as an answers file of a `kind` source. */
function answersFileProblems(value: unknown, kind: DataSource['kind']): string[] {
  if (!isPlainRecord(value)) return ['the file must hold an object']
  const problems: string[] = []
  const otherwise = value['otherwise']
  if (otherwise !== undefined && otherwise !== 'default' && otherwise !== 'hold') problems.push("otherwise must be 'default' or 'hold'")
  const recorded = value['recorded']
  if (recorded !== undefined && !(isPlainRecord(recorded) && typeof recorded['from'] === 'string' && typeof recorded['at'] === 'string')) problems.push('recorded must be { from, at }, two strings')
  for (const key of Object.keys(value)) if (!['otherwise', 'recorded', 'answers'].includes(key) && !key.startsWith('$')) problems.push(`${key} is not a setting`)
  const answers = value['answers']
  if (!Array.isArray(answers)) return [...problems, 'answers must be a list']
  answers.forEach((entry: unknown, index: number) => {
    const at = `answers[${index}]`
    if (!isPlainRecord(entry)) return problems.push(`${at} must be an object`)
    for (const key of Object.keys(entry)) if (!['request', 'response', 'hold'].includes(key) && !key.startsWith('$')) problems.push(`${at}.${key} is not a setting`)
    const request = entry['request']
    if (!isPlainRecord(request)) problems.push(`${at}.request must be an object`)
    else if (kind === 'graphql') {
      if (typeof request['operation'] !== 'string' || request['operation'] === '') problems.push(`${at}.request.operation must be a string`)
      if (!isPlainRecord(request['variables'])) problems.push(`${at}.request.variables must be an object`)
      for (const key of Object.keys(request)) if (!['operation', 'variables'].includes(key) && !key.startsWith('$')) problems.push(`${at}.request.${key} is not a setting`)
    } else {
      if (typeof request['method'] !== 'string' || !/^[A-Za-z]+$/.test(request['method'])) problems.push(`${at}.request.method must be an HTTP method`)
      if (typeof request['path'] !== 'string' || !request['path'].startsWith('/')) problems.push(`${at}.request.path must start with '/'`)
      if (request['query'] !== undefined && typeof request['query'] !== 'string') problems.push(`${at}.request.query must be a string`)
      if (request['bodySha256'] !== undefined && !(typeof request['bodySha256'] === 'string' && /^[0-9a-f]{16}$/.test(request['bodySha256']))) problems.push(`${at}.request.bodySha256 must be 16 hex digits`)
      if (request['body'] !== undefined && request['bodySha256'] !== undefined) problems.push(`${at}.request holds both body and bodySha256`)
      for (const key of Object.keys(request)) if (!['method', 'path', 'query', 'body', 'bodySha256'].includes(key) && !key.startsWith('$')) problems.push(`${at}.request.${key} is not a setting`)
    }
    const response = entry['response']
    if (response !== undefined) {
      if (!isPlainRecord(response)) problems.push(`${at}.response must be an object`)
      else {
        const status = response['status']
        if (!(typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599)) problems.push(`${at}.response.status must be a whole number from 100 to 599`)
        const headers = response['headers']
        if (headers !== undefined && !(isPlainRecord(headers) && Object.values(headers).every((inner) => typeof inner === 'string'))) problems.push(`${at}.response.headers must be an object of strings`)
        const bodies = ['json', 'text', 'base64'].filter((key) => response[key] !== undefined)
        if (bodies.length > 1) problems.push(`${at}.response holds more than one of json, text, base64`)
        for (const key of ['text', 'base64']) if (response[key] !== undefined && typeof response[key] !== 'string') problems.push(`${at}.response.${key} must be a string`)
        for (const key of Object.keys(response)) if (!['status', 'headers', 'json', 'text', 'base64'].includes(key) && !key.startsWith('$')) problems.push(`${at}.response.${key} is not a setting`)
      }
    }
    const hold = entry['hold']
    if (hold !== undefined && hold !== true) problems.push(`${at}.hold must be true`)
    if (response === undefined && hold !== true) problems.push(`${at} needs a response or hold: true`)
    if (response !== undefined && hold === true) problems.push(`${at} holds both a response and hold: true`)
    return undefined
  })
  return problems
}

/** The key a stored request is found by: the one keys.ts gives the live request. */
export function storedRequestKey(request: StoredAnswer['request']): string {
  if ('operation' in request) return graphqlKey(request.operation, request.variables)
  return restKey(request.method, request.path, request.query ?? '', request.bodySha256 ?? bodyHashOf(request.body))
}

const DEFAULT_CONTENT_TYPE = { json: 'application/json', text: 'text/plain; charset=utf-8', base64: 'application/octet-stream' }

/** The answer a stored response stands for: its headers lower-cased, a content type given when it names none. */
function answerOf(response: StoredResponse): Answer {
  const headers = Object.fromEntries(Object.entries(response.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]))
  const body =
    response.json !== undefined
      ? Buffer.from(JSON.stringify(response.json))
      : response.text !== undefined
        ? Buffer.from(response.text, 'utf8')
        : response.base64 !== undefined
          ? Buffer.from(response.base64, 'base64')
          : Buffer.alloc(0)
  const kind = response.json !== undefined ? 'json' : response.text !== undefined ? 'text' : response.base64 !== undefined ? 'base64' : null
  if (kind !== null && headers['content-type'] === undefined) headers['content-type'] = DEFAULT_CONTENT_TYPE[kind]
  return { kind: 'answer', status: response.status, headers, body }
}

/** Reads and checks the answers file at `file`, for a `kind` source; null when there is none. */
export function readAnswersFile(file: string, kind: DataSource['kind']): AnswersFile | null {
  if (!existsSync(file)) return null
  let value: unknown
  try {
    value = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file} is not JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  const problems = answersFileProblems(value, kind)
  if (problems.length > 0) throw new Error(`${file} is not a valid answers file:\n  ${problems.join('\n  ')}`)
  return value as AnswersFile
}

const answersByKey = (file: AnswersFile | null): Map<string, Answer> =>
  new Map((file?.answers ?? []).map((entry): [string, Answer] => [storedRequestKey(entry.request), entry.hold === true || entry.response === undefined ? { kind: 'hold' } : answerOf(entry.response)]))

/** Whether the store holds `scenario`'s answers file. */
export const holdsScenario = (store: string, scenario: string): boolean => existsSync(path.join(store, scenario, ANSWERS_FILE))

/**
 * What a source answers in `scenario`: its own answers over the default set's, or, when it says
 * `"otherwise": "hold"`, its own alone with every other request held. A scenario the store has no
 * folder for is the default set alone.
 */
export function loadAnswerSet(store: string, kind: DataSource['kind'], scenario: string): AnswerSet {
  const base = readAnswersFile(path.join(store, DEFAULT_SCENARIO, ANSWERS_FILE), kind)
  const own = scenario === DEFAULT_SCENARIO ? base : readAnswersFile(path.join(store, scenario, ANSWERS_FILE), kind)
  if (own?.otherwise === 'hold') return { answers: answersByKey(own), otherwise: 'hold' }
  if (scenario === DEFAULT_SCENARIO || own === null) return { answers: answersByKey(base), otherwise: 'miss' }
  return { answers: new Map([...answersByKey(base), ...answersByKey(own)]), otherwise: 'miss' }
}
