// grimoire · tests for a capture's manifest, its version key from git, the journal store, repeated images and the clip report
//   Run:  node tools/sigma/tests/capture-manifest.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const { readGitInfo, buildManifest, clipReport, repeatedImageRuns, createFsStore } = sigma

const result = (over) => ({
  id: 'atoms-pill--time',
  title: 'Atoms/Pill',
  name: 'Time',
  level: 'atoms',
  platform: 'ios',
  status: 'captured',
  durationMs: 1500,
  versionKey: 'tree-abc',
  image: { hash: 'aaaa', width: 10, height: 20 },
  tree: 'trees/ios/atoms-pill--time.json',
  clip: null,
  failure: null,
  quarantine: null,
  ...over,
})

describe('buildManifest', () => {
  it("records where the run's time went when it is given, and nothing when it is not (spec D15)", () => {
    const git = { commit: 'c0ffee', treeHash: 'tree-abc', dirty: false, versionKey: 'tree-abc' }
    const timing = { runSeconds: 412.3, metroSeconds: 61.2, prepareSeconds: 8.4 }
    assert.deepEqual(buildManifest({ git, devices: { ios: 'iPhone 18 Pro' }, results: [result({})], timing }).timing, timing)
    assert.equal('timing' in buildManifest({ git, devices: { ios: 'iPhone 18 Pro' }, results: [result({})] }), false)
  })

  it('counts the captured stories that draw nothing and said they would, among the captured', () => {
    const manifest = buildManifest({
      git: {
        commit: 'c0ffee',
        treeHash: 'tree-abc',
        dirty: false,
        versionKey: 'tree-abc',
      },
      devices: { ios: 'iPhone 18 Pro' },
      results: [
        result({}),
        result({
          id: 'atoms-pill--hidden',
          rendersNothing: { reason: 'hidden' },
        }),
        result({
          id: 'atoms-pill--loop',
          status: 'quarantined',
          image: null,
          tree: null,
          quarantine: { reason: 'motion', date: '2026-12-01', owner: 'o' },
        }),
      ],
    })

    assert.deepEqual(manifest.platforms.ios?.counts, {
      captured: 2,
      failed: 0,
      quarantined: 1,
      rendersNothing: 1,
      clips: 0,
      clipFailures: 0,
    })
    assert.deepEqual(manifest.stories.find((s) => s.id === 'atoms-pill--hidden')?.rendersNothing, { reason: 'hidden' })
  })

  it('counts the clips and the failed recordings, and sums the time recording added apart from the stills', () => {
    const clip = { hash: 'c1', duration: 3, width: 602, height: 1310, bytes: 9 }
    const manifest = buildManifest({
      git: {
        commit: 'c0ffee',
        treeHash: 'tree-abc',
        dirty: false,
        versionKey: 'tree-abc',
      },
      devices: { ios: 'iPhone 18 Pro' },
      results: [
        result({ clip, clipMs: 4200 }),
        result({
          id: 'atoms-pill--xp',
          failure: { class: 'clip', reason: 'simctl exited 1' },
          clipMs: 1500,
        }),
        result({ id: 'atoms-pill--plain' }),
      ],
    })

    assert.deepEqual(manifest.platforms.ios, {
      device: 'iPhone 18 Pro',
      seconds: 4.5,
      clipSeconds: 5.7,
      counts: {
        captured: 3,
        failed: 0,
        quarantined: 0,
        rendersNothing: 0,
        clips: 1,
        clipFailures: 1,
      },
    })
    assert.deepEqual(manifest.stories.map((s) => [s.id, s.clip]), [
      ['atoms-pill--plain', null],
      ['atoms-pill--time', clip],
      ['atoms-pill--xp', null],
    ])
  })

  it('ties every story result to the commit and tree, with devices and capture time per platform', () => {
    const manifest = buildManifest({
      git: {
        commit: 'c0ffee',
        treeHash: 'tree-abc',
        dirty: false,
        versionKey: 'tree-abc',
      },
      devices: { ios: 'iPhone 18 Pro', android: 'example_api36' },
      results: [
        result({}),
        result({
          id: 'atoms-pill--xp',
          name: 'XP',
          status: 'failed',
          durationMs: 2500,
          image: null,
          tree: null,
          clip: null,
          failure: { class: 'network', reason: 'network call: GET https://x' },
        }),
        result({
          platform: 'android',
          durationMs: 4000,
          tree: 'trees/android/atoms-pill--time.json',
        }),
      ],
    })

    assert.deepEqual(manifest, {
      version: 1,
      commit: 'c0ffee',
      treeHash: 'tree-abc',
      dirty: false,
      platforms: {
        ios: {
          device: 'iPhone 18 Pro',
          seconds: 4,
          clipSeconds: 0,
          counts: { captured: 1, failed: 1, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 },
        },
        android: {
          device: 'example_api36',
          seconds: 4,
          clipSeconds: 0,
          counts: { captured: 1, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 },
        },
      },
      stories: [
        {
          id: 'atoms-pill--time',
          title: 'Atoms/Pill',
          name: 'Time',
          level: 'atoms',
          platform: 'ios',
          status: 'captured',
          durationMs: 1500,
          image: { hash: 'aaaa', width: 10, height: 20 },
          tree: 'trees/ios/atoms-pill--time.json',
          clip: null,
          failure: null,
          quarantine: null,
        },
        {
          id: 'atoms-pill--xp',
          title: 'Atoms/Pill',
          name: 'XP',
          level: 'atoms',
          platform: 'ios',
          status: 'failed',
          durationMs: 2500,
          image: null,
          tree: null,
          clip: null,
          failure: { class: 'network', reason: 'network call: GET https://x' },
          quarantine: null,
        },
        {
          id: 'atoms-pill--time',
          title: 'Atoms/Pill',
          name: 'Time',
          level: 'atoms',
          platform: 'android',
          status: 'captured',
          durationMs: 4000,
          image: { hash: 'aaaa', width: 10, height: 20 },
          tree: 'trees/android/atoms-pill--time.json',
          clip: null,
          failure: null,
          quarantine: null,
        },
      ],
    })
  })

  it('leaves out results from another code version', () => {
    const manifest = buildManifest({
      git: {
        commit: 'c0ffee',
        treeHash: 'tree-abc',
        dirty: false,
        versionKey: 'tree-abc',
      },
      devices: { ios: 'iPhone 18 Pro' },
      results: [result({ versionKey: 'tree-old' })],
    })

    assert.deepEqual(manifest.stories, [])
    assert.deepEqual(manifest.platforms, {})
  })
})

