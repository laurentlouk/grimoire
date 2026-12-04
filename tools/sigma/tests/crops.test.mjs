// grimoire · tests for the component crops `sigma build` writes under site/crops/.
//   Run:  node tools/sigma/tests/crops.test.mjs
// Each test writes a small capture folder into a temp dir; nothing here touches the repository.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sigma } from './support.mjs'

const { decodePng, encodePng, writeCrops } = sigma

const capture = (imageHash, crop, cropImage) => ({ ios: { status: 'captured', imageHash, crop: { ...crop, scale: 2 }, cropImage } })
const variant = (captures) => ({ captures })

test('writes each wanted crop once, with the pixels of its rectangle, and skips the ones already there', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sigma-crops-'))
  mkdirSync(path.join(dir, 'images'))
  // 6x4 pixels, pixel (x, y) = [x, y, 9, 255].
  const rgba = new Uint8Array(6 * 4 * 4)
  for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) rgba.set([x, y, 9, 255], (y * 6 + x) * 4)
  writeFileSync(path.join(dir, 'images', 'img1.png'), encodePng({ width: 6, height: 4, rgba }))
  const catalog = {
    components: [
      {
        variants: [
          // 1x1 points at (1,1) at scale 2: pixels 2,2 → 4,4.
          variant(capture('img1', { x: 1, y: 1, width: 1, height: 1 }, 'crops/img1-2x2x2x2.png')),
          // The same crop again (another variant, same screenshot): one file.
          variant(capture('img1', { x: 1, y: 1, width: 1, height: 1 }, 'crops/img1-2x2x2x2.png')),
        ],
      },
    ],
  }

  mkdirSync(path.join(dir, 'site', 'crops'), { recursive: true })
  writeFileSync(path.join(dir, 'site', 'crops', 'old-0x0x1x1.png'), 'stale')
  const first = writeCrops(dir, catalog)
  const cropped = decodePng(readFileSync(path.join(dir, 'site', 'crops', 'img1-2x2x2x2.png')))
  const second = writeCrops(dir, catalog)

  assert.deepEqual(readdirSync(path.join(dir, 'site', 'crops')), ['img1-2x2x2x2.png'])
  assert.equal(cropped.width, 2)
  assert.equal(cropped.height, 2)
  assert.deepEqual([...cropped.rgba], [...[2, 2, 9, 255], ...[3, 2, 9, 255], ...[2, 3, 9, 255], ...[3, 3, 9, 255]])
  const size = readFileSync(path.join(dir, 'site', 'crops', 'img1-2x2x2x2.png')).length
  assert.deepEqual(first, { written: 1, existing: 0, bytes: size })
  assert.deepEqual(second, { written: 0, existing: 1, bytes: size })
})
