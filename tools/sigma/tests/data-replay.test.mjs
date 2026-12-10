// grimoire · tests for replayed data (spec D7): a request's key (GraphQL by operation and variables,
// REST by method, path, query and body), a scenario's answers (its own over the default set), and
// the fixture server a capture points the app's seam at: it answers what was recorded, holds what
// is still loading, and names every request it has no answer for.
//   Run:  node tools/sigma/tests/data-replay.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const writeAnswers = (store, scenario, value) => {
  mkdirSync(path.join(store, scenario), { recursive: true })
  writeFileSync(path.join(store, scenario, 'answers.json'), `${JSON.stringify(value, null, 2)}\n`)
}

const GUILD = { name: 'Sunset walk', participantCount: 3 }

/** A GraphQL source and a REST one, with a default set and three scenarios over it. */
const stores = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-replay-'))
  const graphql = path.join(root, 'api-graphql')
  const rest = path.join(root, 'cms')
  writeAnswers(graphql, 'default', {
    answers: [
      { request: { operation: 'Guild', variables: { id: 'o1', locale: 'en' } }, response: { status: 200, json: { data: { guild: GUILD } } } },
      { request: { operation: 'Viewer', variables: {} }, response: { status: 200, json: { data: { viewer: null } } } },
    ],
  })
  writeAnswers(graphql, 'empty', { answers: [{ request: { operation: 'Guild', variables: { locale: 'en', id: 'o1' } }, response: { status: 200, json: { data: { guild: null } } } }] })
  writeAnswers(graphql, 'error', { answers: [{ request: { operation: 'Guild', variables: { id: 'o1', locale: 'en' } }, response: { status: 500, text: 'boom' } }] })
  writeAnswers(graphql, 'loading', { otherwise: 'hold', answers: [] })
  writeAnswers(rest, 'default', {
    answers: [
      { request: { method: 'GET', path: '/v1/posts', query: 'b=2&a=1' }, response: { status: 200, json: [{ title: 'First' }] } },
      { request: { method: 'POST', path: '/v1/search', body: { q: 'walk', page: 1 } }, response: { status: 200, headers: { 'content-type': 'application/vnd.cms+json' }, text: '{"hits":1}' } },
    ],
  })
  return { root, graphql, rest }
}

test('a GraphQL key is the operation and its variables in canonical order; a REST key is method, path, sorted query and the body hash', () => {
  assert.equal(sigma.requestKey('graphql', { method: 'POST', path: '/', query: '', body: JSON.stringify({ query: 'query Guild($id: ID!) { guild(id: $id) { name } }', variables: { b: [2, { y: 1, x: 0 }], a: 1 } }) }), 'graphql Guild {"a":1,"b":[2,{"x":0,"y":1}]}')
  assert.equal(sigma.requestKey('graphql', { method: 'POST', path: '/', query: '', body: JSON.stringify({ operationName: 'Named', query: 'query Other { x }' }) }), 'graphql Named {}')
  assert.equal(sigma.requestKey('graphql', { method: 'GET', path: '/', query: 'query=query%20Me%20%7B%20me%20%7D&variables=%7B%22z%22%3A1%7D', body: '' }), 'graphql Me {"z":1}')
  assert.equal(sigma.requestKey('graphql', { method: 'POST', path: '/', query: '', body: JSON.stringify({ query: '{ me { id } }' }) }), 'graphql (anonymous c53d78fa) {}')
  assert.equal(sigma.requestKey('http', { method: 'get', path: '/v1/posts', query: 'b=2&a=1', body: '' }), 'GET /v1/posts?a=1&b=2')
  assert.equal(sigma.requestKey('http', { method: 'POST', path: '/v1/search', query: '', body: '{"page":1,"q":"walk"}' }), 'POST /v1/search body:bbd4cc666967b857')
  // The body is hashed in canonical form: the same JSON in another key order is the same request.
  assert.equal(sigma.requestKey('http', { method: 'POST', path: '/v1/search', query: '', body: '{"q":"walk","page":1}' }), 'POST /v1/search body:bbd4cc666967b857')
})

