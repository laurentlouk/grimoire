// grimoire · tests for the route channel: the plain HTTP channel a route capture holds for the app's
// runtime (no Storybook control server), which the runtime polls.
//   Run:  node tools/sigma/tests/rn-route-channel.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request as httpRequest } from 'node:http'
import { sigma } from './support.mjs'

const post = (channel, path, body) => fetch(`${channel.origin}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const hello = async (channel, platform) => (await (await post(channel, '/sigma/hello', { platform })).json()).session
const poll = (channel, platform, session) => fetch(`${channel.origin}/sigma/next?platform=${platform}&session=${session}`)

test('a request waits for the app to poll, and resolves with its answer, without the session', async () => {
  const channel = await sigma.startRouteChannel({ holdMs: 2000 })
  try {
    assert.match(channel.origin, /^http:\/\/127\.0\.0\.1:\d+$/)
    const booted = channel.expectHello('ios')
    const session = await hello(channel, 'ios')
    await booted.wait(1000)
    const asked = channel.ask('ios', { type: 'sigma/collect', stateId: 'route-auth--signed-out' }, 5000)
    const next = await poll(channel, 'ios', session)
    assert.equal(next.status, 200)
    const request = await next.json()
    assert.deepEqual(request, { type: 'sigma/collect', stateId: 'route-auth--signed-out', requestId: request.requestId })
    assert.equal((await post(channel, '/sigma/answer', { session, requestId: request.requestId, treeJson: '{}', issues: { network: [], remoteImages: [], threw: null } })).status, 204)
    assert.deepEqual(await asked, { requestId: request.requestId, treeJson: '{}', issues: { network: [], remoteImages: [], threw: null } })
  } finally {
    await channel.close()
  }
})

test('a request goes to its platform only, and a poll with nothing to hand out ends with 204 after the hold', async () => {
  const channel = await sigma.startRouteChannel({ holdMs: 100 })
  try {
    const ios = await hello(channel, 'ios')
    const android = await hello(channel, 'android')
    const asked = channel.ask('android', { type: 'sigma/prepare', stateId: 's', values: null }, 5000)
    assert.equal((await poll(channel, 'ios', ios)).status, 204)
    const next = await poll(channel, 'android', android)
    const request = await next.json()
    assert.equal(request.type, 'sigma/prepare')
    await post(channel, '/sigma/answer', { session: android, requestId: request.requestId })
    assert.deepEqual(await asked, { requestId: request.requestId })
  } finally {
    await channel.close()
  }
})

test('once a relaunch is expected, the old session is turned away (409) and its answers ignored; the new hello is waited for', async () => {
  const channel = await sigma.startRouteChannel({ holdMs: 2000 })
  try {
    const old = await hello(channel, 'ios')
    const booted = channel.expectHello('ios')
    assert.equal((await poll(channel, 'ios', old)).status, 409)
    const fresh = await hello(channel, 'ios')
    assert.notEqual(fresh, old)
    await booted.wait(1000)
    const asked = channel.ask('ios', { type: 'sigma/collect', stateId: 's' }, 5000)
    const request = await (await poll(channel, 'ios', fresh)).json()
    await post(channel, '/sigma/answer', { session: old, requestId: request.requestId, error: 'stale' })
    await post(channel, '/sigma/answer', { session: fresh, requestId: request.requestId, treeJson: null })
    assert.deepEqual(await asked, { requestId: request.requestId, treeJson: null })
  } finally {
    await channel.close()
  }
})

test('an app that never says hello, and a request never answered, fail naming what was waited for', async () => {
  const channel = await sigma.startRouteChannel({ holdMs: 100 })
  try {
    await assert.rejects(channel.expectHello('android').wait(50), {
      message: "The android app did not reach Sigma's route channel within 50 ms: is Sigma's runtime in its bundle (CONTRACT.md, route mode)?",
    })
    await hello(channel, 'ios')
    await assert.rejects(channel.ask('ios', { type: 'sigma/collect', stateId: 'route-x' }, 50), { message: 'The ios app did not answer sigma/collect for route-x within 50 ms' })
  } finally {
    await channel.close()
  }
})

/** A raw request to the channel, with the headers given: its status. */
const rawRequest = (channel, method, path, headers, body = '') =>
  new Promise((resolve, reject) => {
    const request = httpRequest(`${channel.origin}${path}`, { method, headers }, (response) => {
      response.resume()
      response.on('end', () => resolve(response.statusCode))
    })
    request.on('error', reject)
    request.end(body)
  })

test('a request from a browser tab (it carries an Origin) is refused on every path, and the app is not disturbed', async () => {
  const channel = await sigma.startRouteChannel({ holdMs: 500 })
  try {
    const booted = channel.expectHello('ios')
    const origin = { origin: 'http://evil.example', 'content-type': 'application/json' }
    assert.equal(await rawRequest(channel, 'POST', '/sigma/hello', origin, JSON.stringify({ platform: 'ios' })), 403)
    // The tab's hello started no session: the app's own does.
    const session = await hello(channel, 'ios')
    await booted.wait(1000)
    assert.equal(await rawRequest(channel, 'GET', `/sigma/next?platform=ios&session=${session}`, origin), 403)
    const asked = channel.ask('ios', { type: 'sigma/collect' }, 5000)
    const request = await (await poll(channel, 'ios', session)).json()
    assert.equal(await rawRequest(channel, 'POST', '/sigma/answer', origin, JSON.stringify({ session, requestId: request.requestId, treeJson: 'forged' })), 403)
    assert.equal((await post(channel, '/sigma/answer', { session, requestId: request.requestId, treeJson: '{}' })).status, 204)
    assert.deepEqual(await asked, { requestId: request.requestId, treeJson: '{}' })
  } finally {
    await channel.close()
  }
})

test('a body past the cap is refused with 413 and never parsed: the request it claims to answer still waits', async () => {
  const channel = await sigma.startRouteChannel({ holdMs: 500, maxBodyBytes: 1024 })
  try {
    const booted = channel.expectHello('android')
    const session = await hello(channel, 'android')
    await booted.wait(1000)
    const asked = channel.ask('android', { type: 'sigma/collect' }, 5000)
    const request = await (await poll(channel, 'android', session)).json()
    const big = await post(channel, '/sigma/answer', { session, requestId: request.requestId, treeJson: 'x'.repeat(4096) })
    assert.equal(big.status, 413)
    assert.deepEqual(await big.json(), { error: 'the body is over 1024 bytes' })
    assert.equal((await post(channel, '/sigma/answer', { session, requestId: request.requestId, treeJson: '{}' })).status, 204)
    assert.deepEqual(await asked, { requestId: request.requestId, treeJson: '{}' })
  } finally {
    await channel.close()
  }
})
