// grimoire · tests for a capture folder's pictures (capture/pictures.ts): a folder keeps only the
// pictures of the feature checked out now. Another branch's are deleted when a capture starts and by
// the refresh, with what earlier versions set aside under `features/`; nobody asks GitHub. A detached
// HEAD is its commit; outside git nothing is touched; a deletion that stopped part way is finished.
//   Run:  node tools/sigma/tests/pictures.test.mjs
// Real git repos in temporary folders; no gh, no capture, no device.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'
import { git } from './gate-support.mjs'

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

test('a feature is its exact branch, a detached HEAD its commit, and none outside git', () => {
  const { root } = repo()
  assert.equal(sigma.featureOf(root), 'main')
  branch(root, 'a/b')
  git(root, 'checkout', '-q', 'a/b')
  assert.equal(sigma.featureOf(root), 'a/b')
  git(root, 'checkout', '-q', '--detach')
  assert.equal(sigma.featureOf(root), `detached:${git(root, 'rev-parse', 'HEAD')}`)
  assert.equal(sigma.featureOf(mkdtempSync(path.join(tmpdir(), 'sigma-no-git-'))), null)
})

test('a capture on another branch deletes the last branch’s pictures and clips; going back to it does not bring them back', () => {
  const { root, dir } = repo()
  branch(root, 'pill-red')
  branch(root, 'home-warmer')
  git(root, 'checkout', '-q', 'pill-red')
  assert.equal(sigma.useFeaturePictures(root, dir), 'pill-red')
  assert.deepEqual(json(path.join(dir, 'pictures.json')), { version: 2, feature: 'pill-red' })
  take(dir, 'red.png')
  take(dir, 'red.mp4', 'clips')
  // The same branch again (a recapture): its own pictures stay.
  assert.equal(sigma.useFeaturePictures(root, dir), 'pill-red')
  assert.deepEqual(filesUnder(dir), ['clips/red.mp4', 'images/red.png', 'pictures.json'])
  git(root, 'checkout', '-q', 'home-warmer')
  assert.equal(sigma.useFeaturePictures(root, dir), 'home-warmer')
  assert.deepEqual(filesUnder(dir), ['pictures.json'])
  assert.deepEqual(json(path.join(dir, 'pictures.json')), { version: 2, feature: 'home-warmer' })
  take(dir, 'warm.png')
  git(root, 'checkout', '-q', 'pill-red')
  assert.equal(sigma.useFeaturePictures(root, dir), 'pill-red')
  assert.deepEqual(filesUnder(dir), ['pictures.json'])
})

test('pictures no pictures.json names are the checked-out feature’s; a slice 2 mark keeps them only when it is its safe name', () => {
  const { root, dir } = repo()
  branch(root, 'a/b')
  git(root, 'checkout', '-q', 'a/b')
  // A folder from before features: no pictures.json.
  take(dir, 'old.png')
  assert.equal(sigma.useFeaturePictures(root, dir), 'a/b')
  assert.deepEqual(filesUnder(dir), ['images/old.png', 'pictures.json'])
  // Slice 2 named a feature by its safe name: `a-b` is a/b's.
  writeJson(path.join(dir, 'pictures.json'), { version: 1, feature: 'a-b' })
  assert.equal(sigma.useFeaturePictures(root, dir), 'a/b')
  assert.deepEqual(filesUnder(dir), ['images/old.png', 'pictures.json'])
  assert.deepEqual(json(path.join(dir, 'pictures.json')), { version: 2, feature: 'a/b' })
  // Another branch's safe name: deleted.
  writeJson(path.join(dir, 'pictures.json'), { version: 1, feature: 'other' })
  assert.equal(sigma.useFeaturePictures(root, dir), 'a/b')
  assert.deepEqual(filesUnder(dir), ['pictures.json'])
})

test('what earlier versions set aside under features/ is deleted, whatever names it, the checked-out branch’s included', () => {
  const { root, dir } = repo()
  branch(root, 'one')
  git(root, 'checkout', '-q', 'one')
  take(path.join(dir, 'features', 'one-0a1b2c3d'), 'one.png')
  writeJson(path.join(dir, 'features', 'one-0a1b2c3d', 'feature.json'), { version: 1, feature: 'one' })
  take(path.join(dir, 'features', 'two'), 'two.mp4', 'clips')
  writeJson(path.join(dir, 'features', 'two', 'feature.json'), { version: 1, feature: 'two' })
  // A slice 2 folder: no feature.json, named by a safe name.
  take(path.join(dir, 'features', 'a-b'), 'ab.png')
  writeFileSync(path.join(dir, 'features', 'stray.txt'), 'not a folder')
  assert.equal(sigma.useFeaturePictures(root, dir), 'one')
  assert.deepEqual(filesUnder(dir), ['pictures.json'])
})

