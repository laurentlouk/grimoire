// ════════════════════════════════════════════════════════════════════════════
//  sigma compare — two capture folders compared by content
// ════════════════════════════════════════════════════════════════════════════
//
//  A capture folder holds `manifest.json` (one record per story and platform), the tree each
//  record names, and the catalog at `site/data/catalog.json` (or `catalog.json`). Two captures
//  are equal when they show the same stories, trees, platforms and catalog. "Changed" means a
//  tree changed, never its pixels (spec D1): a story's picture is not compared, and a baseline
//  keeps none. What a run stamps on its output is not content and is ignored: the commit, the tree
//  hash, the dirty flag, the version key, timings, the picture, and where a tree file sits.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type JsonObject = { [key: string]: Json }

export type Difference =
  | { section: string; kind: 'missing' | 'extra'; key: string }
  | { section: string; kind: 'changed'; key: string; path: string; reference: Json; capture: Json }

export type Explanation = { section: string; key: string; reason: string }

type Story = JsonObject & { id: string; platform: string; image: Json; tree: string | null }
type Manifest = { stories: Story[]; platforms: JsonObject }

/** Story fields a run stamps, never content: compared elsewhere (tree) or not at all (image: pixels never decide). */
const STORY_SKIP = new Set(['image', 'tree', 'durationMs', 'versionKey', 'capturedAt'])
/** Platform fields that measure the run, not what it captured. */
const PLATFORM_SKIP = new Set(['seconds', 'clipSeconds'])
/** Catalog sections that describe the run, not what it captured. */
const CATALOG_SKIP = new Set(['capture', 'version'])
/** The fields that identify an element of a catalog list, tried in order. */
const ITEM_KEYS = ['id', 'storyId', 'componentId', 'route', 'file', 'value', 'name']

