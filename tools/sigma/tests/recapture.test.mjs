// grimoire · tests for `sigma recapture` and `sigma states`: the files changed since a git ref, the
// states their imports reach, a capture of only those, and the record of before and after.
//   Run:  node tools/sigma/tests/recapture.test.mjs
// The capture itself is a fake here (no device, no browser): it writes what a capture would.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FIXTURE_APP, NEEDS_DEPS, SIGMA, fixtureConfig, sigma, stateTreeHash, story, testPng } from './support.mjs'

const run = (args) => spawnSync(process.execPath, [SIGMA, ...args], { encoding: 'utf8' })
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' } })

test('the changed files are those that differ from the ref, committed or not, and the new ones git does not ignore, from the app root', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'sigma-git-'))
  const app = path.join(repo, 'apps', 'mobile')
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(app, file)), { recursive: true })
    writeFileSync(path.join(app, file), text)
  }
  git(repo, 'init', '-q')
  write('a.ts', '1')
  write('b.ts', '1')
  write('.gitignore', 'ignored.ts\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'one')
  write('a.ts', '2')
  git(repo, 'commit', '-qam', 'two')
  write('b.ts', '2')
  write('new.ts', '1')
  write('ignored.ts', '1')
  writeFileSync(path.join(repo, 'outside.ts'), '1')
  assert.deepEqual(sigma.changedFiles(app, 'HEAD~1'), ['a.ts', 'b.ts', 'new.ts'])
  assert.deepEqual(sigma.changedFiles(app, 'HEAD'), ['b.ts', 'new.ts'])
  // A path git would quote is read as the path itself, changed or new.
  write('café.ts', '1')
  git(app, 'add', 'café.ts')
  git(repo, 'commit', '-qm', 'three')
  write('café.ts', '2')
  write('tab\tname.ts', '1')
  assert.deepEqual(sigma.changedFiles(app, 'HEAD'), ['b.ts', 'café.ts', 'new.ts', 'tab\tname.ts'])
  assert.throws(() => sigma.changedFiles(app, 'nope'), /^Error: git cannot compare with nope: /)
})

/** A state's tree as the code `side` draws it: the text says which, so a redrawn state's tree hash differs (spec D1). */
const stateTree = (id, side) => ({ storyId: id, platform: 'ios', window: { width: 4, height: 4, scale: 1, fontScale: 1 }, root: { type: 'RCTText', testID: null, className: null, style: {}, text: `${id}@${side}`, owners: [], box: { x: 0, y: 0, width: 4, height: 4 }, children: [] } })

/** A hub over the fixture app, captured once on iOS (both Pill stories and the tabs), its board built. `preview`: the sigma block's preview settings. */
function writeHub(preview) {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-recapture-'))
  const json = (file, value) => {
    mkdirSync(path.dirname(path.join(hub, file)), { recursive: true })
    writeFileSync(path.join(hub, file), JSON.stringify(value))
  }
  json('grimoire.config.json', {
    repos: [{ name: 'mobile', path: FIXTURE_APP }],
    sigma: { apps: [{ name: 'mobile', repo: 'mobile', kind: 'react-native', build: 'sigma/mobile/build.json', capture: 'sigma/mobile/capture.json', exclude: [] }], out: 'sigma/captures', publish: { target: 'local' }, ...(preview === undefined ? {} : { preview }) },
  })
  json('sigma/mobile/build.json', fixtureConfig())
  json('sigma/mobile/capture.json', { outDir: 'sigma/captures/mobile' })
  const dir = path.join(hub, 'sigma', 'captures', 'mobile')
  const captured = (id, title, name, hash) => {
    const entry = story(id, title, name, 'ios', { status: 'captured', hash })
    entry.image = { hash, width: 4, height: 4 }
    return entry
  }
  const stories = [captured('atoms-pill--time', 'Atoms/Pill', 'Time', 'pill1'), captured('molecules-toggletabs--first-active', 'Molecules/ToggleTabs', 'First Active', 'tabs1')]
  const counts = { captured: 2, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 }
  json('sigma/captures/mobile/manifest.json', { version: 1, commit: 'c0ffee', treeHash: 'tree1', dirty: false, platforms: { ios: { device: 'iPhone 18 Pro', seconds: 1, clipSeconds: 0, counts } }, stories })
  for (const entry of stories) {
    // The capture's journal: one result per story, stamped with the code version it was made from.
    json(`sigma/captures/mobile/results/ios/${entry.id}.json`, { ...entry, versionKey: 'v1' })
    json(`sigma/captures/mobile/${entry.tree}`, stateTree(entry.id, 'before'))
    mkdirSync(path.join(dir, 'images'), { recursive: true })
    writeFileSync(path.join(dir, 'images', `${entry.image.hash}.png`), testPng(4, 4, () => [0, 0, 255, 255]))
  }
  return { hub, dir }
}

