// ════════════════════════════════════════════════════════════════════════════
//  sigma · data · each data source as the owner decided at setup, in the hub's sigma block
// ════════════════════════════════════════════════════════════════════════════
//
//  `sigma setup` asks, per data source discovery finds, whether Sigma may record it and redirect it
//  (spec D7), and writes the answers into the app's entry of the hub's `sigma` block:
//
//    "data": {
//      "api-graphql": {
//        "kind": "graphql",
//        "seam": "API_GRAPHQL_URL",      // the env var Sigma points at its fixture server; null: none
//        "consent": true,                 // the owner's explicit yes; only then does sigma record run
//        "from": "http://localhost:8080/graphql",   // the backend to record from; null: named at record time
//        "store": "sigma/site/data/api-graphql",    // where its recordings live, from the hub (or absolute)
//        "include": true,                 // whether captures replay it
//        "devHosts": [],                  // dev backends whose names carry no dev label
//        "redact": [{ "path": "$.data.user.email", "replace": "someone@example.invalid" }]
//      }
//    }
//
//  A source is named by its seam (API_GRAPHQL_URL → api-graphql), else by its client package, else
//  by its kind: the same name on every run, whatever else the app reads.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { DataSource } from '../setup/types.ts'
import type { ReplaySource } from './fixture-server.ts'
import { parseRedactPath, type RedactRule } from './pii.ts'

export type SigmaDataEntry = {
  kind: DataSource['kind']
  seam: string | null
  consent: boolean
  from: string | null
  store: string
  include: boolean
  devHosts: string[]
  redact: RedactRule[]
}

const DATA_KINDS: readonly DataSource['kind'][] = ['graphql', 'http', 'sanity', 'firebase', 'grpc']

/** Whether a discovered source carries the app's data: a client or SDK, or a GraphQL endpoint. An env var read with plain fetch that is not GraphQL is a link (a store URL), not data. */
export const isDataSource = (source: DataSource): boolean => source.client !== null || source.kind === 'graphql'

/** An env var that holds an address the source is reached at. */
const isAddressVar = (name: string): boolean => /_URL$|_URI$|_ENDPOINT$|_HOST$|GRAPHQL|GQL|_API$/.test(name)

/**
 * The env var Sigma can point at its fixture server, or null when the source has none. A GraphQL or
 * REST source's address var is its seam; a CMS SDK is reached through its project id, not an
 * address, so it has one only when the code passes it a host from an env var (Sanity's `apiHost`).
 */
export function redirectSeamOf(source: DataSource): string | null {
  if (source.kind === 'grpc' || source.kind === 'firebase') return null
  if (source.kind === 'sanity') return source.seam.find((name) => /API_HOST$|_API_URL$/.test(name)) ?? null
  return source.seam.find(isAddressVar) ?? null
}

/** What a source without a seam would need, for the owner (Sigma never edits the app). */
export function noSeamAdvice(source: DataSource): string {
  if (source.kind === 'sanity') {
    return `no seam: the Sanity client finds its API from its project id (${source.seam.join(', ') || 'no env var'}), so its address cannot be pointed elsewhere. It would need \`apiHost\` read from an env var (e.g. NEXT_PUBLIC_SANITY_API_HOST) with \`useProjectHostname: false\` in its createClient call (${source.files[0] ?? 'the client file'}); the app's owner decides`
  }
  if (source.kind === 'grpc') return 'no seam: a gRPC stream is not replayed by the fixture server (an HTTP one); its screens stay on Storybook states'
  if (source.kind === 'firebase') return 'no seam: Firebase is reached through its SDK, which has no address env var here; its emulator would need the app to call connect*Emulator'
  return `no seam: no env var holding its address was found (${source.seam.join(', ') || 'none read'}); it would need its base URL read from one`
}

