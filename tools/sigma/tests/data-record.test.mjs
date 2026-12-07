// grimoire · tests for recording a data source (spec D7): only from a local or dev backend the owner
// names, only after the owner's yes in the hub's config, through a proxy that keeps what the backend
// answered; personal data is scanned for, redacted by the owner's rules, and blocks the write until
// accepted. Recording is tested against a local fake backend only, never a real one.
//   Run:  node tools/sigma/tests/data-record.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describeGrowth, growth } from './growth.mjs'
import { SIGMA, sigma } from './support.mjs'

test('a recording targets only a local host, a host labelled dev, staging, test, qa, sandbox or preview, or one the config lists', () => {
  const allowed = [
    'http://localhost:8080/graphql',
    'http://127.0.0.1:4000',
    'http://[::1]:3000/api',
    'http://api.localhost/graphql',
    'https://backend.test/graphql',
    'https://staging.example.com/graphql',
    'https://api.dev.example.com',
    'https://api-staging.example.com/v1',
    'https://qa.example.org',
    'https://sandbox.example.org',
    'https://preview.example.org',
  ]
  for (const url of allowed) assert.equal(sigma.recordingRefusal(url, []), null, url)
  assert.equal(sigma.recordingRefusal('https://api.example.com/graphql', ['api.example.com']), null)
  assert.equal(
    sigma.recordingRefusal('https://api.example.com/graphql', []),
    'api.example.com is not a local or dev backend: Sigma records only from localhost, *.localhost, *.test, or a host labelled dev, staging, test, qa, sandbox or preview, never production. A dev backend under another name can be listed in the source\'s devHosts.',
  )
  // A top-level domain is not a label: example.dev is not a dev backend.
  assert.match(sigma.recordingRefusal('https://example.dev/graphql', []), /^example\.dev is not a local or dev backend/)
  assert.match(sigma.recordingRefusal('https://developer.example.com', []), /^developer\.example\.com is not/)
  assert.equal(sigma.recordingRefusal('ftp://localhost/x', []), 'ftp://localhost/x is not an http:// or https:// address')
  assert.equal(sigma.recordingRefusal('not a url', []), 'not a url is not an http:// or https:// address')
})

const ANSWERS = [
  {
    request: { operation: 'Profile', variables: { id: 'p1', phone: '+33 6 12 34 56 78' } },
    response: {
      status: 200,
      json: {
        data: {
          profile: {
            name: 'Ada',
            email: 'ada@mailbox.fr',
            friends: [{ email: 'bob@mailbox.fr', city: 'Lyon' }],
            session: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwMSJ9.c2lnbmF0dXJlLXZhbHVl',
            home: '12 rue de la Paix, Paris',
            apiKey: 'abc',
          },
        },
      },
    },
  },
  { request: { method: 'GET', path: '/v1/me', query: 'contact=bob%40mailbox.fr' }, response: { status: 200, text: 'Call 06 12 34 56 78 or visit 221B Baker Street. key AKIAABCDEFGHIJKLMNOP' } },
]

test('the scan finds emails, phone numbers, tokens, keys and street addresses in requests and answers', () => {
  assert.deepEqual(sigma.scanForPersonalData(ANSWERS), [
    { answer: 'graphql Profile {"id":"p1","phone":"+33 6 12 34 56 78"}', where: 'request', path: '$.variables.phone', kind: 'phone', sample: '+3… (17 characters)' },
    { answer: 'graphql Profile {"id":"p1","phone":"+33 6 12 34 56 78"}', where: 'response', path: '$.data.profile.email', kind: 'email', sample: 'ad… (14 characters)' },
    { answer: 'graphql Profile {"id":"p1","phone":"+33 6 12 34 56 78"}', where: 'response', path: '$.data.profile.friends[0].email', kind: 'email', sample: 'bo… (14 characters)' },
    { answer: 'graphql Profile {"id":"p1","phone":"+33 6 12 34 56 78"}', where: 'response', path: '$.data.profile.session', kind: 'token', sample: 'ey… (58 characters)' },
    { answer: 'graphql Profile {"id":"p1","phone":"+33 6 12 34 56 78"}', where: 'response', path: '$.data.profile.home', kind: 'address', sample: '12… (17 characters)' },
    { answer: 'graphql Profile {"id":"p1","phone":"+33 6 12 34 56 78"}', where: 'response', path: '$.data.profile.apiKey', kind: 'key', sample: 'ab… (3 characters)' },
    { answer: 'GET /v1/me?contact=bob%40mailbox.fr', where: 'request', path: '$query.contact', kind: 'email', sample: 'bo… (14 characters)' },
    { answer: 'GET /v1/me?contact=bob%40mailbox.fr', where: 'response', path: '$text', kind: 'phone', sample: '06… (14 characters)' },
    { answer: 'GET /v1/me?contact=bob%40mailbox.fr', where: 'response', path: '$text', kind: 'address', sample: '22… (17 characters)' },
    { answer: 'GET /v1/me?contact=bob%40mailbox.fr', where: 'response', path: '$text', kind: 'key', sample: 'AK… (20 characters)' },
  ])
})