/**
 * A capture as a real one runs after the edit: every story `--only` matches redrawn with a new
 * image and journalled under the new code version, its tree with it, and the manifest written from
 * the journal's results of that version alone (capture/manifest.ts), so it holds only those.
 */
const fakeCapture = (dir, calls) => async (args) => {
  calls.push(args)
  const only = new RegExp(args[args.indexOf('--only') + 1])
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  const redrawn = manifest.stories.filter((entry) => only.test(entry.id)).map((entry) => ({ ...entry, image: { hash: `${entry.image.hash}-after`, width: 4, height: 4 } }))
  // The real store makes its folders: a board put back from main's baseline has no images/ (main keeps no picture).
  mkdirSync(path.join(dir, 'images'), { recursive: true })
  for (const entry of redrawn) {
    writeFileSync(path.join(dir, 'images', `${entry.image.hash}.png`), testPng(4, 4, () => [255, 0, 0, 255]))
    writeFileSync(path.join(dir, 'results', 'ios', `${entry.id}.json`), JSON.stringify({ ...entry, versionKey: 'v2' }))
    mkdirSync(path.join(dir, 'trees', 'ios'), { recursive: true })
    writeFileSync(path.join(dir, entry.tree), JSON.stringify(stateTree(entry.id, 'after')))
  }
  const counts = { captured: redrawn.length, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 }
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...manifest, commit: 'beef', treeHash: 'tree2', dirty: true, platforms: { ios: { ...manifest.platforms.ios, counts } }, stories: redrawn }))
  return 0
}

const AT = new Date('2026-12-04T10:00:00.000Z')

test('a dry run lists the states the change reaches (the Pill, and the tabs made of it), and captures nothing', { skip: NEEDS_DEPS }, async () => {
  const { hub } = writeHub()
  await sigma.runHubBuild({ hub })
  const calls = []
  const report = await sigma.runRecapture({ hub, app: null, since: 'HEAD', files: ['components/atoms/pill/pill.tsx'], dryRun: true, capture: async (args) => (calls.push(args), 0), now: () => AT })
  assert.deepEqual(calls, [])
  assert.deepEqual(report.apps, [
    {
      name: 'mobile',
      changed: ['components/atoms/pill/pill.tsx'],
      selection: {
        states: [
          { id: 'atoms-pill--time', platforms: ['ios'], via: ['components/atoms/pill/pill.tsx'] },
          { id: 'molecules-toggletabs--first-active', platforms: ['ios'], via: ['components/atoms/pill/pill.tsx'] },
        ],
        gone: [],
        unreached: [],
        unmapped: [],
        // The Pill's other story, and the home screen made of it: the catalog knows them, the capture never took them.
        uncaptured: [
          { id: 'atoms-pill--xp', via: ['components/atoms/pill/pill.tsx'] },
          { id: 'screens-home--default', via: ['components/atoms/pill/pill.tsx'] },
        ],
      },
      captured: false,
    },
  ])
})

