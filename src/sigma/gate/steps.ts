// ════════════════════════════════════════════════════════════════════════════
//  sigma · gate · what changed first, then what the AI picks
// ════════════════════════════════════════════════════════════════════════════
//
//  A change reaches every state that uses the changed code, so the more a piece of code is used, the
//  more a gate captured, whether or not it looked any different. The gate and the baseline's refresh go
//  step by step instead (spec 2026-12-17-sigma-own-first; owner, 2026-12-17):
//  1. `stepsOf` splits the states whose code shows the change (against.ts, by name): the changed
//     files' own states, a component's variants, a screen's states, a story file's stories; and the
//     others, which use it. A changed file with no state of its own is `loose`.
//  2. The own states are captured. `atRisk` then keeps, of the others, those that show a file whose own
//     states changed, or a loose one: when no variant changed, what uses the component is out.
//  3. Nothing here picks among them. The gate lists them in `gate-check.json` (`writeChoice`), the
//     nearest to the change first, with what changed in each own state (`treeChanges`), and the agent
//     that runs it picks: `--check <states> --why <line>`. The list is of one code version: a choice made
//     for another is not taken.
//  A state picked that changed lists nothing more: the steps stop there.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { catalogFromCode } from '../build.ts'
import { readBuildConfig, type SigmaBuildConfig } from '../config.ts'
import { sigmaCommand } from '../full.ts'
import type { HubApp } from '../hub.ts'
import type { DeclaredState, ImportGraph, PreviewCatalog, RecaptureSelection, SelectedState } from '../reach.ts'
import { elementPaths } from '../refs.ts'
import { byCodePoint, type CollectedTree, type Platform, type TreeNode } from '../types.ts'
import type { AgainstBaseline, ChangeRead } from './against.ts'
import type { BaselineInfo } from './baseline.ts'

/** The states a change shows in, by step. */
export type Steps = {
  /** The changed files' own states, and the new ones: captured first. */
  own: SelectedState[]
  /** Each changed file that has some, with their ids. `added`: the change adds the file, and a changed file imports it: what uses it goes through that one. */
  owners: { file: string; states: string[]; added: boolean }[]
  /** The changed files that show somewhere and have no state of their own. */
  loose: string[]
  /** The states that use a changed file and are no changed file's own. */
  using: SelectedState[]
}

/** The ids of the states each file of the app owns: a component's variants, a screen's states, a story file's stories, a page's. */
function ownIds(catalog: PreviewCatalog, declared: readonly DeclaredState[]): Map<string, Set<string>> {
  const owned = new Map<string, Set<string>>()
  const add = (file: string, id: string): void => {
    owned.set(file, (owned.get(file) ?? new Set()).add(id))
  }
  const entries = [...catalog.components, ...catalog.screens.screens]
  for (const entry of entries)
    for (const variant of entry.variants) {
      add(entry.file, variant.storyId)
      add(variant.storyFile, variant.storyId)
    }
  for (const story of catalog.unmatchedStories) add(story.storyFile, story.storyId)
  for (const state of declared) add(state.file, state.id)
  return owned
}

/** A file that only passes on what others export (a folder's index): comments aside, nothing but `export … from`. */
const PASSES_ONLY = /^(?:\s*export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s+from\s+['"][^'"]+['"]\s*;?)+\s*$/

/**
 * Splits a selection read by name into steps. `files`: the changed ones, `existed` those that were there
 * before; `graph`: the import graph they were read with; `catalog`: of the code as it is now.
 *  • An index has the states of what it passes on: one that names a renamed file is that file's change.
 *  • A file the change adds or removes, imported by a changed file, has nothing to say on its own: what
 *    it does shows in that file's states. One no changed file imports is loose (`x.ios.tsx`, picked by
 *    its name; Storybook's preview).
 */
