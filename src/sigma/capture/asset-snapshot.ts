// ════════════════════════════════════════════════════════════════════════════
//  sigma · the asset bucket, listed read-only into the snapshot a build reads
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma assets` lists the asset CDN's bucket with the developer's own `aws` CLI credentials and
//  writes the snapshot `sigma build` reads, so a build needs no AWS access. Nothing is written to
//  the bucket, and no credentials are kept or passed: Sigma only runs the `aws` CLI.

import { byCodePoint } from '../types.ts'
import type { AssetObject, AssetSnapshot } from '../catalog/types.ts'
import { readPngSize } from '../png.ts'

/** An object as S3's `list-objects-v2` returns it. */
export type ListedObject = { Key: string; Size: number; LastModified: string; ETag: string }

/** The two read operations the snapshot needs. */
export type AssetBucket = {
  list(): Promise<ListedObject[]>
  /** The first bytes of an object, enough for a PNG's header. */
  header(key: string): Promise<Buffer>
}

const HEADER_BYTES = 32
const LISTING_CONCURRENCY = 8

const pixelSizeOf = (header: Buffer): { width: number | null; height: number | null } => {
  try {
    return readPngSize(header)
  } catch {
    return { width: null, height: null }
  }
}

/** Lists the bucket's PNGs (a folder placeholder or another file type is left out), sorted by key. */
export const listAssetSnapshot = async (options: { bucket: AssetBucket; name: string; region: string; host: string; now: () => Date }): Promise<AssetSnapshot> => {
  const pngs = (await options.bucket.list()).filter((object) => /\.png$/i.test(object.Key)).sort((a, b) => byCodePoint(a.Key, b.Key))

  const objects: AssetObject[] = new Array(pngs.length)
  let next = 0
  const worker = async (): Promise<void> => {
    for (let i = next++; i < pngs.length; i = next++) {
      const listed = pngs[i] as ListedObject
      const slash = listed.Key.lastIndexOf('/')
      objects[i] = {
        key: listed.Key,
        folder: slash === -1 ? '' : listed.Key.slice(0, slash),
        size: listed.Size,
        lastModified: new Date(listed.LastModified).toISOString(),
        etag: listed.ETag.replace(/"/g, ''),
        ...pixelSizeOf(await options.bucket.header(listed.Key)),
      }
    }
  }
  await Promise.all(Array.from({ length: LISTING_CONCURRENCY }, worker))

  return { version: 1, bucket: options.name, region: options.region, host: options.host, listedAt: options.now().toISOString(), objects }
}

/** Runs the `aws` CLI with these arguments and returns what it printed. */
export type AwsExec = (args: string[], options?: { outFile?: string }) => Promise<Buffer>

/** The bucket through the developer's own `aws` CLI credentials: one `list-objects-v2` and a ranged `get-object` per file, nothing that writes. */
export const createAwsBucket = (options: { exec: AwsExec; name: string; region: string; readOutFile: (file: string) => Promise<Buffer>; tempFile: () => string }): AssetBucket => ({
  list: async () => {
    const out = await options.exec(['s3api', 'list-objects-v2', '--bucket', options.name, '--region', options.region, '--output', 'json'])
    const { Contents } = JSON.parse(out.toString('utf8')) as { Contents?: ListedObject[] }
    return Contents ?? []
  },
  header: async (key) => {
    const outFile = options.tempFile()
    await options.exec(['s3api', 'get-object', '--bucket', options.name, '--region', options.region, '--key', key, '--range', `bytes=0-${HEADER_BYTES - 1}`, outFile], { outFile })
    return options.readOutFile(outFile)
  },
})