test('a recapture captures only the states reached, keeps the others, records each before and after, and rebuilds the board', { skip: NEEDS_DEPS }, async () => {
  const { hub, dir } = writeHub()
  await sigma.runHubBuild({ hub })
  const calls = []
  const report = await sigma.runRecapture({ hub, app: 'mobile', since: 'HEAD', files: ['components/molecules/toggle-tabs/toggle-tabs.tsx'], dryRun: false, capture: fakeCapture(dir, calls), now: () => AT })
  assert.deepEqual(calls, [['capture', '--hub', hub, '--app', FIXTURE_APP, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json'), '--only', '^(?:molecules-toggletabs--first-active)$', '--platform', 'ios']])
  const record = JSON.parse(readFileSync(path.join(dir, 'recaptures', 'latest.json'), 'utf8'))
  assert.deepEqual(record, {
    version: 1,
    at: '2026-12-04T10:00:00.000Z',
    since: null,
    files: ['components/molecules/toggle-tabs/toggle-tabs.tsx'],
    states: [
      {
        id: 'molecules-toggletabs--first-active',
        platform: 'ios',
        title: 'Molecules/ToggleTabs',
        name: 'First Active',
        via: ['components/molecules/toggle-tabs/toggle-tabs.tsx'],
        // Both pictures are this feature's, kept in its capture folder; changed is the tree's say.
        before: { hash: 'tabs1', width: 4, height: 4 },
        after: { hash: 'tabs1-after', width: 4, height: 4 },
        trees: { before: stateTreeHash(stateTree('molecules-toggletabs--first-active', 'before')), after: stateTreeHash(stateTree('molecules-toggletabs--first-active', 'after')) },
        status: 'captured',
        changed: true,
      },
    ],
    // Where the run's time went (spec D15): the fake capture records no Metro or device time.
    timing: { runSeconds: 0, metroSeconds: null, prepareSeconds: null },
  })
  assert.deepEqual(report.apps.map((app) => [app.name, app.captured, app.record]), [['mobile', true, path.join(dir, 'recaptures', 'latest.json')]])
  // The states the change does not reach keep their capture: carried into the new code version.
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  assert.deepEqual(
    { commit: manifest.commit, dirty: manifest.dirty, counts: manifest.platforms.ios.counts, images: manifest.stories.map((entry) => [entry.id, entry.image.hash]) },
    {
      commit: 'beef',
      dirty: true,
      counts: { captured: 2, failed: 0, quarantined: 0, rendersNothing: 0, clips: 0, clipFailures: 0 },
      images: [
        ['atoms-pill--time', 'pill1'],
        ['molecules-toggletabs--first-active', 'tabs1-after'],
      ],
    },
  )
  assert.deepEqual(
    ['atoms-pill--time', 'molecules-toggletabs--first-active'].map((id) => JSON.parse(readFileSync(path.join(dir, 'results', 'ios', `${id}.json`), 'utf8')).versionKey),
    ['v2', 'v2'],
  )
  assert.equal(report.board, path.join(hub, 'sigma', 'captures', 'index.html'))
  // The board has no Changed view (spec D10): the record is the changes canvas's and the review video's.
  assert.doesNotMatch(readFileSync(path.join(dir, 'site', 'index.html'), 'utf8'), /changed\.js/)
  assert.deepEqual(['changed.js', path.join('data', 'changed.js')].filter((file) => existsSync(path.join(dir, 'site', file))), [])
  assert.deepEqual(JSON.parse(readFileSync(path.join(hub, 'sigma', 'captures', 'board.json'), 'utf8')).apps.map((app) => [app.name, 'changed' in app]), [['mobile', false]])
})

test('a change that reaches nothing captures nothing and leaves the last record', { skip: NEEDS_DEPS }, async () => {
  const { hub, dir } = writeHub()
  await sigma.runHubBuild({ hub })
  const calls = []
  const report = await sigma.runRecapture({ hub, app: null, since: 'HEAD', files: ['utils/level-art.ts'], dryRun: false, capture: fakeCapture(dir, calls), now: () => AT })
  assert.deepEqual(calls, [])
  assert.deepEqual(report.apps, [{ name: 'mobile', changed: ['utils/level-art.ts'], selection: { states: [], gone: [], unreached: ['utils/level-art.ts'], unmapped: [], uncaptured: [] }, mayRender: ['utils/level-art.ts'], captured: false }])
  assert.equal(existsSync(path.join(dir, 'recaptures', 'latest.json')), false)
})

test('a recapture warns when a changed file no state reaches may still change what renders, and names what to run instead; docs never count', { skip: NEEDS_DEPS }, async () => {
  const { hub } = writeHub()
  await sigma.runHubBuild({ hub })
  const lines = []
  const files = ['README.md', 'components/atoms/pill/pill.tsx', 'package.json']
  const report = await sigma.runRecapture({ hub, app: null, since: 'HEAD', files, dryRun: true, capture: async () => 0, now: () => AT, log: (line) => lines.push(line) })
  assert.deepEqual(report.apps.map((app) => [app.selection.unreached, app.mayRender]), [[['README.md', 'package.json'], ['package.json']]])
  assert.deepEqual(lines, [
    'mobile: warning: package.json reaches no captured state through an import but may still change what renders; the states not captured again keep their old capture. Read it. Only a person can ask for every story: sigma recapture --full.',
  ])
  const docsOnly = await sigma.runRecapture({ hub, app: null, since: 'HEAD', files: ['README.md'], dryRun: true, capture: async () => 0, now: () => AT })
  assert.deepEqual(docsOnly.apps.map((app) => app.mayRender), [undefined])
  // The commands say it too: recapture on stderr, states in its JSON.
  const dry = run(['recapture', '--hub', hub, '--files', 'package.json', '--dry-run'])
  assert.equal(dry.status, 0, dry.stderr)
  assert.equal(dry.stderr, `sigma recapture: ${lines[0]}\n`)
  const states = run(['states', '--hub', hub, '--files', 'package.json'])
  assert.deepEqual(JSON.parse(states.stdout), { mobile: { changed: ['package.json'], states: [], gone: [], unreached: ['package.json'], unmapped: [], uncaptured: [], mayRender: ['package.json'] } })
})

test('a capture that stops is resumed once, and takes again every state it was asked for: one an earlier recapture of the same commit took, before the last edit, is not kept', { skip: NEEDS_DEPS }, async () => {
  const { hub, dir } = writeHub()
  await sigma.runHubBuild({ hub })
  // An earlier recapture of this commit (the tree dirty) took the Pill: journalled under the code version a capture records now.
  const pillFile = path.join(dir, 'results', 'ios', 'atoms-pill--time.json')
  writeFileSync(pillFile, JSON.stringify({ ...JSON.parse(readFileSync(pillFile, 'utf8')), image: { hash: 'pill0', width: 4, height: 4 }, versionKey: 'v2' }))
  writeFileSync(path.join(dir, 'images', 'pill0.png'), testPng(4, 4, () => [0, 255, 0, 255]))
  const calls = []
  const redraw = fakeCapture(dir, [])
  let runs = 0
  // It stops before taking anything; resumed, it skips what the journal holds as captured from this code, as a real capture does.
  const capture = async (args) => {
    calls.push(args)
    runs += 1
    if (runs === 1) return 1
    const only = new RegExp(args[args.indexOf('--only') + 1])
    const kept = ['atoms-pill--time', 'molecules-toggletabs--first-active'].filter((id) => {
      const file = path.join(dir, 'results', 'ios', `${id}.json`)
      return existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).versionKey === 'v2'
    })
    const taken = ['atoms-pill--time', 'molecules-toggletabs--first-active'].filter((id) => only.test(id) && !kept.includes(id))
    calls.push(...taken.map((id) => `took ${id}`))
    return redraw([...args.slice(0, args.indexOf('--only')), '--only', `^(?:${taken.join('|')})$`])
  }
  const lines = []
  const report = await sigma.runRecapture({ hub, app: 'mobile', since: 'HEAD', files: ['components/atoms/pill/pill.tsx'], dryRun: false, capture, now: () => AT, log: (line) => lines.push(line) })
  const args = ['capture', '--hub', hub, '--app', FIXTURE_APP, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json'), '--only', '^(?:atoms-pill--time|molecules-toggletabs--first-active)$', '--platform', 'ios']
  assert.deepEqual(calls, [args, [...args, '--resume'], 'took atoms-pill--time', 'took molecules-toggletabs--first-active'])
  assert.ok(lines.includes('mobile: the capture stopped (exit 1): resuming it once, keeping what it took'), lines.join('\n'))
  assert.deepEqual(report.apps.map(({ name, captured, exit }) => ({ name, captured, exit })), [{ name: 'mobile', captured: true, exit: 0 }])
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')).stories.map((entry) => [entry.id, entry.image.hash]), [['atoms-pill--time', 'pill1-after'], ['molecules-toggletabs--first-active', 'tabs1-after']])
})

test('a capture that fails records nothing and rebuilds nothing: the report carries its exit code', { skip: NEEDS_DEPS }, async () => {
  const { hub, dir } = writeHub()
  await sigma.runHubBuild({ hub })
  const report = await sigma.runRecapture({ hub, app: null, since: 'HEAD', files: ['components/molecules/toggle-tabs/toggle-tabs.tsx'], dryRun: false, capture: async () => 1, now: () => AT })
  assert.deepEqual(
    report.apps.map(({ name, captured, exit, record }) => ({ name, captured, exit, record })),
    [{ name: 'mobile', captured: false, exit: 1, record: undefined }],
  )
  assert.equal(report.board, null)
  assert.equal(existsSync(path.join(dir, 'recaptures', 'latest.json')), false)
})

test('an app never captured, with no canvas either, is skipped with why', { skip: NEEDS_DEPS }, async () => {
  const { hub, dir } = writeHub()
  rmSync(path.join(dir, 'manifest.json'))
  const report = await sigma.runRecapture({ hub, app: null, since: 'HEAD', files: ['components/atoms/pill/pill.tsx'], dryRun: true, capture: async () => 0, now: () => AT })
  assert.deepEqual(report.apps, [{ name: 'mobile', changed: ['components/atoms/pill/pill.tsx'], selection: null, captured: false, skipped: `it has no capture yet. For a few stories: sigma capture --only <regex>, then sigma build. The first capture of them all is a full one, and only a person can ask for it: sigma init --hub ${hub} --full` }])
})

test('an app captured and with no board built, as sigma init leaves it, is selected from its code’s own catalog', { skip: NEEDS_DEPS }, async () => {
  const { hub, dir } = writeHub()
  const options = { hub, app: null, since: 'HEAD', files: ['components/molecules/toggle-tabs/toggle-tabs.tsx'], dryRun: true, capture: async () => 0, now: () => AT }
  const unbuilt = await sigma.runRecapture(options)
  assert.equal(existsSync(path.join(dir, 'site')), false, 'a dry run builds nothing')
  assert.deepEqual(unbuilt.apps[0].selection.states, [{ id: 'molecules-toggletabs--first-active', platforms: ['ios'], via: ['components/molecules/toggle-tabs/toggle-tabs.tsx'] }])
  await sigma.runHubBuild({ hub })
  assert.deepEqual(unbuilt, await sigma.runRecapture(options))
})

test('sigma states prints the selection as JSON; sigma recapture without --hub prints its usage', { skip: NEEDS_DEPS }, async () => {
  const { hub } = writeHub()
  await sigma.runHubBuild({ hub })
  const states = run(['states', '--hub', hub, '--files', 'components/atoms/text/text.tsx,components/atoms/pill/index.ts'])
  assert.equal(states.status, 0, states.stderr)
  assert.deepEqual(JSON.parse(states.stdout), {
    mobile: {
      changed: ['components/atoms/pill/index.ts', 'components/atoms/text/text.tsx'],
      states: [
        { id: 'atoms-pill--time', platforms: ['ios'], via: ['components/atoms/pill/index.ts', 'components/atoms/text/text.tsx'] },
        { id: 'molecules-toggletabs--first-active', platforms: ['ios'], via: ['components/atoms/pill/index.ts', 'components/atoms/text/text.tsx'] },
      ],
      gone: [],
      unreached: [],
      unmapped: [],
      // Known to the catalog, never captured: the Pill's other story, the home screen made of it, and a story of a component made of Text.
      uncaptured: [
        { id: 'atoms-pill--xp', via: ['components/atoms/pill/index.ts', 'components/atoms/text/text.tsx'] },
        { id: 'molecules-gone--default', via: ['components/atoms/text/text.tsx'] },
        { id: 'screens-home--default', via: ['components/atoms/pill/index.ts', 'components/atoms/text/text.tsx'] },
      ],
    },
  })
  const usage = 'usage: sigma recapture --hub <dir> [--app <name>] [--since <git ref>] [--files <a,b,…>] [--platform ios|android|web] [--preview [--states <id,…>] | --full] [--baseline <hub>] [--dry-run]\n'
  assert.deepEqual([run(['recapture']).status, run(['recapture']).stderr], [2, usage])
  assert.deepEqual([run(['states', '--app']).status, run(['states', '--app']).stderr], [2, 'usage: sigma states --hub <dir> [--app <name>] [--since <git ref>] [--files <a,b,…>] [--platform ios|android|web] [--preview [--states <id,…>]] [--baseline <hub>]\n'])
})

// ── the preview (spec D12, D15) ──

const PILL = 'components/atoms/pill/pill.tsx'

test("a preview recapture takes the changed component's own stories, then the screens that render it, up to the hub's cap, on one platform; the rest is listed, and kept off the new board", { skip: NEEDS_DEPS }, async () => {
  const { hub, dir } = writeHub({ max: 2 })
  await sigma.runHubBuild({ hub })
  const calls = []
  const redraw = fakeCapture(dir, calls)
  // The capture records where its time went.
  const capture = async (args) => {
    const exit = await redraw(args)
    const file = path.join(dir, 'manifest.json')
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), timing: { runSeconds: 80, metroSeconds: 30, prepareSeconds: 5 } }))
    return exit
  }
  const clock = [AT, new Date('2026-12-04T10:01:30.000Z')]
  const report = await sigma.runRecapture({ hub, app: null, since: 'HEAD', files: [PILL], dryRun: false, preview: { named: [] }, capture, now: () => clock.shift() ?? new Date('2026-12-04T10:01:30.000Z') })
  // Its own stories (the second never captured: captured as new), on iOS alone.
  assert.deepEqual(calls, [['capture', '--hub', hub, '--app', FIXTURE_APP, '--config', path.join(hub, 'sigma', 'mobile', 'capture.json'), '--only', '^(?:atoms-pill--time|atoms-pill--xp)$', '--platform', 'ios']])
  assert.deepEqual(report.apps[0].preview, { platform: 'ios', max: 2, catalog: 'rebuilt' })
  const record = JSON.parse(readFileSync(path.join(dir, 'recaptures', 'latest.json'), 'utf8'))
  assert.deepEqual(
    { states: record.states.map((state) => [state.id, state.after?.hash]), preview: record.preview, left: record.left, stale: record.stale, timing: record.timing },
    {
      states: [['atoms-pill--time', 'pill1-after']],
      preview: { platform: 'ios', max: 2 },
      // The home screen renders the Pill: past the cap, it waits for the gate.
      left: [{ id: 'screens-home--default', platforms: ['ios'], via: [PILL], why: 'screen' }],
      // The tabs are made of the Pill: reached, not captured again.
      stale: [{ id: 'molecules-toggletabs--first-active', platforms: ['ios'], via: [PILL] }],
      timing: { runSeconds: 90, metroSeconds: 30, prepareSeconds: 5 },
    },
  )
  // The new board holds what was captured again; the tabs keep their old capture, under the old code version, off it.
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  assert.deepEqual(manifest.stories.map((entry) => [entry.id, entry.image.hash]), [['atoms-pill--time', 'pill1-after']])
  assert.deepEqual(manifest.timing, { runSeconds: 80, metroSeconds: 30, prepareSeconds: 5 })
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'results', 'ios', 'molecules-toggletabs--first-active.json'), 'utf8')).versionKey, 'v1')
})

