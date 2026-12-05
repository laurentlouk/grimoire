// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · the other open PRs: what else is changing the same screens
// ════════════════════════════════════════════════════════════════════════════
//
//  At each build and gate (spec D12), `gh pr list` names the app repo's open PRs and the files each
//  changes. Those files (from the repo root) are mapped to the app's states and components the way
//  recapture maps a change (reach.ts): a state whose entry files reach one, a component whose file
//  reaches one. The board then badges each such state and component "also changed in #NNN", and
//  says when this was computed; the gate warns, without blocking, about what the current branch
//  shares with them.
//
//  Nothing here reaches GitHub itself: `gh` is a runner given by the caller (a fake in tests). A
//  fork's PR, and a gh that is missing or signed out, are skipped with a note.

import type { SigmaBuildConfig } from '../config.ts'
import { buildImportGraph, dependentsOf, recaptureSelection, type ReachCatalog } from '../reach.ts'
import { byCodePoint, type Platform } from '../types.ts'

/** What `gh` answered: its exit code, its output, and whether it is not installed at all. */
export type GhResult = { code: number | null; stdout: string; stderr: string; missing: boolean }
/** Runs `gh <args>` in `cwd`. */
export type GhRunner = (args: string[], cwd: string) => Promise<GhResult>

export type ListedPr = { number: number; title: string; url: string; head: string; files: string[] }
export type ListedPrs = { prs: ListedPr[]; skipped: string[] }

export type OtherPr = ListedPr & {
  /** The states its files reach, each with the platforms it was captured on. */
  states: { id: string; platforms: Platform[] }[]
  /** The catalog ids of the components its files reach. */
  components: string[]
}

/** `<capture>/others.json`: the other open PRs that reach something of the app, and when they were read. */
export type OthersRecord = { version: 1; app: string; branch: string | null; at: string; prs: OtherPr[]; skipped: string[] }

export const GH_PR_LIST = ['pr', 'list', '--state', 'open', '--limit', '200', '--json', 'number,title,url,headRefName,isCrossRepository,files']

const objectOr = (value: unknown): Record<string, unknown> | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null)

/** The open PRs of the repo at `cwd`, but the current branch's own; a fork's PR is skipped with a note, as is a gh that cannot answer. */
export async function listOpenPrs({ gh, cwd, branch }: { gh: GhRunner; cwd: string; branch: string | null }): Promise<ListedPrs> {
  const result = await gh(GH_PR_LIST, cwd)
  if (result.missing) return { prs: [], skipped: ['gh is not installed: other open PRs were not listed'] }
  if (result.code !== 0) return { prs: [], skipped: [`gh could not list the open PRs (exit ${result.code ?? 'signal'}): ${result.stderr.trim().split('\n')[0] ?? ''}`] }
  let parsed: unknown
  try {
    parsed = JSON.parse(result.stdout)
  } catch {
    parsed = null
  }
  if (!Array.isArray(parsed)) return { prs: [], skipped: ['gh answered something other than a list of PRs: other open PRs were not listed'] }
  const prs: ListedPr[] = []
  const skipped: string[] = []
  for (const value of parsed) {
    const entry = objectOr(value)
    if (entry === null || typeof entry['number'] !== 'number') continue
    const number = entry['number']
    const head = typeof entry['headRefName'] === 'string' ? entry['headRefName'] : ''
    if (branch !== null && head === branch && entry['isCrossRepository'] !== true) continue
    if (entry['isCrossRepository'] === true) {
      skipped.push(`#${number} comes from a fork: its changes were not read`)
      continue
    }
    const files = (Array.isArray(entry['files']) ? entry['files'] : []).flatMap((file) => {
      const pathOf = objectOr(file)?.['path']
      return typeof pathOf === 'string' ? [pathOf] : []
    })
    prs.push({ number, title: typeof entry['title'] === 'string' ? entry['title'] : '', url: typeof entry['url'] === 'string' ? entry['url'] : '', head, files })
  }
  return { prs: prs.sort((a, b) => a.number - b.number), skipped }
}

/** What the mapping reads of a catalog: where each state lives (reach.ts), and each component's id and file. */
type OthersCatalog = Omit<ReachCatalog, 'components'> & { components: { id: string; file: string; variants: { storyId: string; storyFile: string }[] }[] }

/** What a set of changed files (from the app root) reaches: the states, as recapture selects them, and the components whose file reaches one. */
export function reachOfFiles(input: { root: string; layout: SigmaBuildConfig; catalog: OthersCatalog; manifest: { stories: { id: string; platform: Platform }[] }; files: readonly string[] }): {
  states: { id: string; platforms: Platform[] }[]
  components: string[]
} {
  const { root, layout, catalog, manifest, files } = input
  if (files.length === 0) return { states: [], components: [] }
  const selection = recaptureSelection({ root, layout, catalog, manifest, changed: files })
  const graph = buildImportGraph(root, { importAlias: layout.importAlias === '' ? null : layout.importAlias, skipAtRoot: layout.skipAtRoot })
  const reached = dependentsOf(graph, files)
  return {
    states: selection.states.map((state) => ({ id: state.id, platforms: state.platforms })),
    components: catalog.components.filter((component) => reached.has(component.file)).map((component) => component.id).sort(byCodePoint),
  }
}

/** The other open PRs as the app's board shows them: each PR's files under the app (`prefix` is the app's folder in its repo), and what they reach. */
export function othersFor(input: {
  app: string
  root: string
  prefix: string
  layout: SigmaBuildConfig
  catalog: OthersCatalog
  manifest: { stories: { id: string; platform: Platform }[] }
  listed: ListedPrs
  branch: string | null
  at: string
}): OthersRecord {
  const { prefix } = input
  const prs = input.listed.prs.flatMap((pr): OtherPr[] => {
    const files = pr.files.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length)).sort(byCodePoint)
    const reach = reachOfFiles({ root: input.root, layout: input.layout, catalog: input.catalog, manifest: input.manifest, files })
    return reach.states.length === 0 && reach.components.length === 0 ? [] : [{ ...pr, files, ...reach }]
  })
  return { version: 1, app: input.app, branch: input.branch, at: input.at, prs, skipped: input.listed.skipped }
}

export type SharedWithPr = { number: number; title: string; url: string; states: string[]; components: string[] }

/** Per other PR, the states and components the current branch reaches too. */
export const sharedWithOthers = (current: { states: readonly string[]; components: readonly string[] }, others: OthersRecord): SharedWithPr[] =>
  others.prs.flatMap((pr) => {
    const states = pr.states.map((state) => state.id).filter((id) => current.states.includes(id))
    const components = pr.components.filter((id) => current.components.includes(id))
    return states.length === 0 && components.length === 0 ? [] : [{ number: pr.number, title: pr.title, url: pr.url, states, components }]
  })

/** The gate's warning about what the app shares with other open PRs; empty when it shares nothing. It never blocks. */
export const sharedWarning = (app: string, shared: readonly SharedWithPr[]): string =>
  shared.length === 0
    ? ''
    : `warning (not blocking): ${app} shares with other open PRs:\n${shared
        .map((pr) => `  #${pr.number} ${pr.title} (${pr.url}): ${[...(pr.states.length > 0 ? [`states ${pr.states.join(', ')}`] : []), ...(pr.components.length > 0 ? [`components ${pr.components.join(', ')}`] : [])].join('; ')}`)
        .join('\n')}\n`
