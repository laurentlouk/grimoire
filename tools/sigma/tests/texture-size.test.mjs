// grimoire · tests for the bundled images' sizes and paths: under the app's assets folder, else where the app's code loads them from.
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

test('textureSizeIn and texturePathIn look in the assets folder the config names; an image no code loads is not looked for elsewhere', () => {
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

test('an image the app loads from outside its assets folder is found from the require or import that loads it: beside a component, through the alias, at its lowest density; never outside the app or in a package', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'texture-'))
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), content)
  }
  mkdirSync(path.join(root, 'assets'), { recursive: true })
  write('components/atoms/badge/star@2x.png', testPng(40, 20, black))
  write('components/atoms/badge/star.png', testPng(20, 10, black))
  write('components/atoms/badge/badge.tsx', 'const STAR = require("./star.png");\nexport const Badge = () => null;\n')
  write('images/cover@3x.png', testPng(90, 60, black))
  write('components/molecules/card/card.tsx', 'import cover from "@/images/cover.png";\nexport const Card = () => cover;\n')
  write('tsconfig.json', '{\n  // the alias the app imports through\n  "extends": "expo/tsconfig.base",\n  "compilerOptions": { "paths": { "@/*": ["./*"] } },\n}\n')
  // A package's image, and one outside the app: never the app's.
  write('node_modules/kit/logo.png', testPng(4, 4, black))
  write('node_modules/kit/index.js', 'module.exports = require("./logo.png");\n')
  write('components/far.tsx', 'const FAR = require("../../far.png");\n')
  writeFileSync(path.join(path.dirname(root), 'far.png'), testPng(4, 4, black))
  const sizeOf = sigma.textureSizeIn(root, 'assets')
  assert.deepEqual(
    [sigma.texturePathIn(root, 'assets', 'star.png'), sigma.texturePathIn(root, 'assets', 'cover.png'), sigma.texturePathIn(root, 'assets', 'logo.png'), sigma.texturePathIn(root, 'assets', 'far.png')],
    [path.join(root, 'components/atoms/badge/star.png'), path.join(root, 'images/cover@3x.png'), null, null],
  )
  assert.deepEqual([sizeOf('star.png'), sizeOf('cover.png')], [{ width: 20, height: 10 }, { width: 30, height: 20 }])
  // An image of that name in the assets folder is the one: the folder the config names comes first.
  write('assets/star.png', testPng(6, 6, black))
  assert.equal(sigma.texturePathIn(root, 'assets', 'star.png'), path.join(root, 'assets/star.png'))
})
