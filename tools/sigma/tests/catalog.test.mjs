// grimoire · tests for `sigma build`'s catalog: every component of the fixture app, its props,
// stories, captures, crops, clips, composition and usage, and the stories no component claims.
//   Run:  node tools/sigma/tests/catalog.test.mjs
// Reads tests/fixtures/app with the TypeScript compiler API: skipped without Sigma's dependencies
// (npm ci --prefix tools/sigma).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogOf, FIXTURE_APP, FIXTURE_LAYOUT, FIXTURE_MANIFEST, NEEDS_DEPS } from './support.mjs'

const ROOT = FIXTURE_APP

const NO_TOKENS = { classes: [], styles: [], colors: [] }

const STAR = {
  id: 'components/atoms/icon/star.tsx#default',
  name: 'Star',
  level: 'atoms',
  group: 'icon',
  file: 'components/atoms/icon/star.tsx',
  exportName: 'default',
  import: { from: '@/components/atoms/icon', named: 'Star' },
  description: null,
  props: [
    {
      name: 'color',
      type: 'string | undefined',
      optional: true,
      default: '"#FFC5ED"',
      description: null,
    },
  ],
  inheritsExternalProps: true,
  variants: [
    {
      storyId: 'misc-glyphs--gold',
      name: 'Gold',
      exportName: 'Gold',
      storyFile: '.storybook/stories/molecules/star.stories.tsx',
      args: {},
      captures: {},
    },
  ],
  hasStory: true,
  composes: [],
  usedBy: [],
  tokens: { classes: [], styles: [], colors: ['#ffc5ed'] },
}

const PILL = {
  id: 'components/atoms/pill/pill.tsx#Pill',
  name: 'Pill',
  level: 'atoms',
  group: 'pill',
  file: 'components/atoms/pill/pill.tsx',
  exportName: 'Pill',
  import: { from: '@/components/atoms/pill', named: 'Pill' },
  description: 'A rounded label.',
  props: [
    {
      name: 'label',
      type: 'string',
      optional: false,
      default: null,
      description: 'What the pill says.',
    },
    {
      name: 'variant',
      type: '"time" | "XP"',
      optional: true,
      default: '"time"',
      description: null,
    },
    {
      name: 'size',
      type: 'number',
      optional: true,
      default: '12',
      description: null,
    },
    {
      name: 'tone',
      type: '"warm" | "cool"',
      optional: true,
      default: '"warm"',
      description: null,
    },
    {
      name: 'className',
      type: 'string',
      optional: true,
      default: null,
      description: null,
    },
    {
      name: 'onPress',
      type: '(label: string) => void',
      optional: false,
      default: null,
      description: null,
    },
  ],
  inheritsExternalProps: false,
  variants: [
    {
      storyId: 'atoms-pill--time',
      name: 'Time',
      exportName: 'Time',
      storyFile: '.storybook/stories/atoms/pill.stories.tsx',
      args: { size: '14', variant: '"time"', label: '"18:00"' },
      captures: {
        ios: {
          status: 'captured',
          imageHash: 'pilltimeios',
          crop: null,
          cropImage: null,
        },
        android: {
          status: 'failed',
          imageHash: null,
          crop: null,
          cropImage: null,
        },
      },
    },
    {
      storyId: 'atoms-pill--xp',
      name: 'Experience',
      exportName: 'XP',
      storyFile: '.storybook/stories/atoms/pill.stories.tsx',
      args: { size: '20', label: '"67 XP"', variant: '"XP"' },
      captures: {
        ios: {
          status: 'quarantined',
          imageHash: null,
          crop: null,
          cropImage: null,
        },
      },
    },
  ],
  hasStory: true,
  composes: ['components/atoms/text/text.tsx#Text'],
  usedBy: [
    { file: 'app/home.tsx', componentIds: [] },
    {
      file: 'components/molecules/toggle-tabs/toggle-tabs.tsx',
      componentIds: ['components/molecules/toggle-tabs/toggle-tabs.tsx#ToggleTabs'],
    },
    {
      file: 'components/organisms/feed/feed.tsx',
      componentIds: ['components/organisms/feed/feed.tsx#FeedItem'],
    },
  ],
  tokens: {
    classes: ['flex', 'font-bold', 'rounded-full', 'text-black'],
    styles: [
      { property: 'borderRadius', value: '9999' },
      { property: 'opacity', value: '0.5' },
    ],
    colors: [],
  },
}

