// grimoire · tests for the story index `sigma build` writes: every story by id, a tile per platform.
//   Run:  node tools/sigma/tests/story-index.test.mjs
// Pure: no dependency, no file written.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma } from './support.mjs'

const { buildStoryIndex } = sigma

const story = (over) => ({
  id: 'atoms-pill--time',
  title: 'Atoms/Pill',
  name: 'Time',
  level: 'atoms',
  platform: 'ios',
  status: 'captured',
  durationMs: 1000,
  image: { hash: 'h-ios-time', width: 1206, height: 2622 },
  tree: 'trees/ios/atoms-pill--time.json',
  clip: null,
  failure: null,
  quarantine: null,
  ...over,
})

const quarantine = { reason: 'native map view', date: '2026-12-01', owner: 'app-engineer' }

const MANIFEST = {
  version: 1,
  commit: 'c0ffee',
  treeHash: 'tree-abc',
  dirty: false,
  platforms: {
    ios: { device: 'iPhone 18 Pro', seconds: 12.5, clipSeconds: 0, counts: { captured: 4, failed: 0, quarantined: 1, rendersNothing: 0, clips: 0, clipFailures: 0 } },
    android: { device: 'example_api36_arm64', seconds: 10, clipSeconds: 0, counts: { captured: 3, failed: 1, quarantined: 1, rendersNothing: 0, clips: 0, clipFailures: 0 } },
  },
  stories: [
    story({}),
    story({ id: 'molecules-button--primary', title: 'Molecules/Button', name: 'Primary', level: 'molecules', image: { hash: 'h-ios-btn', width: 1206, height: 2622 }, tree: 'trees/ios/molecules-button--primary.json' }),
    story({ id: 'organisms-locationslider--default', title: 'components/organisms/LocationSlider', name: 'Default', level: 'organisms', status: 'quarantined', image: null, tree: null, quarantine }),
    story({ id: 'screens-orbitdetail-locked--locked', title: 'Screens/OrbitDetail/Locked', name: 'Locked', level: 'screens', image: { hash: 'h-ios-locked', width: 1206, height: 2622 }, tree: 'trees/ios/screens-orbitdetail-locked--locked.json' }),
    story({ id: 'atoms-pill--time', platform: 'android', image: { hash: 'h-and-time', width: 1080, height: 2400 }, tree: 'trees/android/atoms-pill--time.json' }),
    story({
      id: 'molecules-button--primary', title: 'Molecules/Button', name: 'Primary', level: 'molecules', platform: 'android', status: 'failed', image: null, tree: null, clip: null,
      failure: { class: 'network', reason: 'network call: GET https://api.example.com/x' },
    }),
    story({ id: 'organisms-locationslider--default', title: 'components/organisms/LocationSlider', name: 'Default', level: 'organisms', platform: 'android', status: 'quarantined', image: null, tree: null, quarantine }),
  ],
}

test('indexes every story by id, with a tile per platform, and lists the platforms', () => {
  assert.deepEqual(buildStoryIndex(MANIFEST), {
    platforms: [
      { platform: 'ios', device: 'iPhone 18 Pro', seconds: 12.5, clipSeconds: 0, counts: { captured: 4, failed: 0, quarantined: 1, rendersNothing: 0, clips: 0, clipFailures: 0 } },
      { platform: 'android', device: 'example_api36_arm64', seconds: 10, clipSeconds: 0, counts: { captured: 3, failed: 1, quarantined: 1, rendersNothing: 0, clips: 0, clipFailures: 0 } },
    ],
    stories: {
      'atoms-pill--time': {
        id: 'atoms-pill--time', name: 'Time', title: 'Atoms/Pill',
        tiles: {
          ios: { status: 'captured', image: { url: '../images/h-ios-time.png', width: 1206, height: 2622 }, data: 'data/story/ios/atoms-pill--time.js' },
          android: { status: 'captured', image: { url: '../images/h-and-time.png', width: 1080, height: 2400 }, data: 'data/story/android/atoms-pill--time.js' },
        },
      },
      'molecules-button--primary': {
        id: 'molecules-button--primary', name: 'Primary', title: 'Molecules/Button',
        tiles: {
          ios: { status: 'captured', image: { url: '../images/h-ios-btn.png', width: 1206, height: 2622 }, data: 'data/story/ios/molecules-button--primary.js' },
          android: { status: 'failed', failure: { class: 'network', reason: 'network call: GET https://api.example.com/x' } },
        },
      },
      'organisms-locationslider--default': {
        id: 'organisms-locationslider--default', name: 'Default', title: 'components/organisms/LocationSlider',
        tiles: { ios: { status: 'quarantined', quarantine }, android: { status: 'quarantined', quarantine } },
      },
      'screens-orbitdetail-locked--locked': {
        id: 'screens-orbitdetail-locked--locked', name: 'Locked', title: 'Screens/OrbitDetail/Locked',
        tiles: { ios: { status: 'captured', image: { url: '../images/h-ios-locked.png', width: 1206, height: 2622 }, data: 'data/story/ios/screens-orbitdetail-locked--locked.js' } },
      },
    },
  })
})

test('carries the reason a captured story draws nothing onto its tile', () => {
  const index = buildStoryIndex({
    ...MANIFEST,
    stories: [story({ id: 'molecules-modal--basic', title: 'Molecules/Modal', name: 'Basic', level: 'molecules', image: { hash: 'h-blank', width: 1206, height: 2622 }, rendersNothing: { reason: 'closed: opens on a press' } })],
  })
  assert.deepEqual(index.stories['molecules-modal--basic']?.tiles.ios, {
    status: 'captured',
    image: { url: '../images/h-blank.png', width: 1206, height: 2622 },
    data: 'data/story/ios/molecules-modal--basic.js',
    rendersNothing: 'closed: opens on a press',
  })
})

test("gives a story's clip to its tile, still or no still, and none to a story without one", () => {
  const clip = { hash: 'c1c1', duration: 3, width: 602, height: 1310, bytes: 99 }
  const index = buildStoryIndex({
    ...MANIFEST,
    stories: [
      story({ id: 'organisms-a--one', clip }),
      story({ id: 'organisms-a--loop', status: 'quarantined', image: null, tree: null, clip, quarantine: { reason: 'motion: a loop', date: '2026-12-02', owner: 'o' } }),
      story({ id: 'organisms-a--plain' }),
    ],
  })
  const played = { url: '../clips/c1c1.mp4', duration: 3, width: 602, height: 1310 }
  assert.deepEqual(index.stories['organisms-a--one']?.tiles.ios, {
    status: 'captured', image: { url: '../images/h-ios-time.png', width: 1206, height: 2622 }, data: 'data/story/ios/organisms-a--one.js', clip: played,
  })
  assert.deepEqual(index.stories['organisms-a--loop']?.tiles.ios, { status: 'quarantined', quarantine: { reason: 'motion: a loop', date: '2026-12-02', owner: 'o' }, clip: played })
  assert.deepEqual(index.stories['organisms-a--plain']?.tiles.ios, {
    status: 'captured', image: { url: '../images/h-ios-time.png', width: 1206, height: 2622 }, data: 'data/story/ios/organisms-a--plain.js',
  })
})