test('a preview rebuilds the catalog from the code first: a saved catalog older than the code does not hide a component', { skip: NEEDS_DEPS }, async () => {
  const { hub, dir } = writeHub()
  await sigma.runHubBuild({ hub })
  // The saved catalog predates the Pill.
  const saved = path.join(dir, 'site', 'data', 'catalog.json')
  const catalog = JSON.parse(readFileSync(saved, 'utf8'))
  writeFileSync(saved, JSON.stringify({ ...catalog, components: catalog.components.filter((component) => component.file !== PILL) }))
  const report = await sigma.runRecapture({ hub, app: null, since: 'HEAD', files: [PILL], dryRun: true, preview: { named: [] }, capture: async () => 0, now: () => AT })
  assert.deepEqual(report.apps[0].selection.states.map((state) => [state.id, state.why]), [
    ['atoms-pill--time', 'own story'],
    ['atoms-pill--xp', 'own story'],
    ['screens-home--default', 'screen'],
  ])
})

test('a catalog that cannot be rebuilt from the code leaves the preview on file reach, and it says why', { skip: NEEDS_DEPS }, async () => {
  const { hub } = writeHub()
  await sigma.runHubBuild({ hub })
  const lines = []
  const report = await sigma.runRecapture({
    hub,
    app: null,
    since: 'HEAD',
    files: [PILL],
    dryRun: true,
    preview: { named: [] },
    catalogOf: async () => {
      throw new Error('a type error in the app')
    },
    capture: async () => 0,
    now: () => AT,
    log: (line) => lines.push(line),
  })
  assert.deepEqual(report.apps[0].preview, { platform: 'ios', max: 12, catalog: 'saved: a type error in the app' })
  assert.deepEqual(report.apps[0].selection.states.map((state) => [state.id, state.why]), [
    ['atoms-pill--time', 'file reach'],
    ['atoms-pill--xp', 'file reach'],
    ['molecules-toggletabs--first-active', 'file reach'],
    ['screens-home--default', 'file reach'],
  ])
  assert.deepEqual(lines, ['mobile: the catalog could not be rebuilt from the code (a type error in the app): the preview uses file reach'])
})

