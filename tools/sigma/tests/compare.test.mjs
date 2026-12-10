// grimoire · tests for `sigma compare`: two capture folders compared by content.
//   Run:  node tools/sigma/tests/compare.test.mjs
// Each test writes small capture folders into a temp dir; nothing here touches the repository.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { compareCaptures, formatReport } from '../sigma.mjs'

const SIGMA = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'sigma.mjs')

const tree = (storyId, platform, label) => ({
  storyId,
  platform,
  window: { width: 402, height: 874, scale: 3, fontScale: 1 },
  root: {
    type: 'RCTView', testID: 'design-canvas-root', className: null, style: { flex: 1 }, text: null, owners: [],
    box: { x: 0, y: 0, width: 402, height: 874 },
    children: [{ type: 'RCTText', testID: null, className: 'text-base', style: { fontSize: 14 }, text: label, owners: ['Button'], box: { x: 8, y: 8, width: 80, height: 20 }, children: [] }],
  },
})

const story = (id, platform, hash, extra = {}) => ({
  id, title: 'Atoms/Button', name: id, level: 'atoms', platform,
  image: { hash, width: 1206, height: 2622 },
  tree: `trees/${platform}/${id}.json`, clip: null, failure: null, quarantine: null, status: 'captured',
  durationMs: 1000, ...extra,
})

const catalog = () => ({
  version: 1,
  capture: { commit: 'aaaa', treeHash: 'bbbb', dirty: false },
  summary: { components: 1, stories: 2 },
  components: [{ id: 'components/atoms/button.tsx#Button', name: 'Button', level: 'atoms', variants: [{ storyId: 'atoms-button--primary' }] }],
  unmatchedStories: [],
  screens: { summary: { screens: 1 }, screens: [{ route: '/home', stories: ['screens-home--default'] }], unmatchedStories: [] },
  assets: { summary: { files: 0 } },
  tokens: {
    colors: [{ id: '#ffffffff', spellings: ['#fff'] }, { id: '#000000ff', spellings: ['#000'] }],
    radii: [{ value: 4, onScale: true }],
    divergences: [{ componentId: 'components/atoms/button.tsx#Button', colors: [], radii: [] }],
  },
})

/** A capture folder: manifest, one tree per story, the catalog at site/data/catalog.json. */
function writeCapture(dir, { commit = '3cfe', stories, trees, cat = catalog() }) {
  mkdirSync(path.join(dir, 'site', 'data'), { recursive: true })
  for (const [file, value] of Object.entries(trees)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    writeFileSync(path.join(dir, file), JSON.stringify(value))
  }
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    version: 1, commit, treeHash: `${commit}-tree`, dirty: false,
    platforms: { ios: { device: 'iPhone 18 Pro', seconds: 100, clipSeconds: 3, counts: { captured: 2, failed: 0 } } },
    stories,
  }))
  writeFileSync(path.join(dir, 'site', 'data', 'catalog.json'), JSON.stringify(cat))
}

const base = () => ({
  stories: [story('atoms-button--primary', 'ios', '1111'), story('screens-home--default', 'ios', '2222')],
  trees: {
    'trees/ios/atoms-button--primary.json': tree('atoms-button--primary', 'ios', 'Go'),
    'trees/ios/screens-home--default.json': tree('screens-home--default', 'ios', 'Home'),
  },
})

function withDirs(fn) {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-compare-'))
  try { return fn(path.join(root, 'ref'), path.join(root, 'cap'), root) } finally { rmSync(root, { recursive: true, force: true }) }
}

test('a capture compared with itself, or with a copy made from another commit, has no differences', () => withDirs((ref, cap) => {
  writeCapture(ref, base())
  // Another run: other commit, timings and tree paths are not content.
  const other = base()
  other.stories = other.stories.map((s) => ({ ...s, durationMs: 5000 }))
  writeCapture(cap, { ...other, commit: 'ffff', cat: { ...catalog(), capture: { commit: 'ffff', treeHash: 'eeee', dirty: true } } })
  assert.deepEqual(compareCaptures(ref, ref), [])
  assert.deepEqual(compareCaptures(ref, cap), [])
}))

test('one token and one tree node altered are reported, and a picture changed alone is not: trees decide, never pixels', () => withDirs((ref, cap) => {
  writeCapture(ref, base())
  const changed = base()
  changed.stories[0] = story('atoms-button--primary', 'ios', '9999')
  changed.trees['trees/ios/screens-home--default.json'] = tree('screens-home--default', 'ios', 'Welcome')
  const cat = catalog()
  cat.tokens.radii = [{ value: 4, onScale: false }]
  writeCapture(cap, { ...changed, cat })

  assert.deepEqual(compareCaptures(ref, cap), [
    { section: 'trees', kind: 'changed', key: 'ios/screens-home--default', path: 'root.children[0].text', reference: 'Home', capture: 'Welcome' },
    { section: 'tokens.radii', kind: 'changed', key: '4', path: 'onScale', reference: true, capture: false },
  ])
}))

