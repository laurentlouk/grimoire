// grimoire · tests for Sigma's PNG reader and writer: decode, crop, encode.
//   Run:  node tools/sigma/tests/png.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sigma, testPng } from './support.mjs'

/** A 4x3 image whose pixel (x, y) is [x * 10, y * 10, 7, 255 - x]. */
const sample = () => {
  const rgba = new Uint8Array(4 * 3 * 4)
  for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) rgba.set([x * 10, y * 10, 7, 255 - x], (y * 4 + x) * 4)
  return { width: 4, height: 3, rgba }
}

test('encodePng writes a PNG that decodes back to the same pixels', () => {
  const png = sigma.encodePng(sample())
  assert.deepEqual(sigma.readPngSize(png), { width: 4, height: 3 })
  const decoded = sigma.decodePng(png)
  assert.deepEqual({ width: decoded.width, height: decoded.height, rgba: [...decoded.rgba] }, { width: 4, height: 3, rgba: [...sample().rgba] })
})

test('decodePng reads rows written with every filter type (None, Sub, Up, Average, Paeth)', () => {
  const pixel = (x, y) => [(x * 37 + y * 11) & 0xff, (x * 5 + y * 90) & 0xff, (x ^ y) * 9, 200 + x]
  const decoded = sigma.decodePng(testPng(6, 7, pixel))
  const expected = []
  for (let y = 0; y < 7; y++) for (let x = 0; x < 6; x++) expected.push(...pixel(x, y))
  assert.deepEqual({ width: decoded.width, height: decoded.height, rgba: [...decoded.rgba] }, { width: 6, height: 7, rgba: expected })
})

test('readPngSize refuses what is not a PNG', () => {
  assert.throws(() => sigma.readPngSize(Buffer.from('not a png at all, nothing like it')), { message: 'Not a PNG: the signature is missing' })
})

test('cropRaster keeps exactly the pixels inside the rectangle', () => {
  const cropped = sigma.cropRaster(sample(), { x: 1, y: 1, width: 2, height: 2 })
  assert.deepEqual(
    { width: cropped.width, height: cropped.height, rgba: [...cropped.rgba] },
    { width: 2, height: 2, rgba: [...[10, 10, 7, 254], ...[20, 10, 7, 253], ...[10, 20, 7, 254], ...[20, 20, 7, 253]] },
  )
})

test('cropRaster refuses a rectangle that leaves the image', () => {
  assert.throws(() => sigma.cropRaster(sample(), { x: 3, y: 0, width: 2, height: 1 }), { message: 'Crop 2x1 at 3,0 lies outside the 4x3 image' })
})