export function stepsOf(input: { root: string; selection: RecaptureSelection; files: readonly string[]; existed: ReadonlySet<string>; graph: ImportGraph; catalog: PreviewCatalog; declared: readonly DeclaredState[] }): Steps {
  const { root, selection, files, existed, graph } = input
  const owned = ownIds(input.catalog, input.declared)
  const textOf = (file: string): string | null => {
    try {
      return readFileSync(path.join(root, file), 'utf8')
    } catch {
      return null
    }
  }
  const ownedBy = (file: string, seen: ReadonlySet<string> = new Set()): Set<string> => {
    const ids = new Set(owned.get(file) ?? [])
    const text = /\.[cm]?[jt]sx?$/.test(file) ? textOf(file) : null
    if (text === null || seen.has(file) || !PASSES_ONLY.test(text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ''))) return ids
    for (const target of graph.imports.get(file) ?? []) for (const id of ownedBy(target, new Set([...seen, file]))) ids.add(id)
    return ids
  }
  const importedByChanged = new Set(files.flatMap((file) => graph.imports.get(file) ?? []))
  const owners: Steps['owners'] = []
  const loose: string[] = []
  for (const file of files) {
    const shown = selection.states.filter((state) => state.shows?.includes(file) === true).map((state) => state.id)
    if (shown.length === 0) continue
    const ids = ownedBy(file)
    const states = shown.filter((id) => ids.has(id))
    const throughChanged = importedByChanged.has(file) && (!existed.has(file) || textOf(file) === null)
    if (states.length > 0) owners.push({ file, states, added: throughChanged })
    else if (!throughChanged) loose.push(file)
  }
  const own = new Set(owners.flatMap((owner) => owner.states))
  const isOwn = (state: SelectedState): boolean => own.has(state.id) || state.added === true
  return { own: selection.states.filter(isOwn), owners, loose, using: selection.states.filter((state) => !isOwn(state)) }
}

/** Where the catalog a change was split with is kept, for the gate run again: building it reads the whole app. */
const CATALOG_FILE = 'gate-catalog.json'

/** Of a catalog, what the split reads. */
const splitPart = (catalog: PreviewCatalog): PreviewCatalog => ({
  components: catalog.components.map(({ id, file, variants }) => ({ id, file, variants: variants.map(({ storyId, storyFile }) => ({ storyId, storyFile })) })),
  screens: { screens: catalog.screens.screens.map(({ file, components, variants }) => ({ file, components, variants: variants.map(({ storyId, storyFile, mappedBy }) => ({ storyId, storyFile, mappedBy })) })) },
  unmatchedStories: catalog.unmatchedStories.map(({ storyId, storyFile }) => ({ storyId, storyFile })),
})

/**
 * The catalog of the app's code as it is now, without a device. A web app's is the baseline's: its
 * components are found on its captured pages. So is one that cannot be built from the code, and `note`
 * then says why. The one built is kept in the capture folder, and read back for the same `key` (the code
 * and the baseline).
 */
async function stepsCatalog(app: HubApp, layout: SigmaBuildConfig, baselineDir: string, key: string): Promise<{ catalog: PreviewCatalog; note: string | null }> {
  const saved = (): PreviewCatalog => JSON.parse(readFileSync(path.join(baselineDir, 'catalog.json'), 'utf8')) as PreviewCatalog
  if (app.kind === 'web-next' || app.kind === 'web-vite') return { catalog: saved(), note: null }
  const file = path.join(app.captureDir, CATALOG_FILE)
  try {
    const kept = JSON.parse(readFileSync(file, 'utf8')) as { key: string; catalog: PreviewCatalog }
    if (kept.key === key) return { catalog: kept.catalog, note: null }
  } catch {
    // None kept.
  }
  try {
    const catalog = splitPart(await catalogFromCode({ ...app, captureDir: baselineDir }, layout))
    mkdirSync(app.captureDir, { recursive: true })
    writeFileSync(file, `${JSON.stringify({ key, catalog })}\n`)
    return { catalog, note: null }
  } catch (error) {
    return { catalog: saved(), note: `${app.name}: its components could not be read from the code (${error instanceof Error ? error.message : String(error)}): main's catalog says which states are a component's own` }
  }
}

/** A change's steps, with what they were read with. */
export type PlannedSteps = Steps & { catalog: PreviewCatalog; read: ChangeRead; note: string | null }

/** The steps of an app's change against its baseline; null when reach could not decide what it shows in. `versionKey`: the code's. */
export async function planSteps(app: HubApp, baseline: { dir: string; info: BaselineInfo }, against: AgainstBaseline, versionKey: string): Promise<PlannedSteps | null> {
  if (against.mode !== 'recapture') return null
  const { selection, files, declared, read } = against
  const { catalog, note } = files.length === 0 ? { catalog: { components: [], screens: { screens: [] }, unmatchedStories: [] }, note: null } : await stepsCatalog(app, readBuildConfig(app.buildConfig), baseline.dir, `${versionKey} ${madeOf(baseline.info)}`)
  return { ...stepsOf({ root: app.root, selection, files, existed: read.existed, graph: read.graph, catalog, declared }), catalog, read, note }
}