const TEXT = {
  id: 'components/atoms/text/text.tsx#Text',
  name: 'Text',
  level: 'atoms',
  group: 'text',
  file: 'components/atoms/text/text.tsx',
  exportName: 'Text',
  import: { from: '@/components/atoms/text', named: 'Text' },
  description: null,
  props: [
    {
      name: 'children',
      type: 'ReactNode',
      optional: false,
      default: null,
      description: null,
    },
    {
      name: 'className',
      type: 'string',
      optional: true,
      default: null,
      description: null,
    },
  ],
  inheritsExternalProps: false,
  variants: [
    {
      storyId: 'atoms-text--basic',
      name: 'Basic',
      exportName: 'Basic',
      storyFile: '.storybook/stories/atoms/text.stories.tsx',
      args: { children: '"hello"' },
      captures: {},
    },
    {
      storyId: 'atoms-text--two-lines',
      name: 'Two Lines',
      exportName: 'TwoLines',
      storyFile: '.storybook/stories/atoms/text.stories.tsx',
      args: { children: '"a\\nb"' },
      captures: {},
    },
  ],
  hasStory: true,
  composes: [],
  usedBy: [
    {
      file: 'components/atoms/pill/pill.tsx',
      componentIds: ['components/atoms/pill/pill.tsx#Pill'],
    },
    {
      file: 'components/molecules/orphan/orphan.tsx',
      componentIds: ['components/molecules/orphan/orphan.tsx#Orphan'],
    },
    {
      file: 'components/molecules/toggle-tabs/toggle-tabs.tsx',
      componentIds: ['components/molecules/toggle-tabs/toggle-tabs.tsx#ToggleTabs'],
    },
  ],
  tokens: NO_TOKENS,
}

const ORPHAN = {
  id: 'components/molecules/orphan/orphan.tsx#Orphan',
  name: 'Orphan',
  level: 'molecules',
  group: 'orphan',
  file: 'components/molecules/orphan/orphan.tsx',
  exportName: 'Orphan',
  import: { from: '@/components/molecules/orphan', named: 'Orphan' },
  description: null,
  props: [],
  inheritsExternalProps: false,
  variants: [],
  hasStory: false,
  composes: ['components/atoms/text/text.tsx#Text'],
  usedBy: [],
  tokens: { classes: ['m-2'], styles: [], colors: [] },
}

const TOGGLE_TABS = {
  id: 'components/molecules/toggle-tabs/toggle-tabs.tsx#ToggleTabs',
  name: 'ToggleTabs',
  level: 'molecules',
  group: 'toggle-tabs',
  file: 'components/molecules/toggle-tabs/toggle-tabs.tsx',
  exportName: 'ToggleTabs',
  import: { from: '@/components/molecules/toggle-tabs', named: 'ToggleTabs' },
  description: null,
  props: [
    {
      name: 'tabs',
      type: '[string, string]',
      optional: false,
      default: null,
      description: null,
    },
    {
      name: 'active',
      type: '0 | 1',
      optional: false,
      default: null,
      description: null,
    },
    {
      name: 'disabled',
      type: 'boolean',
      optional: true,
      default: 'false',
      description: null,
    },
  ],
  inheritsExternalProps: false,
  variants: [
    {
      storyId: 'molecules-toggletabs--first-active',
      name: 'First Active',
      exportName: 'FirstActive',
      storyFile: '.storybook/stories/molecules/toggle-tabs-story.stories.tsx',
      args: { tabs: '["one", "two"]', active: '0' },
      captures: {
        ios: {
          status: 'captured',
          imageHash: 'tabsios',
          crop: null,
          cropImage: null,
        },
      },
    },
  ],
  hasStory: true,
  composes: [PILL.id, TEXT.id],
  usedBy: [
    {
      file: 'components/organisms/feed/feed.tsx',
      componentIds: ['components/organisms/feed/feed.tsx#Feed'],
    },
  ],
  tokens: {
    classes: ['flex-row', 'gap-2', 'opacity-50', 'text-[#fff]'],
    styles: [],
    colors: [],
  },
}