/** A source's name in the sigma block: its seam (API_GRAPHQL_URL → api-graphql), else its client package, else its kind. */
export function dataSourceId(source: DataSource): string {
  const seam = redirectSeamOf(source)
  const base =
    seam !== null
      ? seam.replace(/^(NEXT_PUBLIC|EXPO_PUBLIC|VITE|REACT_APP)_/, '').replace(/_(URL|URI|ENDPOINT|HOST)$/, '')
      : source.client !== null
        ? source.client.replace(/^@/, '').split('/').pop() ?? source.kind
        : source.kind
  return base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || source.kind
}

const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const DATA_ENTRY_KEYS = ['kind', 'seam', 'consent', 'from', 'store', 'include', 'devHosts', 'redact']

/** Every problem `value` has as an app's `data` block, each named from `at`. */
export function dataBlockProblems(value: unknown, at: string): string[] {
  if (!isPlain(value)) return [`${at} must be an object of data sources`]
  return Object.entries(value).flatMap(([id, entry]) => {
    const here = `${at}.${id}`
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) return [`${here}: a source's name is lower-case letters, digits and -`]
    if (!isPlain(entry)) return [`${here} must be an object`]
    const problems: string[] = []
    if (!DATA_KINDS.includes(entry['kind'] as DataSource['kind'])) problems.push(`${here}.kind must be one of ${DATA_KINDS.join(', ')}`)
    if (entry['seam'] !== null && !(typeof entry['seam'] === 'string' && /^[A-Z][A-Z0-9_]*$/.test(entry['seam']))) problems.push(`${here}.seam must be an env var's name, or null`)
    for (const key of ['consent', 'include']) if (typeof entry[key] !== 'boolean') problems.push(`${here}.${key} must be true or false`)
    if (entry['from'] !== null && typeof entry['from'] !== 'string') problems.push(`${here}.from must be an address, or null`)
    if (typeof entry['store'] !== 'string' || entry['store'] === '') problems.push(`${here}.store must be a folder`)
    if (!(Array.isArray(entry['devHosts']) && entry['devHosts'].every((host) => typeof host === 'string' && host !== ''))) problems.push(`${here}.devHosts must be a list of host names`)
    const redact = entry['redact']
    if (!Array.isArray(redact)) problems.push(`${here}.redact must be a list`)
    else {
      redact.forEach((rule: unknown, index: number) => {
        const ruleAt = `${here}.redact[${index}]`
        if (!isPlain(rule)) return problems.push(`${ruleAt} must be an object`)
        const hasPath = rule['path'] !== undefined
        const hasPattern = rule['pattern'] !== undefined
        if (hasPath === hasPattern) problems.push(`${ruleAt} names one of path or pattern`)
        if (hasPath && (typeof rule['path'] !== 'string' || parseRedactPath(rule['path']) === null)) problems.push(`${ruleAt}.path must be a path like $.data.user.email or $.data.users[*].email`)
        if (hasPattern) {
          try {
            new RegExp(String(rule['pattern']))
            if (typeof rule['pattern'] !== 'string') problems.push(`${ruleAt}.pattern must be a string`)
          } catch {
            problems.push(`${ruleAt}.pattern is not a regular expression`)
          }
        }
        if (typeof rule['replace'] !== 'string') problems.push(`${ruleAt}.replace must be a string`)
        for (const key of Object.keys(rule)) if (!['path', 'pattern', 'replace'].includes(key) && !key.startsWith('$')) problems.push(`${ruleAt}.${key} is not a setting`)
        return undefined
      })
    }
    for (const key of Object.keys(entry)) if (!DATA_ENTRY_KEYS.includes(key) && !key.startsWith('$')) problems.push(`${here}.${key} is not a setting`)
    if (entry['consent'] === false && entry['include'] === true) problems.push(`${here}.include needs consent: a source is replayed only after the owner's yes`)
    return problems
  })
}