const isObject = (value: Json | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function readJson(file: string): Json {
  return JSON.parse(readFileSync(file, 'utf8')) as Json
}

function readManifest(dir: string): Manifest {
  const file = join(dir, 'manifest.json')
  if (!existsSync(file)) throw new Error(`no manifest.json in ${dir}`)
  const manifest = readJson(file)
  if (!isObject(manifest) || !Array.isArray(manifest.stories)) throw new Error(`${file} has no stories list`)
  const stories = manifest.stories.filter(
    (story): story is Story => isObject(story) && typeof story.id === 'string' && typeof story.platform === 'string',
  )
  return { stories, platforms: isObject(manifest.platforms) ? manifest.platforms : {} }
}

function readCatalog(dir: string): JsonObject | null {
  for (const file of [join(dir, 'site', 'data', 'catalog.json'), join(dir, 'catalog.json')]) {
    if (existsSync(file)) {
      const catalog = readJson(file)
      if (!isObject(catalog)) throw new Error(`${file} is not a JSON object`)
      return catalog
    }
  }
  return null
}

const childPath = (path: string, key: string): string => (path === '' ? key : `${path}.${key}`)

/** Every leaf where `a` and `b` differ, as [path, a, b]; `firstOnly` stops at the first one. */
function deepDiff(a: Json | undefined, b: Json | undefined, path: string, skip: Set<string>, out: [string, Json, Json][], firstOnly: boolean): void {
  if (firstOnly && out.length > 0) return
  if (isObject(a) && isObject(b)) {
    const keys = [...Object.keys(a), ...Object.keys(b).filter((key) => !(key in a))]
    for (const key of keys) {
      if (path === '' && skip.has(key)) continue
      deepDiff(a[key], b[key], childPath(path, key), skip, out, firstOnly)
    }
    return
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const length = Math.max(a.length, b.length)
    for (let index = 0; index < length; index++) deepDiff(a[index], b[index], `${path}[${index}]`, skip, out, firstOnly)
    return
  }
  if (JSON.stringify(a) !== JSON.stringify(b)) out.push([path, a ?? null, b ?? null])
}

function changes(section: string, key: string, a: Json | undefined, b: Json | undefined, skip: Set<string> = new Set(), firstOnly = false): Difference[] {
  const found: [string, Json, Json][] = []
  deepDiff(a, b, '', skip, found, firstOnly)
  return found.map(([path, reference, capture]) => ({ section, kind: 'changed', key, path, reference, capture }))
}

/** Keyed comparison of two lists: missing (reference order), extra (capture order), then changed. */
function diffKeyed<T>(section: string, reference: T[], capture: T[], keyOf: (item: T) => string, compare: (key: string, a: T, b: T) => Difference[]): Difference[] {
  const ours = new Map(capture.map((item) => [keyOf(item), item]))
  const theirs = new Map(reference.map((item) => [keyOf(item), item]))
  const missing: Difference[] = reference.filter((item) => !ours.has(keyOf(item))).map((item) => ({ section, kind: 'missing', key: keyOf(item) }))
  const extra: Difference[] = capture.filter((item) => !theirs.has(keyOf(item))).map((item) => ({ section, kind: 'extra', key: keyOf(item) }))
  const changed = reference.flatMap((item) => {
    const other = ours.get(keyOf(item))
    return other === undefined ? [] : compare(keyOf(item), item, other)
  })
  return [...missing, ...extra, ...changed]
}

/** The field identifying every element of both lists, unique in each, or null (compare by index). */
function itemKey(a: Json[], b: Json[]): string | null {
  const all = [...a, ...b]
  for (const field of ITEM_KEYS) {
    const usable = (list: Json[]) => {
      const values = list.map((item) => (isObject(item) ? item[field] : undefined))
      return values.every((value) => typeof value === 'string' || typeof value === 'number') && new Set(values).size === values.length
    }
    if (all.every(isObject) && usable(a) && usable(b)) return field
  }
  return null
}

function diffSection(section: string, a: Json | undefined, b: Json | undefined): Difference[] {
  if (Array.isArray(a) && Array.isArray(b)) {
    const field = itemKey(a, b)
    if (field === null) return changes(section, '-', a, b)
    const keyOf = (item: Json) => String((item as JsonObject)[field])
    return diffKeyed(section, a, b, keyOf, (key, x, y) => changes(section, key, x, y))
  }
  if (isObject(a) && isObject(b) && Object.values(a).some(Array.isArray)) {
    const keys = [...Object.keys(a), ...Object.keys(b).filter((key) => !(key in a))]
    return keys.flatMap((key) => diffSection(`${section}.${key}`, a[key], b[key]))
  }
  if (a === undefined) return [{ section, kind: 'extra', key: '-' }]
  if (b === undefined) return [{ section, kind: 'missing', key: '-' }]
  return changes(section, '-', a, b)
}

function readTree(dir: string, story: Story): Json | undefined {
  if (story.tree === null) return undefined
  const file = join(dir, story.tree)
  return existsSync(file) ? readJson(file) : undefined
}

/** Every difference between the reference capture and this one, in a stable order. */
export function compareCaptures(referenceDir: string, captureDir: string): Difference[] {
  const reference = readManifest(referenceDir)
  const capture = readManifest(captureDir)
  const storyKey = (story: Story) => `${story.platform}/${story.id}`

  const stories = diffKeyed('stories', reference.stories, capture.stories, storyKey, (key, a, b) => changes('stories', key, a, b, STORY_SKIP))
  const shared = reference.stories.flatMap((story) => {
    const other = capture.stories.find((candidate) => storyKey(candidate) === storyKey(story))
    return other === undefined ? [] : [[story, other] as const]
  })
  const trees = shared.flatMap(([a, b]): Difference[] => {
    if (a.tree === null || b.tree === null) return []
    const ours = readTree(referenceDir, a)
    const theirs = readTree(captureDir, b)
    if (ours === undefined && theirs === undefined) return []
    if (theirs === undefined) return [{ section: 'trees', kind: 'missing', key: storyKey(a) }]
    if (ours === undefined) return [{ section: 'trees', kind: 'extra', key: storyKey(a) }]
    return changes('trees', storyKey(a), ours, theirs, new Set(), true)
  })
  const platforms = diffKeyed('platforms', Object.keys(reference.platforms), Object.keys(capture.platforms), (name) => name, (name) =>
    changes('platforms', name, reference.platforms[name], capture.platforms[name], PLATFORM_SKIP))

  const ourCatalog = readCatalog(referenceDir)
  const theirCatalog = readCatalog(captureDir)
  let catalog: Difference[] = []
  if (ourCatalog !== null && theirCatalog !== null) {
    const keys = [...Object.keys(ourCatalog), ...Object.keys(theirCatalog).filter((key) => !(key in ourCatalog))]
    catalog = keys.filter((key) => !CATALOG_SKIP.has(key)).flatMap((key) => diffSection(key, ourCatalog[key], theirCatalog[key]))
  } else if (ourCatalog !== null) {
    catalog = [{ section: 'catalog', kind: 'missing', key: 'catalog.json' }]
  } else if (theirCatalog !== null) {
    catalog = [{ section: 'catalog', kind: 'extra', key: 'catalog.json' }]
  }
  return [...stories, ...trees, ...platforms, ...catalog]
}

/** The reason a difference is explained by, or null. */
export function explanationFor(difference: Difference, explanations: Explanation[]): string | null {
  return explanations.find((entry) => entry.section === difference.section && entry.key === difference.key)?.reason ?? null
}

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** The human report: a count line, then each section's differences, explained ones marked. */
export function formatReport(differences: Difference[], explanations: Explanation[]): string {
  if (differences.length === 0) return 'No differences\n'
  const unexplained = differences.filter((difference) => explanationFor(difference, explanations) === null).length
  const lines = [`${plural(differences.length, 'difference')}, ${unexplained} unexplained`, '']
  const sections = [...new Set(differences.map((difference) => difference.section))]
  for (const section of sections) {
    lines.push(section)
    for (const difference of differences.filter((entry) => entry.section === section)) {
      const change = difference.kind === 'changed'
        ? `  ${difference.path}: ${JSON.stringify(difference.reference)} → ${JSON.stringify(difference.capture)}`
        : ''
      const reason = explanationFor(difference, explanations)
      lines.push(`  ${difference.kind}  ${difference.key}${change}${reason === null ? '' : `  (explained: ${reason})`}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

/** The explanations file: a JSON list of { section, key, reason }. */
export function readExplanations(file: string): Explanation[] {
  const value = readJson(file)
  const valid = (entry: Json): entry is Json & Explanation =>
    isObject(entry) && typeof entry.section === 'string' && typeof entry.key === 'string' && typeof entry.reason === 'string'
  if (!Array.isArray(value) || !value.every(valid)) throw new Error(`${file} must be a JSON list of { section, key, reason }`)
  return value.map((entry) => ({ section: entry.section, key: entry.key, reason: entry.reason }))
}
