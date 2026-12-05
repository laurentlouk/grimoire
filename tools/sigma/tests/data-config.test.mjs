// grimoire · tests for the data decisions the hub's sigma block holds per app (spec D7): which
// discovered sources carry data, the seam Sigma can point at its fixture server, each source's
// stable name, and the block checked strictly, naming every problem.
//   Run:  node tools/sigma/tests/data-config.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const source = (kind, client, seam, files = ['src/x.ts']) => ({ kind, client, seam, files })

test('a data source is a client or SDK, or a GraphQL endpoint; an env var read with fetch that is not GraphQL is a link', () => {
  assert.equal(sigma.isDataSource(source('graphql', null, ['API_GRAPHQL_URL'])), true)
  assert.equal(sigma.isDataSource(source('sanity', 'next-sanity', [])), true)
  assert.equal(sigma.isDataSource(source('http', null, ['NEXT_PUBLIC_APP_STORE_URL'])), false)
})

test('the seam is the env var holding the address; an SDK reached by project id has none, nor does gRPC', () => {
  assert.equal(sigma.redirectSeamOf(source('graphql', null, ['API_GRAPHQL_URL'])), 'API_GRAPHQL_URL')
  assert.equal(sigma.redirectSeamOf(source('graphql', '@tanstack/react-query', ['EXPO_PUBLIC_GRAPHQL_API'])), 'EXPO_PUBLIC_GRAPHQL_API')
  assert.equal(sigma.redirectSeamOf(source('http', 'axios', ['API_TIMEOUT', 'NEXT_PUBLIC_API_BASE_URL'])), 'NEXT_PUBLIC_API_BASE_URL')
  assert.equal(sigma.redirectSeamOf(source('sanity', 'next-sanity', ['NEXT_PUBLIC_SANITY_DATASET', 'NEXT_PUBLIC_SANITY_PROJECT_ID'])), null)
  assert.equal(sigma.redirectSeamOf(source('sanity', 'next-sanity', ['NEXT_PUBLIC_SANITY_API_HOST', 'NEXT_PUBLIC_SANITY_PROJECT_ID'])), 'NEXT_PUBLIC_SANITY_API_HOST')
  assert.equal(sigma.redirectSeamOf(source('grpc', 'modules/stream-grpc', ['GRPC_URL'])), null)
  assert.equal(sigma.redirectSeamOf(source('firebase', 'firebase', ['NEXT_PUBLIC_FIREBASE_URL'])), null)
})

test("a source's name comes from its seam, else its client, else its kind", () => {
  assert.equal(sigma.dataSourceId(source('graphql', null, ['API_GRAPHQL_URL'])), 'api-graphql')
  assert.equal(sigma.dataSourceId(source('graphql', '@tanstack/react-query', ['EXPO_PUBLIC_GRAPHQL_API'])), 'graphql-api')
  assert.equal(sigma.dataSourceId(source('sanity', 'next-sanity', ['NEXT_PUBLIC_SANITY_PROJECT_ID'])), 'next-sanity')
  assert.equal(sigma.dataSourceId(source('sanity', '@sanity/client', [])), 'client')
  assert.equal(sigma.dataSourceId(source('grpc', 'modules/stream-grpc', [])), 'stream-grpc')
})

test('a source without a seam is reported with what it would need', () => {
  assert.equal(
    sigma.noSeamAdvice(source('sanity', 'next-sanity', ['NEXT_PUBLIC_SANITY_DATASET'], ['src/sanity/client.ts'])),
    "no seam: the Sanity client finds its API from its project id (NEXT_PUBLIC_SANITY_DATASET), so its address cannot be pointed elsewhere. It would need `apiHost` read from an env var (e.g. NEXT_PUBLIC_SANITY_API_HOST) with `useProjectHostname: false` in its createClient call (src/sanity/client.ts); the app's owner decides",
  )
  assert.equal(sigma.noSeamAdvice(source('grpc', 'modules/stream-grpc', [])), 'no seam: a gRPC stream is not replayed by the fixture server (an HTTP one); its screens stay on Storybook states')
})

test('the data block is checked, naming every problem', () => {
  const good = { kind: 'graphql', seam: 'API_GRAPHQL_URL', consent: true, from: null, store: 'sigma/site/data/api-graphql', include: true, devHosts: [], redact: [{ path: '$.data.users[*].email', replace: 'x@example.invalid' }, { pattern: '\\d{3}', replace: '000' }], $comment: 'kept out' }
  assert.deepEqual(sigma.parseDataBlock({ 'api-graphql': good }, 'sigma.apps[0].data'), { 'api-graphql': { kind: 'graphql', seam: 'API_GRAPHQL_URL', consent: true, from: null, store: 'sigma/site/data/api-graphql', include: true, devHosts: [], redact: good.redact } })
  assert.deepEqual(sigma.parseDataBlock(undefined, 'sigma.apps[0].data'), {})
  assert.throws(
    () =>
      sigma.parseDataBlock(
        {
          'Bad Name': {},
          cms: { kind: 'rest', seam: 'lower', consent: 'yes', include: true, from: 3, store: '', devHosts: [''], redact: [{ path: 'data.x', pattern: 'a', replace: 1 }, { pattern: '(' , replace: '' }, 'x'], extra: true },
          other: { kind: 'http', seam: null, consent: false, include: true, from: null, store: 's', devHosts: [], redact: [] },
        },
        'sigma.apps[1].data',
      ),
    {
      message: [
        "the hub's sigma block is not valid:",
        "  sigma.apps[1].data.Bad Name: a source's name is lower-case letters, digits and -",
        '  sigma.apps[1].data.cms.kind must be one of graphql, http, sanity, firebase, grpc',
        "  sigma.apps[1].data.cms.seam must be an env var's name, or null",
        '  sigma.apps[1].data.cms.consent must be true or false',
        '  sigma.apps[1].data.cms.from must be an address, or null',
        '  sigma.apps[1].data.cms.store must be a folder',
        '  sigma.apps[1].data.cms.devHosts must be a list of host names',
        '  sigma.apps[1].data.cms.redact[0] names one of path or pattern',
        '  sigma.apps[1].data.cms.redact[0].path must be a path like $.data.user.email or $.data.users[*].email',
        '  sigma.apps[1].data.cms.redact[0].replace must be a string',
        '  sigma.apps[1].data.cms.redact[1].pattern is not a regular expression',
        '  sigma.apps[1].data.cms.redact[2] must be an object',
        '  sigma.apps[1].data.cms.extra is not a setting',
        "  sigma.apps[1].data.other.include needs consent: a source is replayed only after the owner's yes",
      ].join('\n'),
    },
  )
})