test("redaction rules replace a value by its path, or every match of a pattern, in the answers only", () => {
  const rules = [
    { path: '$.data.profile.email', replace: 'someone@example.invalid' },
    { path: '$.data.profile.friends[*].email', replace: 'friend@example.invalid' },
    { path: '$.data.profile.session', replace: 'token' },
    { pattern: '\\d+ rue [^,]+', replace: 'somewhere' },
    { pattern: 'AKIA[0-9A-Z]{16}', replace: 'AKIA-REDACTED' },
    { pattern: '0\\d( \\d\\d){4}', replace: '00 00 00 00 00' },
    { pattern: '221B Baker Street', replace: 'a street' },
    { path: '$.data.profile.apiKey', replace: '' },
  ]
  const redacted = sigma.redactAnswers(ANSWERS, rules)
  assert.deepEqual(redacted, [
    {
      request: { operation: 'Profile', variables: { id: 'p1', phone: '+33 6 12 34 56 78' } },
      response: {
        status: 200,
        json: { data: { profile: { name: 'Ada', email: 'someone@example.invalid', friends: [{ email: 'friend@example.invalid', city: 'Lyon' }], session: 'token', home: 'somewhere, Paris', apiKey: '' } } },
      },
    },
    { request: { method: 'GET', path: '/v1/me', query: 'contact=bob%40mailbox.fr' }, response: { status: 200, text: 'Call 00 00 00 00 00 or visit a street. key AKIA-REDACTED' } },
  ])
  // The input is left as it was.
  assert.equal(ANSWERS[0].response.json.data.profile.email, 'ada@mailbox.fr')
  // What is left: the requests, which are never redacted (their keys would no longer match). The
  // addresses the rules wrote are in reserved example domains, which are no one's.
  assert.deepEqual(
    sigma.scanForPersonalData(redacted).map((finding) => [finding.where, finding.path, finding.kind]),
    [
      ['request', '$.variables.phone', 'phone'],
      ['request', '$query.contact', 'email'],
    ],
  )
})

// A body the recorder keeps as base64 (a content type it does not read as text, or bytes that are
// not UTF-8) is scanned too: decoded as text when it is UTF-8, else a finding of its own.
const PROFILE_JSON = JSON.stringify({ user: { name: 'Ada', email: 'ada@mailbox.fr' } })
const NOT_UTF8 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00])
const BASE64_ANSWERS = [
  { request: { method: 'GET', path: '/v1/me' }, response: { status: 200, headers: { 'content-type': 'application/octet-stream' }, base64: Buffer.from(PROFILE_JSON).toString('base64') } },
  { request: { method: 'GET', path: '/v1/avatar' }, response: { status: 200, headers: { 'content-type': 'image/png' }, base64: NOT_UTF8.toString('base64') } },
]

test('a base64 body is scanned as text when it is UTF-8; one that is not is an unscanned binary body', () => {
  assert.deepEqual(sigma.scanForPersonalData(BASE64_ANSWERS), [
    { answer: 'GET /v1/me', where: 'response', path: '$base64', kind: 'email', sample: 'ad… (14 characters)' },
    { answer: 'GET /v1/avatar', where: 'response', path: '$base64', kind: 'binary', sample: 'unscanned binary body (7 bytes)' },
  ])
})

test('a pattern rule redacts a UTF-8 base64 body as text, encoded again; a binary body is left as it was', () => {
  const redacted = sigma.redactAnswers(BASE64_ANSWERS, [{ pattern: 'ada@mailbox\\.fr', replace: 'someone@example.invalid' }])
  assert.deepEqual(redacted, [
    { ...BASE64_ANSWERS[0], response: { ...BASE64_ANSWERS[0].response, base64: Buffer.from(PROFILE_JSON.replace('ada@mailbox.fr', 'someone@example.invalid')).toString('base64') } },
    BASE64_ANSWERS[1],
  ])
  assert.deepEqual(sigma.scanForPersonalData(redacted).map((finding) => [finding.answer, finding.kind]), [['GET /v1/avatar', 'binary']])
})