test('a deletion that stopped part way is finished by the next call: the last branch’s clips go too', () => {
  const { root, dir } = repo()
  branch(root, 'two')
  // Stopped after images/ went: pictures.json still names `one`, its clips are still here.
  writeJson(path.join(dir, 'pictures.json'), { version: 2, feature: 'one' })
  take(dir, 'one.mp4', 'clips')
  git(root, 'checkout', '-q', 'two')
  assert.equal(sigma.useFeaturePictures(root, dir), 'two')
  assert.deepEqual(filesUnder(dir), ['pictures.json'])
})

test('the refresh, on main, deletes every other branch’s pictures and says whose, keeps main’s own, and asks nobody', () => {
  const { root, dir } = repo()
  branch(root, 'home-warmer')
  git(root, 'checkout', '-q', 'home-warmer')
  sigma.useFeaturePictures(root, dir)
  take(dir, 'warm.png')
  take(dir, 'warm.mp4', 'clips')
  take(path.join(dir, 'features', 'pill-red-0a1b2c3d'), 'red.png')
  writeJson(path.join(dir, 'features', 'pill-red-0a1b2c3d', 'feature.json'), { version: 1, feature: 'pill/red' })
  take(path.join(dir, 'features', 'a-b'), 'ab.png')
  // Merged, its branch kept, gh never asked: the refresh runs on main.
  git(root, 'checkout', '-q', 'main')
  assert.deepEqual(sigma.clearOtherPictures(root, dir), { deleted: ['a-b', 'home-warmer', 'pill/red'], notes: [] })
  assert.deepEqual(filesUnder(dir), [])
  assert.equal(existsSync(dir), true)
  // Nothing left to delete: nothing said.
  assert.deepEqual(sigma.clearOtherPictures(root, dir), { deleted: [], notes: [] })
  // main's own pictures stay, its mark with them.
  sigma.useFeaturePictures(root, dir)
  take(dir, 'main.png')
  assert.deepEqual(sigma.clearOtherPictures(root, dir), { deleted: [], notes: [] })
  assert.deepEqual(filesUnder(dir), ['images/main.png', 'pictures.json'])
  assert.deepEqual(json(path.join(dir, 'pictures.json')), { version: 2, feature: 'main' })
})

test('a pictures.json that cannot be read names nobody: its pictures are deleted, the report saying so, and the mark written whole', () => {
  const { root, dir } = repo()
  take(dir, 'unknown.png')
  // Truncated by a stop, or naming no feature: either way, nobody's.
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'pictures.json'), '{"version": 2, "feat')
  assert.deepEqual(sigma.clearOtherPictures(root, dir), { deleted: ['an unknown branch (its pictures.json could not be read)'], notes: [] })
  assert.deepEqual(filesUnder(dir), [])
  take(dir, 'unknown.png')
  writeJson(path.join(dir, 'pictures.json'), { version: 2 })
  assert.equal(sigma.useFeaturePictures(root, dir), 'main')
  assert.deepEqual(filesUnder(dir), ['pictures.json'])
  assert.deepEqual(json(path.join(dir, 'pictures.json')), { version: 2, feature: 'main' })
})

test('a detached HEAD’s pictures are its commit’s: a branch’s capture deletes them', () => {
  const { root, dir } = repo()
  git(root, 'checkout', '-q', '--detach')
  const commit = git(root, 'rev-parse', 'HEAD')
  assert.equal(sigma.useFeaturePictures(root, dir), `detached:${commit}`)
  take(dir, 'detached.png')
  git(root, 'checkout', '-q', 'main')
  assert.deepEqual(sigma.clearOtherPictures(root, dir), { deleted: [`detached:${commit}`], notes: [] })
  assert.deepEqual(filesUnder(dir), [])
})

test('outside git, a capture’s pictures are left where they are, and the cleanup deletes nothing, saying why', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'sigma-no-git-'))
  const dir = path.join(root, 'captures', 'mobile')
  writeJson(path.join(dir, 'pictures.json'), { version: 2, feature: 'somewhere' })
  take(dir, 'kept.png')
  assert.equal(sigma.useFeaturePictures(root, dir), null)
  assert.deepEqual(sigma.clearOtherPictures(root, dir), { deleted: [], notes: [`${root} is not in a git repository: no branch is checked out, so no picture is deleted`] })
  assert.deepEqual(filesUnder(dir), ['images/kept.png', 'pictures.json'])
})