const FEED = {
  id: 'components/organisms/feed/feed.tsx#Feed',
  name: 'Feed',
  level: 'organisms',
  group: 'feed',
  file: 'components/organisms/feed/feed.tsx',
  exportName: 'Feed',
  import: { from: '@/components/organisms/feed', named: 'Feed' },
  description: null,
  props: [
    {
      name: 'items',
      type: 'string[]',
      optional: true,
      default: '[]',
      description: null,
    },
  ],
  inheritsExternalProps: false,
  variants: [],
  hasStory: false,
  // a file with two components: each one's own references, FeedItem included
  composes: [TOGGLE_TABS.id, 'components/organisms/feed/feed.tsx#FeedItem'],
  usedBy: [{ file: 'app/home.tsx', componentIds: [] }],
  tokens: NO_TOKENS,
}

const FEED_ITEM = {
  id: 'components/organisms/feed/feed.tsx#FeedItem',
  name: 'FeedItem',
  level: 'organisms',
  group: 'feed',
  file: 'components/organisms/feed/feed.tsx',
  exportName: 'FeedItem',
  import: { from: '@/components/organisms/feed', named: 'FeedItem' },
  description: null,
  props: [
    {
      name: 'title',
      type: 'string',
      optional: false,
      default: null,
      description: null,
    },
  ],
  inheritsExternalProps: false,
  variants: [],
  hasStory: false,
  composes: [PILL.id],
  usedBy: [{ file: 'components/organisms/feed/feed.tsx', componentIds: [FEED.id] }],
  tokens: NO_TOKENS,
}

const THEMED = {
  id: 'components/themed.tsx#Themed',
  name: 'Themed',
  level: 'other',
  group: '',
  file: 'components/themed.tsx',
  exportName: 'Themed',
  import: { from: '@/components/themed', named: 'Themed' },
  description: null,
  props: [],
  inheritsExternalProps: false,
  variants: [],
  hasStory: false,
  composes: [],
  usedBy: [],
  tokens: { classes: ['bg-white'], styles: [], colors: [] },
}

let catalogCache = null
/** The fixture app's catalog against its capture, built once. */
const catalog = () => (catalogCache ??= catalogOf({ root: ROOT, manifest: FIXTURE_MANIFEST }))

test('lists every exported component, atoms first, hooks and constants left out', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(catalog().components, [STAR, PILL, TEXT, ORPHAN, TOGGLE_TABS, FEED, FEED_ITEM, THEMED])
})

test('reports the stories no component claims, with why', { skip: NEEDS_DEPS }, () => {
  assert.deepEqual(catalog().unmatchedStories, [
    {
      storyId: 'molecules-gone--default',
      title: 'Molecules/Gone',
      storyFile: '.storybook/stories/screens/gone.stories.tsx',
      reason: "its meta's component 'Gone' does not resolve (a stale import)",
    },
    {
      storyId: 'screens-home--default',
      title: 'Screens/Home',
      storyFile: '.storybook/stories/screens/home.stories.tsx',
      reason: "its meta's component is not a component of components/",
    },
    {
      storyId: 'tools-probe--boxes',
      title: 'Tools/Probe',
      storyFile: '',
      reason: 'in the capture, but no story of that id was found in the source',
    },
  ])
})