/**
 * Once the own states are captured: the changed files whose use is at risk, and the states that use
 * them. `changed`: the own states whose tree changed; `blind`: those with nothing to compare, new, or
 * with no tree on either side (failed on main and again). A file whose own states are all blind is as a
 * loose one (a component that gets its first story with the change): nobody can say it looks the same.
 * `uncompared`: those files and the loose ones, where something uses them.
 */
export function atRisk(steps: Steps, changed: ReadonlySet<string>, blind: ReadonlySet<string>): { files: Set<string>; uncompared: string[]; states: SelectedState[] } {
  const differing = steps.owners.filter((owner) => owner.states.some((id) => changed.has(id))).map((owner) => owner.file)
  const unseen = steps.owners.filter((owner) => !owner.added && owner.states.every((id) => blind.has(id))).map((owner) => owner.file)
  const files = new Set([...steps.loose, ...unseen, ...differing])
  const states = steps.using.filter((state) => state.shows?.some((file) => files.has(file)) === true)
  return { files, uncompared: [...steps.loose, ...unseen].filter((file) => states.some((state) => state.shows?.includes(file) === true)).sort(byCodePoint), states }
}

// ── what changed in a state, value by value ──

const asText = (value: unknown): string => (value === undefined || value === null ? 'none' : typeof value === 'string' ? JSON.stringify(value) : typeof value === 'object' ? JSON.stringify(value) : String(value))

/** What an element says, value by value: each style, its text, its images, its box's size and place. */
const saysOf = (node: TreeNode): Map<string, unknown> =>
  new Map<string, unknown>([
    ...Object.entries(node.style).map(([key, value]) => [key, value] as const),
    ['text', node.text],
    ['images', node.images],
    ['asset', node.asset?.file],
    ['gradients', node.gradients],
    ['svg', node.svg],
    ...(node.box === null ? [] : ([['box width', node.box.width], ['box height', node.box.height], ['box x', node.box.x], ['box y', node.box.y]] as const)),
  ])

/** What differs between a state's two trees, one line per element: `Button:RCTView: backgroundColor "#111" → "#222", height 40 → 44`; the elements added and removed named. */
export function treeChanges(was: CollectedTree, is: CollectedTree): string[] {
  const byPath = (tree: CollectedTree): Map<string, TreeNode> => new Map([...elementPaths(tree)].map(([node, at]) => [at, node]))
  const [before, after] = [byPath(was), byPath(is)]
  const lines: string[] = []
  for (const [at, node] of after) {
    const old = before.get(at)
    if (old === undefined) {
      lines.push(`${at}: added`)
      continue
    }
    const [a, b] = [saysOf(old), saysOf(node)]
    const differing = [...new Set([...b.keys(), ...a.keys()])].filter((key) => asText(a.get(key)) !== asText(b.get(key)))
    if (differing.length > 0) lines.push(`${at}: ${differing.map((key) => `${key} ${asText(a.get(key))} → ${asText(b.get(key))}`).join(', ')}`)
  }
  for (const at of before.keys()) if (!after.has(at)) lines.push(`${at}: removed`)
  return lines
}

// ── the list the AI picks from ──

/** An own state whose tree changed: what differs, its two trees and its picture, as files. */
export type OwnChange = { state: string; platform: Platform; changes: string[]; before: string | null; after: string | null; picture: string | null }

/** The states at risk of one component, screen or story file, `steps` imports away from the change. */
export type RiskGroup = { file: string; steps: number; states: string[]; uses: string[] }

/** Which record of a baseline a list or a catalog was made with: its commit, and when. */
export const madeOf = (info: BaselineInfo): string => `${info.commit} ${info.at}`

/** `<capture>/gate-check.json`: what the gate asks the AI to choose from, for one code version, one capture config (`config`, its hash) and one baseline (`madeOf`). */
export type Choice = { version: 1; versionKey: string; config: string; baseline: string; max: number; changed: OwnChange[]; loose: string[]; atRisk: RiskGroup[] }

const choiceFile = (captureDir: string): string => path.join(captureDir, 'gate-check.json')

/** Writes the list, and returns its path. */
export function writeChoice(captureDir: string, choice: Choice): string {
  writeFileSync(choiceFile(captureDir), `${JSON.stringify(choice, null, 2)}\n`)
  return choiceFile(captureDir)
}

/** The list a gate of the code `versionKey`, with the capture config `config` and the baseline `baseline`, left; `other` when the one there is of another, null when there is none. */
export function readChoice(captureDir: string, versionKey: string, config: string, baseline: string): Choice | 'other' | null {
  try {
    const choice = JSON.parse(readFileSync(choiceFile(captureDir), 'utf8')) as Choice
    return choice.versionKey === versionKey && choice.config === config && choice.baseline === baseline ? choice : 'other'
  } catch {
    return null
  }
}

