// grimoire · tests for `sigma build`'s screens: one per route of the fixture app's routes folder, the
// stories that render it, the modals and sheets it reaches, and the screen stories no route claims.
//   Run:  node tools/sigma/tests/screens.test.mjs
// Reads tests/fixtures/screens-app with the TypeScript compiler API: skipped without Sigma's
// dependencies (npm ci --prefix tools/sigma).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogOf, FIXTURE_LAYOUT, NEEDS_DEPS, SCREENS_APP, SCREENS_MANIFEST, story } from './support.mjs'

const ROOT = SCREENS_APP

const TREE = {
  storyId: 's',
  platform: 'ios',
  window: { width: 402, height: 874, scale: 3, fontScale: 1 },
  root: { type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: [], box: { x: 0, y: 0, width: 402, height: 874 }, children: [] },
}

let screensCache = null
/** The fixture app's screens against its capture, built once. */
const screens = () => (screensCache ??= catalogOf({ root: ROOT, manifest: SCREENS_MANIFEST, treeOf: () => TREE }).screens)

const ORBIT_PANE = 'components/organisms/orbit-pane/orbit-pane.tsx#OrbitPane'
const ORBIT_HEADER = 'components/molecules/orbit-header/orbit-header.tsx#OrbitHeader'
const ACTIONS = 'components/organisms/orbit-actions-sheet/orbit-actions-sheet.tsx#OrbitActionsSheet'
const SHARE = 'components/organisms/share-sheet/share-sheet.tsx#ShareSheet'
const MODAL = 'components/molecules/modal/modal.tsx#Modal'
const FEED = 'components/organisms/feed/feed.tsx#Feed'
const BADGE = 'components/atoms/badge/badge.tsx#Badge'

const captured = (imageHash) => ({ status: 'captured', imageHash, window: { width: 402, height: 874 } })

const bare = (file, route, area, groups = []) => ({
  id: file,
  file,
  route,
  area,
  groups,
  presentation: null,
  variants: [],
  modals: [],
  imports: [],
  components: [],
  hasStory: false,
})

const screenAt = (route) => screens().screens.find((s) => s.route === route)

test('has one screen per route file: groups and index leave the path, layouts and +files are no screens', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(
    screens().screens.map((s) => [s.id, s.route, s.area, s.presentation]),
    [
      ['app/(app)/(tabs)/index.tsx', '/', 'tabs', null],
      ['app/(app)/(tabs)/chat.tsx', '/chat', 'tabs', null],
      ['app/(app)/notifications.tsx', '/notifications', 'standalone', 'modal'],
      ['app/(app)/orbit.tsx', '/orbit', 'standalone', null],
      ['app/(app)/(picker-modal)/picker.tsx', '/picker', 'standalone', 'formSheet'],
      ['app/auth/login.tsx', '/auth/login', 'auth', null],
      ['app/auth/sign-up.tsx', '/auth/sign-up', 'auth', null],
      ['app/(app)/profile/[id].tsx', '/profile/[id]', 'profile', null],
      ['app/(app)/profile/edit.tsx', '/profile/edit', 'profile', null],
    ],
  )
})

test('ties a story to the route its file imports, or to the route that reaches the most of its components', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(screenAt('/'), {
    ...bare('app/(app)/(tabs)/index.tsx', '/', 'tabs', ['tabs']),
    variants: [
      {
        storyId: 'screens-home--default',
        name: 'Default',
        exportName: 'Default',
        storyFile: '.storybook/stories/screens/home.stories.tsx',
        mappedBy: 'imports-route',
        captures: { ios: captured('homeios') },
      },
    ],
    imports: [FEED],
    components: [FEED],
    hasStory: true,
  })

  assert.deepEqual(screenAt('/orbit'), {
    ...bare('app/(app)/orbit.tsx', '/orbit', 'standalone'),
    variants: [
      {
        storyId: 'screens-orbit--joinable',
        name: 'Joinable',
        exportName: 'Joinable',
        storyFile: '.storybook/stories/screens/orbit.stories.tsx',
        mappedBy: 'shares-components',
        captures: { ios: captured('orbitjoinios'), android: captured('orbitjoinand') },
      },
      {
        storyId: 'screens-orbit--locked',
        name: 'Locked orbit',
        exportName: 'Locked',
        storyFile: '.storybook/stories/screens/orbit.stories.tsx',
        mappedBy: 'shares-components',
        captures: { ios: captured('orbitlockios'), android: { status: 'failed', imageHash: null, window: null } },
      },
    ],
    modals: [
      {
        componentId: ACTIONS,
        name: 'OrbitActionsSheet',
        file: 'components/organisms/orbit-actions-sheet/orbit-actions-sheet.tsx',
        storyIds: ['organisms-orbitactionssheet--default', 'organisms-orbitactionssheet--open'],
      },
    ],
    imports: [ORBIT_PANE],
    components: [MODAL, ORBIT_HEADER, ACTIONS, ORBIT_PANE, SHARE],
    hasStory: true,
  })

  assert.deepEqual(screenAt('/profile/edit').variants, [
    {
      storyId: 'settings-editprofile--default',
      name: 'Default',
      exportName: 'Default',
      storyFile: '.storybook/stories/settings/edit-profile.stories.tsx',
      mappedBy: 'imports-route',
      captures: { ios: captured('editios') },
    },
  ])
})