test('object keys, phone-like numbers and a REST request path are scanned too; a key that holds personal data is never written in a path', () => {
  const answers = [
    {
      request: { method: 'GET', path: '/v1/users/bob@mailbox.fr', query: 'ada%40mailbox.fr=1&page=2' },
      response: { status: 200, json: { byEmail: { 'carol@mailbox.fr': { phone: 33612345678, tel: 612345678, id: 42, createdAt: 1733300000000, at: 1733300000 } }, contact: 4155551234, count: 12 } },
    },
  ]
  const answer = 'GET /v1/users/bob@mailbox.fr?ada%40mailbox.fr=1&page=2'
  assert.deepEqual(sigma.scanForPersonalData(answers), [
    { answer, where: 'request', path: '$path', kind: 'email', sample: 'bo… (14 characters)' },
    { answer, where: 'request', path: '$query.<key 0>', kind: 'email', sample: 'ad… (14 characters)' },
    { answer, where: 'response', path: '$.byEmail.<key 0>', kind: 'email', sample: 'ca… (16 characters)' },
    { answer, where: 'response', path: '$.byEmail.<key 0>.phone', kind: 'phone', sample: '33… (11 characters)' },
    { answer, where: 'response', path: '$.byEmail.<key 0>.tel', kind: 'phone', sample: '61… (9 characters)' },
    { answer, where: 'response', path: '$.contact', kind: 'phone', sample: '41… (10 characters)' },
  ])
})

test('the scan is linear: a long leaf with no personal data in it takes about 4 times as long on 4 times the text', () => {
  // A local part with no end once took time quadratic in its length: 100 KB took seconds, 1 MB minutes.
  // A fixed budget for 1 MB failed on a loaded machine while the scan was linear, so the check is how the
  // time grows (growth.mjs): 50 KB of a quadratic scan takes 16 times as long as 12.5 KB, a linear one 4.
  const scan = (text) => sigma.scanForPersonalData([{ request: { method: 'GET', path: '/x' }, response: { status: 200, text } }])
  const shapes = { letters: (n) => 'a'.repeat(n), dots: (n) => 'a.'.repeat(n / 2), 'no domain': (n) => `${'a'.repeat(n - 2)}@x`, 'digits and capitals': (n) => '1 A'.repeat(Math.floor(n / 3)) }
  for (const [shape, make] of Object.entries(shapes)) {
    const big = make(50_000)
    const verdict = growth(scan, make(12_500), big)
    assert.ok(verdict.ratio <= verdict.limit, `${shape}: ${describeGrowth(verdict)}`)
    assert.deepEqual(scan(big), [], shape)
  }
})

test('a JSON answer served as octet-stream is recorded as base64, and its personal data is still found', { timeout: 20000 }, async () => {
  const server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/octet-stream' })
    response.end(PROFILE_JSON)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const proxy = await sigma.startRecordingProxy({ from: `http://127.0.0.1:${server.address().port}`, kind: 'http' })
  try {
    await (await fetch(`${proxy.origin}/v1/me`)).text()
    const { answers } = proxy.recorded()
    assert.deepEqual(answers, [{ request: { method: 'GET', path: '/v1/me' }, response: { status: 200, headers: { 'content-type': 'application/octet-stream' }, base64: Buffer.from(PROFILE_JSON).toString('base64') } }])
    assert.deepEqual(sigma.scanForPersonalData(answers).map((finding) => [finding.path, finding.kind]), [['$base64', 'email']])
  } finally {
    await proxy.close()
    await new Promise((resolve) => server.close(resolve))
  }
})