/** Takes away the list, and the catalog the change was split with: the gate stamped. */
export const clearChoice = (captureDir: string): void => {
  for (const file of [choiceFile(captureDir), path.join(captureDir, CATALOG_FILE)]) rmSync(file, { force: true })
}

/** The states at risk by the component, screen or story file that owns them, the nearest to the change first. */
export function riskGroups(input: { graph: ImportGraph; states: readonly SelectedState[]; files: ReadonlySet<string>; catalog: PreviewCatalog; declared: readonly DeclaredState[] }): RiskGroup[] {
  const { graph, states, files, catalog, declared } = input
  const importers = new Map<string, string[]>()
  for (const [file, targets] of graph.imports) for (const target of targets) importers.set(target, [...(importers.get(target) ?? []), file])
  const away = new Map([...files].map((file) => [file, 0]))
  const queue = [...files]
  for (let next = queue.shift(); next !== undefined; next = queue.shift())
    for (const importer of importers.get(next) ?? [])
      if (!away.has(importer)) {
        away.set(importer, (away.get(next) ?? 0) + 1)
        queue.push(importer)
      }
  const ownerOf = new Map<string, string>()
  for (const state of declared) ownerOf.set(state.id, state.file)
  for (const entry of [...catalog.screens.screens, ...catalog.components]) for (const variant of entry.variants) ownerOf.set(variant.storyId, entry.file)
  const groups = new Map<string, RiskGroup>()
  for (const state of states) {
    const file = ownerOf.get(state.id) ?? state.id
    const group = groups.get(file) ?? { file, steps: away.get(file) ?? away.size, states: [], uses: [] }
    group.states.push(state.id)
    group.uses = [...new Set([...group.uses, ...(state.shows ?? []).filter((shown) => files.has(shown))])].sort(byCodePoint)
    groups.set(file, group)
  }
  return [...groups.values()].sort((a, b) => a.steps - b.steps || byCodePoint(a.file, b.file))
}

const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
const GROUPS_SAID = 10
const STATES_SAID = 4
const CHANGES_SAID = 3

/** What the gate says when it stops for the AI's choice. `command`: the gate's, as it was run, to run again with the choice; `said`: what to say of a choice it was given and did not take. */
export function choiceText(input: { app: string; command: readonly string[]; choice: Choice; file: string; owned: number; said: string }): string {
  const { app, choice, file, owned, said } = input
  const risk = choice.atRisk.reduce((sum, group) => sum + group.states.length, 0)
  const states = [...new Set(choice.changed.map((change) => change.state))]
  const command = (check: string): string => `  ${sigmaCommand([...input.command, '--check', check, '--why', '<one line>'])}`
  return [
    `${app}: ${counted(risk, 'state uses', 'states use')} what changed, and none was captured again: choose which to check. No stamp yet.${said}`,
    ...(states.length === 0 ? [] : [`What changed in the own states of the PR's code (${states.length} of ${owned}):`]),
    ...choice.changed.slice(0, GROUPS_SAID).flatMap((change) => [`  ${change.platform}/${change.state}${change.changes.length === 0 ? ': no state of main to compare with' : ''}`, ...change.changes.slice(0, CHANGES_SAID).map((line) => `    ${line}`), ...(change.changes.length > CHANGES_SAID ? [`    and ${change.changes.length - CHANGES_SAID} more`] : [])]),
    ...(choice.changed.length > GROUPS_SAID ? [`  and ${choice.changed.length - GROUPS_SAID} more`] : []),
    ...(choice.loose.length === 0 ? [] : [`Changed, with no story of main's to compare with: ${choice.loose.join(', ')}`]),
    'At risk, the nearest first:',
    ...choice.atRisk.slice(0, GROUPS_SAID).map((group) => `  ${group.file}: ${group.states.slice(0, STATES_SAID).join(', ')}${group.states.length > STATES_SAID ? `, and ${group.states.length - STATES_SAID} more` : ''}`),
    ...(choice.atRisk.length > GROUPS_SAID ? [`  and ${counted(choice.atRisk.length - GROUPS_SAID, 'more file', 'more files')}`] : []),
    `All of it, with the trees and the pictures: ${file}`,
    `Read what changed and the code that uses it. Name the states it may break, at most ${choice.max}:`,
    command('<state>,<state>'),
    'When it can break none:',
    command('none'),
  ].join('\n')
}