test("a scenario's answers are its own over the default set, and what it says about the rest", () => {
  const { graphql } = stores()
  const empty = sigma.loadAnswerSet(graphql, 'graphql', 'empty')
  assert.deepEqual([...empty.answers.keys()].sort(), ['graphql Guild {"id":"o1","locale":"en"}', 'graphql Viewer {}'])
  assert.deepEqual(empty.answers.get('graphql Guild {"id":"o1","locale":"en"}'), { kind: 'answer', status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from('{"data":{"guild":null}}') })
  assert.equal(empty.otherwise, 'miss')
  const loading = sigma.loadAnswerSet(graphql, 'graphql', 'loading')
  assert.equal(loading.otherwise, 'hold')
  assert.equal(loading.answers.size, 0)
  // A scenario no folder holds is the default set alone.
  assert.deepEqual([...sigma.loadAnswerSet(graphql, 'graphql', 'filled').answers.keys()].sort(), ['graphql Guild {"id":"o1","locale":"en"}', 'graphql Viewer {}'])
})

test('an answers file is checked, naming every problem', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-replay-bad-'))
  writeAnswers(root, 'default', { otherwise: 'later', answers: [{ request: { operation: 'Guild' }, response: { status: 'ok', json: 1, text: 'x' } }, { request: { method: 'GET' }, hold: 'yes' }], extra: 1 })
  assert.throws(() => sigma.loadAnswerSet(root, 'graphql', 'default'), {
    message: [
      `${path.join(root, 'default', 'answers.json')} is not a valid answers file:`,
      "  otherwise must be 'default' or 'hold'",
      '  extra is not a setting',
      '  answers[0].request.variables must be an object',
      '  answers[0].response.status must be a whole number from 100 to 599',
      '  answers[0].response holds more than one of json, text, base64',
      '  answers[1].request.operation must be a string',
      '  answers[1].request.variables must be an object',
      '  answers[1].request.method is not a setting',
      '  answers[1].hold must be true',
      '  answers[1] needs a response or hold: true',
    ].join('\n'),
  })
})

test('a scenario name the fixture server refuses, and an answers file it cannot read, are named', { timeout: 20000 }, async () => {
  const { graphql } = stores()
  writeAnswers(graphql, 'broken', { answers: 'none' })
  const server = await sigma.startFixtureServer({ sources: [{ id: 'api-graphql', kind: 'graphql', store: graphql }] })
  try {
    await assert.rejects(sigma.selectScenario(server.origin, '../etc'), { message: 'the body must be {"scenario": "<name>"}, a name of letters, digits, - and _' })
    await assert.rejects(sigma.selectScenario(server.origin, 'broken'), { message: `${path.join(graphql, 'broken', 'answers.json')} is not a valid answers file:\n  answers must be a list` })
  } finally {
    await server.close()
  }
})

