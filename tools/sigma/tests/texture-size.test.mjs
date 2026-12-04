// grimoire · tests for the bundled images' sizes and paths, under the app's assets folder.
//   Run:  node tools/sigma/tests/texture-size.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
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