describe('readGitInfo', () => {
  const EXCEPT = '-- . :!sigma/quarantine.json'
  const LS_TREE = (quarantineBlob) =>
    `100644 blob aaa\ta.ts\n100644 blob ${quarantineBlob}\tsigma/quarantine.json\n100644 blob ccc\tz.ts\n`
  const QUARANTINE = 'sigma/quarantine.json'
  const git =
    (answers) => async (cmd, args) =>
      Buffer.from(answers[[cmd, ...args].join(' ')] ?? '')

  it('names the code by its files, so a clean tree always gets the same version', async () => {
    const info = await readGitInfo(
      git({
        'git rev-parse HEAD': 'c0ffee\n',
        'git rev-parse HEAD^{tree}': 'tree-abc\n',
        'git ls-tree -r HEAD': LS_TREE('bbb'),
      }),
      QUARANTINE,
    )

    assert.deepEqual(info, {
      commit: 'c0ffee',
      treeHash: 'tree-abc',
      dirty: false,
      versionKey: '09e9bb5d6af7aed1',
    })
  })

  it('does not change the version when only the quarantine file changed', async () => {
    const answers = {
      'git rev-parse HEAD': 'c0ffee\n',
      'git rev-parse HEAD^{tree}': 'tree-abc\n',
    }
    const before = await readGitInfo(git({ ...answers, 'git ls-tree -r HEAD': LS_TREE('bbb') }), QUARANTINE)
    const after = await readGitInfo(
      git({
        ...answers,
        'git rev-parse HEAD^{tree}': 'tree-xyz\n',
        'git ls-tree -r HEAD': LS_TREE('different'),
        'git status --porcelain': ' M sigma/quarantine.json\n',
      }),
      QUARANTINE,
    )

    assert.equal(after.versionKey, before.versionKey)
    assert.equal(after.treeHash, 'tree-xyz')
    assert.equal(after.dirty, true)
  })

  it('adds a hash of the uncommitted changes to the version when other files changed', async () => {
    const info = await readGitInfo(
      git({
        'git rev-parse HEAD': 'c0ffee\n',
        'git rev-parse HEAD^{tree}': 'tree-abc\n',
        'git ls-tree -r HEAD': LS_TREE('bbb'),
        'git status --porcelain': ' M a.ts\n',
        [`git status --porcelain ${EXCEPT}`]: ' M a.ts\n',
        [`git diff HEAD ${EXCEPT}`]: 'diff --git a/a.ts',
      }),
      QUARANTINE,
    )

    assert.deepEqual(info, {
      commit: 'c0ffee',
      treeHash: 'tree-abc',
      dirty: true,
      versionKey: '09e9bb5d6af7aed1+77eaba3e8ded34d6',
    })
  })

  it("changes the version when an untracked file's contents change, not only its name", async () => {
    const withNewStory = (contentHash) =>
      readGitInfo(
        git({
          'git rev-parse HEAD': 'c0ffee\n',
          'git rev-parse HEAD^{tree}': 'tree-abc\n',
          'git ls-tree -r HEAD': LS_TREE('bbb'),
          'git status --porcelain': '?? new.stories.tsx\n',
          [`git status --porcelain ${EXCEPT}`]: '?? new.stories.tsx\n',
          [`git ls-files --others --exclude-standard -z ${EXCEPT}`]:
            'new.stories.tsx\0',
          'git hash-object -- new.stories.tsx': `${contentHash}\n`,
        }),
        QUARANTINE,
      )

    const [first, edited, again] = await Promise.all([
      withNewStory('1111aaaa'),
      withNewStory('2222bbbb'),
      withNewStory('1111aaaa'),
    ])

    assert.deepEqual([first.versionKey, edited.versionKey, again.versionKey], [
      '09e9bb5d6af7aed1+e1c36ece285a04ea',
      '09e9bb5d6af7aed1+94e8f7cd22b49ab2',
      '09e9bb5d6af7aed1+e1c36ece285a04ea',
    ])
  })

  it('counts every file, and diffs the whole tree, when the quarantine file is not in the app', async () => {
    const answers = { 'git rev-parse HEAD': 'c0ffee\n', 'git rev-parse HEAD^{tree}': 'tree-abc\n' }
    const versions = await Promise.all([
      readGitInfo(git({ ...answers, 'git ls-tree -r HEAD': LS_TREE('bbb') }), null),
      readGitInfo(git({ ...answers, 'git ls-tree -r HEAD': LS_TREE('different') }), null),
      readGitInfo(
        git({
          ...answers,
          'git ls-tree -r HEAD': LS_TREE('bbb'),
          'git status --porcelain': ' M a.ts\n',
          'git status --porcelain -- .': ' M a.ts\n',
          'git diff HEAD -- .': 'diff --git a/a.ts',
        }),
        null,
      ),
    ])
    assert.deepEqual(
      versions.map((info) => info.versionKey),
      ['76a2040a4b562af6', 'e086945cc332a44d', '76a2040a4b562af6+77eaba3e8ded34d6'],
    )
  })
})