test('sigma states --preview prints the preview as JSON, on the platform asked for; --platform without --preview narrows the selection; bad flags print the usage', { skip: NEEDS_DEPS }, async () => {
  const { hub } = writeHub({ max: 3, platform: 'android' })
  await sigma.runHubBuild({ hub })
  const states = run(['states', '--hub', hub, '--files', PILL, '--preview', '--states', 'screens-home--default,screens-nowhere--default'])
  assert.equal(states.status, 0, states.stderr)
  assert.deepEqual(JSON.parse(states.stdout), {
    mobile: {
      changed: [PILL],
      // The hub's preview settings: three states, on Android.
      preview: { platform: 'android', max: 3, catalog: 'rebuilt' },
      states: [
        { id: 'atoms-pill--time', platforms: ['android'], via: [PILL], why: 'own story', added: true },
        { id: 'atoms-pill--xp', platforms: ['android'], via: [PILL], why: 'own story', added: true },
        { id: 'screens-home--default', platforms: ['android'], via: [PILL], why: 'screen', added: true },
      ],
      left: [{ id: 'screens-nowhere--default', platforms: ['android'], via: [], why: 'not in the catalog' }],
      stale: [
        { id: 'atoms-pill--time', platforms: ['ios'], via: [PILL] },
        { id: 'molecules-toggletabs--first-active', platforms: ['ios'], via: [PILL] },
      ],
      gone: [],
      unreached: [],
      unmapped: [],
      uncaptured: [],
    },
  })
  const ios = JSON.parse(run(['states', '--hub', hub, '--files', PILL, '--preview', '--platform', 'ios']).stdout).mobile
  assert.deepEqual([ios.preview, ios.states.map((state) => state.platforms[0])], [{ platform: 'ios', max: 3, catalog: 'rebuilt' }, ['ios', 'ios', 'ios']])
  // Without --preview, --platform narrows the file reach to one platform.
  const narrowed = JSON.parse(run(['states', '--hub', hub, '--files', PILL, '--platform', 'android']).stdout).mobile
  assert.deepEqual([narrowed.states, narrowed.stale.map((state) => [state.id, state.platforms])], [[], [['atoms-pill--time', ['ios']], ['molecules-toggletabs--first-active', ['ios']]]])
  const usage = 'usage: sigma states --hub <dir> [--app <name>] [--since <git ref>] [--files <a,b,…>] [--platform ios|android|web] [--preview [--states <id,…>]] [--baseline <hub>]\n'
  for (const args of [['--platform', 'windows'], ['--states', 'x']]) assert.deepEqual([run(['states', '--hub', hub, ...args]).status, run(['states', '--hub', hub, ...args]).stderr], [2, usage], args.join(' '))
})