test('stories, components, screens and colours missing or extra are reported by key', () => withDirs((ref, cap) => {
  writeCapture(ref, base())
  const fewer = base()
  fewer.stories = [fewer.stories[0], story('atoms-button--ghost', 'ios', '3333')]
  fewer.trees['trees/ios/atoms-button--ghost.json'] = tree('atoms-button--ghost', 'ios', 'Go')
  const cat = catalog()
  cat.components = []
  cat.screens.screens.push({ route: '/profile', stories: [] })
  cat.tokens.colors = [cat.tokens.colors[0]]
  writeCapture(cap, { ...fewer, cat })

  assert.deepEqual(compareCaptures(ref, cap), [
    { section: 'stories', kind: 'missing', key: 'ios/screens-home--default' },
    { section: 'stories', kind: 'extra', key: 'ios/atoms-button--ghost' },
    { section: 'components', kind: 'missing', key: 'components/atoms/button.tsx#Button' },
    { section: 'screens.screens', kind: 'extra', key: '/profile' },
    { section: 'tokens.colors', kind: 'missing', key: '#000000ff' },
  ])
}))

test('a story that failed in the capture is a story difference, and its missing tree is not reported twice', () => withDirs((ref, cap) => {
  writeCapture(ref, base())
  const failed = base()
  failed.stories[1] = story('screens-home--default', 'ios', '2222', { status: 'failed', tree: null, failure: { class: 'settle', reason: 'never settled' } })
  delete failed.trees['trees/ios/screens-home--default.json']
  writeCapture(cap, failed)

  assert.deepEqual(compareCaptures(ref, cap), [
    { section: 'stories', kind: 'changed', key: 'ios/screens-home--default', path: 'failure', reference: null, capture: { class: 'settle', reason: 'never settled' } },
    { section: 'stories', kind: 'changed', key: 'ios/screens-home--default', path: 'status', reference: 'captured', capture: 'failed' },
  ])
}))

test('the report groups differences by section and marks explained ones', () => {
  const diffs = [
    { section: 'images', kind: 'changed', key: 'ios/a', path: 'hash', reference: '1', capture: '2' },
    { section: 'tokens.colors', kind: 'missing', key: '#000000ff' },
  ]
  assert.equal(formatReport(diffs, [{ section: 'images', key: 'ios/a', reason: 'font hinting differs on this sim' }]), [
    '2 differences, 1 unexplained',
    '',
    'images',
    '  changed  ios/a  hash: "1" → "2"  (explained: font hinting differs on this sim)',
    '',
    'tokens.colors',
    '  missing  #000000ff',
    '',
  ].join('\n'))
  assert.equal(formatReport([], []), 'No differences\n')
})

test('the CLI exits 0 when equal, 1 on an unexplained difference, 0 once it is explained, 2 on a bad call', () => withDirs((ref, cap, root) => {
  writeCapture(ref, base())
  cpSync(ref, cap, { recursive: true })
  const run = (...args) => spawnSync(process.execPath, [SIGMA, 'compare', ...args], { encoding: 'utf8' })

  const same = run(ref, cap)
  assert.deepEqual([same.status, same.stdout], [0, 'No differences\n'])

  // A picture changed alone is no difference; a tree changed is.
  const repainted = base()
  repainted.stories[0] = story('atoms-button--primary', 'ios', '9999')
  writeCapture(cap, repainted)
  assert.deepEqual([run(ref, cap).status, run(ref, cap).stdout], [0, 'No differences\n'])
  const changed = base()
  changed.trees['trees/ios/screens-home--default.json'] = tree('screens-home--default', 'ios', 'Welcome')
  writeCapture(cap, changed)
  const unexplained = run(ref, cap)
  assert.equal(unexplained.status, 1)
  assert.match(unexplained.stdout, /^1 difference, 1 unexplained\n/)

  const explained = path.join(root, 'explained.json')
  writeFileSync(explained, JSON.stringify([{ section: 'trees', key: 'ios/screens-home--default', reason: 'known' }]))
  const ok = run(ref, cap, '--explained', explained)
  assert.equal(ok.status, 0)

  const json = run(ref, cap, '--json')
  assert.deepEqual(JSON.parse(json.stdout), [{ section: 'trees', kind: 'changed', key: 'ios/screens-home--default', path: 'root.children[0].text', reference: 'Home', capture: 'Welcome', explained: null }])

  const bad = run(ref)
  assert.deepEqual([bad.status, bad.stderr], [2, 'usage: sigma compare <reference> <capture> [--explained <file>] [--json]\n'])
  const missing = run(ref, path.join(root, 'nope'))
  assert.equal(missing.status, 2)
  assert.match(missing.stderr, /no manifest\.json in .*nope/)
}))

test('the CLI stops quietly when what reads its report closes early (`| head -1`), with no EPIPE trace', () => withDirs((ref, cap) => {
  writeCapture(ref, base())
  const many = base()
  many.stories = Array.from({ length: 4000 }, (_, i) => story(`atoms-x--s${i}`, 'ios', `h${i}`))
  writeCapture(cap, many)
  const result = spawnSync('/bin/sh', ['-c', `"${process.execPath}" "${SIGMA}" compare "${ref}" "${cap}" | head -1`], { encoding: 'utf8' })
  assert.deepEqual([result.stdout, result.stderr], ['4002 differences, 4002 unexplained\n', ''])
}))
