// grimoire · tests for the capture loop: settle, read the tree, check the screen, journal, recover
//   Run:  node tools/sigma/tests/capture-loop.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma, testPng } from './support.mjs'

const { AssetImageError, StateFailedError, TreeTimeoutError, captureAll, imageHash, resumePlan } = sigma
const encodePng = testPng

const story = (id, title, name) => ({
  id,
  title,
  name,
  type: 'story',
})

const STORIES = [
  story('atoms-pill--time', 'Atoms/Pill', 'Time'),
  story('molecules-button--primary', 'Molecules/Button', 'Primary'),
  story('organisms-feed--slow', 'Organisms/Feed', 'Slow'),
  story('organisms-feed--never-renders', 'Organisms/Feed', 'Never Renders'),
  story('templates-auth--primary', 'Templates/Auth', 'Primary'),
]

const shot = (color) =>
  encodePng(2, 3, () => [color, color, color, 255])

/** A colour per story id, so unrelated stories never look alike by accident. */
const idColor = (id) =>
  [...id].reduce((hash, ch) => (hash * 31 + ch.charCodeAt(0)) % 200, 7) + 20

/** What a story that draws nothing leaves: the capture's own wrappers, full size. */
const wrappersOnly = (storyId) => {
  const frame = { x: 0, y: 0, width: 1, height: 1.5 }
  const view = (style, children) => ({
    type: 'RCTView',
    testID: null,
    className: null,
    style,
    text: null,
    owners: [],
    box: frame,
    children,
  })
  return {
    storyId,
    platform: 'ios',
    window: { width: 1, height: 1.5, scale: 2, fontScale: 1 },
    root: {
      ...view({ flex: 1 }, [
        view({ flex: 1 }, [
          view({ flex: 1, backgroundColor: '#111111', padding: 0 }, [
            view({ alignItems: 'center', flex: 1 }, []),
          ]),
        ]),
      ]),
      testID: 'sigma-root',
    },
  }
}

const treeFor = (storyId) => ({
  storyId,
  platform: 'ios',
  window: { width: 1, height: 1.5, scale: 2, fontScale: 1 },
  root: {
    type: 'RCTView',
    testID: 'sigma-root',
    className: null,
    style: {},
    text: null,
    owners: [],
    box: { x: 0, y: 0, width: 1, height: 1.5 },
    children: [
      {
        type: 'RCTView',
        testID: storyId,
        className: null,
        style: { backgroundColor: '#ffffff' },
        text: null,
        owners: [],
        box: { x: 0, y: 0, width: 1, height: 1 },
        children: [],
      },
    ],
  },
})

/** The story's tree with `images` set on the children, one list per element. */
const withImages = (tree, images) =>
  images === undefined
    ? tree
    : {
        ...tree,
        root: {
          ...tree.root,
          children: images.map((uris) => ({
            ...(tree.root.children[0]),
            images: uris,
          })),
        },
      }

const memoryStore = (

) => {
  const results = new Map ()
  const images = new Map ()
  const trees = new Map ()
  return {
    results,
    images,
    trees,
    read: (platform, id) => results.get(`${platform}/${id}`) ?? null,
    list: (platform) =>
      [...results.values()].filter((result) => result.platform === platform),
    write: (result) => results.set(`${result.platform}/${result.id}`, result),
    writeImage: (hash, png) => images.set(hash, png),
    writeClip: () => undefined,
    writeTree: (platform, id, tree) => {
      trees.set(`${platform}/${id}`, tree)
      return `trees/${platform}/${id}.json`
    },
  }
}

const run = async (setup = {}) => {
  const calls = []
  let current = ''
  let clock = 0
  const images = setup.images ?? {}
  const store = setup.store ?? memoryStore()
  const trees = {
    parameters: async (storyId) => setup.parameters?.[storyId] ?? {},
    motion: async () => undefined,
    collect: async (storyId) => {
      calls.push(`tree:${storyId}`)
      painted.add(storyId)
      changes += 1
      if (
        setup.throwing?.includes(storyId) &&
        !(setup.recovers && relaunched)
      ) {
        return {
          tree: null,
          issues: {
            network: [],
            remoteImages: [],
            threw: 'undefined is not a function',
          },
        }
      }
      if (setup.silent?.includes(storyId) && !(setup.recovers && relaunched)) {
        throw new TreeTimeoutError(storyId, 10000)
      }
      const failing = setup.assetFailing?.[storyId]
      if (failing) throw failing
      return {
        tree: setup.blank?.includes(storyId)
          ? wrappersOnly(storyId)
          : withImages(treeFor(storyId), setup.assetImages?.[storyId]),
        issues: { network: [], remoteImages: [], threw: null },
      }
    },
  }
  let relaunched = false
  let hung = false
  const painted = new Set ()
  let changes = 0
  let selected = 0
  const stuck = () =>
    setup.stuckAfter !== undefined &&
    selected > setup.stuckAfter &&
    !(setup.recovers && relaunched)
  const deps = {
    stories: setup.stories ?? STORIES,
    indexIds: setup.indexIds,
    quarantine: setup.quarantine ?? [],
    control: {
      listStories: async () => [],
      selectStory: async (id) => {
        calls.push(`select:${id}`)
        current = id
        selected += 1
        const refused = setup.refused?.[id]
        if (refused) throw refused
        // A story that never renders leaves the app hung: no story renders until a relaunch.
        if (setup.hangs?.includes(id)) hung = true
        if (hung) throw new Error(`select-story-sync '${id}' failed (408): Story "${id}" did not render in time`)
        if (setup.slowUntilRelaunch?.includes(id) && !relaunched) {
          throw new Error(`select-story-sync '${id}' failed (408): Story "${id}" did not render in time`)
        }
        if (setup.slowSelect?.(id)) {
          throw new Error(
            `select-story-sync '${id}' failed (408): Story "${id}" did not render in time`,
          )
        }
        if (id === 'organisms-feed--never-renders') {
          throw new Error(
            "select-story-sync 'organisms-feed--never-renders' failed (408): Story did not render in time",
          )
        }
      },
    },
    device: {
      platform: 'ios',
      label: 'iPhone 18 Pro',
      screenshot: async () => {
        if (stuck()) return shot(99)
        if (setup.blankUntilTree && !painted.has(current)) return shot(0)
        if (
          setup.changesAfterTree !== undefined &&
          changes <= setup.changesAfterTree
        ) {
          return shot(150 + changes)
        }
        const image = images[current] ?? shot(idColor(current))
        return typeof image === 'function' ? image() : image
      },
    },
    trees,
    store,
    versionKey: 'tree-abc',
    settle: { intervalMs: 100, timeoutMs: 1000, identical: 3 },
    sleep: async (ms) => {
      clock += ms
    },
    now: () => clock,
    recover: async () => {
      calls.push('recover')
      relaunched = true
      hung = false
      if (setup.recovers) selected = 0
    },
    clips: {
      record: async (storyId, motion) => {
        calls.push(`clip:${storyId}:${motion.duration}`)
        const clip = setup.clips?.[storyId]
        if (clip === undefined) throw new Error(`no clip planned for ${storyId}`)
        if (clip instanceof Error) throw clip
        clock += 4000
        return clip
      },
    },
    restartEvery: setup.restartEvery,
    relaunchAfterClip: setup.relaunchAfterClip,
    resume: setup.resume ?? false,
    again: setup.again ?? false,
    onNote: (line) => notes.push(line),
    onKept: (kept, left) => keptLines.push([kept, left]),
    onProgress: (result, index, total) => progress.push(`[${index + 1}/${total}] ${result.id} ${result.status}`),
  }
  const notes = []
  const keptLines = []
  const progress = []
  const results = await captureAll(deps)
  return { results, calls, store, notes, kept: keptLines, progress }
}