test('summarises the catalog and names the capture it joined', { skip: NEEDS_DEPS }, () => {
  assert.equal(catalog().version, 1)
  assert.deepEqual(catalog().capture, { commit: 'c0ffee', treeHash: 'tree1', dirty: false })
  assert.deepEqual(catalog().summary, {
    components: 8,
    withStory: 4,
    withoutStory: 4,
    stories: 8,
    unmatchedStories: 3,
    byLevel: {
      atoms: { components: 3, withStory: 3 },
      molecules: { components: 2, withStory: 1 },
      organisms: { components: 2, withStory: 0 },
      other: { components: 1, withStory: 0 },
    },
  })
})

test('is the same with no capture, only without capture statuses', { skip: NEEDS_DEPS }, () => {
  const bare = catalogOf({ root: ROOT })
  assert.equal(bare.capture, null)
  assert.deepEqual(
    bare.components.flatMap((c) => c.variants.map((v) => v.captures)),
    [{}, {}, {}, {}, {}, {}],
  )
  assert.deepEqual(
    bare.unmatchedStories.map((s) => s.storyId),
    ['molecules-gone--default', 'screens-home--default'],
  )
})

const box = (x, y, width, height) => ({ x, y, width, height })

test('crops each captured variant to what its component paints, and names the cropped image', { skip: NEEDS_DEPS }, () => {
  const tree = () => ({
    storyId: 'atoms-pill--time',
    platform: 'ios',
    window: { width: 400, height: 800, scale: 2, fontScale: 1 },
    root: {
      type: 'RCTView',
      testID: null,
      className: null,
      style: {},
      text: null,
      owners: [],
      box: box(0, 0, 400, 800),
      children: [{ type: 'RCTText', testID: null, className: null, style: {}, text: '18:00', owners: ['Pill', 'Text'], box: box(100, 300, 60, 20), children: [] }],
    },
  })
  const cropped = catalogOf({ root: ROOT, manifest: FIXTURE_MANIFEST, treeOf: (story) => (story.id === 'atoms-pill--time' ? tree() : null) })

  const pill = cropped.components.find((c) => c.name === 'Pill')
  assert.deepEqual(
    pill?.variants.map((v) => v.captures),
    [
      {
        ios: {
          status: 'captured',
          imageHash: 'pilltimeios',
          crop: { x: 92, y: 292, width: 76, height: 36, scale: 2 },
          cropImage: 'crops/pilltimeios-184x584x152x72.png',
        },
        android: { status: 'failed', imageHash: null, crop: null, cropImage: null },
      },
      { ios: { status: 'quarantined', imageHash: null, crop: null, cropImage: null } },
    ],
  )
})

test("carries each variant's clip: where it is, how long, and the window it shows, even for a skipped story with no tree", { skip: NEEDS_DEPS }, () => {
  const clip = { hash: 'c1c1', duration: 3, width: 602, height: 1310, bytes: 9 }
  const tree = () => ({
    storyId: 'atoms-pill--time',
    platform: 'ios',
    window: { width: 400, height: 800, scale: 2, fontScale: 1 },
    root: { type: 'RCTView', testID: null, className: null, style: {}, text: null, owners: [], box: box(0, 0, 400, 800), children: [] },
  })
  const withClips = catalogOf({
    root: ROOT,
    manifest: {
      ...FIXTURE_MANIFEST,
      stories: FIXTURE_MANIFEST.stories.map((s) => (s.platform === 'ios' && (s.id === 'atoms-pill--time' || s.id === 'atoms-pill--xp') ? { ...s, clip } : s)),
    },
    treeOf: (story) => (story.id === 'atoms-pill--time' ? tree() : null),
  })

  const pill = withClips.components.find((c) => c.name === 'Pill')
  const expected = { path: '../clips/c1c1.mp4', duration: 3, window: { width: 400, height: 800 } }
  assert.deepEqual(
    pill?.variants.map((v) => [v.storyId, v.captures.ios?.clip]),
    [
      ['atoms-pill--time', expected],
      // Skipped: no still and no tree, so the window is the platform's.
      ['atoms-pill--xp', expected],
    ],
  )
  assert.equal('clip' in pill.variants[0].captures.android, false)
})

