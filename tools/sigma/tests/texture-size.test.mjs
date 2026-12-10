// grimoire · tests for the bundled images' sizes and paths, under the app's assets folder.
//   Run:  node tools/sigma/tests/texture-size.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sigma, testPng } from './support.mjs'

const black = () => [0, 0, 0, 255]

const appWithTextures = (assetsDir) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'texture-'))
  mkdirSync(path.join(root, assetsDir, 'images'), { recursive: true })
  writeFileSync(path.join(root, assetsDir, 'images', 'noise.png'), testPng(100, 60, black))
  writeFileSync(path.join(root, assetsDir, 'images', 'grain@3x.png'), testPng(90, 30, black))
  return root
}

test("textureSizeIn reads a bundled image's size in points from its PNG header, under the app's assets, dividing by its @2x / @3x density", () => {
  const sizeOf = sigma.textureSizeIn(appWithTextures('assets'), 'assets')
  assert.deepEqual([sizeOf('noise.png'), sizeOf('grain.png'), sizeOf('missing.png')], [
    { width: 100, height: 60 },
    { width: 30, height: 10 },
    { width: 0, height: 0 },
  ])
})

test('textureSizeIn and texturePathIn look in the assets folder the config names, and only there', () => {
  const root = appWithTextures('static')
  assert.deepEqual(
    [sigma.textureSizeIn(root, 'static')('noise.png'), sigma.textureSizeIn(root, 'assets')('noise.png')],
    [
      { width: 100, height: 60 },
      { width: 0, height: 0 },
    ],
  )
  assert.deepEqual(
    [sigma.texturePathIn(root, 'static', 'grain.png'), sigma.texturePathIn(root, 'static', 'missing.png'), sigma.texturePathIn(root, 'assets', 'noise.png')],
    [path.join(root, 'static', 'images', 'grain@3x.png'), null, null],
  )
})

test('textureSizeIn and texturePathIn pick one file of an image at several densities: the lowest density, whatever order the folder lists them in', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'texture-'))
  // The @3x file first by name and by creation, so a listing in either order would meet it first.
  mkdirSync(path.join(root, 'assets', 'a'), { recursive: true })
  mkdirSync(path.join(root, 'assets', 'b'), { recursive: true })
  writeFileSync(path.join(root, 'assets', 'a', 'noise@3x.png'), testPng(24, 12, black))
  writeFileSync(path.join(root, 'assets', 'b', 'noise.png'), testPng(8, 4, black))
  assert.deepEqual([sigma.texturePathIn(root, 'assets', 'noise.png'), sigma.textureSizeIn(root, 'assets')('noise.png')], [path.join(root, 'assets', 'b', 'noise.png'), { width: 8, height: 4 }])
  // Two files at the lowest density: the first by path.
  writeFileSync(path.join(root, 'assets', 'a', 'noise.png'), testPng(6, 2, black))
  assert.deepEqual([sigma.texturePathIn(root, 'assets', 'noise.png'), sigma.textureSizeIn(root, 'assets')('noise.png')], [path.join(root, 'assets', 'a', 'noise.png'), { width: 6, height: 2 }])
})

test('bundledImageFinder never reads a picture outside the app: a folder its address climbs out to, or a link to a file elsewhere', () => {
  const outside = mkdtempSync(path.join(os.tmpdir(), 'texture-outside-'))
  writeFileSync(path.join(outside, 'secret.png'), testPng(5, 5, black))
  const root = path.join(mkdtempSync(path.join(os.tmpdir(), 'texture-')), 'app')
  mkdirSync(path.join(root, 'src', 'art'), { recursive: true })
  writeFileSync(path.join(root, 'src', 'art', 'logo.png'), testPng(4, 2, black))
  // A link inside the app to a file outside it.
  symlinkSync(path.join(outside, 'secret.png'), path.join(root, 'src', 'art', 'linked.png'))
  const find = sigma.bundledImageFinder(root, 'assets')
  assert.equal(typeof find({ file: 'secret.png', dir: path.relative(root, outside) }), 'string')
  assert.equal(typeof find({ file: 'linked.png', dir: 'src/art' }), 'string')
  assert.equal(typeof find({ file: 'linked.png' }), 'string')
  assert.deepEqual(find({ file: 'logo.png', dir: 'src/art' }), { file: path.join(root, 'src', 'art', 'logo.png'), width: 4, height: 2 })
  assert.deepEqual(
    [sigma.insideApp(root, 'src/art/logo.png'), sigma.insideApp(root, 'src/art/linked.png'), sigma.insideApp(root, '../x.png'), sigma.insideApp(root, 'src/../../x.png')],
    [true, false, false, false],
  )
})
