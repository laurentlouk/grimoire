// grimoire · tests for the read-only listing of the asset bucket, through the aws CLI
//   Run:  node tools/sigma/tests/capture-asset-snapshot.test.mjs
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { sigma, testPng } from './support.mjs'

const { createAwsBucket, listAssetSnapshot } = sigma
const encodePng = testPng

const png = (width, height) =>
  encodePng(width, height, () => [0, 0, 0, 255])

const OBJECTS = [
  { Key: 'levels/lvl-1.png', Size: 4200, LastModified: '2025-07-04T20:57:23+00:00', ETag: '"aaa"' },
  { Key: 'boosters/booster-1-small.png', Size: 900, LastModified: '2025-07-04T20:57:24+00:00', ETag: '"bbb"' },
  { Key: 'coin/', Size: 0, LastModified: '2025-07-04T20:57:00+00:00', ETag: '"ccc"' },
  { Key: 'notes.txt', Size: 12, LastModified: '2025-07-04T20:58:00+00:00', ETag: '"ddd"' },
]

describe('listAssetSnapshot', () => {
  it("lists the bucket's PNGs sorted by key, with folder, size, date, etag and pixel size", async () => {
    const bucket = {
      list: async () => OBJECTS,
      header: async (key) =>
        key === 'levels/lvl-1.png' ? png(512, 640).subarray(0, 32) : png(100, 80).subarray(0, 32),
    }

    assert.deepEqual(await listAssetSnapshot({
        bucket,
        name: 'example-assets',
        region: 'eu-west-1',
        host: 'asset.example.com',
        now: () => new Date('2026-12-02T10:00:00Z'),
      }), {
      version: 1,
      bucket: 'example-assets',
      region: 'eu-west-1',
      host: 'asset.example.com',
      listedAt: '2026-12-02T10:00:00.000Z',
      objects: [
        {
          key: 'boosters/booster-1-small.png',
          folder: 'boosters',
          size: 900,
          lastModified: '2025-07-04T20:57:24.000Z',
          etag: 'bbb',
          width: 100,
          height: 80,
        },
        {
          key: 'levels/lvl-1.png',
          folder: 'levels',
          size: 4200,
          lastModified: '2025-07-04T20:57:23.000Z',
          etag: 'aaa',
          width: 512,
          height: 640,
        },
      ],
    })
  })

  it("leaves the pixel size null when the file's header is not a PNG", async () => {
    const snapshot = await listAssetSnapshot({
      bucket: { list: async () => [OBJECTS[0]], header: async () => Buffer.from('nope') },
      name: 'b',
      region: 'r',
      host: 'h',
      now: () => new Date('2026-12-02T10:00:00Z'),
    })

    assert.deepEqual(snapshot.objects.map((o) => [o.key, o.width, o.height]), [
      ['levels/lvl-1.png', null, null],
    ])
  })
})

describe('createAwsBucket', () => {
  it('lists with one read-only s3api call and reads a header with a ranged get-object', async () => {
    const calls = []
    const exec = async (args, options) => {
      calls.push(args)
      if (args[1] === 'list-objects-v2') {
        return Buffer.from(JSON.stringify({ Contents: OBJECTS }))
      }
      assert.equal(options?.outFile, '/tmp/out')
      return Buffer.from('{}')
    }
    const bucket = createAwsBucket({
      exec,
      name: 'example-assets',
      region: 'eu-west-1',
      readOutFile: async (file) => (file === '/tmp/out' ? png(7, 9).subarray(0, 32) : Buffer.alloc(0)),
      tempFile: () => '/tmp/out',
    })

    assert.deepEqual(await bucket.list(), OBJECTS)
    assert.equal((await bucket.header('levels/lvl-1.png')).length, 32)
    assert.deepEqual(calls, [
      ['s3api', 'list-objects-v2', '--bucket', 'example-assets', '--region', 'eu-west-1', '--output', 'json'],
      [
        's3api',
        'get-object',
        '--bucket',
        'example-assets',
        '--region',
        'eu-west-1',
        '--key',
        'levels/lvl-1.png',
        '--range',
        'bytes=0-31',
        '/tmp/out',
      ],
    ])
  })

  it('only ever issues read operations', async () => {
    const operations = []
    const bucket = createAwsBucket({
      exec: async (args) => {
        operations.push(`${args[0]} ${args[1]}`)
        return Buffer.from(JSON.stringify({ Contents: [] }))
      },
      name: 'b',
      region: 'r',
      readOutFile: async () => Buffer.alloc(0),
      tempFile: () => '/tmp/x',
    })
    await bucket.list()
    await bucket.header('a.png')

    assert.deepEqual(operations, ['s3api list-objects-v2', 's3api get-object'])
  })
})