let flip = 0
const flickering = () => shot(flip++ % 200)

describe('captureAll', () => {
  it('fails a state the driver refuses once it has opened it (a page that redirected), and goes on', async () => {
    const { results, calls } = await run({
      stories: [STORIES[0], STORIES[1]],
      refused: { 'atoms-pill--time': new StateFailedError('redirected', 'the page went to /en instead of /en/welcome') },
    })
    assert.deepEqual(
      results.map(({ id, status, failure, image, tree }) => ({ id, status, failure, image: image !== null, tree })),
      [
        { id: 'atoms-pill--time', status: 'failed', failure: { class: 'redirected', reason: 'the page went to /en instead of /en/welcome' }, image: false, tree: null },
        { id: 'molecules-button--primary', status: 'captured', failure: null, image: true, tree: 'trees/ios/molecules-button--primary.json' },
      ],
    )
    assert.deepEqual(calls, ['select:atoms-pill--time', 'select:molecules-button--primary', 'tree:molecules-button--primary'])
  })

  it('fails a state the driver refuses while reading its tree (a replay miss), and goes on', async () => {
    const { results } = await run({
      stories: [STORIES[0], STORIES[1]],
      images: { 'atoms-pill--time': shot(1), 'molecules-button--primary': shot(2) },
      assetFailing: { 'atoms-pill--time': new StateFailedError('replay-miss', 'no recorded answer for graphql Guild {"id":"o2"} (api-graphql, scenario filled)') },
    })
    assert.deepEqual(
      results.map(({ id, status, failure }) => ({ id, status, failure })),
      [
        { id: 'atoms-pill--time', status: 'failed', failure: { class: 'replay-miss', reason: 'no recorded answer for graphql Guild {"id":"o2"} (api-graphql, scenario filled)' } },
        { id: 'molecules-button--primary', status: 'captured', failure: null },
      ],
    )
  })

  it('captures what settles and names every failure, in story order', async () => {
    const { results, calls, store } = await run({
      images: {
        'atoms-pill--time': shot(1),
        'molecules-button--primary': shot(2),
        'organisms-feed--slow': flickering,
        'templates-auth--primary': shot(2),
      },
      quarantine: [
        {
          id: 'templates-auth--primary',
          reason: 'renders a native map',
          date: '2026-12-01',
          owner: 'app-engineer',
        },
      ],
    })

    assert.deepEqual(results, [
      {
        id: 'atoms-pill--time',
        title: 'Atoms/Pill',
        name: 'Time',
        level: 'atoms',
        platform: 'ios',
        status: 'captured',
        durationMs: 200,
        clip: null,
        versionKey: 'tree-abc',
        image: { hash: imageHash(shot(1)), width: 2, height: 3 },
        tree: 'trees/ios/atoms-pill--time.json',
        failure: null,
        quarantine: null,
      },
      {
        id: 'molecules-button--primary',
        title: 'Molecules/Button',
        name: 'Primary',
        level: 'molecules',
        platform: 'ios',
        status: 'captured',
        durationMs: 200,
        clip: null,
        versionKey: 'tree-abc',
        image: { hash: imageHash(shot(2)), width: 2, height: 3 },
        tree: 'trees/ios/molecules-button--primary.json',
        failure: null,
        quarantine: null,
      },
      {
        id: 'organisms-feed--never-renders',
        title: 'Organisms/Feed',
        name: 'Never Renders',
        level: 'organisms',
        platform: 'ios',
        status: 'failed',
        durationMs: 2000,
        clip: null,
        versionKey: 'tree-abc',
        image: null,
        tree: null,
        failure: {
          class: 'timeout',
          reason:
            "select-story-sync 'organisms-feed--never-renders' failed (408): Story did not render in time",
        },
        quarantine: null,
      },
      {
        id: 'organisms-feed--slow',
        title: 'Organisms/Feed',
        name: 'Slow',
        level: 'organisms',
        platform: 'ios',
        status: 'failed',
        durationMs: 1000,
        clip: null,
        versionKey: 'tree-abc',
        image: null,
        tree: null,
        failure: {
          class: 'timeout',
          reason:
            'did not settle: 11 screenshots in 1000 ms without 3 identical in a row',
        },
        quarantine: null,
      },
      {
        id: 'templates-auth--primary',
        title: 'Templates/Auth',
        name: 'Primary',
        level: 'templates',
        platform: 'ios',
        status: 'quarantined',
        durationMs: 0,
        clip: null,
        versionKey: 'tree-abc',
        image: null,
        tree: null,
        failure: null,
        quarantine: {
          reason: 'renders a native map',
          date: '2026-12-01',
          owner: 'app-engineer',
        },
      },
    ])
    assert.deepEqual(calls, [
      'select:atoms-pill--time',
      'tree:atoms-pill--time',
      'select:molecules-button--primary',
      'tree:molecules-button--primary',
      'select:organisms-feed--never-renders',
      'select:organisms-feed--never-renders',
      'select:organisms-feed--slow',
      // At the end, each timed-out story once more, on its own: the app relaunched before it.
      'recover',
      'select:organisms-feed--never-renders',
      'select:organisms-feed--never-renders',
      'recover',
      'select:organisms-feed--slow',
    ])
    assert.deepEqual([...(store).images.keys()].sort(), [imageHash(shot(1)), imageHash(shot(2))].sort())
  })

  it('refuses a quarantine entry for a story that no longer exists, before capturing anything', async () => {
    await assert.rejects(run({
        quarantine: [
          { id: 'atoms-gone--x', reason: 'r', date: '2026-12-01', owner: 'o' },
        ],
      }), { message: "quarantine.json lists 'atoms-gone--x', which is not in the story index" })
  })

  it('checks the quarantine against the whole index when only some stories are captured', async () => {
    const { results } = await run({
      stories: [STORIES[0]],
      indexIds: STORIES.map((s) => s.id),
      quarantine: [
        {
          id: 'templates-auth--primary',
          reason: 'r',
          date: '2026-12-01',
          owner: 'o',
        },
      ],
    })

    assert.deepEqual(results.map((r) => [r.id, r.status]), [
      ['atoms-pill--time', 'captured'],
    ])
  })

  it('resumes: captured stories of the same code version are not captured again, failed ones are retried', async () => {
    const first = await run({
      images: { 'organisms-feed--slow': flickering },
    })
    const { results, calls } = await run({
      store: first.store,
      resume: true,
      images: {
        'organisms-feed--slow': shot(5),
        'templates-auth--primary': shot(3),
      },
    })

    assert.deepEqual(calls, [
      'select:organisms-feed--never-renders',
      'select:organisms-feed--never-renders',
      'select:organisms-feed--slow',
      'tree:organisms-feed--slow',
      'recover',
      'select:organisms-feed--never-renders',
      'select:organisms-feed--never-renders',
    ])
    assert.deepEqual(results.map((r) => [r.id, r.status]), [
      ['atoms-pill--time', 'captured'],
      ['molecules-button--primary', 'captured'],
      ['organisms-feed--never-renders', 'failed'],
      ['organisms-feed--slow', 'captured'],
      ['templates-auth--primary', 'captured'],
    ])
  })

  // Issue #305: each resume opened every self-quarantined story again, so a run stopped a few times looked endless.
  const MOVING = { 'organisms-feed--slow': { skip: 'motion: a loop' }, 'templates-auth--primary': { skip: 'a GIF from the network' } }
  const ANIMATED = STORIES.filter((entry) => entry.id !== 'organisms-feed--never-renders')

  it('resumes: a story that quarantined itself is kept like a captured one, and none is opened again, however many times the run resumes', async () => {
    const first = await run({ stories: ANIMATED, parameters: MOVING })
    assert.deepEqual(first.results.map((r) => [r.id, r.status]), [
      ['atoms-pill--time', 'captured'],
      ['molecules-button--primary', 'captured'],
      ['organisms-feed--slow', 'quarantined'],
      ['templates-auth--primary', 'quarantined'],
    ])
    for (const again of ['first', 'second']) {
      const resumed = await run({ stories: ANIMATED, parameters: MOVING, store: first.store, resume: true })
      assert.deepEqual([resumed.calls, resumed.results], [[], first.results], `${again} resume`)
    }
  })

  it('resumes: how many stories were kept is said once, with how many are left, and each one kept is not listed', async () => {
    const first = await run({ stories: ANIMATED.slice(0, 3), parameters: MOVING })
    const resumed = await run({ stories: ANIMATED, parameters: MOVING, store: first.store, resume: true })
    assert.deepEqual([resumed.kept, resumed.progress], [[[3, 1]], ['[4/4] templates-auth--primary quarantined']])
    // A run that starts over keeps nothing, and says nothing of it.
    const fresh = await run({ stories: ANIMATED, parameters: MOVING })
    assert.deepEqual([fresh.kept, fresh.progress.length], [[], 4])
  })

  it('--again takes a story that quarantined itself again, resumed or not', async () => {
    const first = await run({ stories: ANIMATED, parameters: MOVING })
    const { calls } = await run({ stories: ANIMATED, parameters: MOVING, store: first.store, resume: true, again: true })
    assert.deepEqual(calls.filter((call) => call.startsWith('select:')), ANIMATED.map((entry) => `select:${entry.id}`))
  })

  it('resumes: a story that only the quarantine file held, and holds no more, is captured: the file is no part of the code version', async () => {
    const held = [{ id: 'atoms-pill--time', reason: 'renders a native map', date: '2026-12-01', owner: 'app-engineer' }]
    const first = await run({ stories: ANIMATED, quarantine: held })
    const resumed = await run({ stories: ANIMATED, store: first.store, resume: true })
    assert.deepEqual([resumed.calls, resumed.results[0].status], [['select:atoms-pill--time', 'tree:atoms-pill--time'], 'captured'])
  })

  it('resumes: stories kept between two that get no answer do not hide that the app stopped answering: the run stops at the third, not at its end', async () => {
    const many = Array.from({ length: 7 }, (_, at) => story(`atoms-row--r${at}`, `Atoms/Row${at}`, 'R'))
    const first = await run({ stories: [many[1], many[3], many[5]] })
    await assert.rejects(run({ stories: many, store: first.store, resume: true, silent: [many[0], many[2], many[4]].map((entry) => entry.id) }), {
      message: "The app is not answering: 3 stories in a row returned no tree (last: 'atoms-row--r4'). Results so far are saved; run again with --resume.",
    })
    assert.equal(first.store.read('ios', 'atoms-row--r6'), null, 'the story after the third was never asked')
  })

  it('resumePlan: nothing is left on a platform whose stories were all taken or held, and a failed one is left to take', async () => {
    const held = [{ id: 'atoms-pill--time', reason: 'renders a native map', date: '2026-12-01', owner: 'app-engineer' }]
    const { store } = await run({ stories: ANIMATED, parameters: MOVING, quarantine: held })
    const plan = (overrides = {}) => {
      const { kept, left } = resumePlan({ stories: ANIMATED, quarantine: held, store, platform: 'ios', versionKey: 'tree-abc', resume: true, again: false, ...overrides })
      return [[...kept], left]
    }
    const kept = ['molecules-button--primary', 'organisms-feed--slow', 'templates-auth--primary']
    assert.deepEqual(plan(), [kept, 0])
    // A story held in quarantine is never opened: it is none of those left to take, journalled or not.
    assert.deepEqual(plan({ platform: 'android' }), [[], 3], 'the other platform was not walked')
    assert.deepEqual(plan({ versionKey: 'tree-new' }), [[], 3], 'another code version')
    assert.deepEqual(plan({ resume: false }), [[], 3])
    assert.deepEqual(plan({ again: true }), [[], 3])
    store.write({ ...store.read('ios', 'molecules-button--primary'), status: 'failed', failure: { class: 'timeout', reason: 'r' } })
    assert.deepEqual(plan(), [kept.slice(1), 1])
  })

  it('a code version change invalidates earlier results', async () => {
    const first = await run()
    const store = first.store
    for (const [key, result] of store.results) {
      store.results.set(key, { ...result, versionKey: 'tree-old' })
    }

    const { calls } = await run({ store, resume: true })

    // Each of the five stories, the one that never renders asked twice, and once more at the end.
    assert.equal(calls.filter((c) => c.startsWith('select:')).length, 8)
  })

  it('reports a story whose image differs between two runs of the same code as unstable', async () => {
    const first = await run({
      images: {
        'atoms-pill--time': shot(1),
        'molecules-button--primary': shot(2),
      },
    })

    const { results } = await run({
      store: first.store,
      again: true,
      images: {
        'atoms-pill--time': shot(1),
        'molecules-button--primary': shot(9),
      },
    })

    const byId = Object.fromEntries(results.map((r) => [r.id, r]))
    assert.equal(byId['atoms-pill--time']?.status, 'captured')
    assert.equal(byId['atoms-pill--time']?.image?.hash, imageHash(shot(1)))
    assert.deepEqual(byId['molecules-button--primary'], {
      id: 'molecules-button--primary',
      title: 'Molecules/Button',
      name: 'Primary',
      level: 'molecules',
      platform: 'ios',
      status: 'failed',
      durationMs: 200,
      clip: null,
      versionKey: 'tree-abc',
      image: null,
      tree: null,
      failure: {
        class: 'unstable',
        reason: `image ${imageHash(shot(2))} on the first run, ${imageHash(shot(9))} on the second`,
      },
      quarantine: null,
    })
  })

  it('names a story the app never answers for, and carries on', async () => {
    const { results } = await run({ silent: ['molecules-button--primary'] })

    const silent = results.find((r) => r.id === 'molecules-button--primary')
    assert.equal(silent?.status, 'failed')
    assert.deepEqual(silent?.failure, {
      class: 'timeout',
      reason:
        "No tree for 'molecules-button--primary' within 10000 ms: is the app open on Storybook?",
    })
    assert.equal(results.filter((r) => r.status === 'captured').length, 3)
  })

  it('stops, with its results saved, when the app stops answering altogether', async () => {
    const store = memoryStore()

    await assert.rejects(run({
        store,
        stories: STORIES.filter((s) => !s.id.includes('never-renders')),
        silent: [
          'atoms-pill--time',
          'molecules-button--primary',
          'organisms-feed--slow',
        ],
      }), { message: "The app is not answering: 3 stories in a row returned no tree (last: 'organisms-feed--slow'). Results so far are saved; run again with --resume." })
    assert.deepEqual([...store.results.keys()], [
      'ios/atoms-pill--time',
      'ios/molecules-button--primary',
    ])
  })

  it('relaunches the app and retries once when a story gets no answer', async () => {
    const { results, calls } = await run({
      silent: ['molecules-button--primary'],
      recovers: true,
    })

    assert.equal(results.find((r) => r.id === 'molecules-button--primary')?.status, 'captured')
    assert.deepEqual(calls, [
      'select:atoms-pill--time',
      'tree:atoms-pill--time',
      'select:molecules-button--primary',
      'tree:molecules-button--primary',
      'recover',
      'select:molecules-button--primary',
      'tree:molecules-button--primary',
      'select:organisms-feed--never-renders',
      'select:organisms-feed--never-renders',
      'select:organisms-feed--slow',
      'tree:organisms-feed--slow',
      'select:templates-auth--primary',
      'tree:templates-auth--primary',
      'recover',
      'select:organisms-feed--never-renders',
      'select:organisms-feed--never-renders',
    ])
  })

  it('captures a story that timed out once more at the end of the run, on its own after a relaunch, and keeps what it then renders', async () => {
    const { results, calls, store } = await run({ slowUntilRelaunch: ['molecules-button--primary'] })

    assert.deepEqual(results.map((r) => [r.id, r.status, r.failure?.class ?? null]), [
      ['atoms-pill--time', 'captured', null],
      ['molecules-button--primary', 'captured', null],
      ['organisms-feed--never-renders', 'failed', 'timeout'],
      ['organisms-feed--slow', 'captured', null],
      ['templates-auth--primary', 'captured', null],
    ])
    assert.equal(store.read('ios', 'molecules-button--primary').status, 'captured')
    // The story after one that rendered on its retry needs no relaunch.
    assert.deepEqual(calls.slice(calls.lastIndexOf('tree:templates-auth--primary') + 1), [
      'recover',
      'select:molecules-button--primary',
      'tree:molecules-button--primary',
      'select:organisms-feed--never-renders',
      'select:organisms-feed--never-renders',
    ])
  })

  it('stops retrying at the end once five retries in a row fail: the device is not recovering, so the rest stay failed', async () => {
    const many = Array.from({ length: 8 }, (_, at) => story(`atoms-slow--s${at}`, `Atoms/Slow${at}`, 'S'))
    const { results, calls } = await run({ stories: many, slowSelect: () => true })

    assert.deepEqual(results.map((r) => [r.id, r.status, r.failure?.class ?? null]), many.map((entry) => [entry.id, 'failed', 'timeout']))
    // In the run, the second story in a row that does not render relaunches the app and is asked
    // again, then relaunches it once more, as it still does not render. The third relaunch that does
    // not help is the last: the stories after it are asked without one.
    const asked = (entry) => [`select:${entry.id}`, `select:${entry.id}`]
    const inRun = [
      ...asked(many[0]), ...asked(many[1]), 'recover', ...asked(many[1]), 'recover',
      ...asked(many[2]), ...asked(many[3]), 'recover', ...asked(many[3]),
      ...many.slice(4).flatMap(asked),
    ]
    assert.deepEqual(calls.slice(0, inRun.length), inRun)
    // Then five retried at the end, each after a relaunch, and no more.
    assert.deepEqual(calls.slice(inRun.length), many.slice(0, 5).flatMap((entry) => ['recover', ...asked(entry)]))
  })

  it('relaunches the app once two stories in a row do not render (one left it hung), and captures the second again: the stories after it are taken in the fresh app', async () => {
    const many = Array.from({ length: 5 }, (_, at) => story(`atoms-row--r${at}`, `Atoms/Row${at}`, 'R'))
    const { results, calls } = await run({ stories: many, hangs: ['atoms-row--r1'] })

    assert.deepEqual(results.map((r) => [r.id, r.status, r.failure?.class ?? null]), [
      ['atoms-row--r0', 'captured', null],
      ['atoms-row--r1', 'failed', 'timeout'],
      ['atoms-row--r2', 'captured', null],
      ['atoms-row--r3', 'captured', null],
      ['atoms-row--r4', 'captured', null],
    ])
    assert.deepEqual(calls, [
      'select:atoms-row--r0',
      'tree:atoms-row--r0',
      // r1 never renders, and leaves the app hung: r2 does not render either.
      'select:atoms-row--r1',
      'select:atoms-row--r1',
      'select:atoms-row--r2',
      'select:atoms-row--r2',
      'recover',
      'select:atoms-row--r2',
      'tree:atoms-row--r2',
      'select:atoms-row--r3',
      'tree:atoms-row--r3',
      'select:atoms-row--r4',
      'tree:atoms-row--r4',
      // At the end, r1 once more, on its own.
      'recover',
      'select:atoms-row--r1',
      'select:atoms-row--r1',
    ])
  })

  it('relaunches once more when the story retried after the relaunch still does not render: the next story starts in a fresh app', async () => {
    const many = Array.from({ length: 4 }, (_, at) => story(`atoms-row--r${at}`, `Atoms/Row${at}`, 'R'))
    const { results, calls } = await run({ stories: many, hangs: ['atoms-row--r1', 'atoms-row--r2'] })

    assert.deepEqual(results.map((r) => [r.id, r.status]), [
      ['atoms-row--r0', 'captured'],
      ['atoms-row--r1', 'failed'],
      ['atoms-row--r2', 'failed'],
      ['atoms-row--r3', 'captured'],
    ])
    assert.deepEqual(calls.slice(0, calls.indexOf('tree:atoms-row--r3') + 1), [
      'select:atoms-row--r0',
      'tree:atoms-row--r0',
      'select:atoms-row--r1',
      'select:atoms-row--r1',
      'select:atoms-row--r2',
      'select:atoms-row--r2',
      'recover',
      'select:atoms-row--r2',
      'select:atoms-row--r2',
      'recover',
      'select:atoms-row--r3',
      'tree:atoms-row--r3',
    ])
  })

  it('a story the run skips (quarantined, or resumed) neither counts nor breaks the row: two timeouts around it relaunch the app', async () => {
    const many = Array.from({ length: 4 }, (_, at) => story(`atoms-row--r${at}`, `Atoms/Row${at}`, 'R'))
    const slow = { stories: many, slowUntilRelaunch: ['atoms-row--r0', 'atoms-row--r2'] }
    const quarantined = await run({ ...slow, quarantine: [{ id: 'atoms-row--r1', reason: 'r', date: '2026-12-01', owner: 'o' }] })
    const first = await run({ stories: [many[1]] })
    const resumed = await run({ ...slow, store: first.store, resume: true })

    for (const { calls } of [quarantined, resumed]) {
      // r0 and r2 time out with r1 skipped between them, which never touched the app: two in a row.
      assert.deepEqual(calls.slice(0, calls.indexOf('tree:atoms-row--r3') + 1), [
        'select:atoms-row--r0',
        'select:atoms-row--r0',
        'select:atoms-row--r2',
        'select:atoms-row--r2',
        'recover',
        'select:atoms-row--r2',
        'tree:atoms-row--r2',
        'select:atoms-row--r3',
        'tree:atoms-row--r3',
      ])
    }
  })

  it('stops relaunching for stories that do not render once three relaunches in a row did not help, with a note: the end-of-run retry takes them', async () => {
    const many = Array.from({ length: 7 }, (_, at) => story(`atoms-row--r${at}`, `Atoms/Row${at}`, 'R'))
    // Every story from r1 on hangs the app again, relaunched or not.
    const { results, calls, notes } = await run({ stories: many, hangs: many.slice(1).map((entry) => entry.id) })

    assert.deepEqual(results.map((r) => [r.id, r.status]), [['atoms-row--r0', 'captured'], ...many.slice(1).map((entry) => [entry.id, 'failed'])])
    const inRun = calls.slice(0, calls.indexOf('select:atoms-row--r6') + 2)
    assert.deepEqual(inRun, [
      'select:atoms-row--r0',
      'tree:atoms-row--r0',
      'select:atoms-row--r1',
      'select:atoms-row--r1',
      'select:atoms-row--r2',
      'select:atoms-row--r2',
      // Relaunched: r2 again does not render (one), relaunched: r3 does not render (two).
      'recover',
      'select:atoms-row--r2',
      'select:atoms-row--r2',
      'recover',
      'select:atoms-row--r3',
      'select:atoms-row--r3',
      'select:atoms-row--r4',
      'select:atoms-row--r4',
      // Relaunched: r4 again does not render (three). No relaunch after it, nor for r5 and r6.
      'recover',
      'select:atoms-row--r4',
      'select:atoms-row--r4',
      'select:atoms-row--r5',
      'select:atoms-row--r5',
      'select:atoms-row--r6',
      'select:atoms-row--r6',
    ])
    assert.deepEqual(notes, [
      "3 relaunches in a row did not get the next story to render (last: 'atoms-row--r4'): the app is not relaunched for stories that do not render until 5 stories in a row get an answer from the app; the end-of-run retry takes them again",
    ])
    // The end-of-run retry still takes each, after a relaunch.
    assert.deepEqual(calls.slice(inRun.length, inRun.length + 3), ['recover', 'select:atoms-row--r1', 'select:atoms-row--r1'])
  })

  it('relaunches again for stories that do not render once 5 stories in a row got an answer after it stopped, with a note', async () => {
    const ids = Array.from({ length: 13 }, (_, at) => `atoms-row--r${String(at).padStart(2, '0')}`)
    const many = ids.map((id, at) => story(id, `Atoms/Row${at}`, 'R'))
    // r00 to r04 do not render, r05 to r09 do, r10 and r11 do not, r12 does.
    const never = new Set([...ids.slice(0, 5), ids[10], ids[11]])
    const { calls, notes } = await run({ stories: many, slowSelect: (id) => never.has(id) })

    assert.deepEqual(notes, [
      "3 relaunches in a row did not get the next story to render (last: 'atoms-row--r03'): the app is not relaunched for stories that do not render until 5 stories in a row get an answer from the app; the end-of-run retry takes them again",
      "5 stories in a row got an answer from the app (last: 'atoms-row--r09'): the app is relaunched again for stories that do not render",
    ])
    // r04 is not relaunched for; r11, two in a row after the five, is.
    assert.deepEqual(calls.slice(calls.indexOf('select:atoms-row--r04'), calls.indexOf('select:atoms-row--r05')), ['select:atoms-row--r04', 'select:atoms-row--r04'])
    assert.deepEqual(calls.slice(calls.indexOf('select:atoms-row--r10'), calls.indexOf('tree:atoms-row--r12') + 1), [
      'select:atoms-row--r10',
      'select:atoms-row--r10',
      'select:atoms-row--r11',
      'select:atoms-row--r11',
      'recover',
      'select:atoms-row--r11',
      'select:atoms-row--r11',
      'recover',
      'select:atoms-row--r12',
      'tree:atoms-row--r12',
    ])
  })

  it('credits a relaunch for stories that do not render only with the story right after it: another relaunch in between (every few stories) drops the verdict', async () => {
    const many = Array.from({ length: 10 }, (_, at) => story(`atoms-row--r${at}`, `Atoms/Row${at}`, 'R'))
    // Every story from r1 on hangs the app; the app is also relaunched before r3, r6 and r9.
    const { notes } = await run({ stories: many, hangs: many.slice(1).map((entry) => entry.id), restartEvery: 3 })

    // r2's second relaunch is followed by the one before r3: r3 judges neither. r4's two relaunches
    // and r5 make the third that did not help.
    assert.deepEqual(notes, [
      "3 relaunches in a row did not get the next story to render (last: 'atoms-row--r5'): the app is not relaunched for stories that do not render until 5 stories in a row get an answer from the app; the end-of-run retry takes them again",
    ])
  })

  it('captures no story again at the end that failed for what the story does (a page that went elsewhere)', async () => {
    const { results, calls } = await run({
      stories: [STORIES[0], STORIES[1]],
      refused: { 'atoms-pill--time': new StateFailedError('redirected', 'the page went to /en instead of /en/welcome') },
    })

    assert.deepEqual(results.map((r) => [r.id, r.status, r.failure?.class ?? null]), [
      ['atoms-pill--time', 'failed', 'redirected'],
      ['molecules-button--primary', 'captured', null],
    ])
    assert.deepEqual(calls, ['select:atoms-pill--time', 'select:molecules-button--primary', 'tree:molecules-button--primary'])
  })

  it('relaunches the app every few stories to keep a long run healthy', async () => {
    const { calls } = await run({ restartEvery: 2 })

    // Two to keep the run healthy, one before the end-of-run retry of the story that never renders.
    assert.equal(calls.filter((c) => c === 'recover').length, 3)
    assert.equal(calls.indexOf('recover'), calls.indexOf('select:organisms-feed--never-renders') - 1)
  })

  const UNRELATED = [
    story('atoms-a--x', 'Atoms/A', 'X'),
    story('atoms-b--x', 'Atoms/B', 'X'),
    story('molecules-c--x', 'Molecules/C', 'X'),
    story('molecules-d--x', 'Molecules/D', 'X'),
    story('organisms-e--x', 'Organisms/E', 'X'),
  ]

  it('relaunches after a story threw, retries it once, and records the throw if it happens again', async () => {
    const { results, calls } = await run({
      stories: UNRELATED,
      throwing: ['atoms-b--x'],
    })

    assert.deepEqual(results.map((r) => [r.id, r.status, r.failure?.class ?? null]), [
      ['atoms-a--x', 'captured', null],
      ['atoms-b--x', 'failed', 'threw'],
      ['molecules-c--x', 'captured', null],
      ['molecules-d--x', 'captured', null],
      ['organisms-e--x', 'captured', null],
    ])
    assert.equal(results[1]?.failure?.reason, 'undefined is not a function')
    assert.deepEqual(calls.slice(0, 11), [
      'select:atoms-a--x',
      'tree:atoms-a--x',
      'select:atoms-b--x',
      'tree:atoms-b--x',
      'recover',
      'select:atoms-b--x',
      'tree:atoms-b--x',
      'recover',
      'select:molecules-c--x',
      'tree:molecules-c--x',
      'select:molecules-d--x',
    ])
  })

  it("keeps the retry when a story only threw because of the previous story's leftovers", async () => {
    const { results } = await run({
      stories: UNRELATED,
      throwing: ['atoms-b--x'],
      recovers: true,
    })

    assert.deepEqual(results.map((r) => r.status), [
      'captured',
      'captured',
      'captured',
      'captured',
      'captured',
    ])
  })

  it('notices when unrelated stories in a row show the same image, relaunches and captures them again', async () => {
    const { results, calls } = await run({
      stories: UNRELATED,
      stuckAfter: 2,
      recovers: true,
      images: {
        'atoms-a--x': shot(1),
        'atoms-b--x': shot(2),
        'molecules-c--x': shot(3),
        'molecules-d--x': shot(4),
        'organisms-e--x': shot(5),
      },
    })

    assert.deepEqual(results.map((r) => [r.id, r.status, r.image?.hash]), [
      ['atoms-a--x', 'captured', imageHash(shot(1))],
      ['atoms-b--x', 'captured', imageHash(shot(2))],
      ['molecules-c--x', 'captured', imageHash(shot(3))],
      ['molecules-d--x', 'captured', imageHash(shot(4))],
      ['organisms-e--x', 'captured', imageHash(shot(5))],
    ])
    assert.equal(calls.filter((c) => c === 'recover').length, 1)
  })

  it('fails them as stuck when the same image comes back after a relaunch', async () => {
    const { results } = await run({
      stories: UNRELATED,
      stuckAfter: 2,
      images: {
        'atoms-a--x': shot(1),
        'atoms-b--x': shot(2),
      },
    })

    const failed = results.filter((r) => r.status === 'failed')
    assert.deepEqual(failed.map((r) => r.id), [
      'molecules-c--x',
      'molecules-d--x',
      'organisms-e--x',
    ])
    assert.deepEqual(failed[0]?.failure, {
      class: 'stuck',
      reason: `the same image (${imageHash(shot(99))}) as 2 other unrelated stories in a row: the app is stuck on one screen`,
    })
  })

  it('reads the screen again when it changes once the tree has been read (native layout lagging)', async () => {
    const { results, calls } = await run({
      stories: [STORIES[0]],
      blankUntilTree: true,
      images: { 'atoms-pill--time': shot(1) },
    })

    assert.equal(results[0]?.status, 'captured')
    assert.equal(results[0]?.image?.hash, imageHash(shot(1)))
    assert.deepEqual(calls, [
      'select:atoms-pill--time',
      'tree:atoms-pill--time',
      'tree:atoms-pill--time',
    ])
  })

  it('fails as timeout a story whose screen keeps changing after the tree is read', async () => {
    const { results } = await run({
      stories: [STORIES[0]],
      changesAfterTree: 99,
    })

    assert.equal(results[0]?.status, 'failed')
    assert.deepEqual(results[0]?.failure, {
      class: 'timeout',
      reason:
        'the screen kept changing after the element tree was read (3 rounds)',
    })
  })

  describe('images from the asset CDN', () => {
    const LVL1 = 'https://asset.example.com/levels/lvl-1.png'
    const LVL2 = 'https://asset.example.com/levels/lvl-2.png'

    it('records, sorted and once each, the asset images a captured story shows', async () => {
      const { results } = await run({
        stories: [story('atoms-level--default', 'Atoms/Level', 'Default')],
        assetImages: {
          'atoms-level--default': [[LVL2, LVL1], [LVL1], []],
        },
      })

      assert.deepEqual(results.map((r) => [r.status, r.assetImages]), [
        ['captured', [LVL1, LVL2]],
      ])
    })

    it('records nothing for a story that shows none', async () => {
      const { results } = await run({
        stories: [story('atoms-pill--time', 'Atoms/Pill', 'Time')],
      })

      assert.equal('assetImages' in (results[0]), false)
    })

    it('fails as asset-image, naming the image, a story whose CDN image does not load', async () => {
      const { results } = await run({
        stories: [
          story('atoms-level--default', 'Atoms/Level', 'Default'),
          story('atoms-pill--time', 'Atoms/Pill', 'Time'),
        ],
        assetFailing: {
          'atoms-level--default': new AssetImageError(LVL1, 'HTTP 403'),
        },
      })

      assert.deepEqual(results.map((r) => [r.id, r.status, r.failure]), [
        [
          'atoms-level--default',
          'failed',
          {
            class: 'asset-image',
            reason: `asset image did not load: ${LVL1} (HTTP 403)`,
          },
        ],
        ['atoms-pill--time', 'captured', null],
      ])
    })
  })

  describe('what the story declares about itself', () => {
    const only = (id) =>
      STORIES.filter((entry) => entry.id === id)

    it("fails a story that draws nothing, though the capture's wrappers fill the screen", async () => {
      const { results } = await run({
        stories: only('molecules-button--primary'),
        blank: ['molecules-button--primary'],
      })

      assert.deepEqual(results, [
        {
          id: 'molecules-button--primary',
          title: 'Molecules/Button',
          name: 'Primary',
          level: 'molecules',
          platform: 'ios',
          status: 'failed',
          durationMs: 200,
          clip: null,
          versionKey: 'tree-abc',
          image: null,
          tree: null,
          failure: {
            class: 'empty',
            reason: 'the story rendered no visible element',
          },
          quarantine: null,
        },
      ])
    })

    it('captures a story that declares it shows nothing, flagged with the reason', async () => {
      const { results, store } = await run({
        stories: only('molecules-button--primary'),
        blank: ['molecules-button--primary'],
        parameters: {
          'molecules-button--primary': {
            expectEmpty: 'hidden: nothing is drawn until pressed',
          },
        },
      })

      assert.deepEqual(results, [
        {
          id: 'molecules-button--primary',
          title: 'Molecules/Button',
          name: 'Primary',
          level: 'molecules',
          platform: 'ios',
          status: 'captured',
          durationMs: 200,
          clip: null,
          versionKey: 'tree-abc',
          image: {
            hash: imageHash(shot(idColor('molecules-button--primary'))),
            width: 2,
            height: 3,
          },
          tree: 'trees/ios/molecules-button--primary.json',
          failure: null,
          quarantine: null,
          rendersNothing: {
            reason: 'hidden: nothing is drawn until pressed',
          },
        },
      ])
      assert.deepEqual((store).results.get(
          'ios/molecules-button--primary',
        ), results[0])
    })

    it('does not flag a story that declared it empty but drew something', async () => {
      const { results } = await run({
        stories: only('atoms-pill--time'),
        parameters: { 'atoms-pill--time': { expectEmpty: 'was empty once' } },
      })

      assert.deepEqual(results.map((r) => [r.status, r.rendersNothing]), [
        ['captured', undefined],
      ])
    })

    it('quarantines a story that does settle and says it is motion, without reading its tree', async () => {
      const { results, calls } = await run({
        stories: only('organisms-feed--slow'),
        images: { 'organisms-feed--slow': shot(7) },
        parameters: { 'organisms-feed--slow': { skip: 'motion: a loop' } },
      })

      assert.deepEqual(results.map((r) => [r.status, r.quarantine?.reason]), [
        ['quarantined', 'motion: a loop'],
      ])
      assert.deepEqual(calls, ['select:organisms-feed--slow'])
    })

    it('quarantines a story whose parameters say it is motion, without settling or reading its tree', async () => {
      const { results, calls } = await run({
        stories: only('organisms-feed--slow'),
        images: { 'organisms-feed--slow': flickering },
        parameters: {
          'organisms-feed--slow': { skip: 'motion: see the Frozen variants' },
        },
      })

      assert.deepEqual(results, [
        {
          id: 'organisms-feed--slow',
          title: 'Organisms/Feed',
          name: 'Slow',
          level: 'organisms',
          platform: 'ios',
          status: 'quarantined',
          durationMs: 0,
          clip: null,
          versionKey: 'tree-abc',
          image: null,
          tree: null,
          failure: null,
          quarantine: {
            reason: 'motion: see the Frozen variants',
            date: '1970-01-01',
            owner: 'story parameter designCanvas.skip',
          },
        },
      ])
      assert.deepEqual(calls, ['select:organisms-feed--slow'])
    })
  })
})

