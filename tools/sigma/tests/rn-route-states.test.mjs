// grimoire · tests for a React Native app's route states: each expo-router route opened by deep link,
// once per route scenario that names it, or listed with why it is not captured.
//   Run:  node tools/sigma/tests/rn-route-states.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { FIXTURES, sigma } from './support.mjs'

const PAGES = [
  { route: '/', file: 'app/(app)/(tabs)/index.tsx', reaches: ['app/(app)/(tabs)/index.tsx', 'hooks/use-fetcher.ts'], renders: ['app/(app)/(tabs)/index.tsx', 'hooks/use-fetcher.ts'] },
  { route: '/[id]', file: 'app/(app)/(member-profile)/[id].tsx', reaches: ['app/(app)/(member-profile)/[id].tsx', 'hooks/use-fetcher.ts'], renders: ['app/(app)/(member-profile)/[id].tsx', 'hooks/use-fetcher.ts'] },
  { route: '/auth', file: 'app/auth/index.tsx', reaches: ['app/auth/index.tsx'], renders: ['app/auth/index.tsx'] },
  { route: '/auth/login', file: 'app/auth/login.tsx', reaches: ['app/auth/login.tsx', 'hooks/use-fetcher.ts', 'modules/stream/index.ts'], renders: ['app/auth/login.tsx', 'hooks/use-fetcher.ts'] },
  { route: '/chat/direct/[userId]', file: 'app/(app)/chat/direct/[userId].tsx', reaches: ['app/(app)/chat/direct/[userId].tsx', 'modules/stream/index.ts'], renders: ['app/(app)/chat/direct/[userId].tsx', 'modules/stream/index.ts'] },
  { route: '/gallery', file: 'app/(app)/gallery.tsx', reaches: ['app/(app)/gallery.tsx', 'components/canvas/scene.tsx'], renders: ['app/(app)/gallery.tsx', 'components/canvas/scene.tsx'] },
]
const DATA_SOURCES = [
  { kind: 'graphql', client: null, seam: ['EXPO_PUBLIC_GRAPHQL_API'], files: ['hooks/use-fetcher.ts'] },
  { kind: 'grpc', client: 'modules/stream', seam: [], files: ['app/(app)/chat/direct/[userId].tsx', 'utils/alerts.ts'] },
]
const SCENARIOS = [
  { name: 'signed-out', pages: [{ route: '/auth', params: {} }, { route: '/auth/login', params: {} }], prepare: null },
  {
    name: 'filled',
    pages: [
      { route: '/', params: {} },
      { route: '/[id]', params: { id: ['user-2'] } },
      { route: '/chat/direct/[userId]', params: { userId: ['user-2'] } },
      { route: '/gallery', params: {} },
    ],
    prepare: { session: 'story-user' },
  },
  { name: 'empty', pages: [{ route: '/[id]', params: {} }], prepare: { session: 'story-user' } },
]
const SCREENS = { 'app/auth/index.tsx': 'Welcome', 'app/auth/login.tsx': 'Login', 'app/(app)/(tabs)/index.tsx': null, 'app/(app)/(member-profile)/[id].tsx': 'MemberProfile' }