test("breaks a tie between routes that reach as much by the route the story's title names", { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(screenAt('/auth/sign-up').variants, [
    {
      storyId: 'screens-signup--default',
      name: 'Default',
      exportName: 'Default',
      storyFile: '.storybook/stories/screens/sign-up.stories.tsx',
      mappedBy: 'shares-components',
      captures: {},
    },
  ])
})

test('tells routes of one path apart by their groups, and leaves the root group out', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(
    screens().screens.map((s) => [s.route, s.groups]),
    [
      ['/', ['tabs']],
      ['/chat', ['tabs']],
      ['/notifications', []],
      ['/orbit', []],
      ['/picker', ['picker-modal']],
      ['/auth/login', []],
      ['/auth/sign-up', []],
      ['/profile/[id]', []],
      ['/profile/edit', []],
    ],
  )
})

test('lists the modals and sheets a screen reaches, without the ones another of them is made of', { skip: NEEDS_DEPS }, () => {
  const modalsOf = (route) => screenAt(route).modals.map((m) => [m.name, m.storyIds])
  assert.deepEqual(modalsOf('/notifications'), [['ShareSheet', ['organisms-sharesheet--default']]])
  // reached directly, so it stays, with no story to show
  assert.deepEqual(modalsOf('/profile/[id]'), [['Modal', []]])
  assert.deepEqual(modalsOf('/chat'), [])
})

test('keeps the screens with no story, flagged, and the modal routes', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(
    screens()
      .screens.filter((s) => !s.hasStory)
      .map((s) => s.route),
    ['/chat', '/notifications', '/picker', '/auth/login', '/profile/[id]'],
  )
  assert.deepEqual(screenAt('/auth/login'), { ...bare('app/auth/login.tsx', '/auth/login', 'auth'), imports: [BADGE], components: [BADGE] })
})

test('lists the screen stories no route claims, with why', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(screens().unmatchedStories, [
    {
      storyId: 'screens-either--default',
      title: 'Screens/Either',
      storyFile: '.storybook/stories/screens/either.stories.tsx',
      reason: '/auth/login and /auth/sign-up reach as much of the components its file imports: no route stands out',
    },
    {
      storyId: 'screens-nowhere--default',
      title: 'Screens/Nowhere',
      storyFile: '.storybook/stories/screens/nowhere.stories.tsx',
      reason: 'its file imports no route and no component of components/',
    },
    {
      storyId: 'screens-removed--default',
      title: 'Screens/Removed',
      storyFile: '',
      reason: 'in the capture, but no story of that id was found in the source',
    },
  ])
})

test('summarises the screens', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(screens().summary, { screens: 9, withStory: 4, withoutStory: 5, modalRoutes: 2, variants: 5, unmatchedStories: 3 })
})

test('keeps the component catalog as it was: a screen story is still unmatched there', { skip: NEEDS_DEPS }, () => {
  const catalog = catalogOf({ root: ROOT, manifest: SCREENS_MANIFEST })
  assert.ok(catalog.unmatchedStories.map((s) => s.storyId).includes('screens-nowhere--default'))
  assert.deepEqual(
    catalog.components.map((c) => c.name),
    ['Badge', 'Modal', 'OrbitHeader', 'Feed', 'OrbitActionsSheet', 'OrbitPane', 'ShareSheet'],
  )
})