describe('captureAll: select', () => {
  it("asks once more when the control server's one second ran out, and carries on when the story is then on screen", async () => {
    let asked = 0
    const { results, calls } = await run({
      stories: [story('atoms-pill--time', 'Atoms/Pill', 'Time')],
      images: { 'atoms-pill--time': shot(1) },
      slowSelect: () => asked++ === 0,
    })

    assert.equal(results[0]?.status, 'captured')
    assert.deepEqual(calls.filter((c) => c.startsWith('select:')), [
      'select:atoms-pill--time',
      'select:atoms-pill--time',
    ])
  })
})

describe('captureAll: select', () => {
  it("asks once more when the control server's one second ran out, and carries on when the story is then on screen", async () => {
    let asked = 0
    const { results, calls } = await run({
      stories: [story('atoms-pill--time', 'Atoms/Pill', 'Time')],
      images: { 'atoms-pill--time': shot(1) },
      slowSelect: () => asked++ === 0,
    })

    assert.equal(results[0]?.status, 'captured')
    assert.deepEqual(calls.filter((c) => c.startsWith('select:')), [
      'select:atoms-pill--time',
      'select:atoms-pill--time',
    ])
  })
})

describe('captureAll: recovery after clips', () => {
  it('relaunches the app after a recording failed, so the next story starts clean', async () => {
    const { calls } = await run({
      stories: [
        story('atoms-pill--time', 'Atoms/Pill', 'Time'),
        story('molecules-button--primary', 'Molecules/Button', 'Primary'),
      ],
      parameters: { 'atoms-pill--time': { motion: { duration: 3 } } },
      clips: { 'atoms-pill--time': new Error('app did not answer') },
      recovers: true,
    })

    assert.deepEqual(calls, [
      'select:atoms-pill--time',
      'tree:atoms-pill--time',
      'clip:atoms-pill--time:3',
      'recover',
      'select:molecules-button--primary',
      'tree:molecules-button--primary',
    ])
  })
})