/** A fake backend on 127.0.0.1: a GraphQL endpoint and a REST path, counting what it was asked. */
const startBackend = async () => {
  const asked = []
  const server = createServer((request, response) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      asked.push({ method: request.method, url: request.url, authorization: request.headers.authorization ?? null, body })
      if (request.url === '/graphql') {
        const { variables } = JSON.parse(body)
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'set-cookie': 'session=secret', 'x-trace': 't1' })
        response.end(JSON.stringify({ data: { orbit: variables.id === 'o1' ? { name: 'Sunset walk', host: { email: 'host@mailbox.fr' } } : null } }))
      } else if (request.url?.startsWith('/graphql/health')) {
        response.writeHead(200, { 'content-type': 'text/plain' })
        response.end('ok')
      } else {
        response.writeHead(404, { 'content-type': 'text/plain' })
        response.end('no')
      }
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${server.address().port}`, asked, close: () => new Promise((resolve) => server.close(resolve)) }
}

const ORBIT_QUERY = 'query Orbit($id: ID!) { orbit(id: $id) { name host { email } } }'

test('the recording proxy forwards to the backend and keeps each GraphQL operation once, its last answer', { timeout: 20000 }, async () => {
  const backend = await startBackend()
  const proxy = await sigma.startRecordingProxy({ from: `${backend.url}/graphql`, kind: 'graphql' })
  try {
    const ask = (id) => fetch(proxy.origin, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t0k3n' }, body: JSON.stringify({ query: ORBIT_QUERY, variables: { id } }) })
    const first = await ask('o1')
    assert.equal(first.status, 200)
    assert.deepEqual(await first.json(), { data: { orbit: { name: 'Sunset walk', host: { email: 'host@mailbox.fr' } } } })
    await (await ask('o2')).json()
    await (await ask('o1')).json()
    assert.equal(await (await fetch(`${proxy.origin}/health`)).text(), 'ok')
    // The app's own headers reach the backend: it is the app's request.
    assert.deepEqual(backend.asked.map((call) => [call.method, call.url, call.authorization]), [
      ['POST', '/graphql', 'Bearer t0k3n'],
      ['POST', '/graphql', 'Bearer t0k3n'],
      ['POST', '/graphql', 'Bearer t0k3n'],
      ['GET', '/graphql/health', null],
    ])
    // Only the content type of an answer is kept: never a cookie, never a request header.
    assert.deepEqual(proxy.recorded(), {
      answers: [
        { request: { operation: 'Orbit', variables: { id: 'o1' } }, response: { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, json: { data: { orbit: { name: 'Sunset walk', host: { email: 'host@mailbox.fr' } } } } } },
        { request: { operation: 'Orbit', variables: { id: 'o2' } }, response: { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, json: { data: { orbit: null } } } },
      ],
      skipped: ['GET /health: not a GraphQL operation'],
    })
  } finally {
    await proxy.close()
    await backend.close()
  }
})

test('a REST source is recorded by method, path, sorted query and body hash, its body never kept', { timeout: 20000 }, async () => {
  const backend = await startBackend()
  const proxy = await sigma.startRecordingProxy({ from: backend.url, kind: 'http' })
  try {
    await (await fetch(`${proxy.origin}/graphql/health?b=2&a=1`)).text()
    await (await fetch(`${proxy.origin}/missing`, { method: 'POST', body: '{"q":"walk","page":1}' })).text()
    assert.deepEqual(proxy.recorded(), {
      answers: [
        { request: { method: 'GET', path: '/graphql/health', query: 'a=1&b=2' }, response: { status: 200, headers: { 'content-type': 'text/plain' }, text: 'ok' } },
        { request: { method: 'POST', path: '/missing', bodySha256: 'bbd4cc666967b857' }, response: { status: 404, headers: { 'content-type': 'text/plain' }, text: 'no' } },
      ],
      skipped: [],
    })
  } finally {
    await proxy.close()
    await backend.close()
  }
})

// ── the command ──

/** A hub whose sigma block lists one app with a GraphQL source, consented or not. */
const hubWith = (dataEntry) => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-record-hub-'))
  writeFileSync(
    path.join(hub, 'grimoire.config.json'),
    `${JSON.stringify({ sigma: { apps: [{ name: 'site', repo: 'site', kind: 'web-next', build: 'sigma/site/build.json', capture: 'sigma/site/capture.json', exclude: [], data: { 'api-graphql': dataEntry } }], out: 'sigma/captures', publish: { target: 'local' } } }, null, 2)}\n`,
  )
  return hub
}

const ENTRY = { kind: 'graphql', seam: 'API_GRAPHQL_URL', consent: true, from: null, store: 'sigma/site/data/api-graphql', include: true, devHosts: [], redact: [] }

/** Runs `sigma record` with `args`, sends `drive(proxyUrl)` through its proxy once it says where it listens, then ends it with SIGINT. */
const record = (args, drive = async () => {}) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [SIGMA, 'record', ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let driven = false
    child.stdout.on('data', (chunk) => {
      stdout += chunk
      const proxyUrl = /^proxy: (http:\/\/127\.0\.0\.1:\d+)$/m.exec(stdout)?.[1]
      if (proxyUrl !== undefined && !driven) {
        driven = true
        drive(proxyUrl).then(() => child.kill('SIGINT'))
      }
    })
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('exit', (code) => resolve({ code, stdout, stderr }))
  })

const askOrbit = (proxyUrl, id) => fetch(proxyUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: ORBIT_QUERY, variables: { id } }) }).then((answer) => answer.text())

test('sigma record refuses a source the owner has not consented to, and a production backend', { timeout: 20000 }, async () => {
  const unconsented = hubWith({ ...ENTRY, consent: false, include: false })
  const refused = await record(['--hub', unconsented, '--app', 'site', '--source', 'api-graphql', '--from', 'http://localhost:9/graphql', '--scenario', 'filled'])
  assert.equal(refused.code, 2)
  assert.equal(refused.stderr, "sigma record: site's data source api-graphql has no recorded consent: run sigma setup and answer yes to recording it (sigma.apps[].data.api-graphql.consent)\n")
  const hub = hubWith(ENTRY)
  const production = await record(['--hub', hub, '--app', 'site', '--source', 'api-graphql', '--from', 'https://api.example.com/graphql', '--scenario', 'filled'])
  assert.equal(production.code, 2)
  assert.match(production.stderr, /^sigma record: api\.example\.com is not a local or dev backend/)
  const unknown = await record(['--hub', hub, '--app', 'site', '--source', 'cms', '--from', 'http://localhost:9', '--scenario', 'filled'])
  assert.equal(unknown.code, 2)
  assert.equal(unknown.stderr, 'sigma record: site has no data source cms in the hub\'s sigma block (its sources: api-graphql)\n')
  const noBackend = await record(['--hub', hub, '--app', 'site', '--source', 'api-graphql', '--scenario', 'filled'])
  assert.equal(noBackend.code, 2)
  assert.equal(noBackend.stderr, 'sigma record: name the backend to record from with --from (or the source\'s from in the hub\'s sigma block)\n')
  assert.equal(existsSync(path.join(hub, 'sigma')), false)
})

test('sigma record blocks a recording that holds personal data until it is accepted or redacted', { timeout: 30000 }, async () => {
  const backend = await startBackend()
  try {
    const hub = hubWith(ENTRY)
    const scenarioDir = path.join(hub, 'sigma', 'site', 'data', 'api-graphql', 'filled')
    const args = ['--hub', hub, '--app', 'site', '--source', 'api-graphql', '--from', `${backend.url}/graphql`, '--scenario', 'filled']
    const blocked = await record(args, (proxyUrl) => askOrbit(proxyUrl, 'o1'))
    assert.equal(blocked.code, 1, blocked.stderr)
    assert.match(blocked.stdout, /^sigma record: recording api-graphql \(graphql\) from http:\/\/127\.0\.0\.1:\d+\/graphql into sigma\/site\/data\/api-graphql\/filled$/m)
    assert.match(blocked.stdout, /^Point the app's API_GRAPHQL_URL at http:\/\/127\.0\.0\.1:\d+ and open the pages of scenario filled; Ctrl-C ends the recording\.$/m)
    assert.equal(
      blocked.stderr,
      [
        'sigma record: 1 answer recorded, with 1 finding of personal data (sigma/site/data/api-graphql/filled/findings.json):',
        '  response $.data.orbit.host.email: email in graphql Orbit {"id":"o1"}',
        'Nothing else was written. Add redact rules to the source in the hub\'s sigma block, or record again with --accept-findings.',
        '',
      ].join('\n'),
    )
    assert.equal(existsSync(path.join(scenarioDir, 'answers.json')), false)
    assert.deepEqual(JSON.parse(readFileSync(path.join(scenarioDir, 'findings.json'), 'utf8')), {
      findings: [{ answer: 'graphql Orbit {"id":"o1"}', where: 'response', path: '$.data.orbit.host.email', kind: 'email', sample: 'ho… (15 characters)' }],
      accepted: false,
    })

    // With a rule, the address is replaced as it is recorded, and the recording is written.
    const redacting = hubWith({ ...ENTRY, redact: [{ path: '$.data.orbit.host.email', replace: 'host@example.invalid' }] })
    const written = await record(['--hub', redacting, ...args.slice(2)], async (proxyUrl) => {
      await askOrbit(proxyUrl, 'o1')
      await askOrbit(proxyUrl, 'o2')
    })
    assert.equal(written.code, 0, written.stderr)
    const redactedDir = path.join(redacting, 'sigma', 'site', 'data', 'api-graphql', 'filled')
    const file = JSON.parse(readFileSync(path.join(redactedDir, 'answers.json'), 'utf8'))
    assert.match(file.recorded.at, /^\d{4}-\d\d-\d\dT/)
    assert.deepEqual({ ...file, recorded: { ...file.recorded, at: 'AT' } }, {
      recorded: { from: `${backend.url}/graphql`, at: 'AT' },
      answers: [
        { request: { operation: 'Orbit', variables: { id: 'o1' } }, response: { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, json: { data: { orbit: { name: 'Sunset walk', host: { email: 'host@example.invalid' } } } } } },
        { request: { operation: 'Orbit', variables: { id: 'o2' } }, response: { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, json: { data: { orbit: null } } } },
      ],
    })
    assert.match(written.stdout, /^wrote 2 answers to sigma\/site\/data\/api-graphql\/filled\/answers\.json \(no personal data found\)$/m)
    // What was written replays.
    assert.deepEqual([...sigma.loadAnswerSet(path.join(redacting, 'sigma', 'site', 'data', 'api-graphql'), 'graphql', 'filled').answers.keys()], ['graphql Orbit {"id":"o1"}', 'graphql Orbit {"id":"o2"}'])

    // Accepted as it is: written, and the findings kept beside it.
    const accepted = await record([...args, '--accept-findings'], (proxyUrl) => askOrbit(proxyUrl, 'o1'))
    assert.equal(accepted.code, 0, accepted.stderr)
    assert.equal(JSON.parse(readFileSync(path.join(scenarioDir, 'answers.json'), 'utf8')).answers.length, 1)
    assert.equal(JSON.parse(readFileSync(path.join(scenarioDir, 'findings.json'), 'utf8')).accepted, true)
    assert.match(accepted.stdout, /^wrote 1 answer to sigma\/site\/data\/api-graphql\/filled\/answers\.json \(1 finding of personal data accepted: findings\.json beside it\)$/m)
  } finally {
    await backend.close()
  }
})

test('sigma record with nothing asked writes nothing', { timeout: 20000 }, async () => {
  const hub = hubWith(ENTRY)
  const empty = await record(['--hub', hub, '--app', 'site', '--source', 'api-graphql', '--from', 'http://localhost:9/graphql', '--scenario', 'filled'])
  assert.equal(empty.code, 1)
  assert.equal(empty.stderr, 'sigma record: nothing was recorded: no request reached the proxy\n')
  assert.equal(existsSync(path.join(hub, 'sigma')), false)
})

test('the backend is named, logged and stored without its user, password, query or fragment', { timeout: 30000 }, async () => {
  assert.equal(sigma.recordedFrom('http://ada:s3cret@localhost:8080/graphql?token=abc#here'), 'http://localhost:8080/graphql')
  assert.equal(sigma.recordedFrom('https://staging.example.com'), 'https://staging.example.com/')
  const backend = await startBackend()
  try {
    const hub = hubWith(ENTRY)
    const port = new URL(backend.url).port
    const from = `http://ada:s3cret@127.0.0.1:${port}/graphql?token=abc`
    const result = await record(['--hub', hub, '--app', 'site', '--source', 'api-graphql', '--from', from, '--scenario', 'filled', '--accept-findings'], (proxyUrl) => askOrbit(proxyUrl, 'o1'))
    assert.equal(result.code, 0, result.stderr)
    assert.match(result.stdout, new RegExp(`^sigma record: recording api-graphql \\(graphql\\) from http://127\\.0\\.0\\.1:${port}/graphql into `, 'm'))
    const file = JSON.parse(readFileSync(path.join(hub, 'sigma', 'site', 'data', 'api-graphql', 'filled', 'answers.json'), 'utf8'))
    assert.equal(file.recorded.from, `http://127.0.0.1:${port}/graphql`)
    assert.doesNotMatch(`${result.stdout}${result.stderr}${JSON.stringify(file)}`, /s3cret|token=abc/)
    // The backend was asked at its path, and never sent the user and password.
    assert.deepEqual(backend.asked.map((call) => [call.url, call.authorization]), [['/graphql', null]])
  } finally {
    await backend.close()
  }
})