test('the fixture server replays the selected scenario, holds a loading one, and names each miss', { timeout: 20000 }, async () => {
  const { graphql, rest } = stores()
  const server = await sigma.startFixtureServer({
    sources: [
      { id: 'api-graphql', kind: 'graphql', store: graphql },
      { id: 'cms', kind: 'http', store: rest },
    ],
  })
  try {
    assert.match(server.origin, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.equal(server.urlOf('api-graphql'), `${server.origin}/api-graphql`)
    const ask = (variables) =>
      fetch(server.urlOf('api-graphql'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'query Guild($id: ID!, $locale: String) { guild(id: $id) { name } }', variables }) })

    await sigma.selectScenario(server.origin, 'default')
    const filled = await ask({ locale: 'en', id: 'o1' })
    assert.equal(filled.status, 200)
    assert.equal(filled.headers.get('content-type'), 'application/json')
    assert.deepEqual(await filled.json(), { data: { guild: GUILD } })
    const posts = await fetch(`${server.urlOf('cms')}/v1/posts?a=1&b=2`)
    assert.deepEqual(await posts.json(), [{ title: 'First' }])
    const search = await fetch(`${server.urlOf('cms')}/v1/search`, { method: 'POST', body: '{"page":1,"q":"walk"}' })
    assert.equal(search.headers.get('content-type'), 'application/vnd.cms+json')
    assert.equal(await search.text(), '{"hits":1}')
    assert.deepEqual(await sigma.takeMisses(server.origin), [])

    await sigma.selectScenario(server.origin, 'empty')
    assert.deepEqual(await (await ask({ id: 'o1', locale: 'en' })).json(), { data: { guild: null } })
    const missed = await ask({ id: 'o2', locale: 'en' })
    assert.equal(missed.status, 502)
    assert.deepEqual(await missed.json(), { errors: [{ message: 'sigma replay-miss: no recorded answer for graphql Guild {"id":"o2","locale":"en"} in scenario empty of api-graphql' }] })
    await fetch(`${server.urlOf('cms')}/v1/drafts`)
    assert.deepEqual(await sigma.takeMisses(server.origin), [
      { source: 'api-graphql', scenario: 'empty', request: 'graphql Guild {"id":"o2","locale":"en"}' },
      { source: 'cms', scenario: 'empty', request: 'GET /v1/drafts' },
    ])
    // Taken once: the list starts again.
    assert.deepEqual(await sigma.takeMisses(server.origin), [])

    await sigma.selectScenario(server.origin, 'error')
    const failed = await ask({ id: 'o1', locale: 'en' })
    assert.equal(failed.status, 500)
    assert.equal(await failed.text(), 'boom')

    await sigma.selectScenario(server.origin, 'loading')
    const held = await Promise.race([ask({ id: 'o1', locale: 'en' }).then(() => 'answered', () => 'closed'), new Promise((resolve) => setTimeout(() => resolve('held'), 500))])
    assert.equal(held, 'held')

    // A scenario no source has a folder for is the default set alone.
    await sigma.selectScenario(server.origin, 'filled')
    assert.deepEqual(await (await ask({ id: 'o1', locale: 'en' })).json(), { data: { guild: GUILD } })
  } finally {
    // Closing ends the held request too.
    await server.close()
  }
})

test('with a port file, the fixture server takes the port it had last time, so the seam URL stays the same; a port taken since gives a new one, remembered', async () => {
  const { graphql } = stores()
  const portFile = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-replay-port-')), 'metro-routes', 'fixture-port')
  const sources = [{ id: 'api-graphql', kind: 'graphql', store: graphql }]
  const first = await sigma.startFixtureServer({ sources, portFile })
  const port = Number(new URL(first.origin).port)
  await first.close()
  assert.equal(readFileSync(portFile, 'utf8'), `${port}\n`)

  const second = await sigma.startFixtureServer({ sources, portFile })
  assert.equal(second.origin, `http://127.0.0.1:${port}`)
  await second.close()

  const holder = createServer()
  await new Promise((resolve) => holder.listen(port, '127.0.0.1', resolve))
  try {
    const third = await sigma.startFixtureServer({ sources, portFile })
    const moved = Number(new URL(third.origin).port)
    await third.close()
    assert.notEqual(moved, port)
    assert.equal(readFileSync(portFile, 'utf8'), `${moved}\n`)
  } finally {
    await new Promise((resolve) => holder.close(resolve))
  }
})

test('a port file that holds no port is ignored: the server takes a free port and remembers it', async () => {
  const { graphql } = stores()
  const portFile = path.join(mkdtempSync(path.join(tmpdir(), 'sigma-replay-port-')), 'fixture-port')
  writeFileSync(portFile, 'not a port\n')
  const server = await sigma.startFixtureServer({ sources: [{ id: 'api-graphql', kind: 'graphql', store: graphql }], portFile })
  await server.close()
  assert.equal(readFileSync(portFile, 'utf8'), `${new URL(server.origin).port}\n`)
})
