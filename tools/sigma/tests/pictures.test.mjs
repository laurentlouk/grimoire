// grimoire · tests for a capture folder's pictures, kept by feature (capture/pictures.ts): one folder
// per branch, unique even when two branches share a safe name; a switch that stops part way repaired
// by the next one; a detached HEAD; a run outside git; folders written with the old names moved; and
// the refresh's cleanup, which deletes the pictures of a done feature (its latest PR merged or closed,
// as gh says; or its branch gone everywhere) and keeps an open one's, the checked-out one's and main's.
//   Run:  node tools/sigma/tests/pictures.test.mjs
// Real git repos in temporary folders; gh is a fake; no capture, no device.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'
import { git } from './gate-support.mjs'

const sha = (text) => createHash('sha256').update(text).digest('hex')
/** The folder a feature's pictures are set aside in, written out here on its own: its safe name, a dash, 8 hex of its exact name's sha256. */
const folderOf = (safe, exact) => `${safe}-${sha(exact).slice(0, 8)}`

/** An app repo on main with one commit, and a capture folder beside it. */
function repo() {
  const top = mkdtempSync(path.join(tmpdir(), 'sigma-pictures-'))
  const root = path.join(top, 'app')
  mkdirSync(root)
  writeFileSync(path.join(root, 'README.md'), '# app\n')
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'main')
  return { root, dir: path.join(top, 'captures', 'mobile') }
}

/** A branch off main with one commit of its own; back on main after. */
function branch(root, name) {
  git(root, 'checkout', '-qb', name, 'main')
  writeFileSync(path.join(root, `${name.replace(/\//g, '_')}.txt`), name)
  git(root, 'add', '.')
  git(root, 'commit', '-qm', name)
  git(root, 'checkout', '-q', 'main')
}

/**
 * A gh that answers `gh pr list --state all --head <branch>` from `prs` (each branch's PRs, none when
 * it names none), and records each call's arguments and folder in `calls`.
 */
const ghSaying = (prs, calls = []) => async (args, cwd) => {
  calls.push({ args, cwd })
  return { code: 0, stdout: JSON.stringify(prs[args[args.indexOf('--head') + 1]] ?? []), stderr: '', missing: false }
}
/** A gh that is not installed. */
const noGh = async () => ({ code: null, stdout: '', stderr: '', missing: true })
const PR_LIST = (branch) => ['pr', 'list', '--state', 'all', '--head', branch, '--json', 'state,mergedAt,headRefOid,number']
const cannotTell = (branch, why = 'no gh') => `kept ${branch}: cannot tell whether it merged (${why}); delete the branch or install gh`

/** A picture the capture took, into `images/` (or `clips/`). */
const take = (dir, file, folder = 'images') => {
  mkdirSync(path.join(dir, folder), { recursive: true })
  writeFileSync(path.join(dir, folder, file), file)
}

