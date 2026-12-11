import { assetKeyOf } from '../asset-cdn.ts'
import { byCodePoint } from '../types.ts'
import type { AssetBuilder, AssetCatalog, AssetEntry, AssetSnapshot } from './types.ts'

/** What the code says about one builder of asset addresses: the addresses it can build, and where it is. */
export type BuilderFacts = AssetBuilder & {
  /** Every address the builder can build from the enums the code feeds it. */
  urls: string[]
}

const SMALL = /-small$/

const withoutExtension = (key: string): string => key.slice(key.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '')

const folderOf = (key: string): string => (key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : '')

const assetStem = (key: string): string => withoutExtension(key).replace(SMALL, '')

/** Folders in code-point order; names with a fixed `en` locale and numeric on purpose (`step2` before `step10`), the one sort here that is not code-point. */
const byFolderThenName = (a: AssetEntry, b: AssetEntry): number =>
  byCodePoint(a.folder, b.folder) || a.name.localeCompare(b.name, 'en', { numeric: true }) || (a.variant === b.variant ? 0 : a.variant === 'full' ? -1 : 1)

/**
 * Joins the bucket's snapshot with the code that builds asset addresses: for
 * each file, who can build its address, which components sit around that code
 * and which stories showed it; and the addresses the code builds that the
 * bucket has no file for.
 */
export const buildAssetCatalog = (input: {
  snapshot: AssetSnapshot
  builders: BuilderFacts[]
  /** Story ids by object key, from the capture. */
  shownBy: ReadonlyMap<string, readonly string[]>
}): AssetCatalog => {
  const entries = new Map<string, AssetEntry>()
  const entry = (key: string, host: string): AssetEntry => {
    const existing = entries.get(key)
    if (existing) return existing
    const made: AssetEntry = {
      key,
      url: `https://${host}/${key}`,
      folder: folderOf(key),
      name: assetStem(key),
      variant: SMALL.test(withoutExtension(key)) ? 'small' : 'full',
      pair: null,
      inBucket: false,
      object: null,
      status: 'missing',
      builtBy: [],
      componentIds: [],
      storyIds: [],
    }
    entries.set(key, made)
    return made
  }

  const { host } = input.snapshot
  for (const object of input.snapshot.objects) {
    const made = entry(object.key, host)
    made.inBucket = true
    made.object = {
      size: object.size,
      lastModified: object.lastModified,
      etag: object.etag,
      width: object.width,
      height: object.height,
    }
  }
  for (const builder of input.builders) {
    for (const url of builder.urls) {
      const key = assetKeyOf(url, host)
      if (key === null) continue
      const made = entry(key, host)
      if (!made.builtBy.includes(builder.id)) made.builtBy.push(builder.id)
      for (const id of builder.componentIds) if (!made.componentIds.includes(id)) made.componentIds.push(id)
    }
  }

  const assets = [...entries.values()].sort(byFolderThenName)
  const byGroup = new Map<string, AssetEntry[]>()
  for (const asset of assets) {
    const group = `${asset.folder}/${asset.name}`
    byGroup.set(group, [...(byGroup.get(group) ?? []), asset])
  }
  for (const asset of assets) {
    asset.status = !asset.inBucket ? 'missing' : asset.builtBy.length > 0 ? 'referenced' : 'unused'
    asset.componentIds.sort()
    asset.storyIds = [...(input.shownBy.get(asset.key) ?? [])].sort()
    asset.pair = (byGroup.get(`${asset.folder}/${asset.name}`) ?? []).find((other) => other.variant !== asset.variant)?.key ?? null
  }

  const byFolder: AssetCatalog['summary']['byFolder'] = {}
  for (const asset of assets) {
    const folder = (byFolder[asset.folder] ??= { total: 0, unused: 0, missing: 0 })
    folder.total += 1
    if (asset.status === 'unused') folder.unused += 1
    if (asset.status === 'missing') folder.missing += 1
  }
  const count = (status: AssetEntry['status']) => assets.filter((asset) => asset.status === status).length

  return {
    bucket: {
      name: input.snapshot.bucket,
      region: input.snapshot.region,
      host,
      listedAt: input.snapshot.listedAt,
    },
    summary: {
      total: assets.length,
      inBucket: assets.filter((asset) => asset.inBucket).length,
      referenced: count('referenced'),
      unused: count('unused'),
      missing: count('missing'),
      byFolder,
    },
    builders: input.builders.map(({ urls: _urls, ...builder }) => builder),
    assets,
  }
}