/** The `data` block of an app entry, checked; an entry without one has no source decided yet. */
export function parseDataBlock(value: unknown, at: string): Record<string, SigmaDataEntry> {
  if (value === undefined) return {}
  const problems = dataBlockProblems(value, at)
  if (problems.length > 0) throw new Error(`the hub's sigma block is not valid:\n  ${problems.join('\n  ')}`)
  return Object.fromEntries(Object.entries(value as Record<string, Record<string, unknown>>).map(([id, entry]) => [id, Object.fromEntries(Object.entries(entry).filter(([key]) => !key.startsWith('$'))) as SigmaDataEntry]))
}

/** The hub's sigma block's app entries, raw; an error when the hub has no block. */
function sigmaAppsOf(hub: string): Record<string, unknown>[] {
  const file = path.join(hub, 'grimoire.config.json')
  let config: unknown
  try {
    config = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const block = isPlain(config) ? config['sigma'] : undefined
  if (!isPlain(block) || !Array.isArray(block['apps'])) throw new Error(`${file} has no sigma block with apps: run sigma setup`)
  return block['apps'].filter(isPlain)
}

/** The data decisions of the hub's app `name`. */
export function readAppData(hub: string, name: string): Record<string, SigmaDataEntry> {
  const apps = sigmaAppsOf(hub)
  const index = apps.findIndex((entry) => entry['name'] === name)
  if (index < 0) throw new Error(`the hub's sigma block has no app ${name} (its apps: ${apps.map((entry) => String(entry['name'])).join(', ') || 'none'})`)
  return parseDataBlock(apps[index]?.['data'], `sigma.apps[${index}].data`)
}

/** The data decisions of the app whose capture config is `configFile`, or null when no app of the hub's sigma block names that file (or the hub has no block). */
export function appDataForCapture(hub: string, configFile: string): { app: string; data: Record<string, SigmaDataEntry> } | null {
  let apps: Record<string, unknown>[]
  try {
    apps = sigmaAppsOf(hub)
  } catch {
    return null
  }
  const wanted = path.resolve(configFile)
  const index = apps.findIndex((entry) => typeof entry['capture'] === 'string' && path.resolve(hub, entry['capture']) === wanted)
  if (index < 0) return null
  return { app: String(apps[index]?.['name']), data: parseDataBlock(apps[index]?.['data'], `sigma.apps[${index}].data`) }
}

/** Where a source's recordings live: its store, from the hub when relative. */
export const storeDirOf = (hub: string, entry: SigmaDataEntry): string => path.resolve(hub, entry.store)

/** The owner's data decisions for the app being captured (the hub's sigma block), and the hub its stores resolve from. */
export type DataInput = { hub: string; entries: Record<string, SigmaDataEntry> }

/** A replayed source: the fixture server's, and the env var pointed at it. */
export type ReplayedSource = ReplaySource & { seam: string }

/**
 * The discovered sources the capture replays: the owner said yes and to include it, and the seam the
 * block names is still the one the code reads. A decision whose source the code no longer has, or
 * whose seam moved, is warned about and not replayed (setup's re-run asks again).
 */
export function replayedSources(dataSources: readonly DataSource[], data: DataInput | null, warn: (line: string) => void): ReplayedSource[] {
  if (data === null) return []
  const found = new Map(dataSources.map((source) => [dataSourceId(source), source]))
  return Object.entries(data.entries).flatMap(([id, entry]): ReplayedSource[] => {
    if (!entry.consent || !entry.include || entry.seam === null) return []
    const source = found.get(id)
    if (source === undefined) {
      warn(`data source ${id} is in the hub's sigma block but not in the app's code any more: not replayed (re-run sigma setup)`)
      return []
    }
    const seam = redirectSeamOf(source)
    if (seam !== entry.seam) {
      warn(`data source ${id}: the code reads ${seam ?? 'no seam'}, the hub's sigma block names ${entry.seam}: not replayed (re-run sigma setup)`)
      return []
    }
    return [{ id, kind: entry.kind, store: storeDirOf(data.hub, entry), seam }]
  })
}