test('planRouteStates opens each route once per scenario naming it, its dynamic segments filled, and lists the rest with why', () => {
  const plan = sigma.planRouteStates({ pages: PAGES, routesDir: 'app', dataSources: DATA_SOURCES, scenarios: SCENARIOS, exclude: ['components/canvas'], screenOf: (file) => SCREENS[file] ?? null })
  assert.deepEqual(plan.states, [
    { id: 'route-app-tabs-index--filled', title: 'Routes/', name: 'filled', route: '/', path: '/', file: 'app/(app)/(tabs)/index.tsx', scenario: 'filled', prepare: { session: 'story-user' }, screen: null },
    { id: 'route-app-member-profile-id--filled', title: 'Routes/[id]', name: 'filled', route: '/[id]', path: '/user-2', file: 'app/(app)/(member-profile)/[id].tsx', scenario: 'filled', prepare: { session: 'story-user' }, screen: 'MemberProfile' },
    { id: 'route-auth-index--signed-out', title: 'Routes/auth', name: 'signed-out', route: '/auth', path: '/auth', file: 'app/auth/index.tsx', scenario: 'signed-out', prepare: null, screen: 'Welcome' },
    { id: 'route-auth-login--signed-out', title: 'Routes/auth/login', name: 'signed-out', route: '/auth/login', path: '/auth/login', file: 'app/auth/login.tsx', scenario: 'signed-out', prepare: null, screen: 'Login' },
  ])
  assert.deepEqual(plan.skipped, [
    { id: 'route-app-member-profile-id--empty', title: 'Routes/[id]', name: 'empty', route: '/[id]', file: 'app/(app)/(member-profile)/[id].tsx', reason: 'scenario empty gives no id for /[id]', journal: true },
    {
      id: 'route-app-chat-direct-userId',
      title: 'Routes/chat/direct/[userId]',
      name: 'not captured',
      route: '/chat/direct/[userId]',
      file: 'app/(app)/chat/direct/[userId].tsx',
      reason: 'needs the gRPC stream (modules/stream), which a capture does not replay (it has no seam): captured from its stories',
      journal: true,
    },
    { id: 'route-app-gallery', title: 'Routes/gallery', name: 'not captured', route: '/gallery', file: 'app/(app)/gallery.tsx', reason: 'reaches components/canvas, left out of the board', journal: true },
  ])
})

test('a route no scenario names is listed, not journalled: the setup drafts the scenarios, the owner trims them', () => {
  const plan = sigma.planRouteStates({ pages: PAGES.slice(2, 3), routesDir: 'app', dataSources: DATA_SOURCES, scenarios: [], exclude: [], screenOf: () => null })
  assert.deepEqual(plan, {
    states: [],
    skipped: [{ id: 'route-auth-index', title: 'Routes/auth', name: 'not captured', route: '/auth', file: 'app/auth/index.tsx', reason: 'no route scenario names /auth', journal: false }],
  })
})

test('a route that only reaches the stream through shared code is captured: only a route file using the stream itself needs it', () => {
  const plan = sigma.planRouteStates({ pages: PAGES.slice(3, 4), routesDir: 'app', dataSources: DATA_SOURCES, scenarios: SCENARIOS, exclude: [], screenOf: () => null })
  assert.deepEqual(plan.states.map((state) => state.id), ['route-auth-login--signed-out'])
})

test('a route whose shared UI only borrows from a left-out folder is captured: only a route importing that folder itself is creative development', () => {
  const borrowing = { route: '/auth', file: 'app/auth/index.tsx', reaches: ['app/auth/index.tsx', 'components/card.tsx', 'components/canvas/tilt.ts'], renders: ['app/auth/index.tsx', 'components/card.tsx'] }
  const plan = sigma.planRouteStates({ pages: [borrowing, PAGES[5]], routesDir: 'app', dataSources: DATA_SOURCES, scenarios: SCENARIOS, exclude: ['components/canvas'], screenOf: (file) => SCREENS[file] ?? null })
  assert.deepEqual(plan, {
    states: [{ id: 'route-auth-index--signed-out', title: 'Routes/auth', name: 'signed-out', route: '/auth', path: '/auth', file: 'app/auth/index.tsx', scenario: 'signed-out', prepare: null, screen: 'Welcome' }],
    skipped: [{ id: 'route-app-gallery', title: 'Routes/gallery', name: 'not captured', route: '/gallery', file: 'app/(app)/gallery.tsx', reason: 'reaches components/canvas, left out of the board', journal: true }],
  })
})

test('defaultExportName reads the name a route file exports by default, the screen a capture looks for', () => {
  assert.deepEqual(
    [
      'export default function Settings() { return null }',
      'const Welcome = () => null\nexport default Welcome;\n',
      'export default class Profile extends Component {}',
      'export default Sentry.wrap(Root)',
      'export default () => null',
      'export { Inner as default }',
    ].map(sigma.defaultExportName),
    ['Settings', 'Welcome', 'Profile', null, null, null],
  )
})

test("discoverPages names the router's folder: the route ids are made from the files below it", () => {
  assert.deepEqual(
    [sigma.discoverPages(path.join(FIXTURES, 'hub', 'repositories', 'mobile')).routesDir, sigma.discoverPages(path.join(FIXTURES, 'web-app')).routesDir],
    ['app', 'src/app'],
  )
})