// ── a board that starts from another hub's baseline (spec D13: a prototype's worktree over main's) ──

/** The workspace's hub, with main's baseline of the app recorded as `sigma baseline` writes it (no picture), and a variant's hub over the same app with no board yet. */
async function baselineAndVariant() {
  const main = writeHub({ max: 2 })
  await sigma.runHubBuild({ hub: main.hub })
  const base = path.join(main.hub, 'sigma', 'captures', 'baseline', 'mobile')
  for (const part of ['manifest.json', 'results', 'trees']) cpSync(path.join(main.dir, part), path.join(base, part), { recursive: true })
  copyFileSync(path.join(main.dir, 'site', 'data', 'catalog.json'), path.join(base, 'catalog.json'))
  writeFileSync(path.join(base, 'baseline.json'), JSON.stringify({ version: 1, app: 'mobile', ref: 'main', commit: 'c0ffee', treeHash: 'tree1', at: '2026-12-03T09:30:00.000Z' }))
  const variant = writeHub({ max: 2 })
  rmSync(variant.dir, { recursive: true, force: true })
  return { main, base, variant }
}

test('the preview of an app whose capture config pins one platform is on that platform, whatever platform the hub’s preview names', { skip: NEEDS_DEPS }, async () => {
  const { hub } = writeHub({ max: 3, platform: 'android' })
  writeFileSync(path.join(hub, 'sigma', 'mobile', 'capture.json'), JSON.stringify({ outDir: 'sigma/captures/mobile', devices: { ios: 'iPhone 18 Pro' } }))
  await sigma.runHubBuild({ hub })
  const states = run(['states', '--hub', hub, '--files', PILL, '--preview'])
  assert.equal(states.status, 0, states.stderr)
  const { preview, states: taken } = JSON.parse(states.stdout).mobile
  assert.deepEqual([preview, [...new Set(taken.flatMap((state) => state.platforms))]], [{ platform: 'ios', max: 3, catalog: 'rebuilt' }, ['ios']])
})

