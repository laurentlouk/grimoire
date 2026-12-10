// grimoire · tests for the bundled images' sizes and paths: under the app's assets folder, else where the app's code loads them from.
//   Run:  node tools/sigma/tests/texture-size.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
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

/** An app in a fresh folder, its files written as `files` says. */
const appOf = (files) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'texture-'))
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), content)
  }
  return root
}

test('a source file that cannot be read is skipped, never a failure: the images the others load are still found', () => {
  const root = appOf({ 'components/badge/star.png': testPng(20, 10, black), 'components/badge/badge.tsx': 'const STAR = require("./star.png");\n', 'components/locked.tsx': 'const X = require("./x.png");\n' })
  chmodSync(path.join(root, 'components/locked.tsx'), 0o000)
  // A link named like a source file that leads nowhere.
  symlinkSync(path.join(root, 'gone.tsx'), path.join(root, 'components/dangling.tsx'))
  try {
    assert.equal(sigma.texturePathIn(root, 'assets', 'star.png'), path.join(root, 'components/badge/star.png'))
  } finally {
    chmodSync(path.join(root, 'components/locked.tsx'), 0o644)
  }
})

test('an image is the app’s by where the disk puts it: a link out of the app is not, an app reached through a link is', () => {
  const outside = appOf({ 'far.png': testPng(4, 4, black) })
  const root = appOf({ 'components/card.tsx': 'const FAR = require("./shared/far.png");\nconst NEAR = require("./near.png");\n', 'components/near.png': testPng(8, 8, black) })
  symlinkSync(outside, path.join(root, 'components/shared'))
  assert.deepEqual([sigma.texturePathIn(root, 'assets', 'far.png'), sigma.texturePathIn(root, 'assets', 'near.png')], [null, path.join(root, 'components/near.png')])
  const link = path.join(appOf({}), 'app')
  symlinkSync(root, link)
  assert.deepEqual([sigma.texturePathIn(link, 'assets', 'far.png'), sigma.texturePathIn(link, 'assets', 'near.png')], [null, path.join(link, 'components/near.png')])
})

test('the code is scanned once a run, and again when a source file changes: a long-lived host never reads a stale scan', () => {
  const root = appOf({ 'components/a/star.png': testPng(20, 10, black), 'components/a/a.tsx': 'const STAR = require("./star.png");\n', 'components/b/moon.png': testPng(8, 8, black) })
  assert.deepEqual([sigma.texturePathIn(root, 'assets', 'star.png'), sigma.texturePathIn(root, 'assets', 'moon.png')], [path.join(root, 'components/a/star.png'), null])
  writeFileSync(path.join(root, 'components/b/b.tsx'), 'const MOON = require("./moon.png");\n')
  assert.equal(sigma.texturePathIn(root, 'assets', 'moon.png'), path.join(root, 'components/b/moon.png'))
  // A test, or a host, can also drop every scan.
  sigma.resetCodeLoadedImages()
  assert.equal(sigma.texturePathIn(root, 'assets', 'moon.png'), path.join(root, 'components/b/moon.png'))
})

test('two images of one name: the one the code loads by its exact path; when the code loads both, the first by path, and the lookup says which others it could be', () => {
  const root = appOf({
    'components/a/star.png': testPng(20, 10, black),
    'components/a/a.tsx': 'const STAR = require("./star.png");\n',
    'components/b/star.png': testPng(30, 10, black),
    'components/b/b.tsx': 'import star from "./star.png";\n',
    'assets/x/grain.png': testPng(6, 6, black),
    'assets/y/grain.png': testPng(9, 9, black),
    'screens/home.tsx': 'const GRAIN = require("../assets/y/grain.png");\n',
    'assets/p/dust.png': testPng(2, 2, black),
    'assets/q/dust.png': testPng(3, 3, black),
  })
  const imageOf = sigma.bundledImagesIn(root, 'assets')
  assert.deepEqual(imageOf('star.png'), { file: path.join(root, 'components/a/star.png'), density: 1, among: ['components/a/star.png', 'components/b/star.png'] })
  // Two in the assets folder, one of them loaded by the code: that one, with no doubt.
  assert.deepEqual(imageOf('grain.png'), { file: path.join(root, 'assets/y/grain.png'), density: 1 })
  // Two in the assets folder, neither loaded by a literal path: the first by path, and the doubt said.
  assert.deepEqual(imageOf('dust.png'), { file: path.join(root, 'assets/p/dust.png'), density: 1, among: ['assets/p/dust.png', 'assets/q/dust.png'] })
})
