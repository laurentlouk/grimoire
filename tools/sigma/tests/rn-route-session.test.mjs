// grimoire · tests for opening and collecting a route state on a device: the app relaunched cold,
// configured and prepared over the route channel, the route opened by deep link, the screen checked.
//   Run:  node tools/sigma/tests/rn-route-session.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const APP = { bundleId: 'com.example.app', scheme: 'example' }
const TARGET = { platform: 'ios', udid: 'U' }
const VALUES = { assetHosts: ['asset.example.com'], screenTitles: [], edgeToEdgeTitles: [] }
const LOGIN = { id: 'route-auth-login--signed-out', title: 'Routes/auth/login', name: 'signed-out', route: '/auth/login', path: '/auth/login', file: 'app/auth/login.tsx', scenario: 'signed-out', prepare: null, screen: 'Login' }
const PROFILE = { ...LOGIN, id: 'route-app-menu-profile--filled', path: '/profile', route: '/profile', file: 'app/(app)/(menu)/profile.tsx', scenario: 'filled', prepare: { session: 'story-user' }, screen: 'Profile' }

/** A tree whose one element is owned by `owners`. */
const treeOf = (id, owners) => ({ storyId: id, platform: 'ios', window: { width: 393, height: 852, scale: 3, fontScale: 1 }, root: { type: 'View', testID: null, className: null, style: {}, text: null, owners, box: { x: 0, y: 0, width: 393, height: 852 }, children: [] } })
const ISSUES = { network: [], remoteImages: [], threw: null }

/** The channel and the device, scripted: every command and request in one ordered log. */
const harness = ({ collects = [], prepareError = null, misses = [], scenarioError = null, states = [LOGIN, PROFILE] } = {}) => {
  const log = []
  const answers = [...collects]
  const channel = {
    expectHello: (platform) => {
      log.push(['expect hello', platform])
      return { wait: async (ms) => log.push(['hello', ms]) }
    },
    ask: async (platform, request, ms) => {
      log.push(['ask', platform, request.type, request.stateId ?? null, request.values ?? null, ms])
      if (request.type === 'sigma/configure') return { requestId: 'c', platform }
      if (request.type === 'sigma/prepare') return prepareError === null ? { requestId: 'p' } : { requestId: 'p', error: prepareError }
      const next = answers.shift()
      if (next instanceof Error) return { requestId: 'k', error: next.message }
      return { requestId: 'k', treeJson: JSON.stringify(next), issues: ISSUES, designCanvas: {} }
    },
  }
  let clock = 0
  const session = sigma.createRouteSession({
    target: TARGET,
    app: APP,
    states,
    channel,
    run: async (cmd, args) => {
      log.push(['run', cmd, ...args])
      return Buffer.from('')
    },
    launch: [['xcrun', 'simctl', 'terminate', 'U', 'com.example.app'], ['xcrun', 'simctl', 'openurl', 'U', 'example://expo-development-client/?url=x']],
    values: VALUES,
    fixture:
      misses === null
        ? null
        : {
            select: async (scenario) => {
              log.push(['scenario', scenario])
              if (scenarioError !== null) throw new Error(scenarioError)
            },
            misses: async () => misses.splice(0),
          },
    timeouts: { bootMs: 60000, answerMs: 10000, screenMs: 2000 },
    sleep: async (ms) => {
      clock += ms
    },
    now: () => clock,
  })
  return { log, session }
}

test('opening a route state relaunches the app cold, selects its scenario, configures and prepares it, then opens the route and waits for its screen', async () => {
  const { log, session } = harness({ collects: [treeOf('x', ['ExpoRoot', 'Welcome']), treeOf('x', ['ExpoRoot', 'Profile'])] })
  await session.open(PROFILE.id)
  assert.deepEqual(log, [
    ['scenario', 'filled'],
    ['expect hello', 'ios'],
    ['run', 'xcrun', 'simctl', 'terminate', 'U', 'com.example.app'],
    ['run', 'xcrun', 'simctl', 'openurl', 'U', 'example://expo-development-client/?url=x'],
    ['hello', 60000],
    ['ask', 'ios', 'sigma/configure', null, null, 10000],
    ['ask', 'ios', 'sigma/prepare', 'route-app-menu-profile--filled', { session: 'story-user' }, 10000],
    ['run', 'xcrun', 'simctl', 'openurl', 'U', 'example://profile'],
    ['ask', 'ios', 'sigma/collect', 'route-app-menu-profile--filled', null, 10000],
    ['ask', 'ios', 'sigma/collect', 'route-app-menu-profile--filled', null, 10000],
  ])
})