test("--baseline <hub>: the board starts from that hub's baseline, its before is main's tree with no picture, and the record names the baseline; main's baseline is untouched", { skip: NEEDS_DEPS }, async () => {
  const { main, base, variant } = await baselineAndVariant()
  const recorded = readFileSync(path.join(base, 'manifest.json'), 'utf8')
  const calls = []
  const report = await sigma.runRecapture({ hub: variant.hub, app: null, since: 'HEAD', files: [PILL], dryRun: false, preview: { named: [] }, baseline: main.hub, capture: fakeCapture(variant.dir, calls), now: () => AT })
  assert.deepEqual(calls, [['capture', '--hub', variant.hub, '--app', FIXTURE_APP, '--config', path.join(variant.hub, 'sigma', 'mobile', 'capture.json'), '--only', '^(?:atoms-pill--time|atoms-pill--xp)$', '--platform', 'ios']])
  assert.equal(report.apps[0].captured, true)
  const record = JSON.parse(readFileSync(path.join(variant.dir, 'recaptures', 'latest.json'), 'utf8'))
  assert.deepEqual(
    { states: record.states.map((state) => [state.id, state.before?.hash ?? null, state.after?.hash ?? null, typeof state.trees.before, state.trees.before === state.trees.after]), baseline: record.baseline, left: record.left },
    { states: [['atoms-pill--time', null, 'pill1-after', 'string', false]], baseline: { ref: 'main', commit: 'c0ffee', at: '2026-12-03T09:30:00.000Z' }, left: [{ id: 'screens-home--default', platforms: ['ios'], via: [PILL], why: 'screen' }] },
  )
  // Before is main's state with no picture (main keeps none: the app canvas shows it); after is the feature's picture; the board is built.
  assert.deepEqual([existsSync(path.join(variant.dir, 'images', 'pill1.png')), existsSync(path.join(variant.dir, 'images', 'pill1-after.png'))], [false, true])
  assert.ok(existsSync(path.join(variant.dir, 'site', 'index.html')))
  assert.equal(readFileSync(path.join(base, 'manifest.json'), 'utf8'), recorded)
})

/** An earlier recapture's record in the variant's capture folder, as a run before the restore left it. */
function oldRecord(dir) {
  mkdirSync(path.join(dir, 'recaptures'), { recursive: true })
  writeFileSync(path.join(dir, 'recaptures', 'latest.json'), JSON.stringify({ version: 1, at: '2026-12-01T00:00:00.000Z', since: 'HEAD', files: ['old.tsx'], states: [] }))
}