describe('captureAll: relaunchAfterClip', () => {
  const clip = { hash: 'c1', duration: 3, width: 540, height: 1200, bytes: 9 }
  const stories = [
    story('atoms-pill--time', 'Atoms/Pill', 'Time'),
    story('molecules-button--primary', 'Molecules/Button', 'Primary'),
  ]

  it('relaunches the app after each recorded clip on a slow device, not after a story with no clip', async () => {
    const { calls } = await run({
      stories,
      parameters: { 'atoms-pill--time': { motion: { duration: 3 } } },
      clips: { 'atoms-pill--time': clip },
      recovers: true,
      relaunchAfterClip: true,
    })

    assert.deepEqual(calls, [
      'select:atoms-pill--time',
      'tree:atoms-pill--time',
      'clip:atoms-pill--time:3',
      'recover',
      'select:molecules-button--primary',
      'tree:molecules-button--primary',
    ])
  })

  it('leaves the app running after a clip otherwise', async () => {
    const { calls } = await run({
      stories,
      parameters: { 'atoms-pill--time': { motion: { duration: 3 } } },
      clips: { 'atoms-pill--time': clip },
      recovers: true,
    })

    assert.deepEqual(calls.filter((call) => call === 'recover'), [])
  })
})

describe('captureAll: motion', () => {
  const CLIP = {
    hash: 'c1p5',
    duration: 3,
    width: 602,
    height: 1310,
    bytes: 90210,
  }
  const ONE = [story('atoms-pill--time', 'Atoms/Pill', 'Time')]
  const MOTION = { duration: 3, trigger: 'mount' }

  it('records a clip after the still of a story marked as animated, and journals the whole entry', async () => {
    const { results, calls, store } = await run({
      stories: ONE,
      images: { 'atoms-pill--time': shot(1) },
      parameters: { 'atoms-pill--time': { motion: { duration: 3 } } },
      clips: { 'atoms-pill--time': CLIP },
    })

    assert.deepEqual(results, [
      {
        id: 'atoms-pill--time',
        title: 'Atoms/Pill',
        name: 'Time',
        level: 'atoms',
        platform: 'ios',
        status: 'captured',
        durationMs: 200,
        versionKey: 'tree-abc',
        image: { hash: imageHash(shot(1)), width: 2, height: 3 },
        tree: 'trees/ios/atoms-pill--time.json',
        clip: CLIP,
        clipMs: 4000,
        failure: null,
        quarantine: null,
      },
    ])
    assert.deepEqual(calls, [
      'select:atoms-pill--time',
      'tree:atoms-pill--time',
      `clip:atoms-pill--time:${MOTION.duration}`,
    ])
    assert.deepEqual(store.read('ios', 'atoms-pill--time'), results[0])
  })

  it('records nothing for a story that is not marked: clip null, the recorder never called', async () => {
    const { results, calls } = await run({ stories: ONE })

    assert.equal(results[0]?.clip, null)
    assert.equal('clipMs' in results[0], false)
    assert.deepEqual(calls.filter((call) => call.startsWith('clip:')), [])
  })

  it('keeps the still when recording fails, and names the failure as its own class', async () => {
    const { results } = await run({
      stories: ONE,
      images: { 'atoms-pill--time': shot(1) },
      parameters: { 'atoms-pill--time': { motion: { duration: 3 } } },
      clips: { 'atoms-pill--time': new Error('simctl recordVideo exited 1') },
    })

    assert.deepEqual(results, [
      {
        id: 'atoms-pill--time',
        title: 'Atoms/Pill',
        name: 'Time',
        level: 'atoms',
        platform: 'ios',
        status: 'captured',
        durationMs: 200,
        versionKey: 'tree-abc',
        image: { hash: imageHash(shot(1)), width: 2, height: 3 },
        tree: 'trees/ios/atoms-pill--time.json',
        clip: null,
        clipMs: 0,
        failure: { class: 'clip', reason: 'simctl recordVideo exited 1' },
        quarantine: null,
      },
    ])
  })

  it('fails a story whose motion parameter is invalid, naming the value, before anything is recorded', async () => {
    const { results, calls } = await run({
      stories: ONE,
      parameters: { 'atoms-pill--time': { motion: { duration: 12 } } },
    })

    assert.deepEqual(results, [
      {
        id: 'atoms-pill--time',
        title: 'Atoms/Pill',
        name: 'Time',
        level: 'atoms',
        platform: 'ios',
        status: 'failed',
        durationMs: 200,
        versionKey: 'tree-abc',
        image: null,
        tree: null,
        clip: null,
        failure: {
          class: 'parameters',
          reason: 'designCanvas.motion.duration must be above 0 and at most 8 seconds, got 12',
        },
        quarantine: null,
      },
    ])
    assert.deepEqual(calls.filter((call) => call.startsWith('clip:')), [])
  })

  it('records the clip of a skipped story: no still, the clip is the story', async () => {
    const { results, calls } = await run({
      stories: ONE,
      parameters: {
        'atoms-pill--time': { skip: 'motion: a loop', motion: { duration: 5 } },
      },
      clips: { 'atoms-pill--time': { ...CLIP, duration: 5 } },
    })

    assert.deepEqual(results, [
      {
        id: 'atoms-pill--time',
        title: 'Atoms/Pill',
        name: 'Time',
        level: 'atoms',
        platform: 'ios',
        status: 'quarantined',
        durationMs: 0,
        versionKey: 'tree-abc',
        image: null,
        tree: null,
        clip: { ...CLIP, duration: 5 },
        clipMs: 4000,
        failure: null,
        quarantine: {
          reason: 'motion: a loop',
          date: '1970-01-01',
          owner: 'story parameter designCanvas.skip',
        },
      },
    ])
    assert.deepEqual(calls, [
      'select:atoms-pill--time',
      'clip:atoms-pill--time:5',
    ])
  })

  it('records no clip for a story held in quarantine.json', async () => {
    const { results, calls } = await run({
      stories: ONE,
      quarantine: [
        {
          id: 'atoms-pill--time',
          reason: 'native map',
          date: '2026-12-01',
          owner: 'app-engineer',
        },
      ],
      parameters: { 'atoms-pill--time': { motion: { duration: 3 } } },
    })

    assert.equal(results[0]?.clip, null)
    assert.deepEqual(calls.filter((call) => call.startsWith('clip:')), [])
  })
})