test('collecting returns the tree and what the state did, once the screen is the route’s', async () => {
  const tree = treeOf(LOGIN.id, ['ExpoRoot', 'Login'])
  const { session } = harness({ collects: [tree, tree] })
  await session.open(LOGIN.id)
  assert.deepEqual(await session.collect(LOGIN.id), { tree, issues: ISSUES })
})

test("expo-router names a route's screen with its file, Welcome(./auth/index.tsx): that owner is the route's screen, a look-alike name is not", async () => {
  const shown = treeOf(LOGIN.id, ['ExpoRoot', 'Route(auth)', 'Login(./auth/login.tsx)'])
  const { session } = harness({ collects: [shown, shown] })
  await session.open(LOGIN.id)
  assert.deepEqual(await session.collect(LOGIN.id), { tree: shown, issues: ISSUES })

  const lookAlike = treeOf('x', ['ExpoRoot', 'LoginForm(./auth/form.tsx)', 'LoginButton'])
  await assert.rejects(harness({ collects: Array.from({ length: 20 }, () => lookAlike) }).session.open(LOGIN.id), {
    name: 'StateFailedError',
    failureClass: 'redirected',
  })
})

test('a screen that never shows fails the state as redirected, naming the screen the route exports', async () => {
  const welcome = treeOf('x', ['ExpoRoot', 'Welcome'])
  const { session } = harness({ collects: Array.from({ length: 20 }, () => welcome) })
  await assert.rejects(session.open(PROFILE.id), {
    name: 'StateFailedError',
    failureClass: 'redirected',
    message: 'the app does not show Profile, the screen app/(app)/(menu)/profile.tsx exports, after the deep link to /profile: it went elsewhere (a route that needs a session, opened without one?)',
  })
})

test('a project module that fails to prepare the state fails it, naming why; a scenario the fixture server cannot load is a replay miss', async () => {
  await assert.rejects(harness({ prepareError: 'cannot open the database' }).session.open(PROFILE.id), {
    name: 'StateFailedError',
    failureClass: 'threw',
    message: 'preparing route-app-menu-profile--filled failed in the project module: cannot open the database',
  })
  await assert.rejects(harness({ scenarioError: 'answers/filled/profile.json is not valid' }).session.open(PROFILE.id), {
    name: 'StateFailedError',
    failureClass: 'replay-miss',
    message: 'answers/filled/profile.json is not valid',
  })
})

test('a request no recording answered fails the state as a replay miss, naming it; a route needing no data replays nothing', async () => {
  const tree = treeOf(LOGIN.id, ['Login'])
  const { session } = harness({ collects: [tree, tree], misses: [{ source: 'graphql-api', scenario: 'signed-out', request: 'graphql Profile {}' }] })
  await session.open(LOGIN.id)
  await assert.rejects(session.collect(LOGIN.id), {
    name: 'StateFailedError',
    failureClass: 'replay-miss',
    message: 'no recorded answer for graphql Profile {} (graphql-api, scenario signed-out)',
  })
  const none = harness({ collects: [tree, tree], misses: null })
  await none.session.open(LOGIN.id)
  assert.deepEqual(none.log[0], ['expect hello', 'ios'])
})

test('a route with no named screen is taken as shown once the app answers with a tree; an unknown state is refused', async () => {
  const anonymous = { ...LOGIN, id: 'route-x--a', screen: null }
  const { log, session } = harness({ states: [anonymous], collects: [new Error('the app has rendered nothing yet'), treeOf('x', ['Anything'])] })
  await session.open(anonymous.id)
  assert.deepEqual(
    log.filter((entry) => entry[0] === 'ask' && entry[2] === 'sigma/collect').length,
    2,
  )
  await assert.rejects(session.open('route-unknown'), { message: 'no route state route-unknown on ios' })
})