describe('createFsStore', () => {
  it("journals results, stores images by hash once, and lists a platform's results", () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sigma-store-'))
    const store = createFsStore(dir)
    const tree = {
      storyId: 'atoms-pill--time',
      platform: 'ios',
      window: { width: 1, height: 1, scale: 1, fontScale: 1 },
      root: {
        type: 'RCTView',
        testID: null,
        className: null,
        style: {},
        text: null,
        owners: [],
        box: null,
        children: [],
      },
    }

    store.writeImage('aaaa', Buffer.from('one'))
    store.writeImage('aaaa', Buffer.from('two'))
    const treeFile = store.writeTree('ios', 'atoms-pill--time', tree)
    store.write(result({ tree: treeFile }))
    store.write(result({ id: 'atoms-pill--xp', name: 'XP' }))

    assert.equal(readFileSync(path.join(dir, 'images', 'aaaa.png'), 'utf8'), 'one')
    assert.equal(treeFile, 'trees/ios/atoms-pill--time.json')
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, treeFile), 'utf8')), tree)
    assert.deepEqual(store.read('ios', 'atoms-pill--time'), result({ tree: treeFile }))
    assert.equal(store.read('android', 'atoms-pill--time'), null)
    assert.deepEqual(store.list('ios').map((r) => r.id), [
      'atoms-pill--time',
      'atoms-pill--xp',
    ])
    assert.deepEqual(store.list('android'), [])
  })
})