const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const writeJson = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value)}\n`)
}
/** Every file under `dir`, relative to it, sorted; [] when it is not there. */
const filesUnder = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name))).sort() : [])

test('a feature is its exact branch, a detached HEAD its commit, and none outside git; its folder is unique per branch', () => {
  const { root } = repo()
  assert.equal(sigma.featureOf(root), 'main')
  branch(root, 'a/b')
  git(root, 'checkout', '-q', 'a/b')
  assert.equal(sigma.featureOf(root), 'a/b')
  git(root, 'checkout', '-q', '--detach')
  const commit = git(root, 'rev-parse', 'HEAD')
  assert.equal(sigma.featureOf(root), `detached:${commit}`)
  assert.equal(sigma.featureOf(mkdtempSync(path.join(tmpdir(), 'sigma-no-git-'))), null)
  // `a/b`, `a-b` and `a.b` would share `a-b` by their safe name alone; the hash of the exact name sets them apart.
  assert.equal(sigma.featureFolder('a/b'), folderOf('a-b', 'a/b'))
  assert.equal(sigma.featureFolder('a-b'), folderOf('a-b', 'a-b'))
  assert.equal(sigma.featureFolder('a.b'), folderOf('a.b', 'a.b'))
  assert.equal(sigma.featureFolder(`detached:${commit}`), folderOf(`detached-${commit}`, `detached:${commit}`))
  assert.notEqual(sigma.featureFolder('a/b'), sigma.featureFolder('a-b'))
})

test('two branches whose names collapse to one safe name keep their pictures apart, and deleting one feature’s leaves the other’s', async () => {
  const { root, dir } = repo()
  branch(root, 'a/b')
  branch(root, 'a-b')
  git(root, 'checkout', '-q', 'a/b')
  assert.equal(sigma.useFeaturePictures(root, dir), 'a/b')
  take(dir, 'slash.png')
  git(root, 'checkout', '-q', 'a-b')
  assert.equal(sigma.useFeaturePictures(root, dir), 'a-b')
  take(dir, 'dash.png')
  git(root, 'checkout', '-q', 'main')
  assert.equal(sigma.useFeaturePictures(root, dir), 'main')
  const slash = folderOf('a-b', 'a/b')
  const dash = folderOf('a-b', 'a-b')
  assert.deepEqual(filesUnder(dir), [`features/${dash}/feature.json`, `features/${dash}/images/dash.png`, `features/${slash}/feature.json`, `features/${slash}/images/slash.png`, 'pictures.json'].sort())
  assert.deepEqual(json(path.join(dir, 'features', slash, 'feature.json')), { version: 1, feature: 'a/b' })
  assert.deepEqual(json(path.join(dir, 'pictures.json')), { version: 2, feature: 'main' })
  // `a-b`'s PR merged (gh says so): its pictures go, `a/b`'s stay.
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', ghSaying({ 'a-b': [{ number: 4, state: 'MERGED' }] })), { deleted: ['a-b'], notes: [] })
  assert.deepEqual(filesUnder(dir), [`features/${slash}/feature.json`, `features/${slash}/images/slash.png`, 'pictures.json'])
})

test('a switch that stopped part way is finished by the next one: every picture ends under its own feature', () => {
  const { root, dir } = repo()
  branch(root, 'one')
  branch(root, 'two')
  const one = folderOf('one', 'one')
  const two = folderOf('two', 'two')
  // Stopped while setting `one` aside: one picture moved, one still in images/, pictures.json still naming `one`.
  writeJson(path.join(dir, 'pictures.json'), { version: 2, feature: 'one' })
  take(dir, 'one-a.png')
  take(path.join(dir, 'features', one), 'one-b.png')
  writeJson(path.join(dir, 'features', one, 'feature.json'), { version: 1, feature: 'one' })
  // `two`'s own, set aside earlier.
  take(path.join(dir, 'features', two), 'two-a.png')
  writeJson(path.join(dir, 'features', two, 'feature.json'), { version: 1, feature: 'two' })
  git(root, 'checkout', '-q', 'two')
  assert.equal(sigma.useFeaturePictures(root, dir), 'two')
  assert.deepEqual(filesUnder(dir), [`features/${one}/feature.json`, `features/${one}/images/one-a.png`, `features/${one}/images/one-b.png`, 'images/two-a.png', 'pictures.json'])
  assert.deepEqual(json(path.join(dir, 'pictures.json')), { version: 2, feature: 'two' })

  // Stopped while putting `one` back: `two` set aside, pictures.json already naming `one`, one picture back, one still aside.
  mkdirSync(path.join(dir, 'features', two, 'images'), { recursive: true })
  writeJson(path.join(dir, 'features', two, 'feature.json'), { version: 1, feature: 'two' })
  renameSync(path.join(dir, 'images', 'two-a.png'), path.join(dir, 'features', two, 'images', 'two-a.png'))
  writeJson(path.join(dir, 'pictures.json'), { version: 2, feature: 'one' })
  renameSync(path.join(dir, 'features', one, 'images', 'one-a.png'), path.join(dir, 'images', 'one-a.png'))
  git(root, 'checkout', '-q', 'one')
  assert.equal(sigma.useFeaturePictures(root, dir), 'one')
  assert.deepEqual(filesUnder(dir), [`features/${two}/feature.json`, `features/${two}/images/two-a.png`, 'images/one-a.png', 'images/one-b.png', 'pictures.json'])

  // Stopped while moving a folder to its new name: its feature.json written, the folder not yet renamed.
  take(path.join(dir, 'features', 'two'), 'two-b.png')
  writeJson(path.join(dir, 'features', 'two', 'feature.json'), { version: 1, feature: 'two' })
  assert.equal(sigma.useFeaturePictures(root, dir), 'one')
  assert.deepEqual(filesUnder(path.join(dir, 'features')), [`${two}/feature.json`, `${two}/images/two-a.png`, `${two}/images/two-b.png`])
})

test('folders written with the old names are moved to their branch’s folder; one two branches could have written is left, named in a note, and never deleted', async () => {
  const { root, dir } = repo()
  for (const name of ['pill-red', 'feat/x', 'a/b', 'a-b']) branch(root, name)
  // As slice 2 wrote them: pictures.json version 1 naming a safe name, folders by safe name alone, no feature.json.
  writeJson(path.join(dir, 'pictures.json'), { version: 1, feature: 'feat-x' })
  take(dir, 'x.png')
  take(path.join(dir, 'features', 'pill-red'), 'red.png')
  take(path.join(dir, 'features', 'a-b'), 'ab.png')
  take(path.join(dir, 'features', 'gone-one'), 'gone.png')
  assert.equal(sigma.useFeaturePictures(root, dir), 'main')
  assert.deepEqual(filesUnder(dir), [
    `features/${folderOf('feat-x', 'feat/x')}/feature.json`,
    `features/${folderOf('feat-x', 'feat/x')}/images/x.png`,
    `features/${folderOf('gone-one', 'gone-one')}/feature.json`,
    `features/${folderOf('gone-one', 'gone-one')}/images/gone.png`,
    `features/${folderOf('pill-red', 'pill-red')}/feature.json`,
    `features/${folderOf('pill-red', 'pill-red')}/images/red.png`,
    'features/a-b/images/ab.png',
    'pictures.json',
  ].sort())
  assert.deepEqual(json(path.join(dir, 'features', folderOf('feat-x', 'feat/x'), 'feature.json')), { version: 1, feature: 'feat/x' })
  // The refresh deletes the gone branch's; `a-b` (from `a/b` or `a-b`, both alive) is kept, saying so.
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', ghSaying({})), {
    deleted: ['gone-one'],
    notes: ['features/a-b was written before folders were per branch, by one of a-b, a/b: kept; delete it by hand once they are done'],
  })
  assert.equal(existsSync(path.join(dir, 'features', 'a-b', 'images', 'ab.png')), true)
})

/** Visits each branch in turn, each taking one picture: the last one visited is the one capturing. */
function visitAll(root, dir, names) {
  for (const name of names) {
    git(root, 'checkout', '-q', name)
    sigma.useFeaturePictures(root, dir)
    take(dir, `${name}.png`)
  }
}

test('with gh, a feature is done when its latest PR is merged or closed, squash-merged with its branch kept included; an open PR, a branch with no PR and main keep theirs', async () => {
  const { root, dir } = repo()
  for (const name of ['squashed', 'closed', 'open', 'reopened', 'gone', 'remote-only']) branch(root, name)
  // Cut from main, no commit of its own: an ancestor of main, yet live.
  git(root, 'branch', 'empty', 'main')
  visitAll(root, dir, ['main', 'closed', 'open', 'reopened', 'empty', 'gone', 'remote-only', 'squashed'])
  git(root, 'checkout', '-q', 'main')
  // Squash-merged: main gains the change as a commit of its own, and the branch stays.
  writeFileSync(path.join(root, 'squashed.txt'), 'squashed')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'squashed (#1)')
  git(root, 'branch', '-q', '-D', 'gone')
  git(root, 'remote', 'add', 'origin', path.join(root, '..', 'nowhere.git'))
  git(root, 'update-ref', 'refs/remotes/origin/remote-only', git(root, 'rev-parse', 'remote-only'))
  git(root, 'branch', '-q', '-D', 'remote-only')
  const calls = []
  const gh = ghSaying(
    {
      squashed: [{ number: 1, state: 'MERGED', mergedAt: '2026-12-09T10:00:00Z', headRefOid: git(root, 'rev-parse', 'squashed') }],
      closed: [{ number: 2, state: 'CLOSED', mergedAt: null }],
      open: [{ number: 3, state: 'OPEN', mergedAt: null }],
      reopened: [{ number: 5, state: 'OPEN', mergedAt: null }, { number: 4, state: 'CLOSED', mergedAt: null }],
      'remote-only': [{ number: 6, state: 'OPEN', mergedAt: null }],
    },
    calls,
  )
  // squashed is the one capturing (pictures.json names it), and it is done.
  assert.deepEqual(json(path.join(dir, 'pictures.json')), { version: 2, feature: 'squashed' })
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', gh), { deleted: ['closed', 'gone', 'squashed'], notes: [] })
  assert.deepEqual(filesUnder(dir), [
    `features/${folderOf('empty', 'empty')}/feature.json`,
    `features/${folderOf('empty', 'empty')}/images/empty.png`,
    `features/${folderOf('main', 'main')}/feature.json`,
    `features/${folderOf('main', 'main')}/images/main.png`,
    `features/${folderOf('open', 'open')}/feature.json`,
    `features/${folderOf('open', 'open')}/images/open.png`,
    `features/${folderOf('remote-only', 'remote-only')}/feature.json`,
    `features/${folderOf('remote-only', 'remote-only')}/images/remote-only.png`,
    `features/${folderOf('reopened', 'reopened')}/feature.json`,
    `features/${folderOf('reopened', 'reopened')}/images/reopened.png`,
  ].sort())
  // gh is asked in the app repo, once per branch that exists; never of main, nor of a branch gone everywhere.
  assert.deepEqual(calls.map((call) => call.cwd), calls.map(() => root))
  assert.deepEqual(calls.map((call) => call.args).sort(), ['closed', 'empty', 'open', 'remote-only', 'reopened', 'squashed'].map(PR_LIST))
})

test('without gh, only a branch gone everywhere is done: a merged or empty branch is kept, with a note saying why', async () => {
  for (const gh of [null, noGh]) {
    const { root, dir } = repo()
    for (const name of ['merged', 'gone']) branch(root, name)
    git(root, 'branch', 'empty', 'main')
    visitAll(root, dir, ['merged', 'empty', 'gone'])
    git(root, 'checkout', '-q', 'main')
    git(root, 'merge', '-q', '--no-ff', '-m', 'merge merged', 'merged')
    git(root, 'branch', '-q', '-D', 'gone')
    assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', gh), { deleted: ['gone'], notes: [cannotTell('empty'), cannotTell('merged')] })
    assert.deepEqual(filesUnder(path.join(dir, 'features')), [`${folderOf('empty', 'empty')}/feature.json`, `${folderOf('empty', 'empty')}/images/empty.png`, `${folderOf('merged', 'merged')}/feature.json`, `${folderOf('merged', 'merged')}/images/merged.png`])
  }
})

test('a gh that fails or throws falls back to the safe side: nothing it cannot judge is deleted, and the run goes on', async () => {
  const { root, dir } = repo()
  for (const name of ['shipped', 'gone']) branch(root, name)
  visitAll(root, dir, ['shipped', 'gone'])
  git(root, 'checkout', '-q', 'main')
  git(root, 'branch', '-q', '-D', 'gone')
  const failing = async () => ({ code: 1, stdout: '', stderr: 'HTTP 401: Bad credentials\nmore', missing: false })
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', failing), { deleted: ['gone'], notes: [cannotTell('shipped', 'gh failed: HTTP 401: Bad credentials')] })
  const throwing = async () => {
    throw new Error('spawn failed')
  }
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', throwing), { deleted: [], notes: [cannotTell('shipped', 'gh failed: spawn failed')] })
  const garbled = async () => ({ code: 0, stdout: 'not json', stderr: '', missing: false })
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', garbled), { deleted: [], notes: [cannotTell('shipped', 'gh failed: its answer is not a list of PRs')] })
  assert.deepEqual(filesUnder(path.join(dir, 'features')), [`${folderOf('shipped', 'shipped')}/feature.json`, `${folderOf('shipped', 'shipped')}/images/shipped.png`])
})

test('the feature checked out now is never done, even when gh says its PR merged', async () => {
  const { root, dir } = repo()
  branch(root, 'shipped')
  git(root, 'checkout', '-q', 'shipped')
  sigma.useFeaturePictures(root, dir)
  take(dir, 'shipped.png')
  const merged = ghSaying({ shipped: [{ number: 7, state: 'MERGED' }] })
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', merged), { deleted: [], notes: [] })
  assert.deepEqual(filesUnder(dir), ['images/shipped.png', 'pictures.json'])
  // Checked out elsewhere, it is done.
  git(root, 'checkout', '-q', 'main')
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', merged), { deleted: ['shipped'], notes: [] })
  assert.deepEqual(filesUnder(dir), [])
})

test('a detached HEAD’s pictures are kept until its commit is on main and no longer checked out, then deleted', async () => {
  const { root, dir } = repo()
  branch(root, 'probe')
  git(root, 'checkout', '-q', '--detach', 'probe')
  git(root, 'branch', '-q', '-D', 'probe')
  const commit = git(root, 'rev-parse', 'HEAD')
  assert.equal(sigma.useFeaturePictures(root, dir), `detached:${commit}`)
  take(dir, 'probe.png')
  git(root, 'checkout', '-q', 'main')
  sigma.useFeaturePictures(root, dir)
  const folder = folderOf(`detached-${commit}`, `detached:${commit}`)
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', noGh), { deleted: [], notes: [] })
  assert.deepEqual(filesUnder(path.join(dir, 'features')), [`${folder}/feature.json`, `${folder}/images/probe.png`])
  git(root, 'merge', '-q', '--ff-only', commit)
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', noGh), { deleted: [`detached:${commit}`], notes: [] })
  assert.equal(existsSync(path.join(dir, 'features')), false)
  // Detached at a commit of main, and checked out: live, so kept.
  git(root, 'checkout', '-q', '--detach', 'main')
  const here = git(root, 'rev-parse', 'HEAD')
  assert.equal(sigma.useFeaturePictures(root, dir), `detached:${here}`)
  take(dir, 'here.png')
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', noGh), { deleted: [], notes: [] })
  assert.deepEqual(filesUnder(dir), ['images/here.png', 'pictures.json'])
})

test('outside git, a capture’s pictures are left where they are, and the cleanup deletes nothing, saying why', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-no-git-'))
  const dir = path.join(root, 'captures')
  take(dir, 'a.png')
  assert.equal(sigma.useFeaturePictures(root, dir), null)
  assert.deepEqual(filesUnder(dir), ['images/a.png'])
  assert.deepEqual(await sigma.deleteDonePictures(root, dir, 'main', noGh), { deleted: [], notes: [`${root} is not in a git repository: no feature can be known done, so no picture is deleted`] })
  assert.deepEqual(filesUnder(dir), ['images/a.png'])
})