test("--baseline <hub>: the restore takes away an earlier recapture's record; with nothing to capture again, the restored board is built with none beside it", { skip: NEEDS_DEPS }, async () => {
  const { main, variant } = await baselineAndVariant()
  oldRecord(variant.dir)
  const report = await sigma.runRecapture({ hub: variant.hub, app: null, since: 'HEAD', files: ['docs/notes.md'], dryRun: false, preview: { named: [] }, baseline: main.hub, capture: async () => assert.fail('nothing to capture'), now: () => AT })
  assert.deepEqual(report.apps.map(({ captured, selection }) => [captured, selection.states.length]), [[false, 0]])
  assert.equal(existsSync(path.join(variant.dir, 'recaptures', 'latest.json')), false)
  assert.ok(existsSync(path.join(variant.dir, 'site', 'index.html')))
})

test('--baseline <hub>: a capture that fails still builds the restored board, with no record from before, and reports its exit code', { skip: NEEDS_DEPS }, async () => {
  const { main, variant } = await baselineAndVariant()
  oldRecord(variant.dir)
  const report = await sigma.runRecapture({ hub: variant.hub, app: null, since: 'HEAD', files: [PILL], dryRun: false, preview: { named: [] }, baseline: main.hub, capture: async () => 1, now: () => AT })
  assert.deepEqual(report.apps.map(({ name, captured, exit, record }) => ({ name, captured, exit, record })), [{ name: 'mobile', captured: false, exit: 1, record: undefined }])
  assert.notEqual(report.board, null)
  assert.ok(existsSync(path.join(variant.dir, 'site', 'index.html')))
  assert.equal(existsSync(path.join(variant.dir, 'recaptures', 'latest.json')), false)
})

test('--baseline <hub> in a dry run (sigma states) selects from the baseline and writes nothing; with no baseline recorded the app is skipped with why', { skip: NEEDS_DEPS }, async () => {
  const { main, variant } = await baselineAndVariant()
  const states = run(['states', '--hub', variant.hub, '--files', PILL, '--preview', '--baseline', main.hub])
  assert.equal(states.status, 0, states.stderr)
  const answer = JSON.parse(states.stdout).mobile
  assert.deepEqual([answer.preview, answer.states.map((state) => [state.id, state.why, state.added ?? false])], [
    { platform: 'ios', max: 2, catalog: 'rebuilt' },
    [
      ['atoms-pill--time', 'own story', false],
      ['atoms-pill--xp', 'own story', true],
    ],
  ])
  assert.equal(existsSync(variant.dir), false)

  const bare = writeHub()
  const none = run(['states', '--hub', variant.hub, '--files', PILL, '--preview', '--baseline', bare.hub])
  assert.equal(none.status, 0, none.stderr)
  assert.deepEqual(JSON.parse(none.stdout), { mobile: { changed: [PILL], skipped: `no baseline of mobile is recorded in ${bare.hub}: record main's with sigma baseline --hub ${bare.hub}` } })
  assert.equal(existsSync(variant.dir), false)
  const usage = 'usage: sigma recapture --hub <dir> [--app <name>] [--since <git ref>] [--files <a,b,…>] [--platform ios|android|web] [--preview [--states <id,…>] | --full] [--baseline <hub>] [--dry-run]\n'
  assert.deepEqual([run(['recapture', '--hub', variant.hub, '--baseline']).status, run(['recapture', '--hub', variant.hub, '--baseline']).stderr], [2, usage])
})

test("the hub's preview settings are checked: a cap is a positive whole number, the platform a native one", () => {
  const hub = mkdtempSync(path.join(tmpdir(), 'sigma-preview-config-'))
  const write = (preview) =>
    writeFileSync(path.join(hub, 'grimoire.config.json'), JSON.stringify({ sigma: { apps: [{ name: 'mobile', repo: '.', kind: 'react-native', build: 'b.json' }], publish: { target: 'local' }, ...(preview === undefined ? {} : { preview }) } }))
  write(undefined)
  assert.deepEqual(sigma.readHub(hub).preview, { max: 12, platform: 'ios' })
  write({ max: 4, platform: 'android' })
  assert.deepEqual(sigma.readHub(hub).preview, { max: 4, platform: 'android' })
  for (const bad of [{ max: 0 }, { max: 2.5 }, { platform: 'web' }, 'yes']) {
    write(bad)
    assert.throws(() => sigma.readHub(hub), /the sigma block of .* is not valid: preview must be \{ "max": a whole number from 1, "platform": "ios" or "android" \}, each optional/, JSON.stringify(bad))
  }
})