describe('createFsStore writes', () => {
  it('writes each file whole, through a temp file renamed into place: a truncated temp a killed run left is not stored, and is replaced', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sigma-store-'))
    const store = createFsStore(dir)
    // What a run killed mid-write leaves: temps, cut short.
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    mkdirSync(path.join(dir, 'clips'), { recursive: true })
    mkdirSync(path.join(dir, 'results', 'ios'), { recursive: true })
    writeFileSync(path.join(dir, 'images', 'aaaa.png.tmp'), 'tru')
    writeFileSync(path.join(dir, 'clips', 'c1c1.mp4.tmp'), 'tru')
    writeFileSync(path.join(dir, 'results', 'ios', 'atoms-pill--time.json.tmp'), '{"id":')
    // Not stored: the journal does not list it, and the image is written in full.
    assert.deepEqual(store.list('ios'), [])
    assert.equal(store.read('ios', 'atoms-pill--time'), null)
    store.writeImage('aaaa', Buffer.from('the whole image'))
    store.writeClip('c1c1', Buffer.from('the whole clip'))
    store.write(result())
    assert.equal(readFileSync(path.join(dir, 'images', 'aaaa.png'), 'utf8'), 'the whole image')
    assert.equal(readFileSync(path.join(dir, 'clips', 'c1c1.mp4'), 'utf8'), 'the whole clip')
    assert.deepEqual(store.read('ios', 'atoms-pill--time'), result())
    // Each temp was the write's own, renamed into place: none is left.
    for (const folder of ['images', 'clips', path.join('results', 'ios')]) assert.deepEqual(readdirSync(path.join(dir, folder)).filter((file) => file.endsWith('.tmp')), [], folder)
  })
})

describe('createFsStore clips', () => {
  it('stores a clip once under clips/<hash>.mp4', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sigma-store-'))
    const store = createFsStore(dir)

    store.writeClip('c1c1', Buffer.from('first'))
    store.writeClip('c1c1', Buffer.from('second'))

    assert.equal(readFileSync(path.join(dir, 'clips', 'c1c1.mp4'), 'utf8'), 'first')
  })
})

describe('clipReport', () => {
  const clipOf = (hash, bytes) => ({
    hash,
    duration: 3,
    width: 602,
    height: 1310,
    bytes,
  })

  it("lists the time each animated story added, then the clips' count, total size and median per platform", () => {
    const stories = buildManifest({
      git: { commit: 'c', treeHash: 't', dirty: false, versionKey: 'tree-abc' },
      devices: { ios: 'iPhone 18 Pro', android: 'example_api36' },
      results: [
        result({ id: 'a--one', clip: clipOf('c1', 100_000), clipMs: 4200 }),
        result({ id: 'a--two', clip: clipOf('c2', 300_000), clipMs: 5100 }),
        result({ id: 'a--three', clip: clipOf('c3', 200_000), clipMs: 4800 }),
        result({
          id: 'a--broken',
          failure: { class: 'clip', reason: 'simctl exited with code 1' },
          clipMs: 900,
        }),
        result({ id: 'a--plain' }),
        result({
          platform: 'android',
          id: 'a--one',
          clip: clipOf('c4', 50_000),
          clipMs: 6000,
        }),
      ],
    }).stories

    assert.deepEqual(clipReport(stories), [
      'ios a--broken: clip FAILED after 0.9 s: simctl exited with code 1',
      'ios a--one: clip +4.2 s (3 s, 602x1310, 100 KB)',
      'ios a--three: clip +4.8 s (3 s, 602x1310, 200 KB)',
      'ios a--two: clip +5.1 s (3 s, 602x1310, 300 KB)',
      'ios: 3 clips, 600 KB in all, median 200 KB, +15 s recording, 1 failed',
      'android a--one: clip +6 s (3 s, 602x1310, 50 KB)',
      'android: 1 clips, 50 KB in all, median 50 KB, +6 s recording, 0 failed',
    ])
  })

  it('says nothing when no story is animated', () => {
    assert.deepEqual(clipReport([]), [])
  })
})