// ─── the layout comes from the build config, not from Sigma ───

test("orders the levels as the config lists them, and a level the config does not name is 'other'", { skip: NEEDS_DEPS }, () => {
  const reordered = catalogOf({ root: ROOT, layout: { ...FIXTURE_LAYOUT, components: { dir: 'components', levels: ['organisms', 'atoms'] } } })
  assert.deepEqual(
    reordered.components.map((c) => [c.id, c.level, c.group]),
    [
      ['components/organisms/feed/feed.tsx#Feed', 'organisms', 'feed'],
      ['components/organisms/feed/feed.tsx#FeedItem', 'organisms', 'feed'],
      ['components/atoms/icon/star.tsx#default', 'atoms', 'icon'],
      ['components/atoms/pill/pill.tsx#Pill', 'atoms', 'pill'],
      ['components/atoms/text/text.tsx#Text', 'atoms', 'text'],
      ['components/molecules/orphan/orphan.tsx#Orphan', 'other', ''],
      ['components/molecules/toggle-tabs/toggle-tabs.tsx#ToggleTabs', 'other', ''],
      ['components/themed.tsx#Themed', 'other', ''],
    ],
  )
  assert.deepEqual(reordered.summary.byLevel, {
    organisms: { components: 2, withStory: 0 },
    atoms: { components: 3, withStory: 3 },
    other: { components: 3, withStory: 1 },
  })
})

test("writes each component's import with the config's alias", { skip: NEEDS_DEPS }, () => {
  const aliased = catalogOf({ root: ROOT, layout: { ...FIXTURE_LAYOUT, importAlias: '~/' } })
  assert.deepEqual(
    aliased.components.map((c) => c.import),
    [
      { from: '~/components/atoms/icon', named: 'Star' },
      { from: '~/components/atoms/pill', named: 'Pill' },
      { from: '~/components/atoms/text', named: 'Text' },
      { from: '~/components/molecules/orphan', named: 'Orphan' },
      { from: '~/components/molecules/toggle-tabs', named: 'ToggleTabs' },
      { from: '~/components/organisms/feed', named: 'Feed' },
      { from: '~/components/organisms/feed', named: 'FeedItem' },
      { from: '~/components/themed', named: 'Themed' },
    ],
  )
})

test('finds no component outside the library folder the config names', { skip: NEEDS_DEPS }, () => {
  const elsewhere = catalogOf({ root: ROOT, layout: { ...FIXTURE_LAYOUT, components: { dir: 'ui', levels: ['atoms'] } } })
  assert.deepEqual(elsewhere.components, [])
  assert.deepEqual(
    elsewhere.unmatchedStories.map((s) => [s.storyId, s.reason]),
    [
      ['atoms-pill--time', "its meta's component is not a component of ui/"],
      ['atoms-pill--xp', "its meta's component is not a component of ui/"],
      ['atoms-text--basic', 'its meta names no component of ui/ and neither title nor file name matches one'],
      ['atoms-text--two-lines', 'its meta names no component of ui/ and neither title nor file name matches one'],
      ['misc-glyphs--gold', 'its meta names no component of ui/ and neither title nor file name matches one'],
      ['molecules-gone--default', "its meta's component 'Gone' does not resolve (a stale import)"],
      ['molecules-toggletabs--first-active', "its meta's component is not a component of ui/"],
      ['screens-home--default', "its meta's component is not a component of ui/"],
    ],
  )
})