test('builds without a capture: the variants are there, with no captures', { skip: NEEDS_DEPS }, () => {
  const orbit = catalogOf({ root: ROOT }).screens.screens.find((s) => s.route === '/orbit')
  assert.deepEqual(
    orbit.variants.map((v) => [v.storyId, v.name, v.captures]),
    [
      ['screens-orbit--joinable', 'Joinable', {}],
      ['screens-orbit--locked', 'Locked orbit', {}],
    ],
  )
})

test("carries a screen story's clip with the window it shows", { skip: NEEDS_DEPS }, () => {
  const clip = { hash: 'c2c2', duration: 4, width: 602, height: 1310, bytes: 9 }
  const withClip = catalogOf({
    root: ROOT,
    manifest: {
      ...SCREENS_MANIFEST,
      stories: SCREENS_MANIFEST.stories.map((s) => (s.id === 'screens-home--default' && s.platform === 'ios' ? { ...s, clip } : s)),
    },
    treeOf: () => TREE,
  }).screens
  const home = withClip.screens.find((s) => s.route === '/')
  assert.deepEqual(
    home.variants.map((v) => v.captures.ios?.clip),
    [{ path: '../clips/c2c2.mp4', duration: 4, window: { width: 402, height: 874 } }],
  )
})

// ─── the layout comes from the build config, not from Sigma ───

test("makes a story a screen story by the config's title segment", { skip: NEEDS_DEPS }, () => {
  const renamed = catalogOf({ root: ROOT, manifest: SCREENS_MANIFEST, layout: { ...FIXTURE_LAYOUT, stories: { dir: '.storybook', screensTitle: 'Pages' } } }).screens
  // No title says `Pages`: only the stories whose file imports a route are screen stories.
  assert.deepEqual(
    renamed.screens.flatMap((s) => s.variants.map((v) => [s.route, v.storyId, v.mappedBy])),
    [
      ['/', 'screens-home--default', 'imports-route'],
      ['/profile/edit', 'settings-editprofile--default', 'imports-route'],
    ],
  )
  assert.deepEqual(renamed.unmatchedStories, [])
})

test('reads the routes from the folder the config names', { skip: NEEDS_DEPS }, () => {
  const none = catalogOf({ root: ROOT, layout: { ...FIXTURE_LAYOUT, routes: { dir: 'pages' } } }).screens
  assert.deepEqual(none.screens, [])
  assert.deepEqual(none.summary, { screens: 0, withStory: 0, withoutStory: 0, modalRoutes: 0, variants: 0, unmatchedStories: 6 })
})

// ─── route states: the app's own routes captured without Storybook ───

test("a route state captured from the app's own route fills its screen: a variant tied by the route itself, so the gaps shrink", { skip: NEEDS_DEPS }, () => {
  const manifest = {
    ...SCREENS_MANIFEST,
    stories: [
      ...SCREENS_MANIFEST.stories,
      story('route-auth-login--signed-out', 'Routes/auth/login', 'signed-out', 'ios', { status: 'captured', hash: 'loginios' }),
      story('route-auth-login--signed-out', 'Routes/auth/login', 'signed-out', 'android', { status: 'failed' }),
      story('route-app-tabs-chat', 'Routes/chat', 'not captured', 'ios', { status: 'quarantined' }),
    ],
  }
  const catalog = catalogOf({ root: ROOT, manifest, treeOf: () => TREE })
  const built = catalog.screens
  // A route state is a screen's, not a story the component catalog misses.
  assert.deepEqual(catalog.unmatchedStories.filter((s) => s.storyId.startsWith('route-')), [])
  const at = (route) => built.screens.find((s) => s.route === route)
  assert.deepEqual(at('/auth/login').variants, [
    {
      storyId: 'route-auth-login--signed-out',
      name: 'signed-out',
      exportName: '',
      storyFile: 'app/auth/login.tsx',
      mappedBy: 'route',
      captures: { ios: captured('loginios'), android: { status: 'failed', imageHash: null, window: null } },
    },
  ])
  assert.equal(at('/auth/login').hasStory, true)
  assert.deepEqual(
    at('/chat').variants.map((v) => [v.storyId, v.mappedBy, v.captures.ios?.status]),
    [['route-app-tabs-chat', 'route', 'quarantined']],
  )
  assert.deepEqual(built.summary, { screens: 9, withStory: 6, withoutStory: 3, modalRoutes: 2, variants: 7, unmatchedStories: 3 })
})