describe('repeatedImageRuns', () => {
  const captured = (
    id,
    title,
    hash,
    platform = 'ios',
  ) => {
    const { versionKey: _ignored, ...story } = result({
      id,
      title,
      platform,
      image: { hash, width: 1, height: 1 },
    })
    return story
  }

  it('lists only the runs on the platforms a capture took: a --platform ios run is not failed by the journal\'s Android results', () => {
    const stuck = (platform) => ['A/One', 'B/Two', 'C/Three', 'D/Four', 'E/Five'].map((title, i) => captured(`s-${i}--x`, title, 'redbox', platform))
    const stories = [...stuck('ios'), ...stuck('android')]
    assert.deepEqual(repeatedImageRuns(stories, 5, ['ios']).map((run) => [run.platform, run.ids.length]), [['ios', 5]])
    assert.deepEqual(repeatedImageRuns(stories.slice(5), 5, ['ios']), [])
    assert.deepEqual(repeatedImageRuns(stories).map((run) => run.platform), ['ios', 'android'])
  })

  it('lists a run of unrelated stories in a row that all show one image', () => {
    const stuck = ['A/One', 'B/Two', 'C/Three', 'D/Four', 'E/Five'].map(
      (title, i) => captured(`s-${i}--x`, title, 'redbox'),
    )

    assert.deepEqual(repeatedImageRuns([
        captured('a--x', 'A/Zero', 'fine'),
        ...stuck,
        captured('z--x', 'Z/Last', 'fine2'),
        captured('s-0--x', 'A/One', 'redbox', 'android'),
      ]), [
      {
        platform: 'ios',
        hash: 'redbox',
        ids: ['s-0--x', 's-1--x', 's-2--x', 's-3--x', 's-4--x'],
      },
    ])
  })

  it("leaves blank stories far apart, short runs, and one component's variants alone", () => {
    const blankFarApart = ['A/1', 'B/2', 'C/3', 'D/4', 'E/5', 'F/6'].flatMap(
      (title, i) => [
        captured(`b-${i}--x`, title, 'blank'),
        captured(`n-${i}--x`, title, `own-${i}`),
      ],
    )
    const variants = [1, 2, 3, 4, 5, 6].map((i) =>
      captured(`v-${i}--x`, 'V/Same', 'twins'),
    )
    const short = ['P/1', 'Q/2', 'R/3', 'S/4'].map((title, i) =>
      captured(`p-${i}--x`, title, 'short'),
    )

    assert.deepEqual(repeatedImageRuns([...blankFarApart, ...variants, ...short]), [])
  })

  it('does not let a story that was not captured join a run', () => {
    const quarantined = {
      ...captured('q--x', 'Q/Q', 'redbox'),
      status: 'quarantined',
    }
    const stories = ['A/1', 'B/2', 'C/3'].map((title, i) =>
      captured(`a-${i}--x`, title, 'redbox'),
    )

    assert.deepEqual(repeatedImageRuns([
        ...stories,
        quarantined,
        ...stories.map((s) => ({ ...s, id: `${s.id}b` })),
      ]), [])
  })
})

describe('failedStates', () => {
  const manifestOf = (stories) => ({ version: 1, commit: 'c', treeHash: 't', dirty: false, platforms: {}, stories })
  const failedOne = (id, platform, failure) => ({ ...result({ id, platform }), status: 'failed', image: null, tree: null, failure })

  it('names each state that ended failed, by id then platform, with its class and reason; captured and quarantined ones are not failures', () => {
    const stories = [
      failedOne('molecules-tabs--first', 'android', { class: 'empty', reason: 'the story rendered no visible element' }),
      failedOne('atoms-pill--time', 'android', null),
      result({ id: 'atoms-badge--default' }),
      { ...result({ id: 'atoms-pill--xp' }), status: 'quarantined' },
      failedOne('atoms-pill--time', 'ios', { class: 'timeout', reason: 'never settled' }),
    ]
    assert.deepEqual(sigma.failedStates(manifestOf(stories)), [
      { key: 'ios/atoms-pill--time', id: 'atoms-pill--time', why: 'timeout: never settled' },
      { key: 'android/atoms-pill--time', id: 'atoms-pill--time', why: 'no reason recorded' },
      { key: 'android/molecules-tabs--first', id: 'molecules-tabs--first', why: 'empty: the story rendered no visible element' },
    ])
  })

  it('keeps only the states the keys name', () => {
    const stories = [failedOne('atoms-pill--time', 'ios', null), failedOne('atoms-pill--time', 'android', null)]
    assert.deepEqual(sigma.failedStates(manifestOf(stories), new Set(['android/atoms-pill--time'])).map((state) => state.key), ['android/atoms-pill--time'])
  })
})
